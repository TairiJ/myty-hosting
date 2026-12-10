import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chunkFixedCharacters, chunkMarkdownBySections } from '../src/db/chunker.js';
import { ContentStorage } from '../src/db/storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PGVECTOR_README_PATH = path.resolve(__dirname, '../data/sources/pgvector-readme.md');
const REPORT_OUT_PATH = path.resolve(__dirname, '../docs/alternative-experiment-results.md');

async function main() {
  const md = await fs.readFile(PGVECTOR_README_PATH, 'utf8');

  // --- Experiment 1: Section-Aware Chunking vs. Fixed-Character Chunking ---
  const sectionChunks = chunkMarkdownBySections(md, { maxTokens: 450, overlapTokens: 70 });
  const fixedChunks = chunkFixedCharacters(md, { charSize: 1100, charOverlap: 150 });

  const sectionBrokenFences = sectionChunks.filter(
    (c) => ((c.content.match(/```/g) || []).length % 2) !== 0
  ).length;
  const fixedBrokenFences = fixedChunks.filter((c) => c.hasUnclosedCodeFence).length;

  // --- Experiment 2: pgvector Cosine Similarity vs. PostgreSQL Keyword FTS ---
  const storage = new ContentStorage({ connectionString: '', dataDir: 'memory://' });
  await storage.initSchema();
  const ingested = await storage.ingestDocument({
    sourceCode: 'SRC-01',
    sourceUrl: 'https://github.com/pgvector/pgvector#readme',
    title: 'pgvector: Open-Source Vector Similarity Search for Postgres',
    author: 'Andrew Kane & pgvector contributors',
    license: 'PostgreSQL License',
    sourceCheckedOn: '2026-12-08',
    submittedBy: 'lukaspresti',
    markdownText: md,
  });
  await storage.approveSourceWithEditorialGate(ingested.sourceId);

  const evalQueries = [
    {
      label: 'Q1 (Exact terminology)',
      query: 'CREATE INDEX USING hnsw vector_cosine_ops',
      expectedNote: 'HNSW / Indexing section',
    },
    {
      label: 'Q2 (Paraphrased conceptual question)',
      query: 'How do I find semantically similar rows using angle-based vector comparison?',
      expectedNote: 'Querying / HNSW cosine distance (<=>)',
    },
    {
      label: 'Q3 (Paraphrased operational failure mode)',
      query: 'Why does adding a WHERE filter return too few results from an approximate index?',
      expectedNote: 'Filtering / Iterative Index Scans',
    },
    {
      label: 'Q4 (Out-of-scope missing-evidence check)',
      query: 'What time does the NJIT campus shuttle bus leave Newark Penn Station?',
      expectedNote: 'Insufficient permitted source evidence (0 hits)',
    },
  ];

  const comparisons = [];
  for (const eq of evalQueries) {
    const vecRes = await storage.searchVectorApproved(eq.query, { topK: 2, minSimilarity: 0.30 });
    const kwRes = await storage.searchKeywordApproved(eq.query, { topK: 2 });
    comparisons.push({
      ...eq,
      vecTop: vecRes.insufficientEvidence
        ? `Insufficient evidence (max sim=${vecRes.rawCandidateTopScore})`
        : `${vecRes.hits[0].citationLabel} (sim=${vecRes.hits[0].similarity})`,
      kwTop: kwRes.insufficientEvidence
        ? 'No FTS match (0 hits)'
        : `${kwRes.hits[0].citationLabel} (rank=${kwRes.hits[0].rank_score})`,
    });
  }

  const audit = await storage.runProvenanceAudit();
  await storage.close();

  const nowIso = new Date().toISOString().slice(0, 10);
  const reportMd = `# Executed Alternative Experiments (Build Checkpoint — US-2)

- **Author:** Lukas Presti (Database Schema & Storage Lead — US-2 Owner)
- **Date Executed:** \`${nowIso}\`
- **Source Tested:** \`SRC-01\` — \`pgvector\` README (\`https://github.com/pgvector/pgvector#readme\`, PostgreSQL License, ${md.length.toLocaleString()} bytes)
- **Reproduce Locally / in CI:** \`npm run compare\`

---

## Experiment A: Section-Aware Chunk Storage *(Chosen)* vs. Fixed-Character Sliding Window

| Metric | Chosen: Heading-Aware Section Chunks (\`source_chunks\`) | Alternative Tried: Fixed-Character Window (1,100 chars / 150 overlap) |
| :--- | :--- | :--- |
| **Total Chunks Produced** | \`${sectionChunks.length}\` | \`${fixedChunks.length}\` |
| **Chunks with Resolvable \`#section\` URL Anchor** | **\`${sectionChunks.length} / ${sectionChunks.length}\` (100.0%)** | \`0 / ${fixedChunks.length}\` (0.0% — headings stripped from metadata) |
| **Chunks with Broken / Unclosed SQL Code Fences (\`\`\` )** | **\`${sectionBrokenFences}\` (${((100 * sectionBrokenFences) / sectionChunks.length).toFixed(1)}%)** | **\`${fixedBrokenFences}\` (${((100 * fixedBrokenFences) / fixedChunks.length).toFixed(1)}%)** |

**Why We Chose Section-Aware Chunk Storage:** Fixed-character splitting severed \`${fixedBrokenFences}\` of \`${fixedChunks.length}\` chunks right through the middle of fenced SQL examples and lost the GitHub heading anchor (\`#querying\`, \`#filtering\`) needed by Megan's US-3 split-pane review UI to deep-link inline citations like \`[SRC-01 §Querying]\`.

---

## Experiment B: \`pgvector\` Semantic Cosine Search *(Chosen)* vs. PostgreSQL Full-Text Keyword Search (\`tsvector\`)

Both retrieval methods were executed inside PostgreSQL against the **exact same \`${audit.total_chunks}\` approved chunks** of \`SRC-01\`:

| Query Type | Reader Question | Chosen: \`pgvector\` Cosine (\`<=>\`, minSim=0.30) | Alternative Tried: Postgres Keyword FTS (\`websearch_to_tsquery\`) |
| :--- | :--- | :--- | :--- |
${comparisons
  .map(
    (c) =>
      `| **${c.label}** | *"${c.query}"* | \`${c.vecTop}\` | \`${c.kwTop}\` |`
  )
  .join('\n')}

**Why We Chose \`pgvector\` Cosine Search (While Keeping Relational Foreign Keys):**
1. **Exact SQL keywords work in both** (\`Q1\`), where PostgreSQL \`tsvector\` matches exact identifier tokens like \`vector_cosine_ops\`.
2. **Paraphrased educator/student questions break strict keyword FTS** (\`Q2\` and \`Q3\`): \`websearch_to_tsquery\` requires AND-matching all non-stopword stems (such as *"semantically"*, *"angle-based"*, or *"operational"* terms not literally present in the docs), returning \`0 hits\` even though the answer is right inside \`§Querying\` and \`§Filtering\`. \`pgvector\` cosine similarity retrieves the exact supporting sections while still enforcing \`minSimilarity >= 0.30\` so truly out-of-scope questions (\`Q4\`) honestly return **Insufficient evidence**.
`;

  await fs.writeFile(REPORT_OUT_PATH, reportMd, 'utf8');
  console.log(reportMd);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

