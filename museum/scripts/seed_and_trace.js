import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ContentStorage, RELEASE_VERSION } from '../src/db/storage.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PGVECTOR_README_PATH = path.resolve(__dirname, '../data/sources/pgvector-readme.md');

async function main() {
  const storage = new ContentStorage();
  try {
    console.log(`[1/4] Initializing PostgreSQL + pgvector schema v${RELEASE_VERSION} (${storage.backendLabel})...`);
    await storage.initSchema();

    const existing = await storage.query(`SELECT id, source_code FROM sources WHERE source_code = 'SRC-01'`);
    let sourceId;
    if (existing.rows.length === 0) {
      const md = await fs.readFile(PGVECTOR_README_PATH, 'utf8');
      console.log(`[2/4] Ingesting permitted source SRC-01 (pgvector README, ${md.length} bytes, submitted_by='tairij')...`);
      const res = await storage.ingestDocument({
        sourceCode: 'SRC-01',
        sourceUrl: 'https://github.com/pgvector/pgvector#readme',
        title: 'pgvector: Open-Source Vector Similarity Search for Postgres',
        author: 'Andrew Kane & pgvector contributors',
        license: 'PostgreSQL License',
        sourceCheckedOn: '2026-12-08',
        submittedBy: 'tairij',
        markdownText: md,
      });
      sourceId = res.sourceId;
      console.log(`      Inserted source_id=${sourceId} (${res.sourceCode}) with ${res.chunksInserted} section-aware chunks.`);
      console.log(`      SHA-256=${res.contentSha256}`);

      await storage.approveSourceWithEditorialGate(sourceId, {
        reviewerHandle: 'megan',
        flaggedChunkIndices: [],
      });
      console.log(`      Editorial gate: reviewed_by='megan' transitioned SRC-01 chunks from 'pending' -> 'approved'.`);
    } else {
      sourceId = Number(existing.rows[0].id);
      console.log(`[2/4] SRC-01 already ingested (source_id=${sourceId}); skipping duplicate re-import.`);
    }

    console.log(`[3/4] Running US-2 SQL Provenance Completeness & Vector Dimension Audit...`);
    const audit = await storage.runProvenanceAudit();
    console.log(JSON.stringify(audit, null, 2));

    const traceQuery = 'Why does adding a WHERE filter return too few results from an approximate index?';
    console.log(`\n[4/4] Running End-to-End Output-to-Source Trace: "${traceQuery}"`);
    const result = await storage.searchVectorApproved(traceQuery, { topK: 3 });
    for (const [idx, hit] of result.hits.entries()) {
      console.log(
        `  #${idx + 1} ${hit.citationLabel} (chunk_id=${hit.chunk_id}, source_id=${hit.source_id}, cosine=${hit.similarity})\n` +
          `     Submitted by: ${hit.submitted_by} | Reviewed by: ${hit.reviewed_by} | Status: ${hit.review_status}\n` +
          `     Original Deep Link: ${hit.deepLink}\n` +
          `     Excerpt: ${hit.content.replace(/\s+/g, ' ').slice(0, 175)}...`
      );
    }
  } finally {
    await storage.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
