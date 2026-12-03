"""Lightweight vector-first RAG engine for At The Helm.

Implements recursive chunking (500-800 token target), SQLite persistence for
import records and stored chunks, metadata-filtered retrieval, and BYOK
multi-model synthesis (Gemini or OpenAI) with honest extractive fallback.
"""

from __future__ import annotations

from contextlib import closing, contextmanager
import hashlib
import json
import math
import os
import re
import sqlite3
import time
import urllib.error
import urllib.request
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

PERMITTED_SCOPES = frozenset({"open-license", "user-supplied", "public-docs"})
STOPWORDS = frozenset({
    "a", "an", "and", "are", "as", "at", "be", "but", "by", "for", "from",
    "has", "have", "how", "in", "into", "is", "it", "its", "of", "on", "or",
    "that", "the", "their", "this", "to", "was", "what", "when", "where",
    "which", "who", "why", "will", "with", "you", "your",
})


def utc_now_iso() -> str:
    """Return an ISO-8601 UTC timestamp string."""
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def estimate_tokens(text: str) -> int:
    """Estimate token count cleanly without heavy tokenizer dependencies."""
    words = re.findall(r"\S+", text)
    if not words:
        return 0
    return max(1, math.ceil(len(words) * 1.33))


def tokenize_terms(text: str) -> list[str]:
    """Extract normalized index terms for TF-IDF / BM25 scoring."""
    tokens = re.findall(r"[a-z0-9][a-z0-9_-]*", text.lower())
    return [t for t in tokens if len(t) > 1 and t not in STOPWORDS]


def detect_provider(api_key: str | None, requested_provider: str | None = None) -> str | None:
    """Resolve 'gemini' or 'openai' from explicit choice or key prefix."""
    req = (requested_provider or "auto").strip().lower()
    key = (api_key or "").strip()
    if not key:
        return None
    if req in {"gemini", "openai"}:
        return req
    if key.startswith("AIza"):
        return "gemini"
    if key.startswith("sk-"):
        return "openai"
    return "gemini"


def _split_oversized_segment(segment: str, max_tokens: int) -> list[str]:
    """Split a long paragraph along sentence or word boundaries."""
    if estimate_tokens(segment) <= max_tokens:
        return [segment]

    sentences = re.split(r"(?<=[.!?])\s+", segment)
    if len(sentences) > 1:
        pieces: list[str] = []
        current = ""
        for sent in sentences:
            candidate = f"{current} {sent}".strip() if current else sent
            if estimate_tokens(candidate) <= max_tokens:
                current = candidate
            else:
                if current:
                    pieces.append(current)
                if estimate_tokens(sent) > max_tokens:
                    pieces.extend(_split_by_words(sent, max_tokens))
                    current = ""
                else:
                    current = sent
        if current:
            pieces.append(current)
        return pieces

    return _split_by_words(segment, max_tokens)


def _split_by_words(text: str, max_tokens: int) -> list[str]:
    """Fallback split by word count when a single sentence exceeds max_tokens."""
    words = text.split()
    max_words = max(40, int(max_tokens / 1.33))
    return [
        " ".join(words[i : i + max_words])
        for i in range(0, len(words), max_words)
    ]


