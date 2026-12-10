import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { PGlite } from '@electric-sql/pglite';
import { vector } from '@electric-sql/pglite/vector';
import { chunkMarkdownBySections } from './chunker.js';
import { embedBatch, embedText, toPgVectorLiteral } from './embedder.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA_SQL_PATH = path.resolve(__dirname, '../../sql/schema.sql');

export const RELEASE_VERSION = '0.3.0';

// Permitted domains from README Section 3 (US-1 allowlist contract reviewed by Lukas)
export const PERMITTED_DOMAINS = new Set([
  'github.com',
  'raw.githubusercontent.com',
  'www.postgresql.org',
  'postgresql.org',
  'docs.python.org',
  'arxiv.org',
]);

export const VALID_REVIEW_STATUSES = new Set(['pending', 'approved', 'flagged']);

export function computeSha256(content) {
  return crypto.createHash('sha256').update(String(content), 'utf8').digest('hex');
}

export function validatePermittedUrl(rawUrl) {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) {
    throw new Error('Invalid input: sourceUrl is required.');
  }
  let parsed;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL format: ${rawUrl}`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`Unsupported URL protocol: ${parsed.protocol}`);
  }
  const domain = parsed.hostname.toLowerCase();
  if (!PERMITTED_DOMAINS.has(domain)) {
    throw new Error(
      `Disallowed domain '${domain}'. Only permitted open-license domains are allowed: ${[...PERMITTED_DOMAINS].join(', ')}`
    );
  }
  // Canonicalize duplicate key: strip URL #fragment and trailing slash (except root '/')
  // so '#readme' vs '#querying' on the same document cannot bypass UNIQUE(source_url).
  parsed.hash = '';
  let canonicalPath = parsed.pathname.replace(/\/+$/, '');
  if (!canonicalPath) canonicalPath = '';
  const canonicalUrl = `${parsed.protocol}//${domain}${canonicalPath}${parsed.search}`;
  return { normalizedUrl: canonicalUrl, domain };
}

export function validateTeamHandle(handle, fieldName = 'submitted_by') {
  const clean = String(handle || '').trim();
  if (!clean) {
    throw new Error(`Invalid input: ${fieldName} team handle is required.`);
  }
  if (clean.includes('@')) {
    throw new Error(`Private-data protection: ${fieldName} must be a public GitHub handle, never an email address.`);
  }
  if (!/^[a-zA-Z0-9_-]{2,39}$/.test(clean)) {
    throw new Error(`Invalid input: ${fieldName} '${clean}' must be a valid GitHub handle (2-39 alphanumeric/_/- chars).`);
  }
  return clean.toLowerCase();
}

/**
 * Unified PostgreSQL + pgvector Storage Engine (Checked Release v0.3.0 — US-2 Owner: Lukas Presti).
 */
export class ContentStorage {
  constructor({ connectionString = process.env.DATABASE_URL, dataDir = './.pglite-data' } = {}) {
    this.connectionString = connectionString || '';
    this.dataDir = dataDir;
    this.pool = null;
    this.pglite = null;
    this.backendLabel = this.connectionString
      ? 'postgresql-pg (Docker / Managed Postgres + pgvector)'
      : `pglite-pgvector (${dataDir})`;
  }

  async connect() {
    if (this.pool || this.pglite) return;
    if (this.connectionString) {
      this.pool = new pg.Pool({ connectionString: this.connectionString });
    } else {
      this.pglite = await PGlite.create({
        dataDir: this.dataDir,
        extensions: { vector },
      });
    }
  }

  async query(sql, params = []) {
    await this.connect();
    if (this.pool) {
      return this.pool.query(sql, params);
    }
    return this.pglite.query(sql, params);
  }

  async exec(sql) {
    await this.connect();
    if (this.pool) {
      return this.pool.query(sql);
    }
    return this.pglite.exec(sql);
  }

