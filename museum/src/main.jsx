import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas, useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { createKnowledgeService, useKnowledgeBase } from './knowledgeBase.js';
import './style.css';

const KnowledgeContext = createContext(null);
const useKnowledge = () => useContext(KnowledgeContext);
const spacing = 18;
const clamp = (n, min, max) => Math.min(max, Math.max(min, n));
const safeText = (value, limit = 80) => String(value || '').replace(/\s+/g, ' ').slice(0, limit);

function makeTunnel(width, height, length) {
  const vertices = [];
  const add = (a, b) => vertices.push(...a, ...b);
  const divisionsX = 12, divisionsY = 8, divisionsZ = Math.max(12, Math.ceil(length / 3));
  for (let i = 0; i <= divisionsX; i++) {
    const x = -width / 2 + width * i / divisionsX;
    add([x, -height / 2, 0], [x, height / 2, 0]);
    add([x, -height / 2, 0], [x, -height / 2, -length]);
    add([x, height / 2, 0], [x, height / 2, -length]);
  }
  for (let i = 0; i <= divisionsY; i++) {
    const y = -height / 2 + height * i / divisionsY;
    add([-width / 2, y, 0], [width / 2, y, 0]);
    add([-width / 2, y, 0], [-width / 2, y, -length]);
    add([width / 2, y, 0], [width / 2, y, -length]);
  }
  for (let i = 0; i <= divisionsZ; i++) {
    const z = -length * i / divisionsZ;
    add([-width / 2, -height / 2, z], [width / 2, -height / 2, z]);
    add([-width / 2, height / 2, z], [width / 2, height / 2, z]);
    add([-width / 2, -height / 2, z], [-width / 2, height / 2, z]);
    add([width / 2, -height / 2, z], [width / 2, height / 2, z]);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  return geometry;
}

function makeCardTexture(entry, index) {
  const canvas = document.createElement('canvas');
  canvas.width = 768; canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#091011'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.strokeStyle = '#00e9d0'; ctx.globalAlpha = .25; ctx.lineWidth = 2;
  for (let x = 20; x < canvas.width; x += 32) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, canvas.height); ctx.stroke(); }
  for (let y = 16; y < canvas.height; y += 32) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(canvas.width, y); ctx.stroke(); }
  ctx.globalAlpha = 1;
  ctx.fillStyle = '#00e9d0'; ctx.font = '500 22px monospace'; ctx.fillText(`NODE // ${String(index + 1).padStart(2, '0')}`, 42, 58);
  ctx.fillStyle = '#a8b7b3'; ctx.font = '18px monospace'; ctx.fillText(safeText(entry.category || 'KNOWLEDGE', 42).toUpperCase(), 42, 92);
  ctx.strokeStyle = '#ffffff55'; ctx.beginPath(); ctx.moveTo(42, 118); ctx.lineTo(726, 118); ctx.stroke();
  ctx.fillStyle = '#f2f6f5'; ctx.font = 'bold 31px sans-serif';
  const lines = wrapText(ctx, entry.question, 680, 3);
  lines.forEach((line, i) => ctx.fillText(line, 42, 177 + i * 41));
  ctx.fillStyle = '#aab8b5'; ctx.font = '19px sans-serif';
  wrapText(ctx, entry.answer, 670, 4).forEach((line, i) => ctx.fillText(line, 42, 330 + i * 32));
  ctx.fillStyle = '#00e9d0'; ctx.font = '16px monospace'; ctx.fillText(`${Math.round((entry.confidenceScore || .8) * 100)}% EVIDENCE MATCH`, 42, 473);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}
function wrapText(ctx, text, maxWidth, maxLines) {
  const words = String(text || '').split(/\s+/); const lines = []; let line = '';
  words.forEach((word) => { const next = line ? `${line} ${word}` : word; if (ctx.measureText(next).width > maxWidth && line) { lines.push(line); line = word; } else line = next; });
  if (line) lines.push(line);
  if (lines.length > maxLines) { lines.length = maxLines; lines[maxLines - 1] = lines[maxLines - 1].replace(/[.,;:]?$/, '…'); }
  return lines;
}