def recursive_chunk_text(
    text: str,
    target_min_tokens: int = 500,
    target_max_tokens: int = 800,
    overlap_tokens: int = 80,
) -> list[dict[str, Any]]:
    """Split text recursively into chunks aiming for 500-800 tokens with overlap."""
    cleaned = text.strip()
    if not cleaned:
        return []

    raw_blocks = [b.strip() for b in re.split(r"\n\s*\n", cleaned) if b.strip()]
    units: list[str] = []
    for block in raw_blocks:
        if estimate_tokens(block) > target_max_tokens:
            for line in [ln.strip() for ln in block.split("\n") if ln.strip()]:
                units.extend(_split_oversized_segment(line, target_max_tokens))
        else:
            units.append(block)

    chunks: list[dict[str, Any]] = []
    current_parts: list[str] = []
    current_section = "General"

    def flush_chunk(parts: list[str]) -> None:
        chunk_text = "\n\n".join(parts).strip()
        if not chunk_text:
            return
        char_start = cleaned.find(parts[0])
        if char_start < 0:
            char_start = 0
        char_end = min(len(cleaned), char_start + len(chunk_text))
        chunks.append({
            "chunk_index": len(chunks),
            "section_title": current_section,
            "content": chunk_text,
            "token_count": estimate_tokens(chunk_text),
            "char_start": char_start,
            "char_end": char_end,
        })

    for unit in units:
        if unit.startswith("#"):
            current_section = unit.lstrip("#").strip()[:90] or current_section
        candidate = "\n\n".join(current_parts + [unit])
        cand_tokens = estimate_tokens(candidate)
        cur_tokens = estimate_tokens("\n\n".join(current_parts))

        if current_parts and cand_tokens > target_max_tokens and cur_tokens >= min(150, target_min_tokens):
            flush_chunk(current_parts)
            overlap_seed = current_parts[-1]
            if estimate_tokens(overlap_seed) > overlap_tokens:
                words = overlap_seed.split()
                keep_words = max(15, int(overlap_tokens / 1.33))
                overlap_seed = " ".join(words[-keep_words:])
            current_parts = [overlap_seed, unit] if overlap_seed else [unit]
        else:
            current_parts.append(unit)

    if current_parts:
        flush_chunk(current_parts)

    return chunks


@dataclass
class RetrievedPassage:
    """Ranked chunk returned by the retrieval stage."""

    chunk_id: str
    import_id: str
    source_title: str
    license_scope: str
    section_title: str
    content: str
    token_count: int
    score: float
    retrieval_method: str


