import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ContentStorage, PERMITTED_DOMAINS, RELEASE_VERSION } from './db/storage.js';
import { EMBEDDING_DIMS, EMBEDDING_MODEL } from './db/embedder.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PGVECTOR_README_PATH = path.resolve(__dirname, '../data/sources/pgvector-readme.md');
const MUSEUM_HTML_PATH = path.resolve(__dirname, './museum.html');
const PORTFOLIO_DIST_PATH = path.resolve(__dirname, '../public/portfolio');

export async function ensureSeeded(storage) {
  await storage.initSchema();
  const existing = await storage.query(`SELECT id FROM sources WHERE source_code = 'SRC-01'`);
  if (existing.rows.length === 0) {
    const md = await fs.readFile(PGVECTOR_README_PATH, 'utf8');
    const result = await storage.ingestDocument({
      sourceCode: 'SRC-01', sourceUrl: 'https://github.com/pgvector/pgvector#readme',
      title: 'pgvector: Open-Source Vector Similarity Search for Postgres',
      author: 'Andrew Kane & pgvector contributors', license: 'PostgreSQL License',
      sourceCheckedOn: '2026-12-08', submittedBy: 'tairij', markdownText: md,
    });
    await storage.approveSourceWithEditorialGate(result.sourceId, { reviewerHandle: 'megan' });
  }
}

function sendJson(res, status, payload) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(payload));
}

async function readJsonBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  const raw = Buffer.concat(chunks).toString('utf8');
  if (!raw.trim()) return {};
  try { return JSON.parse(raw); }
  catch {
    const error = new Error('Invalid input: malformed JSON request body.');
    error.statusCode = 400;
    throw error;
  }
}

function hasEditorialPermission(req, expectedKey) {
  if (!expectedKey) return false;
  const provided = Buffer.from(String(req.headers['x-editorial-key'] || ''));
  const expected = Buffer.from(String(expectedKey));
  return provided.length === expected.length && crypto.timingSafeEqual(provided, expected);
}

const MIME_TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };
async function servePortfolio(req, res, pathname) {
  if (req.method !== 'GET') return false;

  const isRoot = pathname === '/';
  const isPortfolioRoute = pathname === '/portfolio' || pathname.startsWith('/portfolio/');
  const isAssetRoute = pathname.startsWith('/assets/');
  if (!isRoot && !isPortfolioRoute && !isAssetRoute) return false;

  let requested;
  if (isRoot || pathname === '/portfolio' || pathname === '/portfolio/') {
    requested = 'index.html';
  } else if (pathname.startsWith('/portfolio/')) {
    requested = pathname.slice('/portfolio/'.length);
  } else {
    requested = pathname.slice('/'.length);
  }

  try { requested = decodeURIComponent(requested); } catch { res.writeHead(400).end('Bad path'); return true; }
  const filePath = path.resolve(PORTFOLIO_DIST_PATH, requested);
  if (!filePath.startsWith(PORTFOLIO_DIST_PATH + path.sep) && filePath !== PORTFOLIO_DIST_PATH) {
    res.writeHead(403).end('Forbidden');
    return true;
  }
  try {
    const content = await fs.readFile(filePath);
    res.writeHead(200, { 'Content-Type': MIME_TYPES[path.extname(filePath)] || 'application/octet-stream', 'Cache-Control': path.extname(filePath) === '.html' ? 'no-cache' : 'public, max-age=31536000, immutable' });
    res.end(content);
    return true;
  } catch {
    if (isRoot) return false;
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Portfolio build not found. Run `cd portfolio && npm install && npm run build`.');
    return true;
  }
}