  async initSchema() {
    const ddl = await fs.readFile(SCHEMA_SQL_PATH, 'utf8');
    await this.exec(ddl);
  }

  async close() {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
    if (this.pglite) {
      await this.pglite.close();
      this.pglite = null;
    }
  }

  /**
   * Ingests a permitted source document into `sources` + `source_chunks` (status = 'pending').
   */
  async ingestDocument({
    sourceCode,
    sourceUrl,
    title,
    author = null,
    license,
    sourceCheckedOn = '2026-12-08',
    submittedBy,
    markdownText,
    hasTranscript = false,
    maxTokens = 450,
    overlapTokens = 70,
  }) {
    const { normalizedUrl, domain } = validatePermittedUrl(sourceUrl);
    const safeHandle = validateTeamHandle(submittedBy, 'submitted_by');
    const cleanCode = String(sourceCode || '').trim();
    const cleanTitle = String(title || '').trim();
    const cleanLicense = String(license || '').trim();
    const cleanMd = String(markdownText || '').trim();

    if (!cleanCode) throw new Error('Invalid input: sourceCode is required (e.g. SRC-02).');
    if (!cleanTitle) throw new Error('Invalid input: title is required.');
    if (!cleanLicense) throw new Error('Invalid input: verified license string is required before ingestion.');
    if (cleanMd.length < 10) {
      throw new Error('Invalid input: markdownText must contain at least 10 characters of permitted source content.');
    }

    const contentSha256 = computeSha256(cleanMd);

    // Check duplicate URL, SHA-256, or source_code before embedding
    const dupCheck = await this.query(
      `SELECT id, source_code, source_url,
              (source_url = $1) AS same_url,
              (content_sha256 = $2) AS same_hash,
              (source_code = $3) AS same_code
       FROM sources
       WHERE source_url = $1 OR content_sha256 = $2 OR source_code = $3
       LIMIT 1`,
      [normalizedUrl, contentSha256, cleanCode]
    );
    if (dupCheck.rows.length > 0) {
      const existing = dupCheck.rows[0];
      const reason = existing.same_url
        ? 'duplicate source_url'
        : existing.same_hash
          ? 'duplicate content_sha256'
          : 'duplicate source_code';
      const err = new Error(
        `Duplicate source rejected (${reason} matches existing ${existing.source_code}: ${existing.source_url})`
      );
      err.code = 'DUPLICATE_SOURCE';
      throw err;
    }

    const chunks = chunkMarkdownBySections(cleanMd, { maxTokens, overlapTokens });
    const embeddings = await embedBatch(
      chunks.map((c) => `Section: ${c.sectionTitle}\n${c.content}`)
    );

    await this.exec('BEGIN');
    try {
      const srcRes = await this.query(
        `INSERT INTO sources (
           source_code, source_url, domain, title, author, license,
           source_checked_on, content_sha256, has_transcript, submitted_by, review_status
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'pending')
         RETURNING id, source_code, source_url, submitted_by, review_status`,
        [
          cleanCode,
          normalizedUrl,
          domain,
          cleanTitle,
          author,
          cleanLicense,
          sourceCheckedOn,
          contentSha256,
          Boolean(hasTranscript),
          safeHandle,
        ]
      );
      const sourceRow = srcRes.rows[0];

      for (let i = 0; i < chunks.length; i++) {
        const ch = chunks[i];
        const vecLiteral = toPgVectorLiteral(embeddings[i]);
        await this.query(
          `INSERT INTO source_chunks (
             source_id, chunk_index, section_title, section_anchor,
             content, token_count, embedding, review_status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7::vector, 'pending')`,
          [
            sourceRow.id,
            ch.chunkIndex,
            ch.sectionTitle,
            ch.sectionAnchor,
            ch.content,
            ch.tokenCount,
            vecLiteral,
          ]
        );
      }
      await this.exec('COMMIT');
      return {
        sourceId: Number(sourceRow.id),
        sourceCode: sourceRow.source_code,
        sourceUrl: sourceRow.source_url,
        submittedBy: sourceRow.submitted_by,
        reviewStatus: sourceRow.review_status,
        chunksInserted: chunks.length,
        contentSha256,
      };
    } catch (err) {
      await this.exec('ROLLBACK');
      throw err;
    }
  }

