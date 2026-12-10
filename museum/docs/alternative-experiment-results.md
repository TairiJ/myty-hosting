# Executed Alternative Experiments (Build Checkpoint — US-2)

- **Author:** Lukas Presti (Database Schema & Storage Lead — US-2 Owner)
- **Date Executed:** `2026-12-08`
- **Source Tested:** `SRC-01` — `pgvector` README (`https://github.com/pgvector/pgvector#readme`, PostgreSQL License, 42,228 bytes)
- **Reproduce Locally / in CI:** `npm run compare`

---

## Experiment A: Section-Aware Chunk Storage *(Chosen)* vs. Fixed-Character Sliding Window

| Metric | Chosen: Heading-Aware Section Chunks (`source_chunks`) | Alternative Tried: Fixed-Character Window (1,100 chars / 150 overlap) |
| :--- | :--- | :--- |
| **Total Chunks Produced** | `76` | `45` |
| **Chunks with Resolvable `#section` URL Anchor** | **`76 / 76` (100.0%)** | `0 / 45` (0.0% — headings stripped from metadata) |
| **Chunks with Broken / Unclosed SQL Code Fences (``` )** | **`0` (0.0%)** | **`17` (37.8%)** |

**Why We Chose Section-Aware Chunk Storage:** Fixed-character splitting severed `17` of `45` chunks right through the middle of fenced SQL examples and lost the GitHub heading anchor (`#querying`, `#filtering`) needed by Megan's US-3 split-pane review UI to deep-link inline citations like `[SRC-01 §Querying]`.

---

## Experiment B: `pgvector` Semantic Cosine Search *(Chosen)* vs. PostgreSQL Full-Text Keyword Search (`tsvector`)

Both retrieval methods were executed inside PostgreSQL against the **exact same `76` approved chunks** of `SRC-01`:

| Query Type | Reader Question | Chosen: `pgvector` Cosine (`<=>`, minSim=0.30) | Alternative Tried: Postgres Keyword FTS (`websearch_to_tsquery`) |
| :--- | :--- | :--- | :--- |
| **Q1 (Exact terminology)** | *"CREATE INDEX USING hnsw vector_cosine_ops"* | `[SRC-01 §Index Options] (sim=0.592)` | `[SRC-01 §HNSW] (rank=0.0902)` |
| **Q2 (Paraphrased conceptual question)** | *"How do I find semantically similar rows using angle-based vector comparison?"* | `[SRC-01 §Indexing Subvectors] (sim=0.5206)` | `No FTS match (0 hits)` |
| **Q3 (Paraphrased operational failure mode)** | *"Why does adding a WHERE filter return too few results from an approximate index?"* | `[SRC-01 §Filtering] (sim=0.535)` | `No FTS match (0 hits)` |
| **Q4 (Out-of-scope missing-evidence check)** | *"What time does the NJIT campus shuttle bus leave Newark Penn Station?"* | `Insufficient evidence (max sim=0.0804)` | `No FTS match (0 hits)` |

**Why We Chose `pgvector` Cosine Search (While Keeping Relational Foreign Keys):**
1. **Exact SQL keywords work in both** (`Q1`), where PostgreSQL `tsvector` matches exact identifier tokens like `vector_cosine_ops`.
2. **Paraphrased educator/student questions break strict keyword FTS** (`Q2` and `Q3`): `websearch_to_tsquery` requires AND-matching all non-stopword stems (such as *"semantically"*, *"angle-based"*, or *"operational"* terms not literally present in the docs), returning `0 hits` even though the answer is right inside `§Querying` and `§Filtering`. `pgvector` cosine similarity retrieves the exact supporting sections while still enforcing `minSimilarity >= 0.30` so truly out-of-scope questions (`Q4`) honestly return **Insufficient evidence**.
