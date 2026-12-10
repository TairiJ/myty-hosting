import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ContentStorage, RELEASE_VERSION } from '../src/db/storage.js';
import { createAppServer } from '../src/server.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PGVECTOR_README_PATH = path.resolve(__dirname, '../data/sources/pgvector-readme.md');

test('IS-373 Checked Release v0.3.0: End-to-End HTTP + PostgreSQL Integration Suite', async (t) => {
  const storage = new ContentStorage({ connectionString: '', dataDir: 'memory://' });
  await storage.initSchema();
  const EDITORIAL_KEY = 'checked-release-test-key';
  const server = createAppServer({ storage, editorialApiKey: EDITORIAL_KEY });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;
  const sampleMd = await fs.readFile(PGVECTOR_README_PATH, 'utf8');

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await storage.close();
  });

  await t.test('Release Check 1: GET /api/version exposes v0.3.0, stored schema tables, and role permissions', async () => {
    const resp = await fetch(`${baseUrl}/api/version`);
    assert.equal(resp.status, 200);
    const data = await resp.json();
    assert.equal(data.version, RELEASE_VERSION);
    assert.deepEqual(data.storedTables, ['sources', 'source_chunks']);
    assert.ok(Array.isArray(data.permissions.publicVisitor));
  });

  await t.test('Release Check 2: Unauthenticated visitor is blocked (HTTP 403) from ingestion and review controls', async () => {
    const ingestResp = await fetch(`${baseUrl}/api/ingest`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourceCode: 'SRC-VISITOR',
        sourceUrl: 'https://github.com/pgvector/pgvector#readme',
        title: 'Visitor Attempt',
        license: 'PostgreSQL License',
        submittedBy: 'tairij',
        markdownText: sampleMd,
      }),
    });
    assert.equal(ingestResp.status, 403);

    const reviewResp = await fetch(`${baseUrl}/api/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chunkId: 1, status: 'approved', reviewerHandle: 'megan' }),
    });
    assert.equal(reviewResp.status, 403);
  });

  await t.test('Release Check 3: Invalid input matrix (malformed URL, disallowed domain, email PII, empty body, bad JSON) returns HTTP 400 and leaves 0 rows', async () => {
    const authHeaders = {
      'Content-Type': 'application/json',
      'X-Editorial-Key': EDITORIAL_KEY,
    };

    const invalidPayloads = [
      { label: 'malformed URL', body: { sourceCode: 'S1', sourceUrl: 'not-a-valid-url', title: 'T', license: 'MIT', submittedBy: 'tairij', markdownText: '## Valid text body here' } },
      { label: 'disallowed domain', body: { sourceCode: 'S2', sourceUrl: 'https://reddit.com/r/postgresql', title: 'T', license: 'MIT', submittedBy: 'tairij', markdownText: '## Valid text body here' } },
      { label: 'email PII in handle', body: { sourceCode: 'S3', sourceUrl: 'https://www.postgresql.org/docs/current/', title: 'T', license: 'PostgreSQL', submittedBy: 'lap5@njit.edu', markdownText: '## Valid text body here' } },
      { label: 'too-short content', body: { sourceCode: 'S4', sourceUrl: 'https://www.postgresql.org/docs/current/', title: 'T', license: 'PostgreSQL', submittedBy: 'tairij', markdownText: 'tiny' } },
    ];

    for (const item of invalidPayloads) {
      const r = await fetch(`${baseUrl}/api/ingest`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify(item.body),
      });
      assert.equal(r.status, 400, `Expected HTTP 400 for ${item.label}, got ${r.status}`);
    }

    const badJsonResp = await fetch(`${baseUrl}/api/ingest`, {
      method: 'POST',
      headers: authHeaders,
      body: '{malformed_json',
    });
    assert.equal(badJsonResp.status, 400);

    const dbCount = await storage.query(`SELECT COUNT(*)::int AS cnt FROM sources`);
    assert.equal(dbCount.rows[0].cnt, 0, 'Invalid inputs must leave 0 rows in PostgreSQL');
  });

  await t.test('Release Check 4: Authorized import keeps pending drafts hidden from visitors & rejects repeat imports (HTTP 409)', async () => {
    const authHeaders = {
      'Content-Type': 'application/json',
      'X-Editorial-Key': EDITORIAL_KEY,
    };

    // First import succeeds with HTTP 201
    const firstResp = await fetch(`${baseUrl}/api/ingest`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        sourceCode: 'SRC-01',
        sourceUrl: 'https://github.com/pgvector/pgvector#readme',
        title: 'pgvector Open-Source Documentation',
        license: 'PostgreSQL License',
        submittedBy: 'tairij',
        markdownText: sampleMd,
      }),
    });
    assert.equal(firstResp.status, 201);
    const firstData = await firstResp.json();
    assert.equal(firstData.chunksInserted, 76);

    // Public visitor fetching /api/chunks sees 0 chunks while all 76 are still 'pending'
    const visitorChunksResp = await fetch(`${baseUrl}/api/chunks`);
    const visitorChunks = await visitorChunksResp.json();
    assert.equal(visitorChunks.editorAccess, false);
    assert.equal(visitorChunks.chunks.length, 0, 'Pending drafts must stay private from public visitors');

    // Authorized editor sees all 76 pending chunks
    const editorChunksResp = await fetch(`${baseUrl}/api/chunks`, { headers: authHeaders });
    const editorChunks = await editorChunksResp.json();
    assert.equal(editorChunks.editorAccess, true);
    assert.equal(editorChunks.chunks.length, 76);

    // Repeat import of exact same URL -> HTTP 409 Conflict
    const repeatUrlResp = await fetch(`${baseUrl}/api/ingest`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        sourceCode: 'SRC-01-REPEAT',
        sourceUrl: 'https://github.com/pgvector/pgvector#readme',
        title: 'Duplicate Import Attempt',
        license: 'PostgreSQL License',
        submittedBy: 'tairij',
        markdownText: '## Updated prose at same URL before versioning',
      }),
    });
    assert.equal(repeatUrlResp.status, 409);

    // Repeat import of identical SHA-256 content at mirror URL -> HTTP 409 Conflict
    const repeatHashResp = await fetch(`${baseUrl}/api/ingest`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        sourceCode: 'SRC-01-MIRROR',
        sourceUrl: 'https://www.postgresql.org/docs/current/pgvector-mirror',
        title: 'Mirror Duplicate Attempt',
        license: 'PostgreSQL License',
        submittedBy: 'tairij',
        markdownText: sampleMd,
      }),
    });
    assert.equal(repeatHashResp.status, 409);

    const chunkCount = await storage.query(`SELECT COUNT(*)::int AS cnt FROM source_chunks`);
    assert.equal(chunkCount.rows[0].cnt, 76, 'Repeat imports must never duplicate chunks');
  });

  await t.test('Release Check 5: Separation-of-duty blocks contributor self-approval (HTTP 403) and allows distinct teammate reviewer', async () => {
    const authHeaders = {
      'Content-Type': 'application/json',
      'X-Editorial-Key': EDITORIAL_KEY,
    };

    // tairij submitted SRC-01 -> self-review by tairij must fail with HTTP 403
    const selfReviewResp = await fetch(`${baseUrl}/api/review`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ chunkId: 1, status: 'approved', reviewerHandle: 'tairij' }),
    });
    assert.equal(selfReviewResp.status, 403);

    // Distinct reviewer ('megan' / 'lukaspresti') approves the source keeping chunk_index=0 flagged
    await storage.approveSourceWithEditorialGate(1, {
      reviewerHandle: 'megan',
      flaggedChunkIndices: [0],
    });

    // Also test single-chunk HTTP review endpoint with distinct reviewer 'lukaspresti'
    const validReviewResp = await fetch(`${baseUrl}/api/review`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ chunkId: 2, status: 'approved', reviewerHandle: 'lukaspresti' }),
    });
    assert.equal(validReviewResp.status, 200);
    const reviewData = await validReviewResp.json();
    assert.equal(reviewData.updated.reviewed_by, 'lukaspresti');
  });

  await t.test('Release Check 6: End-to-end output-to-source reverse trace over HTTP search', async () => {
    const searchResp = await fetch(`${baseUrl}/api/search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        query: 'Why does adding a WHERE filter return too few results from an approximate index?',
        mode: 'both',
      }),
    });
    assert.equal(searchResp.status, 200);
    const searchData = await searchResp.json();
    assert.equal(searchData.version, RELEASE_VERSION);
    assert.equal(searchData.vector.insufficientEvidence, false);

    const topHit = searchData.vector.hits[0];
    assert.equal(topHit.citationLabel, '[SRC-01 §Filtering]');
    assert.equal(topHit.deepLink, 'https://github.com/pgvector/pgvector#filtering');
    assert.equal(topHit.license, 'PostgreSQL License');
    assert.equal(topHit.submitted_by, 'tairij');
    assert.equal(topHit.reviewed_by, 'megan');
    assert.equal(topHit.content_sha256.length, 64);
  });
});