  /**
   * Transitions a chunk between 'pending', 'approved', and 'flagged' with strict
   * separation-of-duty enforcement (reviewerHandle MUST differ from sources.submitted_by).
   */
  async setChunkReviewStatus(chunkId, status, reviewerHandle = 'megan') {
    if (!Number.isInteger(Number(chunkId)) || Number(chunkId) <= 0) {
      throw new Error('Invalid input: chunkId must be a positive integer.');
    }
    if (!VALID_REVIEW_STATUSES.has(status)) {
      throw new Error(`Invalid input: status '${status}' must be one of pending, approved, flagged.`);
    }
    const safeReviewer = validateTeamHandle(reviewerHandle, 'reviewed_by');

    const lookup = await this.query(
      `SELECT c.id, c.source_id, s.source_code, s.submitted_by
       FROM source_chunks c
       JOIN sources s ON s.id = c.source_id
       WHERE c.id = $1`,
      [Number(chunkId)]
    );
    if (lookup.rows.length === 0) {
      throw new Error(`Invalid input: chunkId ${chunkId} does not exist.`);
    }
    const parent = lookup.rows[0];
    if (parent.submitted_by.toLowerCase() === safeReviewer) {
      const err = new Error(
        `Separation-of-duty violation: '${safeReviewer}' submitted ${parent.source_code} and cannot self-review their own submission. A distinct teammate reviewer is required.`
      );
      err.code = 'SELF_REVIEW_FORBIDDEN';
      throw err;
    }

    const res = await this.query(
      `UPDATE source_chunks
       SET review_status = $2::review_status,
           reviewed_by = $3,
           reviewed_at = now()
       WHERE id = $1
       RETURNING id, source_id, chunk_index, section_title, review_status, reviewed_by, reviewed_at`,
      [Number(chunkId), status, safeReviewer]
    );
    return res.rows[0] || null;
  }

  async approveSourceWithEditorialGate(
    sourceId,
    { reviewerHandle = 'megan', flaggedChunkIndices = [] } = {}
  ) {
    const safeReviewer = validateTeamHandle(reviewerHandle, 'reviewed_by');
    const srcLookup = await this.query(
      `SELECT id, source_code, submitted_by FROM sources WHERE id = $1`,
      [sourceId]
    );
    if (srcLookup.rows.length === 0) {
      throw new Error(`Source id=${sourceId} not found.`);
    }
    if (srcLookup.rows[0].submitted_by.toLowerCase() === safeReviewer) {
      const err = new Error(
        `Separation-of-duty violation: '${safeReviewer}' submitted ${srcLookup.rows[0].source_code} and cannot self-approve it.`
      );
      err.code = 'SELF_REVIEW_FORBIDDEN';
      throw err;
    }

    await this.query(
      `UPDATE sources
       SET review_status = 'approved',
           reviewed_by = $2,
           reviewed_at = now()
       WHERE id = $1`,
      [sourceId, safeReviewer]
    );
    await this.query(
      `UPDATE source_chunks
       SET review_status = CASE
             WHEN chunk_index = ANY($2::int[]) THEN 'flagged'::review_status
             ELSE 'approved'::review_status
           END,
           reviewed_by = $3,
           reviewed_at = now()
       WHERE source_id = $1`,
      [sourceId, flaggedChunkIndices, safeReviewer]
    );
  }

