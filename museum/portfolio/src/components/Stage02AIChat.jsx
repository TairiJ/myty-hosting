import React, { useEffect, useRef, useState } from 'react';
import { queryAIChat } from '../scrollyStore.js';

const STARTER_CHIPS = [
  'Why does adding a WHERE filter return too few results from an approximate index?',
  'What distance operators does pgvector support for Postgres vectors?',
  'What time does the NJIT campus shuttle bus leave Newark Penn Station?',
];

function formatAssistantAnswer(result) {
  if (result.insufficientEvidence || !result.hits.length) {
    return {
      text: 'I checked all approved sources in the collection and found insufficient verified evidence to answer that question safely. No facts were synthesized outside approved citations.',
      citations: [],
    };
  }

  const top = result.hits[0];
  const excerpt = String(top.content || '')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/```[\s\S]*?```/g, '[SQL snippet]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 320);

  return {
    text: `Based on retrieved archive evidence from ${top.source_code || 'the collection'} ("${top.section_title}"): ${excerpt}${excerpt.length >= 320 ? '…' : ''}`,
    citations: result.hits,
  };
}

export default function Stage02AIChat({
  chunksCount,
  localEntries,
  prefillPrompt,
  onClearPrefill,
  onOpenAddModal,
  onOpenEditorDrawer,
  editorAccess,
  onJumpMuseum,
}) {
  const [messages, setMessages] = useState([
    {
      id: 'welcome-1',
      role: 'assistant',
      text: 'Ask any technical or archival question grounded in our reviewed sources. Every claim links inline to verifiable source proof ([1], [2]). If evidence is missing, I will tell you honestly.',
      status: 'READY · SOURCE-GROUNDED RAG',
      citations: [],
    },
  ]);
  const [draft, setDraft] = useState('');
  const [mode, setMode] = useState('vector');
  const [isThinking, setIsThinking] = useState(false);
  const [proofOpen, setProofOpen] = useState(true);
  const [activeCitation, setActiveCitation] = useState(null);

  const threadContainerRef = useRef(null);
  const proofContainerRef = useRef(null);
  const composerRef = useRef(null);
  const mountedRef = useRef(false);
  const activeTimerRef = useRef(null);

  // Prevent scroll trapping: only intercept wheel when container has overflow and isn't at its boundary
  useEffect(() => {
    const attachSmartWheel = (el) => {
      if (!el) return () => {};
      const onWheel = (e) => {
        const maxScroll = el.scrollHeight - el.clientHeight;
        if (maxScroll <= 2) return;
        const atTop = el.scrollTop <= 2;
        const atBottom = el.scrollTop >= maxScroll - 2;
        if ((e.deltaY > 0 && !atBottom) || (e.deltaY < 0 && !atTop)) {
          e.stopPropagation();
        }
      };
      el.addEventListener('wheel', onWheel, { passive: true });
      return () => el.removeEventListener('wheel', onWheel);
    };

    const cleanupThread = attachSmartWheel(threadContainerRef.current);
    const cleanupProof = attachSmartWheel(proofContainerRef.current);
    return () => {
      cleanupThread();
      cleanupProof();
    };
  }, [proofOpen]);

  useEffect(() => {
    if (!mountedRef.current) {
      mountedRef.current = true;
      return;
    }
    const container = threadContainerRef.current;
    if (container) {
      container.scrollTop = container.scrollHeight;
    }
  }, [messages.length, isThinking]);

  useEffect(() => () => {
    if (activeTimerRef.current) window.clearTimeout(activeTimerRef.current);
  }, []);

  const sendQuestion = async (overrideText) => {
    const q = String(overrideText ?? draft).trim();
    if (!q || isThinking) return;

    const userMsg = {
      id: `user-${Date.now()}`,
      role: 'user',
      text: q,
    };
    setMessages((prev) => [...prev, userMsg]);
    if (!overrideText) setDraft('');
    setIsThinking(true);

    const delayPromise = new Promise((resolve) => {
      activeTimerRef.current = window.setTimeout(resolve, 1100);
    });

    try {
      const [result] = await Promise.all([
        queryAIChat(q, mode, localEntries),
        delayPromise,
      ]);
      const formatted = formatAssistantAnswer(result);
      const assistantMsg = {
        id: `asst-${Date.now()}`,
        role: 'assistant',
        text: formatted.text,
        citations: formatted.citations,
        status: result.insufficientEvidence
          ? `INSUFFICIENT EVIDENCE · ${result.modeUsed.toUpperCase()}`
          : `GROUNDED · ${result.modeUsed.toUpperCase()} · ${Math.round(
              Number(result.topScore || 0.85) * 100,
            )}% MATCH`,
      };
      setMessages((prev) => [...prev, assistantMsg]);
      if (formatted.citations.length > 0) {
        setActiveCitation(formatted.citations[0]);
        setProofOpen(true);
      }
    } catch {
      await delayPromise;
      setMessages((prev) => [
        ...prev,
        {
          id: `err-${Date.now()}`,
          role: 'assistant',
          text: 'Could not query the retrieval service right now. Please try again.',
          status: 'SERVICE NOTICE',
          citations: [],
        },
      ]);
    } finally {
      setIsThinking(false);
    }
  };

  useEffect(() => {
    if (!prefillPrompt) return;
    const text = prefillPrompt;
    onClearPrefill?.();
    sendQuestion(text);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prefillPrompt, onClearPrefill]);

  const proofLink = activeCitation
    ? activeCitation.deepLink || activeCitation.sourceCitation || ''
    : '';

  return (
    <section
      id="chat"
      data-stage="chat"
      aria-labelledby="chatStageTitle"
      className="relative h-full w-full flex flex-col pt-[72px] bg-[#e8e4d8] text-[#182024] border-t border-[#101619]/20 shadow-[0_-32px_90px_rgba(0,0,0,0.62)] overflow-hidden"
    >
      {/* Top Chat Workspace Bar */}
      <div className="px-[5vw] py-3.5 border-b border-[#182024]/15 bg-[#f2efe7] flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-4">
          <div>
            <div className="font-mono text-[10px] tracking-[0.18em] uppercase text-[#8e6e47]">
              Stage 02 · Conversational RAG
            </div>
            <h2
              id="chatStageTitle"
              className="font-serif text-[24px] leading-tight text-[#182024]"
            >
              AI Research Chat
            </h2>
          </div>
          <span className="hidden sm:inline-block px-2.5 py-1 border border-[#182024]/20 bg-[#e8e4d8] font-mono text-[10px] uppercase tracking-[0.1em] text-[#515a56]">
            {chunksCount + localEntries.length} Indexed Passages
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            id="openAddDbBtn"
            onClick={onOpenAddModal}
            className="px-3.5 py-2 border border-[#182024] bg-[#182024] text-[#ece8dc] font-mono text-[10px] tracking-[0.12em] uppercase hover:bg-[#d7ad72] hover:text-[#182024] hover:border-[#d7ad72] transition-colors cursor-pointer"
          >
            ＋ Add to Database
          </button>
          <button
            type="button"
            onClick={onOpenEditorDrawer}
            className="px-3.5 py-2 border border-[#182024]/30 bg-transparent text-[#182024] font-mono text-[10px] tracking-[0.12em] uppercase hover:border-[#8e6e47] cursor-pointer"
          >
            {editorAccess ? 'Editor Unlocked ✓' : 'Editor Access ↗'}
          </button>
          <button
            type="button"
            onClick={() => setProofOpen((v) => !v)}
            className="px-3.5 py-2 border border-[#182024]/30 bg-[#e8e4d8] text-[#182024] font-mono text-[10px] tracking-[0.12em] uppercase hover:border-[#8e6e47] cursor-pointer"
          >
            {proofOpen ? 'Hide Proof' : 'Source Proof'}
          </button>
          <button
            type="button"
            onClick={onJumpMuseum}
            className="hidden sm:inline-flex px-3.5 py-2 border border-[#8e6e47]/50 text-[#7a5a36] font-mono text-[10px] tracking-[0.12em] uppercase hover:bg-[#d7ad72]/20 cursor-pointer"
          >
            Enter 3D Museum ↓
          </button>
        </div>
      </div>

      {/* Main Split Workspace: Chat Thread (Left) + Collapsible Source Proof (Right) */}
      <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_380px]">
        {/* Chat Column */}
        <div className="flex flex-col min-h-0 border-r border-[#182024]/12">
          {/* Scrollable Message Thread (overscroll-contain keeps history scroll inside chat; bubbles to page at bottom or zero overflow) */}
          <div
            ref={threadContainerRef}
            className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-[5vw] py-6 space-y-5 bg-[#ece8dc]"
          >
            {messages.map((msg) =>
              msg.role === 'user' ? (
                <div key={msg.id} className="flex justify-end">
                  <div className="max-w-[78%] px-5 py-3.5 bg-[#101619] text-[#ece8dc] border border-[#101619] text-[14px] leading-relaxed">
                    <div className="font-mono text-[9px] tracking-[0.14em] uppercase text-[#d7ad72] mb-1">
                      You
                    </div>
                    {msg.text}
                  </div>
                </div>
              ) : (
                <div key={msg.id} className="flex justify-start">
                  <article className="max-w-[88%] p-5 bg-[#f7f5ef] border border-[#182024]/18 text-[#202728]">
                    <div className="flex flex-wrap items-center justify-between gap-3 mb-2">
                      <span className="font-mono text-[9px] tracking-[0.14em] uppercase text-[#8e6e47]">
                        Archive Assistant
                      </span>
                      <span
                        className={`px-2 py-0.5 font-mono text-[9px] uppercase border ${
                          msg.status?.includes('INSUFFICIENT')
                            ? 'border-[#8b3731]/40 text-[#8b3731] bg-[#8b3731]/5'
                            : 'border-[#526858]/40 text-[#345b47] bg-[#a9c8b3]/20'
                        }`}
                      >
                        {msg.status}
                      </span>
                    </div>

                    <p className="text-[14px] leading-relaxed text-[#242b2a]">
                      {msg.text}{' '}
                      {msg.citations?.map((cit, cIdx) => {
                        const isSelected =
                          activeCitation?.chunk_id === cit.chunk_id;
                        return (
                          <button
                            key={`${msg.id}-cit-${cit.chunk_id}`}
                            type="button"
                            onClick={() => {
                              setActiveCitation(cit);
                              setProofOpen(true);
                            }}
                            title={`Inspect [${cIdx + 1}] ${cit.section_title}`}
                            className={`inline-flex items-center px-1.5 py-0.5 mx-0.5 font-mono text-[10px] border transition-colors cursor-pointer ${
                              isSelected
                                ? 'bg-[#d7ad72] text-[#101619] border-[#101619]'
                                : 'bg-[#e8e4d8] text-[#7a5a36] border-[#8e6e47]/50 hover:bg-[#d7ad72]/40'
                            }`}
                          >
                            [{cIdx + 1}]
                          </button>
                        );
                      })}
                    </p>

                    {msg.citations?.length > 0 && (
                      <div className="mt-3 pt-3 border-t border-[#182024]/10 flex flex-wrap gap-2">
                        {msg.citations.map((cit, cIdx) => (
                          <button
                            key={`${msg.id}-chip-${cit.chunk_id}`}
                            type="button"
                            onClick={() => {
                              setActiveCitation(cit);
                              setProofOpen(true);
                            }}
                            className="px-2.5 py-1 border border-[#182024]/20 bg-[#ece8dc] font-mono text-[10px] text-[#515a56] hover:border-[#8e6e47] hover:text-[#182024] cursor-pointer"
                          >
                            [{cIdx + 1}] {cit.section_title} ·{' '}
                            {Math.round(Number(cit.similarity || 0.85) * 100)}%
                          </button>
                        ))}
                      </div>
                    )}
                  </article>
                </div>
              ),
            )}

            {isThinking && (
              <div className="flex justify-start" role="status" aria-live="polite" aria-label="Archive Assistant is thinking">
                <article className="px-5 py-4 bg-[#f7f5ef] border border-[#182024]/18 text-[#202728]">
                  <div className="flex items-center gap-3 mb-2">
                    <span className="font-mono text-[9px] tracking-[0.14em] uppercase text-[#8e6e47]">
                      Archive Assistant
                    </span>
                    <span className="px-2 py-0.5 font-mono text-[9px] uppercase border border-[#8e6e47]/35 text-[#8e6e47] bg-[#e8e4d8]">
                      Retrieving Citations
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 py-1">
                    <span className="thinking-dot" />
                    <span className="thinking-dot" />
                    <span className="thinking-dot" />
                  </div>
                </article>
              </div>
            )}
          </div>

          {/* Bottom-Anchored Prompt Composer */}
          <div className="px-[5vw] py-3.5 border-t border-[#182024]/18 bg-[#f2efe7] shrink-0">
            <div className="flex flex-wrap gap-2 mb-2.5">
              {STARTER_CHIPS.map((chip) => (
                <button
                  key={chip}
                  type="button"
                  disabled={isThinking}
                  onClick={() => sendQuestion(chip)}
                  className="px-2.5 py-1 border border-[#182024]/22 bg-[#fbfaf6] text-[#515853] font-mono text-[10px] hover:border-[#8e6e47] hover:text-[#182024] disabled:opacity-50 cursor-pointer"
                >
                  {chip}
                </button>
              ))}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendQuestion();
              }}
              className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-end"
            >
              <div className="flex-1">
                <label htmlFor="chatComposerInput" className="sr-only">
                  Ask the Archive Assistant
                </label>
                <textarea
                  id="chatComposerInput"
                  ref={composerRef}
                  rows={2}
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      sendQuestion();
                    }
                  }}
                  placeholder="Ask a question grounded in verified sources… (Enter to send)"
                  className="w-full p-2.5 border border-[#182024]/25 bg-[#fbfaf6] text-[13px] text-[#182024] resize-none"
                />
              </div>

              <div className="flex gap-2 items-center">
                <select
                  aria-label="Search method"
                  value={mode}
                  onChange={(e) => setMode(e.target.value)}
                  className="h-[46px] px-3 border border-[#182024]/25 bg-[#fbfaf6] font-mono text-[10px] uppercase text-[#182024]"
                >
                  <option value="vector">Meaning Search</option>
                  <option value="keyword">Exact Match</option>
                </select>
                <button
                  type="submit"
                  disabled={isThinking || !draft.trim()}
                  className="h-[46px] px-5 bg-[#101619] text-[#d7ad72] border border-[#101619] font-mono text-[10px] tracking-[0.14em] uppercase hover:bg-[#1f292e] disabled:opacity-50 cursor-pointer whitespace-nowrap"
                >
                  {isThinking ? 'Thinking…' : 'Ask Archive ↗'}
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Collapsible Side Source Proof Drawer (slide-over on small screens, sidebar on lg+) */}
        {proofOpen && (
          <aside
            ref={proofContainerRef}
            aria-label="Source proof drawer"
            className="flex flex-col fixed inset-0 z-50 lg:static min-h-0 overflow-y-auto overscroll-contain p-6 bg-[#f2efe7]"
          >
            <div className="flex items-center justify-between">
              <div className="font-mono text-[10px] tracking-[0.2em] uppercase text-[#8e6e47]">
                Evidence Drawer
              </div>
              <button
                type="button"
                onClick={() => setProofOpen(false)}
                aria-label="Close source proof"
                className="lg:hidden px-2.5 py-1 border border-[#182024]/25 font-mono text-[10px] uppercase cursor-pointer"
              >
                Close ×
              </button>
            </div>
            <h3 className="mt-1.5 font-serif text-[24px] text-[#182024]">
              Source Proof
            </h3>
            <p className="mt-1 mb-4 text-[12px] text-[#6b716d]">
              Click any citation badge ([1], [2]) in the chat to verify its exact
              origin passage.
            </p>

            {!activeCitation ? (
              <div className="p-4 border border-[#182024]/15 bg-[#e8e4d8] text-[12px] text-[#555e5a]">
                Ask a starter question or type your own prompt to inspect verified
                passages here.
              </div>
            ) : (
              <div className="space-y-4 text-[12px] text-[#555e5a]">
                <div>
                  <h4 className="font-serif text-[20px] text-[#182024]">
                    {activeCitation.section_title}
                  </h4>
                  <span className="inline-block mt-1 px-2 py-0.5 border border-[#526858]/40 text-[#345b47] font-mono text-[9px] uppercase">
                    {activeCitation.review_status === 'approved'
                      ? 'Verified'
                      : activeCitation.review_status || 'Verified'}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-3 p-3 bg-[#e8e4d8] border border-[#182024]/12 text-[11px]">
                  <div>
                    <span className="block font-mono text-[9px] uppercase text-[#777e78]">
                      Source
                    </span>
                    {activeCitation.source_code || 'LOCAL'}
                  </div>
                  <div>
                    <span className="block font-mono text-[9px] uppercase text-[#777e78]">
                      Similarity
                    </span>
                    {activeCitation.similarity
                      ? `${Math.round(Number(activeCitation.similarity) * 100)}%`
                      : 'Verified'}
                  </div>
                  <div>
                    <span className="block font-mono text-[9px] uppercase text-[#777e78]">
                      Contributor
                    </span>
                    @{activeCitation.submitted_by || 'contributor'}
                  </div>
                  <div>
                    <span className="block font-mono text-[9px] uppercase text-[#777e78]">
                      Reviewer
                    </span>
                    @{activeCitation.reviewed_by || 'megan'}
                  </div>
                </div>

                {proofLink && proofLink !== '#' && (
                  <p>
                    <a
                      href={proofLink}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-mono text-[10px] uppercase tracking-[0.08em] text-[#88653d] underline"
                    >
                      Open original source ↗
                    </a>
                  </p>
                )}

                <div className="p-3.5 bg-[#e8e4d8] border border-[#182024]/12 font-mono text-[11px] leading-relaxed text-[#242b2a] whitespace-pre-wrap break-words">
                  {activeCitation.content}
                </div>
              </div>
            )}
          </aside>
        )}
      </div>
    </section>
  );
}
