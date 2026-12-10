export const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL || 'Xenova/all-MiniLM-L6-v2';
export const EMBEDDING_DIMS = 384;

let extractorPromise = null;

async function getExtractor() {
  if (!extractorPromise) {
    const { pipeline, env } = await import('@huggingface/transformers');
    // Cache model weights inside project .cache for reproducible runs
    env.cacheDir = './.cache/transformers';
    extractorPromise = pipeline('feature-extraction', EMBEDDING_MODEL, {
      dtype: 'fp32',
    });
  }
  return extractorPromise;
}

function hashToken(str, seed = 2166136261) {
  let h = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h;
}

const STOPWORDS = new Set([
  'a', 'an', 'and', 'are', 'as', 'at', 'be', 'by', 'for', 'from', 'how', 'i', 'in',
  'is', 'it', 'of', 'on', 'or', 'the', 'this', 'to', 'what', 'when', 'where', 'which',
  'who', 'why', 'with', 'you', 'your',
]);

function stemWord(w) {
  for (const suf of ['ing', 'ed', 'ly', 'es', 's']) {
    if (w.length > suf.length + 2 && w.endsWith(suf)) return w.slice(0, -suf.length);
  }
  return w;
}

function lightweightEmbed(clean) {
  const vec = new Float64Array(EMBEDDING_DIMS);
  const words = clean
    .toLowerCase()
    .replace(/[^a-z0-9_]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter((w) => w.length > 1 && !STOPWORDS.has(w))
    .map(stemWord);
  const seen = new Set();
  const isHeadingDoc = clean.startsWith('#');
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const features = [w];
    if (i + 1 < words.length) features.push(`${w}_${words[i + 1]}`);
    const weight = isHeadingDoc && i < 3 ? 3 : 1;
    for (const feat of features) {
      if (seen.has(feat)) continue;
      seen.add(feat);
      const idx = hashToken(feat, 2166136261) % EMBEDDING_DIMS;
      const sign = (hashToken(feat, 16777619) & 1) === 0 ? 1 : -1;
      vec[idx] += sign * weight;
    }
  }
  let norm = 0;
  for (let i = 0; i < EMBEDDING_DIMS; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm) || 1;
  const out = new Array(EMBEDDING_DIMS);
  for (let i = 0; i < EMBEDDING_DIMS; i++) out[i] = vec[i] / norm;
  return out;
}

/**
 * Generates a normalized 384-dim semantic embedding vector using open-source MiniLM
 * (or a zero-overhead hashed 384-dim vector when LIGHTWEIGHT_EMBEDDER=1 on 512MB hosts).
 */
export async function embedText(text) {
  const clean = String(text || '').trim();
  if (!clean) {
    throw new Error('Cannot embed empty text.');
  }
  if (process.env.LIGHTWEIGHT_EMBEDDER === '1') {
    return lightweightEmbed(clean);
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