  /**
   * Chosen Retrieval Approach: pgvector semantic cosine similarity over APPROVED chunks only.
   */
  async searchVectorApproved(
    queryText,
    { topK = 3, minSimilarity = process.env.LIGHTWEIGHT_EMBEDDER === '1' ? 0.14 : 0.30 } = {}
  ) {
    const cleanQ = String(queryText || '').trim();
    if (!cleanQ) {
      throw new Error('Invalid input: query cannot be empty.');
    }
    const qVec = await embedText(cleanQ);
    const vecLit = toPgVectorLiteral(qVec);

    const res = await this.query(
      `SELECT
         c.id AS chunk_id,
         c.chunk_index,
         c.section_title,
         c.section_anchor,
         c.content,
         c.token_count,
         c.review_status,
         c.reviewed_by,
         s.id AS source_id,
         s.source_code,
         s.source_url,
         s.title AS source_title,
         s.license,
         s.content_sha256,
         s.submitted_by,
         ROUND((1 - (c.embedding <=> $1::vector))::numeric, 4) AS similarity
       FROM source_chunks c
       JOIN sources s ON s.id = c.source_id
       WHERE c.review_status = 'approved'
       ORDER BY c.embedding <=> $1::vector ASC
       LIMIT $2`,
      [vecLit, topK]
    );

    const hits = res.rows.map((r) => ({
      ...r,
      chunk_id: Number(r.chunk_id),
      source_id: Number(r.source_id),
      similarity: Number(r.similarity),
      citationLabel: `[${r.source_code} §${r.section_title}]`,
      deepLink: `${r.source_url.split('#')[0]}${r.section_anchor}`,
    }));

    const topScore = hits.length > 0 ? hits[0].similarity : 0;
    const insufficientEvidence = hits.length === 0 || topScore < minSimilarity;

    return {
      mode: 'pgvector-cosine',
      version: RELEASE_VERSION,
      query: cleanQ,
      insufficientEvidence,
      topScore,
      minSimilarity,
      hits: insufficientEvidence ? [] : hits,
      rawCandidateTopScore: topScore,
    };
  }

  /**
   * Meaningful Alternative Baseline: PostgreSQL Full-Text Keyword Search (`tsvector` + `ts_rank_cd`).
   */
  async searchKeywordApproved(queryText, { topK = 3 } = {}) {
    const cleanQ = String(queryText || '').trim();
    if (!cleanQ) {
      throw new Error('Invalid input: query cannot be empty.');
    }
    const res = await this.query(
      `SELECT
         c.id AS chunk_id,
         c.chunk_index,
         c.section_title,
         c.section_anchor,
         c.content,
         c.review_status,
         c.reviewed_by,
         s.id AS source_id,
         s.source_code,
         s.source_url,
         s.title AS source_title,
         s.license,
         s.submitted_by,
         ROUND(ts_rank_cd(c.content_tsv, websearch_to_tsquery('english', $1))::numeric, 4) AS rank_score
       FROM source_chunks c
       JOIN sources s ON s.id = c.source_id
       WHERE c.review_status = 'approved'
         AND c.content_tsv @@ websearch_to_tsquery('english', $1)
       ORDER BY rank_score DESC
       LIMIT $2`,
      [cleanQ, topK]
    );

    const hits = res.rows.map((r) => ({
      ...r,
      chunk_id: Number(r.chunk_id),
      source_id: Number(r.source_id),
      rank_score: Number(r.rank_score),
      citationLabel: `[${r.source_code} §${r.section_title}]`,
      deepLink: `${r.source_url.split('#')[0]}${r.section_anchor}`,
    }));

    return {
      mode: 'postgres-keyword-fts',
      version: RELEASE_VERSION,
      query: cleanQ,
      insufficientEvidence: hits.length === 0,
      topScore: hits.length > 0 ? hits[0].rank_score : 0,
      hits,
    };
  }

