# IS-373-Group-Project
# IS-373 Group Content System — Shared Project Record

## 1. Research-Review Index
- **Problem, Reader & Research Question:** [Section 2](#2-problem-reader--research-question)
- **Permitted Original Sources (with Dates Checked):** [Section 3](#3-permitted-original-sources)
- **Architecture Comparison & Decision (Vector vs. Graph):** [Section 4](#4-architecture-comparison--decision)
- **End-to-End Source-to-Output Trace:** [Section 5](#5-end-to-end-source-to-output-trace)
- **Success Criteria, Checks, Accessibility, Privacy & Measure:** [Section 6](#6-success-criteria--checkable-user-stories)
- **US-2 Storage & Provenance Schema Sketch (Lukas Presti):** [`docs/schema-sketch.md`](docs/schema-sketch.md) *(Plan Sketch — Not Yet Executed)*
- **Peer Trace Review & Decisions Log:** [Section 7](#7-peer-trace-review--decisions-log)
- **Team Contributions, URLs & Status (Plan Stage):** [Section 8](#8-team-contributions--status)
- **Build Checkpoint — Working System, Alternative Experiment & Executed Checks (Review 2):** [Section 9](#9-build-checkpoint--working-system-alternative-experiment--executed-checks)
- **Checked Release (`v0.3.0`) — Repeatable Setup, Permissions, Repeat-Import & Invalid-Input Results:** [Section 10](#10-checked-release-v030--repeatable-setup-permissions-repeat-import--invalid-input-results)
- **Improve Checkpoint — Classmate Walkthrough, Fix & Retest:** [Section 11](#11-improve-checkpoint--classmate-walkthrough-fix--retest)

---

## 2. Problem, Reader & Research Question
- **Content ETL & Information Isolation Problem:** Educational, technical, and community knowledge is scattered across fragmented formats (long-form documentation, open-access papers, video transcripts, and isolated chat threads). Copying raw text into single-user AI chats produces unverified summaries without shared provenance, access control, or human review before publishing.
- **Intended Reader / Human Reviewer:** An educator, curriculum lead, or editorial reviewer who needs to synthesize multi-source materials into publishable briefs while verifying every claim against its original source passage.
- **Research Question:** How can a shared retrieval and editorial review pipeline ingest permitted multi-source materials, link generated statements directly to verifiable source chunks, and enable collaborative human approval before publication?

---

## 3. Permitted Original Sources
All ingested content is strictly limited to open-license, public-domain, or team-authored materials to respect copyright and API terms of service. Initial verified source targets include:
1. **Open-Access Technical Documentation (PostgreSQL / PSF Licenses — Verified `2026-12-07`):**
   - `pgvector` Open-Source Documentation (`SRC-01`, PostgreSQL License verified via repository `LICENSE` on `2026-12-07`): `https://github.com/pgvector/pgvector#readme`
   - PostgreSQL Official Documentation (`SRC-02`, PostgreSQL License, checked `2026-12-07`): `https://www.postgresql.org/docs/current/`
   - Python Official Documentation (`SRC-03`, PSF License, checked `2026-12-07`): `https://docs.python.org/3/`
2. **Open-Access Scholarly & Educational Papers (CC-BY / Public Preprints — Checked `2026-12-07`):**
   - Lewis et al., *Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks* (`SRC-04`, arXiv CC-BY): `https://arxiv.org/abs/2005.11401`
3. **Permitted Media Transcripts & Team-Authored Notes:**
   - Official closed-caption transcripts from open educational lectures and original Markdown notes authored by team members. *(Audio policy: No raw audio is used without a full written transcript stored and linked in the record.)*

---

## 4. Architecture Comparison & Decision

| Evaluation Criterion | Approach A: PostgreSQL + `pgvector` Hybrid & Background ETL Worker *(Chosen)* | Approach B: Standalone Graph Database (Neo4j) + Entity Extraction Pipeline |
| :--- | :--- | :--- |
| **Storage & Retrieval Model** | **Relational + Vector Hybrid:** PostgreSQL stores strict provenance metadata (`source_url`, `author`, `section`, `review_status`) alongside `pgvector` embeddings for semantic search. | **Property Graph:** Excels at multi-hop entity traversal (`Concept -> cites -> Paper`), but requires complex NLP entity-extraction pipelines. |
| **Resource & Hosting Footprint** | **Lightweight:** Runs inside a single managed PostgreSQL database (e.g., Supabase/Neon/Render) within free-tier hosting limits. | **Heavy:** Requires running a separate JVM-based Neo4j server (~1.5–2 GB idle RAM) alongside relational storage. |
| **Citation Traceability** | Direct foreign-key mapping from each vector chunk to its exact source document, section anchor, and human review state. | Requires custom graph schema enforcement to prevent orphaned nodes or unverified entity merges. |
| **Team Build Velocity** | High — leverages standard SQL, Python/TypeScript, and simple REST/background job endpoints without managing extra infrastructure. | Low — high setup overhead for entity resolution before core retrieval and review UI can be tested. |

- **Chosen Architecture & Justification:** We selected **Approach A (PostgreSQL + `pgvector` Relational-Vector Hybrid)**. Our target reader needs fast semantic retrieval paired with strict, auditable source-passage attribution and editorial review states (`pending`, `flagged`, `approved`). Running `pgvector` inside PostgreSQL fits free-tier student hosting limits while preserving strict relational provenance guarantees.

---

## 5. End-to-End Source-to-Output Trace

**Traced Permitted Source:** `pgvector` Open-Source Documentation (`https://github.com/pgvector/pgvector#readme`)

1. **Ingest:** A contributor submits the permitted URL via the web UI. The backend validates the URL against our permitted-domain allowlist, checks a SHA-256 content hash to prevent duplicate ingestion, and creates a `pending` source record in PostgreSQL.
2. **Transform & Chunk:** A Python ETL script fetches the permitted Markdown/HTML content, preserves heading hierarchy, splits text into ~600-token chunks with 100-token overlap, and attaches section anchors (`#querying`).
3. **Storage & Embedding:** Each chunk is converted into a dense embedding vector and written to PostgreSQL (`source_chunks` table with a `vector` column and a foreign key pointing to the parent `sources` row).
4. **Retrieval & Synthesis:** When the reader queries *"How do I run an approximate nearest neighbor search in pgvector?"*, the backend embeds the query, retrieves the top-$k$ approved chunks via cosine similarity, and generates a draft summary where every claim carries an inline citation ID (`[SRC-01 §Querying]`).
5. **Reviewable Output:** The draft renders in a split-pane review UI: clicking `[SRC-01 §Querying]` highlights the exact stored source passage and original URL, allowing the human reviewer to mark statements as **Verified**, **Flagged (Unsupported)**, or **Approved for Export**.

---

## 6. Success Criteria & Checkable User Stories

### Success Criteria
- **Traceability:** 100% of generated claims in a reviewable draft map to a stored chunk ID and clickable source passage.
- **Hallucination / Missing-Evidence Detection:** Queries lacking supporting chunks in PostgreSQL explicitly return an *"Insufficient permitted source evidence"* flag rather than ungrounded text.
- **Data Integrity:** Duplicate URL submissions are detected before re-embedding, and every stored chunk retains non-null source provenance metadata.
- **Collaborative Workflow:** Adds multi-user source submission, verification, and editorial approval states beyond a single-user chat window.

### Checkable User Stories (Distinct Owners & Reviewers)

| ID | User Story | Acceptance Check (How it reveals failure) | Owner | Reviewer |
| :--- | :--- | :--- | :--- | :--- |
| **US-1** | *As a contributor, I want submitted URLs validated against permitted domains and deduplicated before ingestion.* | Submit 1 disallowed domain and 1 duplicate permitted URL; verify the disallowed URL is rejected and the duplicate does not create redundant chunks. | **Tairi** | **Lukas** |
| **US-2** | *As a system admin, I want documents split into section-aware chunks with source metadata stored in PostgreSQL/`pgvector`.* | Inspect `source_chunks` table after ingesting 1 sample doc; verify non-null `source_url`, `section_title`, and vector dimensions. | **Lukas** | **Megan** |
| **US-3** | *As an educator/reviewer, I want to click any citation in a generated draft and inspect the exact original source passage before publishing.* | Open a generated draft in the review UI, click 3 inline citations, and verify each opens the matching source text and URL. | **Megan** | **Alex** |
| **US-4** | *As an educator/reviewer, I want unsupported claims or out-of-scope questions visibly flagged so I do not publish hallucinated facts.* | Submit a query on a topic absent from ingested sources; verify the UI flags *"No supporting source found"* instead of fabricating an answer. | **Alex** | **Tairi** |

### Planned Accessibility, Privacy & Quality Measurement (Plan Stage — Not Yet Executed)
- **Keyboard Check (Planned):** Navigate source submission and split-pane review citations (`[SRC-01 §Querying]`) using only `Tab`, `Shift+Tab`, `Enter`, and `Esc`; verify visible focus indicators and full keyboard operability without mouse input.
- **Phone Check (Planned):** Test the review interface at `375 × 667 px` (mobile viewport and physical phone); verify stacked split-pane readability, tap targets `>= 44 px`, and zero horizontal scroll.
- **Private-Data Protection Plan:** Store only public team GitHub handles (`submitted_by`), never student emails or personal data; keep `DATABASE_URL` and API keys in git-ignored `.env` (committing only `.env.example`); restrict ingestion/approval controls so unauthenticated visitors only see `approved` items.
- **Useful Measure & Tool:** **Provenance Completeness Rate** (`% of stored chunks and draft citations resolving via foreign key to a verified source URL and section heading`; target **100%**), checked automatically via **`psql` + `pytest`** SQL assertions against a `pgvector/pgvector:pg16` test container (plus `EXPLAIN ANALYZE` for filtered query latency).

---

## 7. Peer Trace Review & Decisions Log
- **Observed vs. Planned Distinction:**
  - *Observed (Executed):* Initialized shared GitHub repository (`TairiJ/IS-373-Group-Project`) and completed comparative research on vector vs. graph storage tradeoffs for our target editorial workflow.
  - *Planned Peer Trace Walkthrough (To be completed prior to next class):* Team members (**Tairi, Lukas, Megan, Alex**) will walk through the end-to-end trace in Section 5 together prior to the next class session to challenge assumptions around chunk boundaries, duplicate URL handling, and citation UI affordances, and log the resulting design adjustments here before starting Build implementation.
- **Peer Feedback Entry (Pending — Prior to Next Class):**
  - *Reviewer:* `[Teammate / Classmate Name]`
  - *Assumption / Tradeoff Questioned:* `[To be logged after team/peer walkthrough before next class]`
  - *Decision & Documentation Change:* `[To be logged after walkthrough]`

---

## 8. Team Contributions & Status

### Individual Contributions (Plan Stage)
- **Tairi (System Architecture & Ingestion Pipeline Lead — Planned Build Owner for US-1):** Authored the vector-vs-graph architecture decision, mapped the end-to-end source-to-output trace, and owns URL allowlist validation, deduplication, and retrieval orchestration.
- **Lukas (Database Schema & Storage Lead — Planned Build Owner for US-2, Reviewer for US-1):** Designed the PostgreSQL + `pgvector` provenance schema sketch in [`docs/schema-sketch.md`](docs/schema-sketch.md) (`sources` and `source_chunks` tables, partial HNSW cosine index for approved chunks, DB-level uniqueness guards, verified `pgvector` license/2,000-dim constraints) and authored US-2 checks plus the US-1 ingestion review checklist.
- **Megan (Editorial Review UI & Citation Traceability Lead — Planned Build Owner for US-3, Reviewer for US-2):** Owns the split-pane source-citation review interface and reviews chunked metadata storage (US-2).
- **Alex (ETL Parser & Grounding Validation Lead — Planned Build Owner for US-4, Reviewer for US-3):** Owns the section-aware chunking parser and out-of-scope claim flagging logic, and reviews citation UI traceability (US-3).

### Environment & Deployment URLs (Labeled Honestly for Plan Stage)
- **Shared Repository (Live):** `https://github.com/TairiJ/IS-373-Group-Project`
- **Local PostgreSQL + `pgvector` URL (Planned for Build — Not Live):** `postgresql://localhost:5432/is373_content`
- **Local App Dev Server (Planned for Build — Not Live):** `http://localhost:8000`
- **Hosted Demo URL (Optional at Plan / Required at Build — Planned, Not Yet Deployed):** `[Planned managed host + Supabase/Neon pgvector DB at Build]`

### Status Summary (Plan Milestone)
- **Changed:** Created shared team repository (`TairiJ/IS-373-Group-Project`), defined the content ETL problem and target editorial reader, verified permitted open-license sources, documented the PostgreSQL/`pgvector` architecture decision, mapped the end-to-end citation trace, and assigned separated owners and reviewers across 4 checkable user stories.
- **Checked:**
  - *Observed (Executed):* Verified repository setup (`TairiJ/IS-373-Group-Project`) and validated open-license source accessibility.
  - *Planned (Not Yet Executed):* Pre-class peer trace walkthrough (Section 7), ETL chunking test, `pgvector` similarity + citation accuracy test, and end-to-end UI acceptance checks (US-1 through US-4).
- **Next (Prior to Next Class & Build Stage):** Complete the team peer trace walkthrough in Section 7, initialize the PostgreSQL/`pgvector` schema and Python ETL pipeline in the shared repository, and deploy the hosted Build milestone.

---

## 9. Build Checkpoint — Working System, Alternative Experiment & Executed Checks

### A. Repository, Reproducible Setup & Hosted Environment
- **Repository:** `https://github.com/TairiJ/IS-373-Group-Project`
- **Hosted Demo URL (Required for Dec 8/10 Demo):** `[ACTION: Deploy via render.yaml / Dockerfile to Render or Railway and paste live https://... URL here before class demo]` *(Currently verified locally at `http://localhost:8000` via `npm start`)*
- **Database Runtime:** Runs identically against external `pgvector/pgvector:pg16` (`docker-compose.yml` or managed Supabase/Neon via `DATABASE_URL`) and embedded PostgreSQL 16 + compiled C `pgvector` (`@electric-sql/pglite`) for zero-daemon CI and reproducible grading:
  ```bash
  npm install
  npm test          # Runs 8 real PostgreSQL + pgvector checks (US-2 + US-1 review + US-4 guard)
  npm run compare   # Runs side-by-side alternative experiments on SRC-01 (pgvector README)
  npm start         # Starts split-pane editorial workbench at http://localhost:8000
  ```

### B. Executed End-to-End Working Path (`SRC-01` -> Storage -> Retrieval -> Reviewable Output)
1. **Permitted Original Source Ingested (`data/sources/pgvector-readme.md`):**
   - **Origin:** `https://github.com/pgvector/pgvector#readme` (`42,228` bytes, verified **PostgreSQL License** in `data/sources/pgvector-LICENSE.txt` on `2026-12-08`, SHA-256 `74d5893bdaab2cd4e686aaea792a987b7a29998b70a8158c53cb1334c507c852`).
   - **US-1 Guard (`src/db/storage.js`):** Validates `github.com` against `PERMITTED_DOMAINS`, enforces public handle-only `submitted_by` (`lukaspresti`, rejecting email addresses), and blocks duplicate URLs or mirror SHA-256 hashes at both application and PostgreSQL `UNIQUE` constraint layers.
2. **Section-Aware Transformation & `pgvector` Storage (`sql/schema.sql`, `src/db/chunker.js`):**
   - Splits `SRC-01` along Markdown headings while merging empty umbrella headings and keeping fenced SQL blocks intact, producing **`76` section-aware chunks** with `384`-dimension neural embeddings (`Xenova/all-MiniLM-L6-v2`, chosen for Build so every teammate and CI runner executes real semantic vectors within `pgvector`'s 2,000-dim HNSW ceiling with `$0` API keys).
   - Stores 1 parent row in `sources` (`id = 1`, `source_code = 'SRC-01'`) and `76` child rows in `source_chunks` via `NOT NULL` foreign key, indexed by an approved-only partial HNSW cosine index (`WHERE (review_status = 'approved')`).
3. **Retrieval & Human Reviewable Output (`src/server.js`, `scripts/seed_and_trace.js`):**
   - Chunks enter as `pending` (invisible to reader queries until approved). Once approved, querying *"Why does adding a WHERE filter return too few results from an approximate index?"* retrieves `[SRC-01 §Filtering]` (`cosine_similarity = 0.535`).
   - In the split-pane web workbench (`src/server.js`), clicking or pressing `Enter` on `[SRC-01 §Filtering]` opens the exact stored chunk text, license, DB provenance chain (`sources.id=1 -> source_chunks.id`), `Approve`/`Flag` editorial controls, and deep link `https://github.com/pgvector/pgvector#filtering` (`Esc` closes and restores keyboard focus).

### C. Meaningful Alternatives Tried & Why Our Choice Won
Full reproducible script: [`scripts/compare_alternatives.js`](scripts/compare_alternatives.js) · Full executed report: [`docs/alternative-experiment-results.md`](docs/alternative-experiment-results.md)

1. **Storage/Chunking Alternative — Heading-Aware Section Chunks *(Chosen)* vs. Fixed-Character Window (`1,100` chars / `150` overlap):**
   - *Observed Result (`2026-12-08`):* Heading-aware storage produced **`76 / 76` (`100.0%`)** chunks with resolvable `#section` deep-link anchors and **`0` (`0.0%`)** broken SQL code fences. Fixed-character chunking produced **`0%`** section anchors and severed **`17 / 45` (`37.8%`)** chunks mid-SQL code block.
   - *Bug Caught & Improved During Build:* Initial section splitting left 2-word umbrella headings (e.g., `## Performance` before `### Tuning`) as standalone stub chunks (`81` chunks), adding retrieval noise. Merging heading-only stubs forward into their child section reduced count to `76` clean chunks and sharpened top-3 retrieval precision.
2. **Retrieval Alternative — `pgvector` Cosine Similarity (`<=>`) *(Chosen)* vs. PostgreSQL Full-Text Keyword Search (`tsvector` / `websearch_to_tsquery`):**
   - *Observed Result (`2026-12-08` on all `76` approved chunks):*
     - Exact SQL identifier query (*"CREATE INDEX USING hnsw vector_cosine_ops"*): Both succeeded (`pgvector`: `[SRC-01 §Index Options] sim=0.592`; Keyword FTS: `[SRC-01 §HNSW] rank=0.0902`).
     - Paraphrased educator questions (*"How do I find semantically similar rows using angle-based vector comparison?"* and *"Why does adding a WHERE filter return too few results from an approximate index?"*): **Keyword FTS returned `0 hits`** on both because paraphrased words did not literally match all stemmed tokens, whereas **`pgvector` retrieved `[SRC-01 §Indexing Subvectors]` (`sim=0.5206`) and `[SRC-01 §Filtering]` (`sim=0.535`)**.
     - Out-of-scope query (*"What time does the NJIT campus shuttle bus leave Newark Penn Station?"*): `pgvector` scored `max sim = 0.0804 < 0.30` threshold and honestly returned **`Insufficient permitted source evidence` (`0` hits)**.

### D. Executed Checks & How Teammate Pieces Connect
Automated test suite: [`tests/us2_storage_and_us1_review.test.js`](tests/us2_storage_and_us1_review.test.js) · SQL audit queries: [`sql/checks.sql`](sql/checks.sql) · CI workflow: [`.github/workflows/ci.yml`](.github/workflows/ci.yml)

- **Observed Local Execution (`2026-12-08`, `npm test` — `8 / 8` passing in `2.86s`):**
  1. `US-1 Review Check 1`: Disallowed domain (`medium.com`) rejected with `0` rows in `sources`. (**PASS**)
  2. `Private-Data Check 2`: Email in `submitted_by` (`lap5@njit.edu`) rejected by handle-only guard. (**PASS**)
  3. `US-2 Check 3`: `SRC-01` ingested (`76` chunks) with **`100%` provenance completeness (`missing_provenance = 0`)** and verified `vector(384)` dimensions. (**PASS**)
  4. `US-1 Review Check 4`: Duplicate URL and duplicate SHA-256 mirror URL both rejected with `0` redundant chunks created. (**PASS**)
  5. `US-2 Check 5`: Orphan `source_chunks` insert (`source_id = 999999`) rejected by PostgreSQL `FOREIGN KEY` constraint. (**PASS**)
  6. `US-2 Check 6`: `pending` and `flagged` chunks excluded from reader retrieval; approved queries return valid `[SRC-01 §...]` citations. (**PASS**)
  7. `US-4 Integration Check 7`: Out-of-scope NJIT shuttle query triggers `insufficientEvidence = true` (`0` hits). (**PASS**)
- **How Team Pieces Integrate:**
  - **Tairi (`US-1` Owner / `US-4` Reviewer):** Architecture & URL allowlist / SHA-256 deduplication contract feeding `sources`.
  - **Lukas Presti (`US-2` Owner / `US-1` Reviewer):** Built `sql/schema.sql`, `docker-compose.yml`, `src/db/storage.js`, `src/db/embedder.js`, `scripts/compare_alternatives.js` (Vector vs. Keyword FTS + Section vs. Fixed chunking), and `tests/us2_storage_and_us1_review.test.js` verifying `US-2` provenance and reviewing `US-1` deduplication.
  - **Alex (`US-4` Owner / `US-3` Reviewer):** Heading-aware chunking boundaries (`src/db/chunker.js` integration) and `minSimilarity` missing-evidence flagging (`insufficientEvidence` threshold).
  - **Megan (`US-3` Owner / `US-2` Reviewer):** Split-pane citation review interface (`src/server.js` workbench / hosted UI integration) resolving `[SRC-01 §Section]` buttons to stored `source_chunks` passages and `Approve`/`Flag` states.

---

## 10. Checked Release (`v0.3.0`) — Repeatable Setup, Permissions, Repeat-Import & Invalid-Input Results

### A. Version, Hosted Link, Repeatable Setup & Recovery Instructions
- **Checked Release Version:** **`v0.3.0`** (declared in [`package.json`](package.json) and served live at `GET /api/version`).
- **Hosted Release URL:** `[ACTION: Paste Tairi's live Render/Railway https://... URL here once deployed]` *(Verified locally on `http://localhost:8000` and in end-to-end HTTP integration tests)*
- **Repeatable Clean-Clone Setup (Anyone Can Run & Check `v0.3.0`):**
  ```bash
  git clone https://github.com/TairiJ/IS-373-Group-Project.git
  cd IS-373-Group-Project
  cp .env.example .env      # Set EDITORIAL_API_KEY (and optional DATABASE_URL for Docker/Supabase/Neon)
  npm ci
  npm test                  # Runs 15 automated PostgreSQL + pgvector + HTTP integration tests
  npm run check:release     # Runs repeat-import, invalid-input, permission & output-to-source trace report
  npm start                 # Serves Checked Release v0.3.0 at http://localhost:8000
  ```
- **Database Recovery & Reset Instructions:**
  - *Embedded PostgreSQL + `pgvector` (`PGlite`):* Run `npm run db:reset && npm run seed` to wipe `./.pglite-data` and deterministically rebuild `sql/schema.sql` + `SRC-01` from `data/sources/pgvector-readme.md`.
  - *Docker / Managed `pgvector:pg16`:* Run `docker compose down -v && docker compose up -d && npm run seed` (credentials live strictly in git-ignored `.env`, never in git).

### B. Reverse Output-to-Source Trace (`v0.3.0`)
Full auto-generated verification log: [`docs/checked-release-verification.md`](docs/checked-release-verification.md)

1. **Reader Output Seen in UI / `POST /api/search`:** Querying *"Why does adding a WHERE filter return too few results from an approximate index?"* renders claim snippet with clickable inline citation **`[SRC-01 §Filtering]`** (`cosine_similarity = 0.535`).
2. **Stored Child Row (`source_chunks`):** Resolves to `source_chunks.id = 17` (`chunk_index = 16`, `section_title = 'Filtering'`, `section_anchor = '#filtering'`, `embedding = vector(384)`, `review_status = 'approved'`, `reviewed_by = 'megan'`).
3. **Stored Parent Row (`sources` via `NOT NULL` Foreign Key):** Resolves to `sources.id = 1` (`source_code = 'SRC-01'`, `license = 'PostgreSQL License'`, `submitted_by = 'tairij'`, `content_sha256 = '32005f0f6ffb21305142e6ff008b5af7f055bcc6a702c5afef9c2d95e47622ef'`).
4. **Original Permitted Source Deep Link:** `https://github.com/pgvector/pgvector#filtering` (verified `2026-12-08`).

### C. What the System Stores, Which Actions Need Permission & Who Reviews Output

| Role | Permitted Actions | Server & Database Enforcement (`src/server.js` + `sql/schema.sql`) |
| :--- | :--- | :--- |
| **Public Visitor** *(no `X-Editorial-Key`)* | Query `POST /api/search`, inspect `GET /api/version` & `GET /api/audit`, read **only `approved` chunks** via `GET /api/chunks`. | `pending` and `flagged` drafts are filtered out (`0` unapproved rows visible to visitors). Calling `POST /api/ingest` or `POST /api/review` returns **`HTTP 403 Forbidden`**. |
| **Authorized Contributor** *(valid `X-Editorial-Key`, e.g., `tairij` / `lukaspresti`)* | Submit open-license URLs via `POST /api/ingest`; inspect full pending queue. | Domain allowlist + handle-only rule (rejects `@` emails) + `UNIQUE(source_url)` + `UNIQUE(content_sha256)`. New rows enter as `review_status = 'pending'`. |
| **Distinct Teammate Reviewer** *(valid `X-Editorial-Key` + `reviewerHandle != submitted_by`, e.g., `megan` / `lukaspresti`)* | Approve or flag chunks via `POST /api/review`, publishing approved chunks into the partial HNSW search index. | **Separation-of-duty enforced in both Node and PostgreSQL (`CHECK (reviewed_by <> submitted_by)`):** self-approval returns **`HTTP 403` (`SELF_REVIEW_FORBIDDEN`)**; valid reviews stamp `reviewed_by` and `reviewed_at`. |

### D. Observed Results: Repeat Imports, Invalid Inputs & End-to-End Integration (`15 / 15` Tests Passing)
Executed via [`tests/checked_release_integration.test.js`](tests/checked_release_integration.test.js) and [`scripts/run_release_checks.js`](scripts/run_release_checks.js) on `2026-12-08`:

| Test Scenario | Input / Action Tried | Observed HTTP & PostgreSQL Result |
| :--- | :--- | :--- |
| **Unauthorized Visitor Import / Review** | `POST /api/ingest` & `POST /api/review` without `X-Editorial-Key` | **`HTTP 403 Forbidden`** — `0` rows inserted or modified. |
| **Draft Privacy Check** | Visitor calls `GET /api/chunks` while `76` chunks are `pending` | **`HTTP 200`** — Visitor receives **`0` chunks** (`76` pending drafts stay private). |
| **Repeat Import (Same URL)** | Re-submit `https://github.com/pgvector/pgvector#readme` | **`HTTP 409 Conflict`** (`duplicate source_url`) — `source_chunks` count unchanged at **`76`**. |
| **Repeat Import (Mirror URL, Same Text)** | Submit identical Markdown under `postgresql.org/.../pgvector-mirror` | **`HTTP 409 Conflict`** (`duplicate content_sha256`) — `source_chunks` count unchanged at **`76`**. |
| **Invalid Input: Disallowed Domain** | `https://reddit.com/r/postgres` | **`HTTP 400 Bad Request`** (`Disallowed domain 'reddit.com'`) — `0` rows added. |
| **Invalid Input: Email PII in Handle** | `submittedBy: "lap5@njit.edu"` | **`HTTP 400 Bad Request`** (`Private-data protection: handle only`) — `0` rows added. |
| **Invalid Input: Malformed URL / JSON / Short Body** | `"ht!tp://bad_url"`, `"{malformed_json"`, `"tiny"` | **`HTTP 400 Bad Request`** on all three — PostgreSQL transaction clean (`0` partial rows). |
| **Separation-of-Duty Self-Review** | Contributor `tairij` attempts to approve their own `SRC-01` chunk | **`HTTP 403 Forbidden`** (`SELF_REVIEW_FORBIDDEN`); subsequent approval by `megan` / `lukaspresti` succeeds (`HTTP 200`). |

### E. Completed Work, Teammate Cross-Checks, Limits & Unfinished Work
- **What Each Member Completed & Checked for a Teammate:**
  - **Tairi (`US-1` Owner / Checked `US-4`):** Defined system architecture, allowlist domains, and missing-evidence behavior contract.
  - **Lukas Presti (`US-2` Owner / Checked `US-1`):** Completed `v0.3.0` PostgreSQL + `pgvector` storage engine (`sql/schema.sql`, `src/db/storage.js`), role permission & separation-of-duty enforcement (`reviewed_by <> submitted_by`), repeatable `db:reset` recovery, and `15/15` automated tests (`tests/checked_release_integration.test.js`); **checked Tairi's `US-1` scope** by testing repeat URL imports (`HTTP 409`), mirror SHA-256 imports (`HTTP 409`), disallowed domains (`HTTP 400`), and PII rejection (`HTTP 400`).
  - **Megan (`US-3` Owner / Checks `US-2`):** Split-pane citation trace review workflow and checks `US-2` stored chunk provenance (`100%` completeness across `76` chunks).
  - **Alex (`US-4` Owner / Checks `US-3`):** Heading-aware chunking boundaries, out-of-scope `minSimilarity = 0.30` missing-evidence guard (`sim = 0.0804` rejected), and checks `US-3` citation links.
- **Hosting / Resource / Cost Limits & Unfinished Work (Honest Release Boundaries):**
  - *Resource & Cost Limits:* Free-tier Render/Railway web instances sleep after ~15 minutes of inactivity (~20–30s cold wake-up) and have `512 MB` RAM; using `384`-dim `all-MiniLM-L6-v2` + `pgvector` keeps memory and API costs at **`$0.00/month`** while staying well under `pgvector`'s `2,000`-dim HNSW limit.
  - *Unfinished / Out-of-Scope Work for `v0.3.0`:* Multi-version document diffing (`version = 2` re-ingestion when upstream docs update — currently hard-blocked by `UNIQUE(source_url)`), automated URL HTML-to-Markdown scraping cron jobs, and per-user OAuth login (currently uses shared constant-time `X-Editorial-Key` header + `submitted_by`/`reviewed_by` handle separation).

---

## 11. Improve Checkpoint — Classmate Walkthrough, Fix & Retest

### A. Single Shared Record Summary (Demo, Setup, Sources & Test Results Together)
- **Live Hosted System:** `[ACTION: Paste Tairi's live Render/Railway https://... URL here once deployed]` *(Local reproducible server: `npm ci && npm start` -> `http://localhost:8000`)*
- **Repeatable Setup & Recovery:** [Section 10A](#a-version-hosted-link-repeatable-setup--recovery-instructions) (`v0.3.0`, `npm run db:reset && npm run seed`)
- **Permitted Sources & Licenses:** [Section 3](#3-permitted-original-sources) (`pgvector` & PostgreSQL Docs under PostgreSQL License, Python Docs under PSF License, Lewis et al. `arXiv:2005.11401` CC-BY)
- **Automated Verification Suite (`18 / 18` Passing Tests):**
  - [`tests/us2_storage_and_us1_review.test.js`](tests/us2_storage_and_us1_review.test.js) (US-2 provenance, FK integrity, `vector(384)`, US-1 allowlist/duplicate guards)
  - [`tests/checked_release_integration.test.js`](tests/checked_release_integration.test.js) (HTTP permissions `403`, visitor draft privacy, repeat imports `409`, invalid inputs `400`, separation of duty `reviewed_by <> submitted_by`)
  - [`tests/improve_regression.test.js`](tests/improve_regression.test.js) (URL `#fragment`/trailing-slash canonicalization & direct `GET /api/chunks/:id` citation lookup)
  - [`docs/alternative-experiment-results.md`](docs/alternative-experiment-results.md) & [`docs/checked-release-verification.md`](docs/checked-release-verification.md)

### B. Pre-Walkthrough Rehearsal Improvements Shipped & Regression-Tested
*(Labeled honestly as **internal rehearsal fixes**, kept strictly separate from the real classmate walkthrough below; full protocol in [`docs/peer-walkthrough-protocol.md`](docs/peer-walkthrough-protocol.md).)*

1. **URL Fragment & Trailing-Slash Canonicalization (`src/db/storage.js` — Lukas Presti, US-2 / US-1 Review):**
   - *Rehearsal problem:* Submitting `https://github.com/pgvector/pgvector/#readme` and then `https://github.com/pgvector/pgvector#querying` with slightly edited text bypassed `UNIQUE(source_url)` because the URL fragment (`#querying` vs. `/#readme`) differed.
   - *Change & Retest:* Canonicalized `source_url` by stripping `#fragment` and trailing `/` before deduplication while keeping per-chunk `section_anchor` (`#querying`, `#filtering`) intact. Verified via `tests/improve_regression.test.js` (`HTTP 409 Conflict` confirmed).
2. **Inline `Source ↗` Link Beside Every Claim + On-Demand `GET /api/chunks/:id` Provenance Lookup (`src/server.js`, `src/db/storage.js`):**
   - *Rehearsal problem:* Reviewers wanted an immediate clickable `Source ↗` link right next to each generated claim (not just inside the side inspector) plus reliable single-chunk provenance resolution showing `source_checked_on`, `submitted_by`, and `reviewed_by`.
   - *Change & Retest:* Added direct `Source ↗` deep links next to every inline citation button and added `GET /api/chunks/:id` (returning `404` on unapproved drafts to public visitors and `200` with full provenance once approved; verified in `tests/improve_regression.test.js`).

### C. Real Classmate Walkthrough, Issue, Team Fix & Retry
*(Per course policy, AI roleplay never substitutes for a real human classmate. Complete the 3-minute uncoached task in [`docs/peer-walkthrough-protocol.md`](docs/peer-walkthrough-protocol.md) in class on Dec 8/10 or before Dec 11 at 11:59 p.m. and record the real results below.)*

- **Real Classmate Reviewer & Date:** `[ACTION: Name of real classmate outside your group + date, e.g., Dec 8 or Dec 10, 2026]`
- **Uncoached Task Given:** Ask *"Why does adding a WHERE filter return too few results from an approximate index?"*, trace the claim back to its original `pgvector` documentation passage and human reviewer without hints, compare with the Keyword FTS dropdown, and attempt an unauthenticated visitor import/approval.
- **Observed Problem / Friction Hit on First Try (Linked GitHub Issue):** `[ACTION: Paste https://github.com/TairiJ/IS-373-Group-Project/issues/X and 1-2 sentences describing what actually tripped them up]`
- **What Our Team Changed (Commit / PR & Regression Check):** `[ACTION: Paste commit/PR URL + exact code/UI/storage fix made in response]`
- **What Happened on Classmate's Retry:** `[ACTION: Record what happened when the same classmate retried the task without coaching]`

### D. Individual Final Contributions & Key Decisions Each Teammate Explains
- **Tairi (`US-1` Owner / `US-4` Reviewer):** System architecture decision (PostgreSQL + `pgvector` hybrid vs. Neo4j graph overhead), permitted-domain allowlist contract, and hosted deployment pipeline.
- **Lukas Presti (`US-2` Owner / `US-1` Reviewer):** PostgreSQL + `pgvector` normalized provenance schema (`sources -> source_chunks`), approved-only partial HNSW cosine index (`WHERE review_status = 'approved'`), `384`-dim reproducible `all-MiniLM-L6-v2` embeddings (`<= 2,000`-dim `pgvector` HNSW cap), database-enforced separation-of-duty (`CHECK (reviewed_by <> submitted_by)`), URL fragment canonicalization, Vector-vs-Keyword FTS & Section-vs-Fixed chunking experiments, and the 18-check automated test suite reviewing `US-1` and `US-2`.
- **Megan (`US-3` Owner / `US-2` Reviewer):** Split-pane citation inspection experience, responsive/keyboard accessibility checks, and `US-2` provenance review.
- **Alex (`US-4` Owner / `US-3` Reviewer):** Section-aware Markdown chunking rules, `minSimilarity = 0.30` missing-evidence threshold preventing hallucinated answers, and `US-3` citation verification.
