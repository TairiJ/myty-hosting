# Storage Schema & Provenance Sketch (Plan Stage) — US-2 & US-1 Review

- **Owner (US-2):** Lukas Presti — Database Schema & Storage Lead
- **Assigned Reviewer for US-2:** Megan (Editorial Review UI & Citation Traceability Lead)
- **Lukas's Assigned Review Role:** Reviewer for **US-1** (Owner: Tairi — URL Allowlist Validation & Deduplication)
- **Stage:** **Plan** (Sketch only — **no SQL in this file has been executed against a live database yet**; planned checks are kept strictly separate from observed facts).
- **Shared Team Record:** [README.md](../README.md) ([§3 Sources](../README.md#3-permitted-original-sources) · [§4 Vector vs. Graph](../README.md#4-architecture-comparison--decision) · [§5 Source Trace](../README.md#5-end-to-end-source-to-output-trace) · [§6 User Stories](../README.md#6-success-criteria--checkable-user-stories) · [§7 Peer Review Log](../README.md#7-peer-trace-review--decisions-log))

---

## 1. Original Sources Verified for Storage Design (Dates & Evidence)

| Source ID | Original Source & URL | License / Permission Evidence | Date Checked | What Was Directly Observed (Not Assumed) |
| :--- | :--- | :--- | :--- | :--- |
| `SRC-01` | `pgvector` Open-Source Documentation (`https://github.com/pgvector/pgvector#readme`) & `LICENSE` (`https://github.com/pgvector/pgvector/blob/master/LICENSE`) | **PostgreSQL License** (*"Permission to use, copy, modify, and distribute this software and its documentation for any purpose, without fee..."*) | `2026-12-07` | Confirmed `CREATE EXTENSION vector;`, cosine distance operator `<=>` (`1 - (embedding <=> query)`), `vector_cosine_ops`, HNSW **2,000-dimension limit** for `vector` (`4,000` for `halfvec`), partial indexing (`WHERE ...`), and `SET hnsw.iterative_scan = relaxed_order;`. |
| `SRC-02` | PostgreSQL Current Documentation — Constraints & Partial Indexes (`https://www.postgresql.org/docs/current/indexes-partial.html`) | **PostgreSQL License** | `2026-12-07` | Confirmed `UNIQUE`, `REFERENCES ... ON DELETE CASCADE`, `ENUM` types, and partial `WHERE` index predicates on filtered columns. |

*(Audio transcript note: No audio sources are used in this Plan sketch. Per team policy in `README.md` §3, if any open educational lecture audio/video is ingested at Build, its official closed-caption/text transcript will be stored in `sources`/`source_chunks` and linked alongside timestamps.)*

---

## 2. End-to-End Storage Trace (`SRC-01`: `pgvector` README -> Reviewable Citation)

Traced source from `README.md` §5: `https://github.com/pgvector/pgvector#readme`

1. **Input & US-1 Guard (Owner: Tairi, Reviewer: Lukas):** Contributor submits `https://github.com/pgvector/pgvector#readme`. App checks domain `github.com/pgvector` against allowlist and computes SHA-256 of raw Markdown. Database enforces `UNIQUE (source_url)` and `UNIQUE (content_sha256)` on `sources`.
2. **Transform & Chunk (Owner: Alex):** Markdown parser splits by `##` headings (`## Querying`, `## Indexing`, `## HNSW`) into ~600-token passages with 100-token overlap, preserving `section_title = 'Querying'` and `section_anchor = '#querying'`.
3. **Storage & Embedding (Owner: Lukas — US-2):** Inserts 1 parent row in `sources` and $N$ child rows in `source_chunks` (`source_id` `NOT NULL` foreign key, `embedding vector(1536)`).
4. **Retrieval Over Approved Content (Owner: Tairi):** Query *"How do I run an approximate nearest neighbor search in pgvector?"* runs cosine distance (`<=>`) filtered to `review_status = 'approved'`, returning chunk ID `104` (`[SRC-01 §Querying]`).
5. **Human Review Output (Owner: Megan — US-3):** Split-pane UI renders the draft claim with clickable `[SRC-01 §Querying]`, resolving `source_chunks.id = 104 -> sources.id = 1` so the human reviewer can inspect the exact `pgvector` passage and mark the draft **Verified**, **Flagged**, or **Approved**.

### Sketch of Concrete Traced Rows (Illustrative Plan Sketch — Not Yet Run)
- **`sources` row (`id = 1`):**
  - `source_code`: `'SRC-01'` | `source_url`: `'https://github.com/pgvector/pgvector#readme'` | `domain`: `'github.com'` | `license`: `'PostgreSQL License'` | `submitted_by`: `'tairij'` *(handle only, no email)* | `review_status`: `'approved'`
- **`source_chunks` row (`id = 104`):**
  - `source_id`: `1` | `chunk_index`: `3` | `section_title`: `'Querying'` | `section_anchor`: `'#querying'` | `content`: `'Get the nearest neighbors to a vector: SELECT * FROM items ORDER BY embedding <=> ... LIMIT 5;'` | `token_count`: `412` | `embedding`: `vector(1536)` | `review_status`: `'approved'`

---

## 3. Draft DDL Sketch (PostgreSQL 16 + `pgvector`)

```sql
-- PLAN SKETCH ONLY (Local target URL at Build: postgresql://localhost:5432/is373_content [PLANNED / NOT LIVE])
CREATE EXTENSION IF NOT EXISTS vector;

CREATE TYPE review_status AS ENUM ('pending', 'flagged', 'approved');

-- Parent table: one row per permitted original source document
CREATE TABLE sources (
    id              BIGSERIAL PRIMARY KEY,
    source_code     TEXT          NOT NULL UNIQUE,      -- Human-readable citation prefix, e.g. 'SRC-01'
    source_url      TEXT          NOT NULL UNIQUE,      -- US-1 DB guard: blocks duplicate URL ingestion
    domain          TEXT          NOT NULL,             -- Must match permitted-domain allowlist
    title           TEXT          NOT NULL,
    author          TEXT,
    license         TEXT          NOT NULL,             -- Verified license, e.g. 'PostgreSQL License', 'CC-BY-4.0'
    source_checked_on DATE        NOT NULL,             -- Date original source permission/content was verified
    content_sha256  CHAR(64)      NOT NULL UNIQUE,      -- US-1 DB guard: blocks identical text from mirror URLs
    has_transcript  BOOLEAN       NOT NULL DEFAULT FALSE,
    submitted_by    TEXT          NOT NULL,             -- Team GitHub handle ONLY (never email/PII)
    retrieved_at    TIMESTAMPTZ   NOT NULL DEFAULT now(),
    review_status   review_status NOT NULL DEFAULT 'pending'
);

-- Child table: one row per section-aware chunk; strict FK guarantees provenance
CREATE TABLE source_chunks (
    id              BIGSERIAL PRIMARY KEY,
    source_id       BIGINT        NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    chunk_index     INT           NOT NULL CHECK (chunk_index >= 0),
    section_title   TEXT          NOT NULL,             -- e.g. 'Querying'
    section_anchor  TEXT,                               -- e.g. '#querying'
    content         TEXT          NOT NULL,
    token_count     INT           NOT NULL CHECK (token_count > 0),
    embedding       vector(1536)  NOT NULL,             -- Must stay <= 2000 dims for pgvector HNSW
    review_status   review_status NOT NULL DEFAULT 'pending',
    UNIQUE (source_id, chunk_index)
);

-- Partial HNSW cosine index scoped to approved chunks (per pgvector README #filtering)
CREATE INDEX source_chunks_approved_embedding_hnsw
    ON source_chunks USING hnsw (embedding vector_cosine_ops)
    WHERE (review_status = 'approved');
```

### Bounded Storage Comparison & Verification of AI Suggestions
- **Why Vector + Relational Hybrid Fits (vs. Graph DB):** Detailed in `README.md` §4. Our editorial reader asks passage-grounded synthesis questions (*"How do I run ANN search in pgvector?"*) and requires strict row-level review states (`pending`, `flagged`, `approved`) and exact passage citations rather than multi-hop entity graph traversal. Within storage design, I also compared **Normalized `sources -> source_chunks` Foreign Keys (Chosen)** against a **Single Denormalized Chunk Table**: normalization prevents `source_url` or `review_status` drift across 50+ chunks of the same document.
- **AI Suggestion Verified & Corrected Against Primary Docs:**
  1. *Dimension ceiling check:* An initial AI draft treated `vector(N)` + HNSW as compatible with any embedding model size (including 3,072-dim `text-embedding-3-large`). Checking `pgvector` `README.md#hnsw` (`2026-12-07`) revealed that standard `vector` HNSW indexes cap at **2,000 dimensions** (`halfvec` caps at 4,000). Keeping `embedding` at `<= 1536` dimensions (e.g., 1536-dim or 768-dim) avoids an index-creation failure at Build.
  2. *Filtered ANN recall check:* An initial AI draft put an unfiltered HNSW index on `source_chunks(embedding)` even though retrieval filters `WHERE review_status = 'approved'`. Checking `pgvector` `README.md#filtering` showed that post-filtered ANN scans can return fewer than $k$ rows unless we use a **partial index** (`WHERE (review_status = 'approved')`) or `SET hnsw.iterative_scan = relaxed_order;`. I updated the DDL above to use a partial HNSW index on approved chunks.

---

## 4. Observed Facts vs. Unverified Assumptions

| ID | Statement | Status (Observed vs. Assumed) | How We Will Verify at Build |
| :--- | :--- | :--- | :--- |
| **O1** | `pgvector` supports `vector(n)` (up to 2,000 dims in HNSW), cosine distance `<=>`, partial HNSW indexes, and is licensed under the PostgreSQL License. | **Observed** (`2026-12-07` in official `pgvector` repo). | Run DDL in local `pgvector/pgvector:pg16` container. |
| **A1** | Our chosen free-tier PostgreSQL host (Supabase / Neon / Render — **hosted URL: PLANNED, not yet live**) allows `CREATE EXTENSION vector;` and HNSW index builds within free RAM limits. | **Assumed.** | Provision free-tier DB at Build and run migration script. |
| **A2** | Team selects a `1536`-dimension embedding model (or `768`-dim local/free model if API budget requires). | **Assumed.** Changing dimension requires `ALTER TABLE`. | Lock model choice with Tairi & Alex before running first ingestion. |
| **A3** | Re-submitting an existing `source_url` whose upstream documentation updated should be **hard-rejected** by `UNIQUE (source_url)` rather than stored as `version = 2`. | **Assumed — Flagged for Peer Challenge.** | Walk through trace with peer reviewer and record decision + GitHub Issue link in `README.md` §7. |

---

## 5. Planned Checks (NOT Yet Executed — Zero Claimed Pass Results)

### A. US-2 Acceptance Checks (Owner: Lukas, Reviewer: Megan) — *[PLANNED]*
1. **Provenance & Dimension Check:** After ingesting `SRC-01` (`pgvector` README) into local container `postgresql://localhost:5432/is373_content` (*PLANNED LOCAL URL*), run:
   ```sql
   SELECT COUNT(*) AS total_chunks,
          COUNT(*) FILTER (WHERE s.source_url IS NULL OR c.section_title IS NULL) AS missing_provenance,
          MIN(vector_dims(c.embedding)) AS min_dims,
          MAX(vector_dims(c.embedding)) AS max_dims
   FROM source_chunks c
   JOIN sources s ON s.id = c.source_id;
   ```
   *Pass criterion:* `total_chunks > 0`, `missing_provenance = 0`, and `min_dims = max_dims = 1536` (or agreed model dimension).
2. **Orphan Chunk Rejection Check:** Execute an `INSERT INTO source_chunks` with nonexistent `source_id = 999999`; verify PostgreSQL raises a `FOREIGN KEY` violation.
3. **Approved-Only Retrieval Check:** Keep 1 chunk `review_status = 'flagged'` and 1 chunk `review_status = 'approved'`; verify the retrieval query never surfaces `pending` or `flagged` chunks into reader drafts.

### B. US-1 Review Checklist (Owner: Tairi, Reviewer: Lukas) — *[PLANNED]*
- Submit 1 disallowed domain (e.g., `https://medium.com/some-paywalled-post`); verify HTTP 4xx rejection and `0` rows added to `sources`.
- Submit `https://github.com/pgvector/pgvector#readme` twice; verify the second attempt returns a clean duplicate notice and `SELECT COUNT(*) FROM source_chunks` remains unchanged.
- Submit identical Markdown content under a different permitted URL; verify `UNIQUE (content_sha256)` prevents duplicate chunk storage.

### C. Accessibility, Mobile & Private-Data Protection Plan — *[PLANNED]*
- **Keyboard Check:** Navigate the submission & split-pane review UI using **only `Tab`, `Shift+Tab`, `Enter`, and `Esc`** (no mouse). Verify every inline citation (`[SRC-01 §Querying]`) and review action (`Approve` / `Flag`) has a visible focus ring, opens the source passage on `Enter`, and returns focus cleanly on `Esc`.
- **Phone Check:** Test the hosted review UI at **375 × 667 px** (DevTools mobile viewport + physical phone browser). Verify the split-pane collapses cleanly into a stacked/drawer view with legible source text, tap targets `>= 44 px`, and no horizontal overflow.
- **Protecting Private Data:**
  1. Store only team handles (`submitted_by = 'lukaspresti'`), never student emails, Canvas IDs, or personal reflections.
  2. Keep `DATABASE_URL` and API keys strictly in git-ignored `.env` (commit only `.env.example` with dummy placeholders); restrict admin/import endpoints so public visitors can only view `'approved'` briefs.
  3. Ingest only open-license/permitted public documents or synthetic fixtures.

---

## 6. Useful Measure & Tool
- **Measure:** **Provenance Completeness Rate** (`% of stored chunks and rendered draft citations that resolve via non-null foreign key to an approved source URL, license, and section heading` — target: **100%**), paired with **Filtered Retrieval Latency (ms)** as a secondary operational check.
- **Tool:** Automated SQL assertion script executed via **`psql` + `pytest`** against a `pgvector/pgvector:pg16` Docker test database in GitHub Actions CI (and `EXPLAIN (ANALYZE, BUFFERS)` to verify the partial HNSW index scan is used).

---

## 7. Revision Log (Kept in Same Record)
| Date | Author | Revision Note |
| :--- | :--- | :--- |
| `2026-12-07` | Lukas Presti (AI-assisted draft, primary `pgvector` docs verified by Lukas) | Created initial US-2 PostgreSQL + `pgvector` DDL sketch, verified PostgreSQL License & 2,000-dim/partial-index constraints against `pgvector` docs, separated Observed vs. Assumed vs. Planned checks, and added US-1 review checklist, keyboard/phone/privacy plan, and provenance completeness measure. |