export function createAppServer({ storage, editorialApiKey = process.env.EDITORIAL_API_KEY || 'is373-dev-editorial-key' } = {}) {
  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      if (await servePortfolio(req, res, url.pathname)) return;
      if (req.method === 'GET' && url.pathname === '/') {
        const html = await fs.readFile(MUSEUM_HTML_PATH, 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); return;
      }
      if (req.method === 'GET' && (url.pathname === '/api/version' || url.pathname === '/api/health')) {
        sendJson(res, 200, {
          name: 'is373-group-content-system', version: RELEASE_VERSION, stage: 'Checked Release',
          backend: storage.backendLabel, embeddingModel: EMBEDDING_MODEL, embeddingDims: EMBEDDING_DIMS,
          permittedDomains: [...PERMITTED_DOMAINS], storedTables: ['sources', 'source_chunks'],
          permissions: {
            publicVisitor: ['GET /', 'GET /portfolio', 'GET /api/version', 'GET /api/audit', 'GET /api/chunks (approved only)', 'POST /api/search'],
            contributorWithEditorialKey: ['POST /api/ingest (creates pending source_chunks)'],
            distinctReviewerWithEditorialKey: ['POST /api/review (approves/flags chunks where reviewerHandle != submitted_by)'],
          },
        }); return;
      }
      if (req.method === 'GET' && url.pathname === '/api/audit') { sendJson(res, 200, await storage.runProvenanceAudit()); return; }
      if (req.method === 'GET' && url.pathname === '/api/chunks') {
        const editorAccess = hasEditorialPermission(req, editorialApiKey);
        const chunks = await storage.listChunksWithSources({ includeUnapproved: editorAccess });
        sendJson(res, 200, { version: RELEASE_VERSION, editorAccess, chunks }); return;
      }
      const chunkMatch = req.method === 'GET' && url.pathname.match(/^\/api\/chunks\/(\d+)$/);
      if (chunkMatch) {
        const chunk = await storage.getChunkProvenanceById(Number(chunkMatch[1]), { includeUnapproved: hasEditorialPermission(req, editorialApiKey) });
        if (!chunk) { sendJson(res, 404, { error: 'Chunk not found or not yet approved for public viewing.' }); return; }
        sendJson(res, 200, { version: RELEASE_VERSION, chunk }); return;
      }
      if (req.method === 'POST' && url.pathname === '/api/search') {
        const { query, mode = 'both' } = await readJsonBody(req); const result = { version: RELEASE_VERSION };
        if (mode === 'vector' || mode === 'both') result.vector = await storage.searchVectorApproved(query, { topK: 3 });
        if (mode === 'keyword' || mode === 'both') result.keyword = await storage.searchKeywordApproved(query, { topK: 3 });
        sendJson(res, 200, result); return;
      }
      if (req.method === 'POST' && url.pathname === '/api/ingest') {
        if (!hasEditorialPermission(req, editorialApiKey)) { sendJson(res, 403, { error: 'Permission denied: valid X-Editorial-Key header is required to ingest sources. Public visitors have read-only access to approved items.' }); return; }
        sendJson(res, 201, await storage.ingestDocument(await readJsonBody(req))); return;
      }
      if (req.method === 'POST' && url.pathname === '/api/review') {
        if (!hasEditorialPermission(req, editorialApiKey)) { sendJson(res, 403, { error: 'Permission denied: valid X-Editorial-Key header is required for editorial review transitions.' }); return; }
        const { chunkId, status, reviewerHandle } = await readJsonBody(req);
        sendJson(res, 200, { updated: await storage.setChunkReviewStatus(Number(chunkId), status, reviewerHandle) }); return;
      }
      sendJson(res, 404, { error: 'Not found' });
    } catch (error) {
      const status = error.code === 'DUPLICATE_SOURCE' ? 409 : error.code === 'SELF_REVIEW_FORBIDDEN' ? 403 : error.statusCode || 400;
      sendJson(res, status, { error: error.message, code: error.code || 'BAD_REQUEST' });
    }
  });
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const port = Number(process.env.PORT || 8000);
  const storage = new ContentStorage();
  storage.initSchema()
    .then(() => {
      createAppServer({ storage }).listen(port, '0.0.0.0', () => {
        console.log(`IS-373 Group Content System v${RELEASE_VERSION} running at http://0.0.0.0:${port}`);
      });
      ensureSeeded(storage).catch((error) => {
        console.error('Background seeding warning:', error);
      });
    })
    .catch((error) => {
      console.error('Failed to start server:', error);
      process.exit(1);
    });
}
