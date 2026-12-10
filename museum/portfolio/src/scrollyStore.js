export const MIN_CORRIDOR_SEGMENTS = 12;
export const MIN_VIRTUAL_STOPS = 10;
export const MIN_FLIGHT_DEPTH = 120;
export const STOP_SPACING = 16;
const LOCAL_STORAGE_KEY = 'archive-custom-qa-v1';

export function normalizeChunkToExhibit(chunk, index) {
  const source = chunk.source_code || 'SOURCE';
  const section = chunk.section_title || `Artifact ${String(index + 1).padStart(2, '0')}`;
  const cleanSummary = String(chunk.content || '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();

  return {
    id: `chunk-${chunk.chunk_id}`,
    chunkId: Number(chunk.chunk_id),
    indexLabel: String(index + 1).padStart(2, '0'),
    title: section,
    question: `What does "${section}" explain in ${source}?`,
    summary: cleanSummary.slice(0, 175) + (cleanSummary.length > 175 ? '…' : ''),
    answer: chunk.content || '',
    category: source,
    reviewStatus: chunk.review_status || 'approved',
    submittedBy: chunk.submitted_by || 'contributor',
    reviewedBy: chunk.reviewed_by || null,
    checkedOn: chunk.source_checked_on || '',
    license: chunk.license || 'Open License',
    sourceCitation: `${String(chunk.source_url || '').split('#')[0]}${chunk.section_anchor || ''}`,
    confidenceScore: chunk.review_status === 'approved' ? 0.96 : 0.72,
    origin: 'postgres',
    raw: chunk,
  };
}

export function loadLocalQA() {
  try {
    const raw = JSON.parse(localStorage.getItem(LOCAL_STORAGE_KEY) || '[]');
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

export function saveLocalQA(entries) {
  try {
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(entries));
    return true;
  } catch {
    return false;
  }
}

export function buildApiHeaders(apiKey) {
  const key = String(apiKey || '').trim();
  return key
    ? { 'Content-Type': 'application/json', 'X-Editorial-Key': key }
    : { 'Content-Type': 'application/json' };
}

export async function fetchCollection(apiKey = '') {
  const custom = loadLocalQA();
  try {
    const response = await fetch('/api/chunks', { headers: buildApiHeaders(apiKey) });
    if (!response.ok) {
      return { version: '0.3.0', editorAccess: false, chunks: [], exhibits: custom };
    }
    const data = await response.json();
    const chunks = Array.isArray(data.chunks) ? data.chunks : [];
    const mapped = chunks.map(normalizeChunkToExhibit);
    const merged = [...custom, ...mapped].map((item, idx) => ({
      ...item,
      indexLabel: String(idx + 1).padStart(2, '0'),
    }));
    return {
      version: data.version || '0.3.0',
      editorAccess: Boolean(data.editorAccess),
      chunks,
      exhibits: merged,
    };
  } catch {
    return { version: '0.3.0', editorAccess: false, chunks: [], exhibits: custom };
  }
}

export async function fetchChunkDetail(chunkId, apiKey = '') {
  const response = await fetch(`/api/chunks/${Number(chunkId)}`, {
    headers: buildApiHeaders(apiKey),
  });
  if (!response.ok) return null;
  const data = await response.json();
  return data.chunk || null;
}

export async function queryAIChat(query, mode = 'vector', localEntries = []) {
  const q = String(query || '').trim();
  const terms = q.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const uniqueTerms = [...new Set(terms)];

  // Match custom user-added Q&A entries alongside backend pgvector/FTS search
  const localHits = [];
  if (uniqueTerms.length > 0 && localEntries.length > 0) {
    for (const item of localEntries) {
      const hay = `${item.question} ${item.title} ${item.answer} ${item.category} ${item.sourceCitation}`.toLowerCase();
      const matched = uniqueTerms.reduce((acc, term) => acc + (hay.includes(term) ? 1 : 0), 0);
      const ratio = matched / uniqueTerms.length;
      if (ratio >= 0.45) {
        localHits.push({
          chunk_id: item.id,
          section_title: item.title || item.question,
          source_code: item.category,
          content: item.answer,
          similarity: Math.min(0.99, 0.52 + ratio * 0.44),
          deepLink: /^https?:\/\//i.test(item.sourceCitation) ? item.sourceCitation : '#',
          sourceCitation: item.sourceCitation,
          reviewed_by: item.reviewedBy || 'local-index',
          review_status: item.reviewStatus || 'approved',
          submitted_by: item.submittedBy || 'contributor',
          license: 'Local Knowledge Entry',
          source_checked_on: item.createdAt || new Date().toISOString(),
          isLocal: true,
        });
      }
    }
  }

  let backendData = null;
  try {
    const response = await fetch('/api/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query: q, mode }),
    });
    if (response.ok) {
      backendData = await response.json();
    }
  } catch {
    backendData = null;
  }

  const primaryBlock =
    mode === 'keyword'
      ? backendData?.keyword || backendData?.vector
      : backendData?.vector || backendData?.keyword;

  const remoteHits = (primaryBlock?.hits || []).map((hit) => ({
    ...hit,
    sourceCitation: hit.deepLink || hit.source_url || '',
    isLocal: false,
  }));

  const combined = [...localHits, ...remoteHits].slice(0, 4);
  const hasInsufficient = combined.length === 0 || (localHits.length === 0 && Boolean(primaryBlock?.insufficientEvidence));

  return {
    hits: combined,
    insufficientEvidence: hasInsufficient,
    modeUsed: mode === 'keyword' ? 'Exact Match' : 'Meaning Search',
    topScore: combined[0]?.similarity ?? null,
  };
}

export async function reviewChunkStatus(chunkId, status, reviewerHandle, apiKey = '') {
  const response = await fetch('/api/review', {
    method: 'POST',
    headers: buildApiHeaders(apiKey),
    body: JSON.stringify({ chunkId: Number(chunkId), status, reviewerHandle }),
  });
  const data = await response.json();
  return { ok: response.ok, status: response.status, data };
}