  async runProvenanceAudit() {
    const auditRes = await this.query(`
      SELECT
        COUNT(*)::int AS total_chunks,
        COUNT(*) FILTER (
          WHERE s.source_url IS NULL
             OR s.license IS NULL
             OR c.section_title IS NULL
             OR c.section_anchor IS NULL
        )::int AS missing_provenance,
        COALESCE(
          ROUND(
            100.0 * COUNT(*) FILTER (
              WHERE s.source_url IS NOT NULL
                AND s.license IS NOT NULL
                AND c.section_title IS NOT NULL
                AND c.section_anchor IS NULL IS FALSE
            ) / NULLIF(COUNT(*), 0),
            2
          ),
          0
        ) AS provenance_completeness_pct,
        MIN(vector_dims(c.embedding))::int AS min_dims,
        MAX(vector_dims(c.embedding))::int AS max_dims
      FROM source_chunks c
      JOIN sources s ON s.id = c.source_id
    `);

    const stateRes = await this.query(`
      SELECT c.review_status, COUNT(*)::int AS count
      FROM source_chunks c
      GROUP BY c.review_status
      ORDER BY c.review_status
    `);

    return {
      version: RELEASE_VERSION,
      backend: this.backendLabel,
      ...auditRes.rows[0],
      provenance_completeness_pct: Number(auditRes.rows[0].provenance_completeness_pct),
      statusBreakdown: stateRes.rows,
    };
  }

  /**
   * Lists chunks joined with source metadata.
   * Public visitors (`includeUnapproved = false`) ONLY receive `review_status = 'approved'` rows
   * so `pending` and `flagged` drafts remain strictly private.
   */
  async listChunksWithSources({ includeUnapproved = false } = {}) {
    const whereClause = includeUnapproved ? '' : `WHERE c.review_status = 'approved'`;
    const res = await this.query(`
      SELECT
        c.id AS chunk_id,
        c.chunk_index,
        c.section_title,
        c.section_anchor,
        c.token_count,
        c.review_status,
        c.reviewed_by,
        c.reviewed_at,
        c.content,
        vector_dims(c.embedding)::int AS vector_dims,
        s.id AS source_id,
        s.source_code,
        s.source_url,
        s.title AS source_title,
        s.license,
        s.content_sha256,
        s.submitted_by,
        s.source_checked_on
      FROM source_chunks c
      JOIN sources s ON s.id = c.source_id
      ${whereClause}
      ORDER BY s.id ASC, c.chunk_index ASC
    `);
    return res.rows;
  }

  /**
   * Direct single-chunk provenance lookup (`GET /api/chunks/:id`).
   * Enforces visitor privacy: unapproved (`pending` / `flagged`) chunks return null to public visitors.
   */
  async getChunkProvenanceById(chunkId, { includeUnapproved = false } = {}) {
    if (!Number.isInteger(Number(chunkId)) || Number(chunkId) <= 0) {
      throw new Error('Invalid input: chunkId must be a positive integer.');
    }
    const statusFilter = includeUnapproved ? '' : `AND c.review_status = 'approved'`;
    const res = await this.query(
      `SELECT
         c.id AS chunk_id,
         c.chunk_index,
         c.section_title,
         c.section_anchor,
         c.token_count,
         c.review_status,
         c.reviewed_by,
         c.reviewed_at,
         c.content,
         vector_dims(c.embedding)::int AS vector_dims,
         s.id AS source_id,
         s.source_code,
         s.source_url,
         s.title AS source_title,
         s.license,
         s.content_sha256,
         s.submitted_by,
         s.source_checked_on
       FROM source_chunks c
       JOIN sources s ON s.id = c.source_id
       WHERE c.id = $1 ${statusFilter}
       LIMIT 1`,
      [Number(chunkId)]
    );
    if (res.rows.length === 0) return null;
    const row = res.rows[0];
    return {
      ...row,
      chunk_id: Number(row.chunk_id),
      source_id: Number(row.source_id),
      deepLink: `${row.source_url.split('#')[0]}${row.section_anchor}`,
    };
  }
}