SEED_DOCUMENTS: list[dict[str, str]] = [
    {
        "import_id": "imp-helm-arch-001",
        "title": "At The Helm — RAG Architecture & Evaluation Spec",
        "source_type": "at-the-helm-spec",
        "license_scope": "open-license",
        "source_url": "https://github.com/tairij/at-the-helm",
        "content": """# At The Helm Architecture Overview
At The Helm is a personal Second Brain and Retrieval-Augmented Generation (RAG) workspace built by Tairi Johnson. It prioritizes citation-grounded answers, strict knowledge-base scoping, and lightweight containerized deployment.

# Vector-First vs. Graph Database Decision
During technical research, At The Helm evaluated a standalone graph database against a vector-first architecture with structured metadata filtering. Because free and low-cost VPS hosting environments enforce tight RAM limits, a vector-first index backed by SQLite metadata filtering was selected over a separate graph database cluster. This keeps memory usage minimal while still supporting scoped filtering across source types, license scopes, and project tags.

# Permitted Knowledge Base Scope
At The Helm restricts its corpus strictly to open-license and user-supplied materials:
1. arXiv and open-access scholarly papers
2. YouTube transcripts retrieved via official caption APIs
3. Public technical documentation and architecture specs
4. User-uploaded personal notes, markdown files, and PDFs

# Recursive Chunking & Guardian RBAC
Documents are segmented with a recursive chunking pipeline targeting 500 to 800 tokens per stored piece with 80-token overlap along paragraph and sentence boundaries. In the full multi-service repository, a TypeScript server handles RBAC middleware and a Rust guardian service manages database lifecycle checks, paired with Playwright end-to-end authentication tests (15/15 passing checks across ViTest, Cargo, and Playwright).

# Evaluation Queries & Out-of-Scope Refusal
The RAG evaluation harness verifies three core criteria: accurate passage retrieval, inline chunk citation grounding, and explicit refusal when a user asks about facts absent from the imported sources (such as private third-party financials or unimported proprietary code).""",
    },
    {
        "import_id": "imp-career-mkt-002",
        "title": "AI Jobs Growing Fastest & Role Fit Research (2025-2026)",
        "source_type": "career-research",
        "license_scope": "public-docs",
        "source_url": "https://github.com/tairij/portfolio#readme",
        "content": """# AI Labor Market Signals (2025-2026)
There is no single universal ranking of fastest-growing AI jobs because reports use different regions, periods, and definitions, but four independent signals stand out:
1. LinkedIn AI Labor Market Update (Sept 2025): AI engineering hiring grew more than 25% year-over-year in 2025, while AI engineering postings rose 63%. Demand is spreading beyond pure tech into education, professional services, finance, and utilities.
2. Autodesk 2025 AI Jobs Trends Report: Across Design and Make industries, AI engineer, AI solutions architect, AI product manager, and prompt engineer ranked among the fastest-growing titles.
3. Stanford AI Index 2026: Using LinkedIn occupation data, Stanford identifies AI product manager among the fastest-growing occupations in the U.S. AI engineering segment and notes that software engineers and data scientists are common pathways into AI engineer roles.
4. Active Forward Deployed Engineer (FDE) Hiring: OpenAI careers listings feature FDE roles across healthcare (NYC), financial services, legal, Seoul, and AI infrastructure; Databricks hires AI Engineers in Forward Deployed Engineering; and Deployment.io emphasizes production software, AI coding agents, Git, Docker, cloud familiarity, and customer ownership.

# Target Roles Compared
- Forward Deployed Engineer (FDE): Works directly with customers to understand messy real-world problems, build an AI solution around their systems and data, ship it to production, and feed deployment lessons back to product engineering. Key skills: strong coding, system integration, practical AI fluency, communication, and ambiguity tolerance.
- Applied AI Engineer: Builds AI-powered product features and workflows, connects models to data and tools, designs evaluations, and ensures production reliability. Key skills: APIs, databases, LLM integration, testing/evals, and deployment.
- AI Solutions Architect: Designs how AI fits into an organization's cloud, data, security, and integration architecture.
- AI Product Manager: Defines which AI problems are worth solving, success metrics, latency/cost tradeoffs, and fallback behavior.

# Employer Postings Shaping the Portfolio
Three target postings shaped Tairi Johnson's portfolio architecture:
1. C3 AI Forward Deployed Engineer (Federal): Emphasizes customer-facing engineering proof, enterprise system transformation, and measurable delivery.
2. NYU IT AI Platform Engineer: Emphasizes academic enterprise tooling, RBAC, automated data ingestion, and platform reliability (mapped directly to Knowledge Proctor).
3. Norstella Senior Forge AI Engineer: Emphasizes structured RAG pipelines, evaluation discipline, and scalable model orchestration.""",
    },
    {
        "import_id": "imp-portfolio-int-003",
        "title": "Knowledge Proctor & OmniFit Integration Briefs",
        "source_type": "project-brief",
        "license_scope": "user-supplied",
        "source_url": "https://tairij.github.io/portfolio/",
        "content": """# Knowledge Proctor (Enterprise Pivot of At The Helm)
Knowledge Proctor is the second-generation enterprise evolution of At The Helm, built for academic help centers and staff operations. It focuses on automated task-queueing, structured document ingestion, role-based access control (RBAC), AI governance guardrails, and database stability. Its case study and quantitative latency benchmarks remain marked In Progress while enterprise hardening continues.

# OmniFit Ecosystem (Applied AI Wellbeing)
OmniFit is a full-stack fitness and wellness ecosystem powered by LLMs adapted to structured exercise and training datasets. Built as a production-oriented personal full-stack system with high-availability UX, it demonstrates end-to-end API integration, user-centered interaction design, and practical model deployment.""",
    },
    {
        "import_id": "imp-digital-egos-004",
        "title": "Digital Egos — Inverse Competency Contextual Inquiry",
        "source_type": "digital-egos-report",
        "license_scope": "user-supplied",
        "source_url": "https://github.com/TairiJ",
        "content": """# Digital Egos Study Summary
Author: Tairi Johnson. This contextual inquiry investigated how four participants translated real-life (IRL) basketball skill into digital NBA 2K avatars (Overall Rating, OVR) and competed in a simulated 2v2 Make-It Take-It matchup followed by an IRL court validation game.

# Key Findings & Triangular Balance Model
The study observed an inverse correlation between IRL competency and digital self-rating caused by a systemic ego inflation loop: the Rank 4 IRL player (Participant A) created a 92 OVR avatar ("Mount Stupid"), forcing Ranks 2 and 3 (Participants C at 85 OVR and D at 86 OVR) to inflate slightly while remaining reality-constrained, whereas the Rank 1 IRL player (Participant B) refused to inflate and built a self-critical 83 OVR avatar ("Burden of Expertise"). Mechanical controller "stick skill" overrode IRL IQ in the digital 2v2 game (Team 2 won 21-18), while the IRL truth-test game confirmed Participant B's superior basketball IQ via a game-winning up-and-under play. Future competency simulations recommend Inverse Pairing, Symmetric OVR Capping (e.g., 85 max), and Role-Based Constraints.""",
    },
    {
        "import_id": "imp-myty-host-005",
        "title": "MYTY World Cloud Hosting & Traefik CI/CD Architecture",
        "source_type": "hosting-architecture",
        "license_scope": "open-license",
        "source_url": "https://github.com/TairiJ/myty-hosting",
        "content": """# MYTY World Multi-Environment Hosting
MYTY World runs on an Ubuntu 24.04 LTS DigitalOcean Droplet (142.93.54.117) using Docker Engine, Docker Compose, and Traefik v3.7 as the sole edge reverse proxy binding ports 80 and 443. All HTTP traffic redirects to HTTPS, and Let's Encrypt ACME HTTP-01 certificates renew automatically.

# Environment Isolation & CI/CD Promotion
Changes land on the qa branch first, triggering GitHub Actions (.github/workflows/deploy.yml) to run Python unittest checks, build container images, push to ghcr.io/tairij/myty-hosting, and deploy over SSH as the hardened non-root deployer user (PermitRootLogin no, PasswordAuthentication no) to qa.myty.world. After QA verification, pull requests merge into main to deploy production at myty.world and companion services such as at-the-helm.myty.world on the shared hosting-web Docker bridge network.""",
    },
]