function EntryFrame({ entry, index, select, narrow }) {
  const group = useRef(); const [hover, setHover] = useState(false);
  const texture = useMemo(() => makeCardTexture(entry, index), [entry, index]);
  useEffect(() => () => texture.dispose(), [texture]);
  const surface = ['left', 'right', 'ceiling', 'floor'][index % 4];
  const z = -8 - index * spacing;
  const width = narrow ? 3.3 : 4.1; const height = 2.75;
  let position = [-5.7, .05 + (index % 2) * .5, z], rotation = [0, Math.PI / 2, 0];
  if (surface === 'right') { position = [5.7, .05 + (index % 2) * .5, z]; rotation = [0, -Math.PI / 2, 0]; }
  if (surface === 'ceiling') { position = [0, 3.35, z]; rotation = [Math.PI / 2, 0, index % 2 ? .08 : -.08]; }
  if (surface === 'floor') { position = [0, -3.35, z]; rotation = [-Math.PI / 2, 0, index % 2 ? -.06 : .06]; }
  useFrame((state, delta) => { if (!group.current) return; group.current.position.z = THREE.MathUtils.damp(group.current.position.z, z + (hover ? .2 : 0) + Math.sin(state.clock.elapsedTime * .7 + index) * .018, 6, delta); });
  return <group ref={group} position={position} rotation={rotation} onPointerOver={(event) => { event.stopPropagation(); setHover(true); document.body.style.cursor = 'pointer'; }} onPointerOut={() => { setHover(false); document.body.style.cursor = 'auto'; }} onClick={(event) => { event.stopPropagation(); select(entry); }}>
    <mesh><planeGeometry args={[width, height]} /><meshBasicMaterial map={texture} side={THREE.DoubleSide} /></mesh>
    <lineSegments><edgesGeometry args={[new THREE.PlaneGeometry(width + .05, height + .05)]} /><lineBasicMaterial color={hover ? '#ffffff' : '#00e9d0'} transparent opacity={hover ? 1 : .82} /></lineSegments>
    <mesh position={[0, 0, .012]}><planeGeometry args={[width, height]} /><meshBasicMaterial transparent opacity={0} side={THREE.DoubleSide} /></mesh>
  </group>;
}

function CameraRig({ depth, paused, selected, mouse, narrow }) {
  const { camera } = useFrame((state, delta) => {
    const index = selected ? useKnowledge().entries.findIndex((entry) => entry.id === selected.id) : -1;
    const targetZ = paused && index >= 0 ? -8 - index * spacing + 7 : -depth;
    state.camera.position.x = THREE.MathUtils.damp(state.camera.position.x, mouse.x * .16, 3, delta);
    state.camera.position.y = THREE.MathUtils.damp(state.camera.position.y, mouse.y * .1, 3, delta);
    state.camera.position.z = THREE.MathUtils.damp(state.camera.position.z, targetZ, paused ? 2 : 4, delta);
    state.camera.rotation.y = THREE.MathUtils.damp(state.camera.rotation.y, -mouse.x * .016, 3, delta);
    state.camera.rotation.x = THREE.MathUtils.damp(state.camera.rotation.x, mouse.y * .012, 3, delta);
    state.camera.fov = THREE.MathUtils.damp(state.camera.fov, narrow ? 72 : 60, 3, delta); state.camera.updateProjectionMatrix();
  });
  return null;
}

