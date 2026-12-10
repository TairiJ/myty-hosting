# Checked Release Verification Report (v0.3.0)

- **Executed Date:** `2026-12-08`
- **Release Version:** `v0.3.0` (`package.json` & `GET /api/version`)
- **Command Executed:** `npm run check:release` (runs HTTP server + PostgreSQL/`pgvector` storage end-to-end)

---

## 1. Reverse Output-to-Source Trace (Reader Output -> Stored Chunk -> Permitted Source)

- **Reader Question:** *"Why does adding a WHERE filter return too few results from an approximate index?"*
- **Rendered Inline Citation:** `[SRC-01 §Filtering]` (`cosine_similarity = 0.535`)
- **Stored Child Row (`source_chunks`):** `id = 17`, `chunk_index = 16`, `section_title = 'Filtering'`, `section_anchor = '#filtering'`, `review_status = 'approved'`, `reviewed_by = 'megan'`
- **Stored Parent Row (`sources`):** `id = 1`, `source_code = 'SRC-01'`, `license = 'PostgreSQL License'`, `submitted_by = 'tairij'`, `content_sha256 = '32005f0f6ffb21305142e6ff008b5af7f055bcc6a702c5afef9c2d95e47622ef'`
- **Resolvable Original Source Deep Link:** `https://github.com/pgvector/pgvector#filtering`

---

## 2. Observed Integration Results: Permissions, Repeat Imports & Invalid Inputs

| Category | Executed Action | HTTP Status | Observed System & Database Result |
| :--- | :--- | :--- | :--- |
| **Permission Gate** | Public visitor POST /api/ingest (no key) | `HTTP 403` | Permission denied: valid X-Editorial-Key header is required to ingest sources. Public visitors have read-only access to approved items. |
| **Initial Import** | Contributor (tairij) POST /api/ingest SRC-01 | `HTTP 201` | Inserted 76 pending chunks (SHA-256: 32005f0f6ffb2130...) |
| **Draft Privacy** | Public visitor GET /api/chunks before editorial approval | `HTTP 200` | Visitor sees 0 chunks (all 76 pending drafts hidden) |
| **Repeat Import (URL)** | Re-submit https://github.com/pgvector/pgvector#readme | `HTTP 409` | Duplicate source rejected (duplicate source_url matches existing SRC-01: https://github.com/pgvector/pgvector) \| DB chunks unchanged at 76 |
| **Repeat Import (SHA-256)** | Submit identical text under mirror URL | `HTTP 409` | Duplicate source rejected (duplicate content_sha256 matches existing SRC-01: https://github.com/pgvector/pgvector) \| DB chunks unchanged at 76 |
| **Invalid Input (Domain)** | Disallowed domain https://reddit.com/r/postgres | `HTTP 400` | Disallowed domain 'reddit.com'. Only permitted open-license domains are allowed: github.com, raw.githubusercontent.com, www.postgresql.org, postgresql.org, docs.python.org, arxiv.org |
| **Invalid Input (PII Email)** | Email address lap5@njit.edu in submittedBy | `HTTP 400` | Private-data protection: submitted_by must be a public GitHub handle, never an email address. |
| **Invalid Input (Malformed URL)** | Malformed URL string "ht!tp://bad_url" | `HTTP 400` | Invalid URL format: ht!tp://bad_url |
| **Separation of Duty** | Self-approval attempt by contributor tairij | `HTTP 403` | Separation-of-duty violation: 'tairij' submitted SRC-01 and cannot self-review their own submission. A distinct teammate reviewer is required. |
| **Editorial Approval** | Distinct reviewer (megan) approves SRC-01 queue | `HTTP 200` | 76 chunks approved, provenance=100%, vector(384) |