class HelmRAGEngine:
    """SQLite-backed RAG engine with recursive chunking, retrieval, and BYOK LLM."""

    def __init__(self, db_path: str | Path = "data/helm_rag.db") -> None:
        self.db_path = Path(db_path)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._init_db()
        self.seed_defaults()

    @contextmanager
    def _connect(self):
        conn = sqlite3.connect(self.db_path)
        conn.row_factory = sqlite3.Row
        try:
            with conn:
                yield conn
        finally:
            conn.close()

    def _init_db(self) -> None:
        with self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS imports (
                    import_id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    source_type TEXT NOT NULL,
                    license_scope TEXT NOT NULL,
                    source_url TEXT NOT NULL DEFAULT '',
                    sha256_prefix TEXT NOT NULL,
                    chunk_count INTEGER NOT NULL,
                    total_tokens INTEGER NOT NULL,
                    imported_at TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS chunks (
                    chunk_id TEXT PRIMARY KEY,
                    import_id TEXT NOT NULL,
                    chunk_index INTEGER NOT NULL,
                    section_title TEXT NOT NULL,
                    content TEXT NOT NULL,
                    token_count INTEGER NOT NULL,
                    char_start INTEGER NOT NULL,
                    char_end INTEGER NOT NULL,
                    created_at TEXT NOT NULL,
                    FOREIGN KEY (import_id) REFERENCES imports(import_id) ON DELETE CASCADE
                );
                CREATE TABLE IF NOT EXISTS query_logs (
                    query_id INTEGER PRIMARY KEY AUTOINCREMENT,
                    question TEXT NOT NULL,
                    top_chunk_id TEXT,
                    top_score REAL NOT NULL,
                    model_mode TEXT NOT NULL,
                    created_at TEXT NOT NULL
                );
                """
            )

    def seed_defaults(self) -> None:
        """Insert default permitted knowledge sources idempotently."""
        with self._connect() as conn:
            existing = {
                row["import_id"]
                for row in conn.execute("SELECT import_id FROM imports").fetchall()
            }
        for doc in SEED_DOCUMENTS:
            if doc["import_id"] not in existing:
                self.import_document(
                    title=doc["title"],
                    content=doc["content"],
                    source_type=doc["source_type"],
                    license_scope=doc["license_scope"],
                    source_url=doc["source_url"],
                    import_id=doc["import_id"],
                )

    def import_document(
        self,
        title: str,
        content: str,
        source_type: str = "user-upload",
        license_scope: str = "user-supplied",
        source_url: str = "",
        import_id: str | None = None,
    ) -> dict[str, Any]:
        """Validate scope, chunk content recursively, and persist import record."""
        clean_title = title.strip()
        clean_content = content.strip()
        scope = license_scope.strip().lower()
        if not clean_title:
            raise ValueError("Source title is required.")
        if len(clean_content) < 20:
            raise ValueError("Source content must be at least 20 characters.")
        if scope not in PERMITTED_SCOPES:
            raise ValueError(
                f"Unsupported license_scope '{scope}'. Allowed: {sorted(PERMITTED_SCOPES)}"
            )

        digest = hashlib.sha256(clean_content.encode("utf-8")).hexdigest()[:12]
        resolved_id = import_id or f"imp-{digest}-{int(time.time())}"
        chunks = recursive_chunk_text(clean_content)
        total_tokens = sum(c["token_count"] for c in chunks)
        now = utc_now_iso()

        with self._connect() as conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO imports (
                    import_id, title, source_type, license_scope,
                    source_url, sha256_prefix, chunk_count, total_tokens, imported_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    resolved_id,
                    clean_title,
                    source_type.strip() or "user-upload",
                    scope,
                    source_url.strip(),
                    digest,
                    len(chunks),
                    total_tokens,
                    now,
                ),
            )
            conn.execute("DELETE FROM chunks WHERE import_id = ?", (resolved_id,))
            for c in chunks:
                chunk_id = f"{resolved_id}-c{c['chunk_index']:02d}"
                conn.execute(
                    """
                    INSERT INTO chunks (
                        chunk_id, import_id, chunk_index, section_title,
                        content, token_count, char_start, char_end, created_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        chunk_id,
                        resolved_id,
                        c["chunk_index"],
                        c["section_title"],
                        c["content"],
                        c["token_count"],
                        c["char_start"],
                        c["char_end"],
                        now,
                    ),
                )

        return self.get_import(resolved_id)  # type: ignore[return-value]

    def get_import(self, import_id: str) -> dict[str, Any] | None:
        """Fetch a single import record by ID."""
        with self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM imports WHERE import_id = ?", (import_id,)
            ).fetchone()
        return dict(row) if row else None

    def list_imports(self) -> list[dict[str, Any]]:
        """List all persisted import records, newest first."""
        with self._connect() as conn:
            rows = conn.execute(
                "SELECT * FROM imports ORDER BY imported_at DESC, import_id ASC"
            ).fetchall()
        return [dict(r) for r in rows]

    def list_chunks(
        self, import_id: str | None = None, scope: str | None = None
    ) -> list[dict[str, Any]]:
        """Return stored chunks with source metadata, optionally filtered."""
        sql = """
            SELECT c.*, i.title AS source_title, i.source_type, i.license_scope, i.source_url
            FROM chunks c
            JOIN imports i ON i.import_id = c.import_id
        """
        clauses: list[str] = []
        params: list[Any] = []
        if import_id:
            clauses.append("c.import_id = ?")
            params.append(import_id)
        if scope and scope != "all":
            clauses.append("i.license_scope = ?")
            params.append(scope)
        if clauses:
            sql += " WHERE " + " AND ".join(clauses)
        sql += " ORDER BY i.imported_at DESC, c.import_id ASC, c.chunk_index ASC"
        with self._connect() as conn:
            rows = conn.execute(sql, params).fetchall()
        return [dict(r) for r in rows]

    def get_stats(self) -> dict[str, Any]:
        """Return corpus totals and recent query count."""
        with self._connect() as conn:
            imp_count = conn.execute("SELECT COUNT(*) FROM imports").fetchone()[0]
            chk_count = conn.execute("SELECT COUNT(*) FROM chunks").fetchone()[0]
            tok_total = conn.execute(
                "SELECT COALESCE(SUM(token_count), 0) FROM chunks"
            ).fetchone()[0]
            q_count = conn.execute("SELECT COUNT(*) FROM query_logs").fetchone()[0]
        return {
            "imports": imp_count,
            "chunks": chk_count,
            "total_tokens": tok_total,
            "queries_logged": q_count,
        }

    def retrieve(
        self,
        question: str,
        top_k: int = 3,
        scope: str | None = None,
        import_id: str | None = None,
    ) -> list[RetrievedPassage]:
        """Rank stored chunks with metadata filtering + TF-IDF cosine + phrase boost."""
        q_terms = tokenize_terms(question)
        if not q_terms:
            return []

        chunks = self.list_chunks(import_id=import_id, scope=scope)
        if not chunks:
            return []

        doc_tokens: list[list[str]] = [
            tokenize_terms(f"{c['source_title']} {c['section_title']} {c['content']}")
            for c in chunks
        ]
        n_docs = len(doc_tokens)
        df: dict[str, int] = {}
        for tokens in doc_tokens:
            for term in set(tokens):
                df[term] = df.get(term, 0) + 1

        def tfidf_vector(tokens: list[str]) -> dict[str, float]:
            tf: dict[str, int] = {}
            for t in tokens:
                tf[t] = tf.get(t, 0) + 1
            vec: dict[str, float] = {}
            for t, count in tf.items():
                idf = math.log((1 + n_docs) / (1 + df.get(t, 0))) + 1.0
                vec[t] = (1.0 + math.log(count)) * idf
            norm = math.sqrt(sum(v * v for v in vec.values())) or 1.0
            return {k: v / norm for k, v in vec.items()}

        q_vec = tfidf_vector(q_terms)
        q_lower = question.lower()
        scored: list[RetrievedPassage] = []

        for chunk, tokens in zip(chunks, doc_tokens):
            d_vec = tfidf_vector(tokens)
            cos = sum(q_vec[t] * d_vec.get(t, 0.0) for t in q_vec)
            # Subtle exact-term coverage boost for short technical queries
            overlap = len(set(q_terms) & set(tokens)) / max(1, len(set(q_terms)))
            title_bonus = 0.05 if any(t in chunk["source_title"].lower() for t in q_terms) else 0.0
            phrase_bonus = 0.08 if len(q_lower) > 5 and q_lower in chunk["content"].lower() else 0.0
            score = round(min(1.0, cos * 0.72 + overlap * 0.25 + title_bonus + phrase_bonus), 4)
            if score > 0.0:
                scored.append(
                    RetrievedPassage(
                        chunk_id=chunk["chunk_id"],
                        import_id=chunk["import_id"],
                        source_title=chunk["source_title"],
                        license_scope=chunk["license_scope"],
                        section_title=chunk["section_title"],
                        content=chunk["content"],
                        token_count=chunk["token_count"],
                        score=score,
                        retrieval_method="tfidf-cosine+metadata",
                    )
                )

        scored.sort(key=lambda p: p.score, reverse=True)
        return scored[: max(1, top_k)]

    def ask(
        self,
        question: str,
        top_k: int = 3,
        scope: str | None = None,
        import_id: str | None = None,
        api_key: str | None = None,
        provider: str | None = None,
    ) -> dict[str, Any]:
        """Execute full RAG trace: retrieve passages, synthesize answer, log query."""
        started = time.perf_counter()
        clean_q = question.strip()
        if not clean_q:
            raise ValueError("Question cannot be empty.")

        passages = self.retrieve(clean_q, top_k=top_k, scope=scope, import_id=import_id)
        min_threshold = 0.11

        if not passages or passages[0].score < min_threshold:
            latency_ms = round((time.perf_counter() - started) * 1000, 1)
            self._log_query(clean_q, None, 0.0, "out-of-scope-refusal")
            return {
                "question": clean_q,
                "refused": True,
                "model_mode": "citation-guard-refusal",
                "is_mocked": False,
                "provider_used": "guardrail",
                "latency_ms": latency_ms,
                "import_record": None,
                "stored_chunk_sample": None,
                "retrieved_passages": [asdict(p) for p in passages],
                "answer": (
                    "Out-of-scope refusal: I could not find grounded evidence in the imported "
                    "At The Helm sources to answer that question reliably. Import a permitted "
                    "source document covering this topic or rephrase your question."
                ),
            }

        top = passages[0]
        import_record = self.get_import(top.import_id)
        resolved_key = (api_key or "").strip() or None
        resolved_provider = detect_provider(resolved_key, provider)
        if not resolved_key:
            env_gemini = os.environ.get("GEMINI_API_KEY", "").strip()
            env_openai = os.environ.get("OPENAI_API_KEY", "").strip()
            if (provider or "").lower() == "openai" and env_openai:
                resolved_key, resolved_provider = env_openai, "openai"
            elif (provider or "").lower() == "gemini" and env_gemini:
                resolved_key, resolved_provider = env_gemini, "gemini"
            elif env_gemini:
                resolved_key, resolved_provider = env_gemini, "gemini"
            elif env_openai:
                resolved_key, resolved_provider = env_openai, "openai"

        answer_text: str
        model_mode: str
        is_mocked: bool
        provider_used: str
        llm_error: str | None = None

        if resolved_key and resolved_provider:
            try:
                answer_text, model_name = _call_llm(
                    provider=resolved_provider,
                    api_key=resolved_key,
                    question=clean_q,
                    passages=passages,
                )
                model_mode = f"live-{resolved_provider} ({model_name})"
                is_mocked = False
                provider_used = resolved_provider
            except Exception as exc:  # noqa: BLE001 - fall back transparently
                llm_error = str(exc)
                answer_text = _extractive_fallback(clean_q, passages)
                model_mode = "extractive-fallback (upstream LLM error)"
                is_mocked = True
                provider_used = f"{resolved_provider}-fallback"
        else:
            answer_text = _extractive_fallback(clean_q, passages)
            model_mode = "extractive-fallback (no API key supplied)"
            is_mocked = True
            provider_used = "local-extractive"

        latency_ms = round((time.perf_counter() - started) * 1000, 1)
        self._log_query(clean_q, top.chunk_id, top.score, model_mode)

        stored_chunks = self.list_chunks(import_id=top.import_id)
        sample_chunk = next(
            (c for c in stored_chunks if c["chunk_id"] == top.chunk_id),
            stored_chunks[0] if stored_chunks else None,
        )

        return {
            "question": clean_q,
            "refused": False,
            "model_mode": model_mode,
            "is_mocked": is_mocked,
            "provider_used": provider_used,
            "llm_error": llm_error,
            "latency_ms": latency_ms,
            "import_record": import_record,
            "stored_chunk_sample": sample_chunk,
            "retrieved_passages": [asdict(p) for p in passages],
            "answer": answer_text,
        }

    def _log_query(
        self, question: str, top_chunk_id: str | None, top_score: float, model_mode: str
    ) -> None:
        with self._connect() as conn:
            conn.execute(
                """
                INSERT INTO query_logs (question, top_chunk_id, top_score, model_mode, created_at)
                VALUES (?, ?, ?, ?, ?)
                """,
                (question, top_chunk_id, top_score, model_mode, utc_now_iso()),
            )


