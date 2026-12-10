-- IS-373 Group Content System — Checked Release v0.3.0 PostgreSQL + pgvector Schema (US-2)
-- Owner: Lukas Presti (Database Schema & Storage Lead) | Reviewer: Megan
-- Supports: PostgreSQL 16+ with pgvector (Docker pgvector/pgvector:pg16, Supabase/Neon, or PGlite)

CREATE EXTENSION IF NOT EXISTS vector;

DO $$
BEGIN
    CREATE TYPE review_status AS ENUM ('pending', 'flagged', 'approved');
EXCEPTION
    WHEN duplicate_object THEN NULL;
END $$;

-- Parent table: one row per permitted original source document
CREATE TABLE IF NOT EXISTS sources (
    id                BIGSERIAL PRIMARY KEY,
    source_code       TEXT          NOT NULL UNIQUE,      -- Stable citation prefix, e.g. 'SRC-01'
    source_url        TEXT          NOT NULL UNIQUE,      -- US-1 DB guard: blocks duplicate URL ingestion
    domain            TEXT          NOT NULL,             -- Verified against permitted-domain allowlist
    title             TEXT          NOT NULL,
    author            TEXT,
    license           TEXT          NOT NULL,             -- Verified license, e.g. 'PostgreSQL License', 'CC-BY-4.0'
    source_checked_on DATE          NOT NULL DEFAULT CURRENT_DATE,
    content_sha256    CHAR(64)      NOT NULL UNIQUE,      -- US-1 DB guard: blocks identical text under mirror URLs
    has_transcript    BOOLEAN       NOT NULL DEFAULT FALSE,
    submitted_by      TEXT          NOT NULL,             -- Contributor GitHub handle ONLY (never email/PII)
    reviewed_by       TEXT,                               -- Distinct Reviewer GitHub handle (must != submitted_by)
    reviewed_at       TIMESTAMPTZ,
    retrieved_at      TIMESTAMPTZ   NOT NULL DEFAULT now(),
    review_status     review_status NOT NULL DEFAULT 'pending',
    CONSTRAINT sources_distinct_reviewer_chk CHECK (reviewed_by IS NULL OR reviewed_by <> submitted_by)
);

-- Child table: one row per section-aware chunk; strict NOT NULL FK guarantees provenance
CREATE TABLE IF NOT EXISTS source_chunks (
    id                BIGSERIAL PRIMARY KEY,
    source_id         BIGINT        NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
    chunk_index       INT           NOT NULL CHECK (chunk_index >= 0),
    section_title     TEXT          NOT NULL,             -- e.g. 'Querying', 'Filtering'
    section_anchor    TEXT          NOT NULL,             -- e.g. '#querying', '#filtering'
    content           TEXT          NOT NULL,
    token_count       INT           NOT NULL CHECK (token_count > 0),
    embedding         vector(384)   NOT NULL,             -- 384-dim open-source MiniLM (<= 2,000-dim pgvector HNSW cap)
    content_tsv       tsvector      GENERATED ALWAYS AS (
                          to_tsvector('english', coalesce(section_title, '') || ' ' || content)
                      ) STORED,
    review_status     review_status NOT NULL DEFAULT 'pending',
    reviewed_by       TEXT,                               -- Reviewer handle who approved/flagged this chunk
    reviewed_at       TIMESTAMPTZ,
    UNIQUE (source_id, chunk_index)
);

-- Chosen Approach Index: Partial HNSW cosine index scoped to editor-approved chunks (per pgvector#filtering)
CREATE INDEX IF NOT EXISTS source_chunks_approved_embedding_hnsw
    ON source_chunks USING hnsw (embedding vector_cosine_ops)
    WHERE (review_status = 'approved');

-- Alternative Baseline Index: GIN full-text index for PostgreSQL keyword search comparison
CREATE INDEX IF NOT EXISTS source_chunks_approved_tsv_gin
    ON source_chunks USING gin (content_tsv)
    WHERE (review_status = 'approved');
