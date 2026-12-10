import test from 'node:test';
import assert from 'node:assert/strict';
import { ContentStorage } from '../src/db/storage.js';
import { createAppServer } from '../src/server.js';

test('IS-373 Improve Stage Regression Checks: URL Fragment Canonicalization & Direct Citation Provenance Lookup', async (t) => {
  const storage = new ContentStorage({ connectionString: '', dataDir: 'memory://' });
  await storage.initSchema();
  const EDITORIAL_KEY = 'improve-regression-key';
  const server = createAppServer({ storage, editorialApiKey: EDITORIAL_KEY });

  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    await storage.close();
  });

  const authHeaders = {
    'Content-Type': 'application/json',
    'X-Editorial-Key': EDITORIAL_KEY,
  };

  await t.test('Improve Regression 1: Same URL with different #fragment or trailing slash is caught as duplicate (HTTP 409)', async () => {
    const first = await fetch(`${baseUrl}/api/ingest`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        sourceCode: 'SRC-CANON',
        sourceUrl: 'https://github.com/pgvector/pgvector/#readme',
        title: 'pgvector Canonical URL Test',
        license: 'PostgreSQL License',
        submittedBy: 'tairij',
        markdownText: '## Querying\nGet the nearest neighbors to a vector using the cosine distance operator <=>.',
      }),
    });
    assert.equal(first.status, 201);
    const firstJson = await first.json();
    assert.equal(firstJson.sourceUrl, 'https://github.com/pgvector/pgvector');

    // Re-submit same page with different #fragment (`#querying` instead of `/#readme`) and edited prose
    const variant = await fetch(`${baseUrl}/api/ingest`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        sourceCode: 'SRC-CANON-2',
        sourceUrl: 'https://github.com/pgvector/pgvector#querying',
        title: 'pgvector Fragment Variant',
        license: 'PostgreSQL License',
        submittedBy: 'tairij',
        markdownText: '## Querying\nSlightly paraphrased body that would otherwise bypass SHA-256.',
      }),
    });
    assert.equal(variant.status, 409);
    const variantJson = await variant.json();
    assert.match(variantJson.error, /duplicate source_url/);
  });

  await t.test('Improve Regression 2: GET /api/chunks/:id hides unapproved drafts (404) from visitors, then serves full provenance & deepLink once approved', async () => {
    // Public visitor cannot fetch pending chunk #1 directly
    const beforeApprove = await fetch(`${baseUrl}/api/chunks/1`);
    assert.equal(beforeApprove.status, 404);

    // Distinct reviewer ('megan') approves chunk #1
    const rev = await fetch(`${baseUrl}/api/review`, {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ chunkId: 1, status: 'approved', reviewerHandle: 'megan' }),
    });
    assert.equal(rev.status, 200);

    // On retry, public visitor fetches chunk #1 provenance directly
    const afterApprove = await fetch(`${baseUrl}/api/chunks/1`);
    assert.equal(afterApprove.status, 200);
    const { chunk } = await afterApprove.json();
    assert.equal(chunk.source_code, 'SRC-CANON');
    assert.equal(chunk.reviewed_by, 'megan');
    assert.equal(chunk.deepLink, 'https://github.com/pgvector/pgvector#querying');
  });

  await t.test('Improve Regression 3: GET / and /portfolio/ serve the Archive 3D Scrollytelling UI and its assets', async () => {
    const homeResp = await fetch(`${baseUrl}/`);
    assert.equal(homeResp.status, 200);
    const html = await homeResp.text();
    assert.match(html, /Archive — A Museum of Living Knowledge/);
    assert.match(html, /<div id="root"><\/div>/);

    const scriptMatch = html.match(/src="(\/assets\/[^"]+\.js)"/);
    assert.ok(scriptMatch, 'Expected built JS asset reference in index.html');
    const assetResp = await fetch(`${baseUrl}${scriptMatch[1]}`);
    assert.equal(assetResp.status, 200);

    const portfolioResp = await fetch(`${baseUrl}/portfolio/`);
    assert.equal(portfolioResp.status, 200);
  });
});

