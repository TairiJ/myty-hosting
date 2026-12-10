import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ContentStorage } from '../src/db/storage.js';
import { EMBEDDING_DIMS } from '../src/db/embedder.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PGVECTOR_README_PATH = path.resolve(__dirname, '../data/sources/pgvector-readme.md');

test('IS-373 Build Checks: US-2 PostgreSQL + pgvector Storage & US-1 Ingestion Review', async (t) => {
  const storage = new ContentStorage({ connectionString: '', dataDir: 'memory://' });
  await storage.initSchema();
  const sampleMd = await fs.readFile(PGVECTOR_README_PATH, 'utf8');

  t.after(async () => {
    await storage.close();
  });

  let ingestedSourceId = null;

  await t.test('US-1 Review Check 1: Disallowed domain is rejected with 0 DB rows', async () => {
    await assert.rejects(
      () =>
        storage.ingestDocument({
          sourceCode: 'SRC-BAD',
          sourceUrl: 'https://medium.com/unverified-blog-post',
          title: 'Unpermitted Blog Post',
          license: 'Unknown',
          submittedBy: 'tairij',
          markdownText: '# Unpermitted text',
        }),
      /Disallowed domain/
    );
    const countRes = await storage.query(`SELECT COUNT(*)::int AS cnt FROM sources`);
    assert.equal(countRes.rows[0].cnt, 0);
  });

  await t.test('Private-Data Check 2: Email address in submitted_by is rejected (handle-only rule)', async () => {
    await assert.rejects(
      () =>
        storage.ingestDocument({
          sourceCode: 'SRC-PII',
          sourceUrl: 'https://github.com/pgvector/pgvector#readme',
          title: 'pgvector README',
          license: 'PostgreSQL License',
          submittedBy: 'lap5@njit.edu',
          markdownText: sampleMd,
        }),
      /Private-data protection/
    );
  });

  await t.test('US-2 Check 3: Permitted source ingests with 100% provenance completeness & 384-dim vectors', async () => {
    const res = await storage.ingestDocument({
      sourceCode: 'SRC-01',
      sourceUrl: 'https://github.com/pgvector/pgvector#readme',
      title: 'pgvector: Open-Source Vector Similarity Search for Postgres',
      author: 'Andrew Kane',
      license: 'PostgreSQL License',
      sourceCheckedOn: '2026-12-08',
      submittedBy: 'lukaspresti',
      markdownText: sampleMd,
    });
    ingestedSourceId = res.sourceId;
    assert.ok(res.chunksInserted >= 15, `Expected >= 15 section chunks, got ${res.chunksInserted}`);

    const audit = await storage.runProvenanceAudit();
    assert.equal(audit.total_chunks, res.chunksInserted);
    assert.equal(audit.missing_provenance, 0);
    assert.equal(audit.provenance_completeness_pct, 100);
    assert.equal(audit.min_dims, EMBEDDING_DIMS);
    assert.equal(audit.max_dims, EMBEDDING_DIMS);
  });

  await t.test('US-1 Review Check 4: Duplicate URL and duplicate SHA-256 mirror URL are both rejected', async () => {
    const beforeCount = (await storage.query(`SELECT COUNT(*)::int AS cnt FROM source_chunks`)).rows[0].cnt;

    // Same URL re-submission
    await assert.rejects(
      () =>
        storage.ingestDocument({
          sourceCode: 'SRC-01-DUP',
          sourceUrl: 'https://github.com/pgvector/pgvector#readme',
          title: 'pgvector Duplicate',
          license: 'PostgreSQL License',
          submittedBy: 'tairij',
          markdownText: '# Slightly different text at same URL',
        }),
      /duplicate source_url/
    );

    // Different permitted URL, identical SHA-256 content
    await assert.rejects(
      () =>
        storage.ingestDocument({
          sourceCode: 'SRC-01-MIRROR',
          sourceUrl: 'https://www.postgresql.org/docs/current/pgvector-mirror',
          title: 'pgvector Mirror Copy',
          license: 'PostgreSQL License',
          submittedBy: 'tairij',
          markdownText: sampleMd,
        }),
      /duplicate content_sha256/
    );

    const afterCount = (await storage.query(`SELECT COUNT(*)::int AS cnt FROM source_chunks`)).rows[0].cnt;
    assert.equal(afterCount, beforeCount, 'Duplicate submissions must not create redundant chunks');
  });

  await t.test('US-2 Check 5: Foreign-key constraint rejects orphan chunks without valid source_id', async () => {
    const zeroVec = `[${new Array(EMBEDDING_DIMS).fill('0.01').join(',')}]`;
    await assert.rejects(
      () =>
        storage.query(
          `INSERT INTO source_chunks (
             source_id, chunk_index, section_title, section_anchor, content, token_count, embedding
           ) VALUES (999999, 0, 'Orphan', '#orphan', 'Unverified text', 5, $1::vector)`,
          [zeroVec]
        ),
      /foreign key constraint/i
    );
  });

  await t.test('US-2 Check 6: Editorial review_status gate blocks pending/flagged chunks and retrieves approved chunks', async () => {
    // Before approval, all chunks are 'pending' -> retrieval must return insufficientEvidence
    const pendingSearch = await storage.searchVectorApproved(
      'How do I run an approximate nearest neighbor search with cosine similarity?'
    );
    assert.equal(pendingSearch.insufficientEvidence, true);
    assert.equal(pendingSearch.hits.length, 0);

    // Approve all chunks except chunk_index = 0 (kept 'flagged' to verify exclusion)
    await storage.approveSourceWithEditorialGate(ingestedSourceId, { flaggedChunkIndices: [0] });

    const approvedSearch = await storage.searchVectorApproved(
      'How do I run an approximate nearest neighbor search with cosine similarity?',
      { topK: 5 }
    );
    assert.equal(approvedSearch.insufficientEvidence, false);
    assert.ok(approvedSearch.hits.length > 0);
    for (const hit of approvedSearch.hits) {
      assert.equal(hit.review_status, 'approved');
      assert.notEqual(hit.chunk_index, 0, 'Flagged chunk_index 0 must never appear in reader retrieval');
      assert.match(hit.citationLabel, /^\[SRC-01 §.+\]$/);
    }
    const returnedSections = approvedSearch.hits.map((h) => h.section_title.toLowerCase());
    assert.ok(
      returnedSections.some((s) => s.includes('querying') || s.includes('hnsw') || s.includes('indexing')),
      `Expected top-5 retrieval to include Querying/HNSW/Indexing, got: ${returnedSections.join(', ')}`
    );
  });

  await t.test('US-4 Integration Check 7: Out-of-scope query returns honest insufficientEvidence flag', async () => {
    const outOfScope = await storage.searchVectorApproved(
      'What is the NJIT Newark Penn Station shuttle bus schedule on Fridays?',
      { topK: 3, minSimilarity: 0.30 }
    );
    assert.equal(outOfScope.insufficientEvidence, true);
    assert.equal(outOfScope.hits.length, 0);
  });
});