def _build_grounded_prompt(question: str, passages: list[RetrievedPassage]) -> tuple[str, str]:
    """Construct strict citation-grounded system & user prompts."""
    system_prompt = (
        "You are At The Helm, a citation-grounded RAG assistant. Answer ONLY using the "
        "provided retrieved passages. Cite supporting chunks inline using [chunk_id]. "
        "If the passages do not contain the answer, state clearly that the imported "
        "knowledge base does not cover it."
    )
    context_blocks = [
        f"[{p.chunk_id}] Source: {p.source_title} ({p.section_title}, score={p.score})\n{p.content}"
        for p in passages
    ]
    user_prompt = f"Question: {question}\n\nRetrieved Passages:\n\n" + "\n\n---\n\n".join(context_blocks)
    return system_prompt, user_prompt


def _call_llm(
    provider: str,
    api_key: str,
    question: str,
    passages: list[RetrievedPassage],
) -> tuple[str, str]:
    """Call Gemini or OpenAI REST API directly via stdlib urllib (never logs keys)."""
    system_prompt, user_prompt = _build_grounded_prompt(question, passages)

    if provider == "openai":
        model_name = os.environ.get("OPENAI_MODEL", "gpt-4o-mini")
        url = "https://api.openai.com/v1/chat/completions"
        payload = {
            "model": model_name,
            "temperature": 0.2,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        req = urllib.request.Request(
            url,
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Content-Type": "application/json",
                "Authorization": f"Bearer {api_key}",
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=25) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        text = data["choices"][0]["message"]["content"].strip()
        return text, model_name

    # Default: Gemini REST API
    model_name = os.environ.get("GEMINI_MODEL", "gemini-2.5-flash")
    url = (
        f"https://generativelanguage.googleapis.com/v1beta/models/"
        f"{model_name}:generateContent?key={api_key}"
    )
    payload = {
        "systemInstruction": {"parts": [{"text": system_prompt}]},
        "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
        "generationConfig": {"temperature": 0.2},
    }
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=25) as resp:
            data = json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as err:
        raise RuntimeError(f"Gemini HTTP {err.code}") from err

    candidates = data.get("candidates", [])
    parts = candidates[0].get("content", {}).get("parts", []) if candidates else []
    text = "".join(part.get("text", "") for part in parts).strip()
    if not text:
        raise RuntimeError("Empty response from Gemini API")
    return text, model_name


def _extractive_fallback(question: str, passages: list[RetrievedPassage]) -> str:
    """Produce a transparent, citation-grounded extractive summary when no LLM key is set."""
    q_terms = set(tokenize_terms(question))
    selected_sentences: list[str] = []

    for passage in passages[:2]:
        clean_body = re.sub(r"^#+\s+.*$", "", passage.content, flags=re.MULTILINE).strip()
        sentences = [s.strip() for s in re.split(r"(?<=[.!?])\s+|\n+", clean_body) if len(s.strip()) > 20]
        ranked = sorted(
            sentences,
            key=lambda s: len(q_terms & set(tokenize_terms(s))),
            reverse=True,
        )
        for sent in ranked[:2]:
            citation = f"{sent} [{passage.chunk_id}]"
            if citation not in selected_sentences:
                selected_sentences.append(citation)

    if not selected_sentences:
        top = passages[0]
        selected_sentences.append(f"{top.content[:320].strip()}... [{top.chunk_id}]")

    return (
        "[Extractive Grounded Synthesis — Paste a Gemini or OpenAI key in Model Engine for live generative phrasing]\n\n"
        + " ".join(selected_sentences[:3])
    )