function CorridorScene({ entries, depth, paused, selected, select, mouse, narrow }) {
  const length = Math.max(80, (entries.length + 2) * spacing);
  const geometry = useMemo(() => makeTunnel(narrow ? 11 : 13, 7.4, length), [narrow, length]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return <Canvas dpr={[1, 1.5]} camera={{ position: [0, 0, 0], fov: 60, near: .1, far: length + 30 }} gl={{ antialias: true, powerPreference: 'high-performance', alpha: false }}>
    <color attach="background" args={['#050505']} /><fogExp2 attach="fog" args={['#050505', .018]} />
    <CameraRig depth={depth} paused={paused} selected={selected} mouse={mouse} narrow={narrow} />
    <lineSegments geometry={geometry} position={[0, 0, -length / 2]}><lineBasicMaterial color="#d9f6f3" transparent opacity={.21} /></lineSegments>
    {entries.map((entry, index) => <EntryFrame key={entry.id} entry={entry} index={index} select={select} narrow={narrow} />)}
  </Canvas>;
}

function AddEntryModal({ close, added }) {
  const { addEntry } = useKnowledge(); const [error, setError] = useState('');
  const submit = async (event) => {
    event.preventDefault(); const data = new FormData(event.currentTarget);
    const result = await addEntry({ question: data.get('question'), answer: data.get('answer'), category: data.get('category'), sourceCitation: data.get('sourceCitation') });
    if (!result.ok) { setError(result.error); return; }
    added(result.entry); close();
  };
  return <div className="overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}><section className="dialog" role="dialog" aria-modal="true" aria-labelledby="add-title"><button className="x-button" onClick={close} aria-label="Close">×</button><div className="eyebrow">LOCAL KNOWLEDGE STORE · PERSISTENT ON THIS DEVICE</div><h2 id="add-title">Index a new node.</h2><p className="dialog-note">Add a Q&amp;A artifact to this browser's archive. Entries are saved in local storage and immediately searchable.</p><form onSubmit={submit}><label>Question<input name="question" required maxLength="240" autoFocus placeholder="What should the archive know?" /></label><label>Answer<textarea name="answer" required rows="5" maxLength="6000" placeholder="Write a grounded, useful answer…" /></label><div className="form-two"><label>Category / tag<input name="category" required maxLength="50" placeholder="e.g. Retrieval" /></label><label>Source reference<input name="sourceCitation" required maxLength="500" placeholder="URL, book, file, or section" /></label></div>{error && <p className="form-error" role="alert">{error}</p>}<button className="action-button" type="submit">＋ ADD TO DATABASE</button></form></section></div>;
}

function EntryInspector({ entry, close, followUp }) {
  if (!entry) return null;
  return <div className="overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}><section className="dialog inspector" role="dialog" aria-modal="true" aria-labelledby="entry-title"><button className="x-button" onClick={close} aria-label="Close entry">×</button><div className="eyebrow">NODE // {entry.indexLabel} · {safeText(entry.category).toUpperCase()}</div><h2 id="entry-title">{entry.question}</h2><p className="entry-answer">{entry.answer}</p><div className="entry-meta"><span>CONFIDENCE <strong>{Math.round((entry.confidenceScore || .8) * 100)}%</strong></span><span>CREATED <strong>{new Date(entry.createdAt).toLocaleDateString()}</strong></span></div><div className="citation">SOURCE <a href={/^https?:\/\//i.test(entry.sourceCitation) ? entry.sourceCitation : undefined} target="_blank" rel="noreferrer">{entry.sourceCitation}</a></div><button className="action-button" onClick={() => followUp(entry)}>ASK FOLLOW-UP IN RAG ↗</button></section></div>;
}

function IndexView({ close, select }) {
  const { entries } = useKnowledge(); const [filter, setFilter] = useState('');
  const visible = entries.filter((entry) => `${entry.question} ${entry.answer} ${entry.category}`.toLowerCase().includes(filter.toLowerCase()));
  return <div className="overlay index-overlay"><section className="index-dialog" role="dialog" aria-modal="true" aria-labelledby="index-heading"><header><div><div className="eyebrow">ACCESSIBLE ARCHIVE DIRECTORY</div><h2 id="index-heading">Knowledge index</h2></div><button className="x-button" onClick={close} aria-label="Close index">×</button></header><label className="index-search">Filter entries<input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Search question, answer, category…" /></label><div className="index-table-wrap"><table><thead><tr><th>NODE</th><th>QUESTION / ANSWER</th><th>CATEGORY</th><th>SOURCE</th><th></th></tr></thead><tbody>{visible.map((entry) => <tr key={entry.id}><td>{entry.indexLabel}</td><td><strong>{entry.question}</strong><p>{safeText(entry.answer, 180)}</p></td><td>{entry.category}</td><td>{safeText(entry.sourceCitation, 54)}</td><td><button className="text-action" onClick={() => { close(); select(entry); }}>INSPECT</button></td></tr>)}</tbody></table>{visible.length === 0 && <p className="empty">No entries match this filter.</p>}</div></section></div>;
}

function Hero({ query, setQuery, search, results, busy, onAdd, scrollToGallery }) {
  const { entries } = useKnowledge();
  const chips = ['How does approximate search work?', 'What happens when evidence is missing?', 'How are source passages reviewed?'];
  return <section className="rag-hero" id="rag-search"><div className="hero-grid" aria-hidden="true" /><header className="hero-top"><a href="#rag-search" className="wordmark"><span className="brand-mark">A</span> ARCHIVE <span>/</span> RAG KNOWLEDGE MUSEUM</a><button className="outline-action" onClick={onAdd}>＋ ADD TO DATABASE</button></header><div className="hero-content"><div className="eyebrow"><i /> RETRIEVAL-AUGMENTED KNOWLEDGE · LIVE INDEX</div><h1>Ask the<br /><em>archive.</em></h1><p className="hero-description">Find an answer in your team's knowledge base, then follow its evidence into the gallery.</p><form className="search-form" onSubmit={(event) => { event.preventDefault(); search(query); }}><span className="search-glyph">⌕</span><input aria-label="Ask a question" value={query} onChange={(event) => { setQuery(event.target.value); if (event.target.value.length > 2) search(event.target.value, true); }} placeholder="Ask a question about your knowledge base…" /><button disabled={busy} type="submit">{busy ? 'SEARCHING…' : 'RETRIEVE ↗'}</button></form><div className="suggestions"><span>TRY</span>{chips.map((chip) => <button key={chip} onClick={() => { setQuery(chip); search(chip); }}>{chip}</button>)}</div><div className="node-count"><span className="live-dot" /> DATABASE NODES: <strong>{entries.length} INDEXED</strong><span className="store-note">· LOCAL + APPROVED SOURCES</span></div>{results.length > 0 && <div className="rag-results" aria-live="polite"><div className="result-heading"><span>RETRIEVED EVIDENCE</span><span>{results.length} MATCHES</span></div>{results.slice(0, 3).map((result) => <button className="result-row" key={result.entry.id} onClick={() => document.dispatchEvent(new CustomEvent('inspect-entry', { detail: result.entry }))}><span className="result-score">{Math.round(result.score * 100)}%</span><span><strong>{result.entry.question}</strong><small>{result.entry.category} · {result.entry.sourceCitation}</small></span><span>↗</span></button>)}<p className="synthesized"><b>ARCHIVE RESPONSE</b> {results[0].entry.answer}</p></div>}{results.length === 0 && query.trim().length > 2 && !busy && <p className="no-results">No matching evidence in this collection. Add knowledge or try another query.</p>}</div><button className="scroll-cue" onClick={scrollToGallery}>SCROLL TO ENTER ARCHIVE <span>↓</span></button><div className="hero-coordinates">IS-373 · KNOWLEDGE IN MOTION <span>01 / 02</span></div></section>;
}

function Gallery({ entries, add, select, goBack, setIndex, indexView, depth, maxDepth, goToEntry, heroProgress }) {
  const [mouse, setMouse] = useState({ x: 0, y: 0 }); const [narrow, setNarrow] = useState(window.innerWidth < 700);
  useEffect(() => { const move = (event) => setMouse({ x: (event.clientX / window.innerWidth - .5) * 2, y: (event.clientY / window.innerHeight - .5) * 2 }); const resize = () => setNarrow(window.innerWidth < 700); window.addEventListener('pointermove', move, { passive: true }); window.addEventListener('resize', resize); return () => { window.removeEventListener('pointermove', move); window.removeEventListener('resize', resize); }; }, []);
  return <section className="gallery-scroll" id="gallery" style={{ '--scroll-length': `${Math.max(260, entries.length * 38)}vh` }}><div className="gallery-sticky"><div className="canvas-layer"><CorridorScene entries={entries} depth={depth} paused={false} selected={null} select={select} mouse={mouse} narrow={narrow} /></div><div className="gallery-gradient" /><div className="gallery-title"><div className="eyebrow">02 — THE EXHIBITION</div><h2>Every answer<br />has a place.</h2></div><div className="hud"><button onClick={goBack}>↑ BACK TO RAG SEARCH</button><button onClick={add}>＋ ADD TO DATABASE</button><button onClick={setIndex}>2D ARCHIVE INDEX</button></div><div className="gallery-instruction">SCROLL TO MOVE · SELECT A NODE TO INSPECT</div><div className="depth-hud"><small>DEPTH</small><strong>Z: −{Math.round(depth)}m</strong><div className="depth-rail">{entries.map((entry, index) => <button key={entry.id} style={{ top: `${entries.length <= 1 ? 0 : (index / (entries.length - 1)) * 100}%` }} title={entry.question} aria-label={`Jump to node ${index + 1}: ${entry.question}`} onClick={() => goToEntry(index)}><span>{String(index + 1).padStart(2, '0')}</span></button>)}<i style={{ height: `${maxDepth ? depth / maxDepth * 100 : 0}%` }} /></div><small>−{Math.round(maxDepth)}m</small></div><div className="surface-legend"><span>LEFT WALL</span><span>CEILING</span><span>RIGHT WALL</span><span>FLOOR</span></div><div className="gallery-dive" style={{ opacity: heroProgress }} /></div></section>;
}

function App() {
  const { entries, addEntry } = useKnowledge(); const [query, setQuery] = useState(''); const [results, setResults] = useState([]); const [busy, setBusy] = useState(false); const [addOpen, setAddOpen] = useState(false); const [selected, setSelected] = useState(null); const [indexOpen, setIndexOpen] = useState(false); const [depth, setDepth] = useState(0); const [toast, setToast] = useState(''); const [heroProgress, setHeroProgress] = useState(1);
  const heroRef = useRef(null); const galleryRef = useRef(null); const searchTimer = useRef(0); const length = Math.max(80, (entries.length + 2) * spacing);
  const search = useCallback(async (value, instant = false) => {
    clearTimeout(searchTimer.current);
    if (!String(value || '').trim()) { setResults([]); return; }
    if (!instant) setBusy(true);
    const execute = async () => { const found = await createKnowledgeService().search(value); setResults(found); setBusy(false); };
    if (instant) searchTimer.current = setTimeout(execute, 170); else await execute();
  }, []);
  useEffect(() => { const onScroll = () => { const heroHeight = heroRef.current?.offsetHeight || innerHeight; const y = window.scrollY; setHeroProgress(1 - clamp(y / heroHeight, 0, 1)); const start = galleryRef.current?.offsetTop || heroHeight; const span = Math.max(1, (galleryRef.current?.offsetHeight || 1) - innerHeight); setDepth(clamp((y - start) / span, 0, 1) * length); }; onScroll(); window.addEventListener('scroll', onScroll, { passive: true }); window.addEventListener('resize', onScroll); return () => { window.removeEventListener('scroll', onScroll); window.removeEventListener('resize', onScroll); }; }, [length, entries.length]);
  useEffect(() => { const inspect = (event) => setSelected(event.detail); document.addEventListener('inspect-entry', inspect); return () => document.removeEventListener('inspect-entry', inspect); }, []);
  useEffect(() => { if (!selected && !addOpen && !indexOpen) return; const key = (event) => { if (event.key === 'Escape') { setSelected(null); setAddOpen(false); setIndexOpen(false); } }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, [selected, addOpen, indexOpen]);
  const jumpBack = () => { setSelected(null); window.scrollTo({ top: 0, behavior: 'smooth' }); document.getElementById('rag-input')?.focus({ preventScroll: true }); };
  const scrollToGallery = () => document.getElementById('gallery')?.scrollIntoView({ behavior: 'smooth' });
  const onAdded = (entry) => { setToast(`NODE #${String(entries.length + 1).padStart(2, '0')} INDEXED // MOUNTED IN GALLERY`); setTimeout(() => setToast(''), 3600); setQuery(entry.question); search(entry.question); };
  const jumpToEntry = (index) => { const section = galleryRef.current; if (!section) return; const start = section.offsetTop; const span = section.offsetHeight - innerHeight; window.scrollTo({ top: start + span * (index / Math.max(1, entries.length - 1)), behavior: 'smooth' }); };
  const followUp = (entry) => { setQuery(`Tell me more about: ${entry.question}`); setSelected(null); jumpBack(); setTimeout(() => search(`Tell me more about: ${entry.question}`), 450); };
  return <><main><div ref={heroRef} className="hero-wrap" style={{ opacity: .35 + heroProgress * .65, transform: `translateY(${-((1 - heroProgress) * 50)}px)` }}><Hero query={query} setQuery={setQuery} search={search} results={results} busy={busy} onAdd={() => setAddOpen(true)} scrollToGallery={scrollToGallery} /></div><div ref={galleryRef}><Gallery entries={entries} add={() => setAddOpen(true)} select={setSelected} goBack={jumpBack} setIndex={() => setIndexOpen(true)} indexView={indexOpen} depth={depth} maxDepth={length} goToEntry={jumpToEntry} heroProgress={heroProgress} /></div><footer className="site-footer"><span>ARCHIVE / KNOWLEDGE MUSEUM</span><span>{entries.length} NODES · SOURCE-AWARE BY DESIGN</span><a href="#rag-search">RETURN TO ENTRY ↑</a></footer></main>{addOpen && <AddEntryModal close={() => setAddOpen(false)} added={onAdded} />}{selected && <EntryInspector entry={selected} close={() => setSelected(null)} followUp={followUp} />}{indexOpen && <IndexView close={() => setIndexOpen(false)} select={setSelected} />}{toast && <div className="toast" role="status">{toast}</div>}</>;
}

function Root() { const store = useKnowledgeBase(); return <KnowledgeContext.Provider value={store}><App /></KnowledgeContext.Provider>; }
createRoot(document.getElementById('root')).render(<React.StrictMode><Root /></React.StrictMode>);
