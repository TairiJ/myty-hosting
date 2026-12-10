import { pipeline, env } from '@huggingface/transformers';

// Cache model weights inside project .cache for reproducible runs
env.cacheDir = './.cache/transformers';

export const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || 'Xenova/all-MiniLM-L6-v2';
export const EMBEDDING_DIMS = 384;

let extractorPromise = null;

async function getExtractor() {
  if (!extractorPromise) {
    extractorPromise = pipeline('feature-extraction', EMBEDDING_MODEL, {
      dtype: 'fp32',
    });
  }
  return extractorPromise;
}

/**
 * Generates a normalized 384-dim semantic embedding vector using open-source MiniLM.
 * Stays well below pgvector's 2,000-dimension standard HNSW index limit.
 */
export async function embedText(text) {
  const clean = String(text || '').trim();
  if (!clean) {
    throw new Error('Cannot embed empty text.');
  }
  const extractor = await getExtractor();
  const output = await extractor(clean, { pooling: 'mean', normalize: true });
  const values = Array.from(output.data);
  if (values.length !== EMBEDDING_DIMS) {
    throw new Error(`Expected ${EMBEDDING_DIMS} embedding dims, got ${values.length}`);
  }
  return values;
}

export async function embedBatch(texts) {
  const results = [];
  for (const t of texts) {
    results.push(await embedText(t));
  }
  return results;
}

export function toPgVectorLiteral(vec) {
  if (!Array.isArray(vec) || vec.length !== EMBEDDING_DIMS) {
    throw new Error(`Invalid vector length: expected ${EMBEDDING_DIMS}`);
  }
  return `[${vec.map((n) => Number(n).toFixed(7)).join(',')}]`;
}

