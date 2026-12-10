const STORAGE_KEY = 'archive-knowledge-v1';
const BACKEND_URL = '/api/chunks';

function normalizeChunk(chunk, index) {
  const source = chunk.source_code || 'SOURCE';
  const section = chunk.section_title || 'Knowledge passage';
  return {
    id: `source-${chunk.chunk_id}`,
    question: `What does “${section}” explain in ${source}?`,
    answer: chunk.content || '',
    category: source,
    sourceCitation: `${chunk.source_url || ''}${chunk.section_anchor || ''}`,
    confidenceScore: chunk.review_status === 'approved' ? 0.96 : 0.72,
    createdAt: new Date().toISOString(),
    indexLabel: String(index + 1).padStart(2, '0'),
    origin: 'approved-source',
  };
}

function validEntry(input) {
  const question = String(input.question || '').trim();
  const answer = String(input.answer || '').trim();
  const category = String(input.category || '').trim();
  const sourceCitation = String(input.sourceCitation || '').trim();
  if (question.length < 8) return { error: 'Please enter a question with at least 8 characters.' };
  if (answer.length < 12) return { error: 'Please enter an answer with at least 12 characters.' };
  if (!category || !sourceCitation) return { error: 'Category and source reference are required.' };
  return { entry: { id: crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`, question, answer, category, sourceCitation, confidenceScore: 0.9, createdAt: new Date().toISOString(), origin: 'local' } };
}

export function createKnowledgeService() {
  return {
    async getEntries() {
      try {
        const response = await fetch(BACKEND_URL);
        if (!response.ok) return [];
        const data = await response.json();
        return (data.chunks || []).map(normalizeChunk);
      } catch { return []; }
    },
    async search(query, entries) {
      const terms = String(query || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
      if (!terms.length) return [];
      const unique = [...new Set(terms)];
      return entries.map((entry) => {
        const searchable = `${entry.question} ${entry.answer} ${entry.category} ${entry.sourceCitation}`.toLowerCase();
        const hits = unique.reduce((sum, term) => sum + (searchable.includes(term) ? 1 : 0), 0);
        const phrase = searchable.includes(String(query).toLowerCase()) ? .24 : 0;
        const score = Math.min(1, (hits / unique.length) * .74 + phrase + (entry.confidenceScore || 0) * .12);
        return { entry, score };
      }).filter((result) => result.score >= .18).sort((a, b) => b.score - a.score).slice(0, 6);
    },
    validate: validEntry,
    persist(entries) {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(entries)); return true; }
      catch { return false; }
    },
    loadLocal() {
      try { const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); return Array.isArray(parsed) ? parsed : null; }
      catch { return null; }
    },
    key: STORAGE_KEY,
  };
}

import { useCallback, useEffect, useState } from 'react';
export function useKnowledgeBase() {
  const [entries, setEntries] = useState([]);
  const [ready, setReady] = useState(false);
  const service = createKnowledgeService();
  useEffect(() => {
    let mounted = true;
    const initialize = async () => {
      const local = service.loadLocal();
      if (local) { if (mounted) { setEntries(local); setReady(true); } return; }
      const remote = await service.getEntries();
      if (mounted) { setEntries(remote); setReady(true); }
    };
    initialize();
    return () => { mounted = false; };
  }, []);
  const addEntry = useCallback(async (input) => {
    const result = service.validate(input);
    if (!result.entry) return { ok: false, error: result.error };
    const next = [...entries, result.entry].map((entry, index) => ({ ...entry, indexLabel: String(index + 1).padStart(2, '0') }));
    if (!service.persist(next)) return { ok: false, error: 'Could not save this entry in local storage. Check available browser storage.' };
    setEntries(next);
    return { ok: true, entry: next[next.length - 1] };
  }, [entries]);
  return { entries, ready, addEntry };
}
