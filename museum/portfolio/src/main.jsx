import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import Lenis from 'lenis';
import ScrollyNav from './components/ScrollyNav.jsx';
import Stage01Hero from './components/Stage01Hero.jsx';
import Stage02AIChat from './components/Stage02AIChat.jsx';
import Stage03Museum from './components/Stage03Museum.jsx';
import AddKnowledgeModal from './components/AddKnowledgeModal.jsx';
import {
  fetchCollection,
  loadLocalQA,
  saveLocalQA,
} from './scrollyStore.js';
import './style.css';

gsap.registerPlugin(ScrollTrigger);

const STAGE_PROGRESS_TARGETS = {
  home: 0,
  chat: 0.22,
  museum: 0.48,
};

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function EditorAccessDrawer({
  open,
  close,
  apiKey,
  setApiKey,
  reviewerHandle,
  setReviewerHandle,
  onUnlock,
  authStatus,
}) {
  if (!open) return null;

  return (
    <div className="fixed right-[5vw] top-20 z-50 w-[min(370px,90vw)] p-6 bg-[#e8e4d8] text-[#202728] border border-[#c9c4b8] shadow-2xl">
      <div className="flex items-start justify-between">
        <h3 className="font-serif text-2xl">Editor access</h3>
        <button
          type="button"
          onClick={close}
          aria-label="Close editor drawer"
          className="text-lg px-2 cursor-pointer"
        >
          ×
        </button>
      </div>
      <p className="mt-1 mb-4 text-xs text-[#6b716d]">
        Enter your editorial passkey to verify server contributor & reviewer roles.
      </p>

      <label className="block mb-1 font-mono text-[9px] uppercase tracking-[0.12em] text-[#515a56]">
        Editor passkey
      </label>
      <input
        type="password"
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
        placeholder="Enter passkey"
        className="w-full p-2.5 mb-3 border border-[#cbc7bc] bg-[#fbfaf6] text-sm"
      />

      <label className="block mb-1 font-mono text-[9px] uppercase tracking-[0.12em] text-[#515a56]">
        Reviewer handle
      </label>
      <input
        value={reviewerHandle}
        onChange={(e) => setReviewerHandle(e.target.value)}
        className="w-full p-2.5 mb-4 border border-[#cbc7bc] bg-[#fbfaf6] text-sm"
      />

      <button
        type="button"
        onClick={onUnlock}
        className="w-full py-3 bg-[#d7ad72] border border-[#d7ad72] text-[#182024] font-mono text-[10px] tracking-[0.13em] uppercase cursor-pointer hover:bg-[#e8c89c]"
      >
        Unlock collection
      </button>

      {authStatus && <p className="mt-3 text-xs text-[#3b4240]">{authStatus}</p>}
    </div>
  );
}

function App() {
  const [collection, setCollection] = useState({
    version: '0.3.0',
    editorAccess: false,
    chunks: [],
    exhibits: [],
  });
  const [localEntries, setLocalEntries] = useState(() => loadLocalQA());
  const [activeCanvasStage, setActiveCanvasStage] = useState('home');
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [reviewerHandle, setReviewerHandle] = useState('megan');
  const [authStatus, setAuthStatus] = useState('');
  const [prefillPrompt, setPrefillPrompt] = useState('');

  // Mutable animation/scroll refs (zero React re-renders during scroll)
  const masterProgressRef = useRef(0);
  const museumScrollRef = useRef(0);
  const mouseRef = useRef({ x: 0, y: 0 });
  const reducedMotionRef = useRef(
    typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches,
  );
  const lenisRef = useRef(null);

  const masterTrackRef = useRef(null);
  const stage1LayerRef = useRef(null);
  const stage2LayerRef = useRef(null);
  const stage3LayerRef = useRef(null);
  const activeStageRef = useRef(null);
  const entrancePromptRef = useRef(null);
  const railRefs = useRef([]);

  // Momentum-absorbing Stage 03 entrance latch & modal scroll-lock refs
  const modalOpenRef = useRef(false);
  const museumEntranceLockedRef = useRef(false);
  const latchArmedRef = useRef(true);
  const lockEnteredAtRef = useRef(0);
  const lastScrollEventTimeRef = useRef(0);
  const touchLastYRef = useRef(null);

  // Force initial load strictly at top of Stage 01 (strip any hash, manual scrollRestoration)
  useLayoutEffect(() => {
    if ('scrollRestoration' in window.history) {
      window.history.scrollRestoration = 'manual';
    }
    if (window.location.hash) {
      window.history.replaceState(
        null,
        '',
        `${window.location.pathname}${window.location.search}`,
      );
    }
    window.scrollTo(0, 0);
  }, []);

  const loadData = useCallback(
    async (overrideKey) => {
      const data = await fetchCollection(overrideKey ?? apiKey);
      setCollection(data);
      return data;
    },
    [apiKey],
  );

  useEffect(() => {
    loadData('');
  }, [loadData]);

  const getEntranceScrollY = useCallback(() => {
    const track = masterTrackRef.current;
    if (!track) return 0;
    const maxScroll = Math.max(1, track.offsetHeight - window.innerHeight);
    return Math.round(track.offsetTop + 0.48 * maxScroll);
  }, []);

  const updateEntrancePrompt = useCallback((visible) => {
    const el = entrancePromptRef.current;
    if (!el) return;
    el.classList.toggle('is-latched', Boolean(visible));
  }, []);

  const scrollToTrackProgress = useCallback((progressFraction) => {
    const track = masterTrackRef.current;
    if (!track) return;
    const maxScroll = Math.max(1, track.offsetHeight - window.innerHeight);
    const targetY = track.offsetTop + clamp(progressFraction, 0, 1) * maxScroll;

    if (lenisRef.current && !reducedMotionRef.current) {
      lenisRef.current.scrollTo(targetY, { duration: 1.0 });
    } else {
      window.scrollTo({
        top: targetY,
        behavior: reducedMotionRef.current ? 'auto' : 'smooth',
      });
    }
  }, []);

  const releaseEntranceLatch = useCallback(
    (advanceIntoPortal = false) => {
      museumEntranceLockedRef.current = false;
      latchArmedRef.current = false;
      updateEntrancePrompt(false);
      if (advanceIntoPortal) {
        scrollToTrackProgress(0.57);
      }
    },
    [scrollToTrackProgress, updateEntrancePrompt],
  );

  const jumpToStage = useCallback(
    (stageId) => {
      const targetPct = STAGE_PROGRESS_TARGETS[stageId] ?? 0;
      if (stageId === 'museum') {
        latchArmedRef.current = true;
        museumEntranceLockedRef.current = false;
      } else {
        museumEntranceLockedRef.current = false;
        latchArmedRef.current = true;
        updateEntrancePrompt(false);
      }
      scrollToTrackProgress(targetPct);
    },
    [scrollToTrackProgress, updateEntrancePrompt],
  );

  const handleInspectModalChange = useCallback((isOpen) => {
    modalOpenRef.current = Boolean(isOpen);
    if (isOpen) {
      lenisRef.current?.stop();
    } else {
      lenisRef.current?.start();
    }
  }, []);

  const scrollToMuseumFraction = useCallback(
    (fraction) => {
      museumEntranceLockedRef.current = false;
      latchArmedRef.current = false;
      updateEntrancePrompt(false);
      const masterPct = 0.48 + 0.52 * clamp(fraction, 0, 1);
      scrollToTrackProgress(masterPct);
    },
    [scrollToTrackProgress, updateEntrancePrompt],
  );

  const handleAddKnowledgeEntry = useCallback(
    async ({ question, answer, category, sourceCitation }) => {
      const nextEntry = {
        id: `local-${Date.now()}`,
        chunkId: null,
        title: question,
        question,
        summary: answer.slice(0, 175) + (answer.length > 175 ? '…' : ''),
        answer,
        category,
        reviewStatus: 'approved',
        submittedBy: 'visitor-session',
        reviewedBy: 'local-index',
        sourceCitation,
        confidenceScore: 0.94,
        createdAt: new Date().toISOString(),
        origin: 'local',
      };
      const updated = [nextEntry, ...loadLocalQA()];
      saveLocalQA(updated);
      setLocalEntries(updated);
      await loadData(apiKey);
    },
    [apiKey, loadData],
  );

  const handleAskFollowUp = useCallback(
    (exhibit) => {
      setPrefillPrompt(`Tell me more about "${exhibit.title}" (${exhibit.category}).`);
      jumpToStage('chat');
    },
    [jumpToStage],
  );

  // Unified Master Pinned Scrollytelling Timeline (h-[650vh])
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const syncReduced = () => {
      reducedMotionRef.current = media.matches;
    };
    syncReduced();
    media.addEventListener?.('change', syncReduced);

    let currentCanvasStage = 'home';
    const setActiveRail = (stageId) => {
      railRefs.current.forEach((btn) => {
        if (!btn) return;
        btn.classList.toggle('chapter-active', btn.dataset.stage === stageId);
      });
      if (activeStageRef.current) {
        activeStageRef.current.textContent = `Active stage: ${stageId}`;
      }
    };

    const engageEntranceLatch = (entranceY) => {
      const now = performance.now();
      museumEntranceLockedRef.current = true;
      latchArmedRef.current = false;
      lockEnteredAtRef.current = now;
      lastScrollEventTimeRef.current = now;
      updateEntrancePrompt(true);
      if (lenisRef.current) {
        lenisRef.current.stop();
        lenisRef.current.start();
        lenisRef.current.scrollTo(entranceY, { immediate: true });
      }
      window.scrollTo(0, entranceY);
    };

    const enforceEntranceLatch = () => {
      const entranceY = getEntranceScrollY();
      const y = window.scrollY;
      if (y < entranceY - 24) {
        latchArmedRef.current = true;
        if (museumEntranceLockedRef.current) {
          museumEntranceLockedRef.current = false;
          updateEntrancePrompt(false);
        }
        return false;
      }
      if (latchArmedRef.current && y >= entranceY - 2) {
        engageEntranceLatch(entranceY);
        return true;
      }
      if (museumEntranceLockedRef.current && y > entranceY) {
        lenisRef.current?.scrollTo(entranceY, { immediate: true });
        window.scrollTo(0, entranceY);
        return true;
      }
      return false;
    };

    const handleGateGesture = (dy, event) => {
      if (modalOpenRef.current) {
        if (event.target?.closest?.('[data-flip-inner] .overflow-y-auto')) return;
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      if (!museumEntranceLockedRef.current) return;
      const entranceY = getEntranceScrollY();
      if (dy < -1.5) {
        // Allow immediate upward return to Stage 02
        museumEntranceLockedRef.current = false;
        updateEntrancePrompt(false);
        return;
      }
      if (dy > 0) {
        const now = performance.now();
        const elapsedLock = now - lockEnteredAtRef.current;
        const idleGap = now - lastScrollEventTimeRef.current;
        lastScrollEventTimeRef.current = now;

        if (elapsedLock >= 450 && idleGap >= 180) {
          museumEntranceLockedRef.current = false;
          latchArmedRef.current = false;
          updateEntrancePrompt(false);
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        lenisRef.current?.scrollTo(entranceY, { immediate: true });
        window.scrollTo(0, entranceY);
      }
    };

    const onCaptureWheel = (e) => handleGateGesture(e.deltaY, e);
    const onCaptureTouchStart = (e) => {
      touchLastYRef.current = e.touches?.[0]?.clientY ?? null;
    };
    const onCaptureTouchMove = (e) => {
      const curY = e.touches?.[0]?.clientY;
      if (curY == null) return;
      const dy = touchLastYRef.current != null ? touchLastYRef.current - curY : 0;
      touchLastYRef.current = curY;
      handleGateGesture(dy, e);
    };

    window.addEventListener('wheel', onCaptureWheel, { passive: false, capture: true });
    window.addEventListener('touchstart', onCaptureTouchStart, { passive: true, capture: true });
    window.addEventListener('touchmove', onCaptureTouchMove, { passive: false, capture: true });

    const applyMasterProgress = (rawP) => {
      let p = rawP;
      if (museumEntranceLockedRef.current && p > 0.48) {
        p = 0.48;
      }
      masterProgressRef.current = p;

      // 1) Stage 02 Curtain Layer (z-30):
      //    0% - 18%: translateY(100% -> 0%)
      //    18% - 34%: pinned full-screen 0%
      //    34% - 48%: translateY(0% -> -100%)
      //    48% - 100%: offscreen -100%
      let stage2Y = 100;
      if (p <= 0.18) {
        stage2Y = (1 - p / 0.18) * 100;
      } else if (p <= 0.34) {
        stage2Y = 0;
      } else if (p <= 0.48) {
        stage2Y = -((p - 0.34) / 0.14) * 100;
      } else {
        stage2Y = -100;
      }

      if (stage2LayerRef.current) {
        stage2LayerRef.current.style.transform = `translate3d(0, ${stage2Y}%, 0) translateZ(0)`;
        stage2LayerRef.current.style.visibility = p >= 0.48 ? 'hidden' : 'visible';
        stage2LayerRef.current.style.pointerEvents =
          p >= 0.14 && p <= 0.46 ? 'auto' : 'none';
      }

      // 2) Keep Stage 03 ALWAYS mounted & visible behind Stage 01/02 from initial load;
      //    once Stage 02 completely covers the viewport (p >= 0.24), step Stage 01 aside
      //    so Stage 03 is already exposed underneath when Stage 02 slides up at 0.34.
      if (stage1LayerRef.current) {
        const stage1Covered = p >= 0.24;
        stage1LayerRef.current.style.opacity = stage1Covered ? '0' : '1';
        stage1LayerRef.current.style.visibility = stage1Covered ? 'hidden' : 'visible';
        stage1LayerRef.current.style.pointerEvents = p < 0.14 ? 'auto' : 'none';
      }
      if (stage3LayerRef.current) {
        stage3LayerRef.current.style.pointerEvents = p >= 0.46 ? 'auto' : 'none';
      }

      museumScrollRef.current = p <= 0.48 ? 0 : clamp((p - 0.48) / 0.52, 0, 1);

      // 3) Canvas Power Gating: pause Stage 01 & Stage 03 canvases while Stage 02 covers viewport
      let nextCanvas = 'home';
      let nextRail = 'home';
      if (p >= 0.34) {
        nextCanvas = 'museum';
        nextRail = p >= 0.44 ? 'museum' : 'chat';
      } else if (p >= 0.18) {
        nextCanvas = 'chat';
        nextRail = 'chat';
      } else {
        nextCanvas = 'home';
        nextRail = p >= 0.12 ? 'chat' : 'home';
      }

      setActiveRail(nextRail);
      if (nextCanvas !== currentCanvasStage) {
        currentCanvasStage = nextCanvas;
        setActiveCanvasStage(nextCanvas);
      }
    };

    applyMasterProgress(0);
    window.scrollTo(0, 0);

    if (media.matches) {
      const onStaticScroll = () => {
        enforceEntranceLatch();
        const track = masterTrackRef.current;
        if (!track) return;
        const maxScroll = Math.max(1, track.offsetHeight - window.innerHeight);
        const p = clamp((window.scrollY - track.offsetTop) / maxScroll, 0, 1);
        applyMasterProgress(p);
      };
      window.addEventListener('scroll', onStaticScroll, { passive: true });
      window.__scrollyDebug = {
        masterProgressRef,
        museumScrollRef,
        museumEntranceLockedRef,
        getEntranceScrollY,
        jumpToStage,
      };
      return () => {
        media.removeEventListener?.('change', syncReduced);
        window.removeEventListener('wheel', onCaptureWheel, { capture: true });
        window.removeEventListener('touchstart', onCaptureTouchStart, { capture: true });
        window.removeEventListener('touchmove', onCaptureTouchMove, { capture: true });
        window.removeEventListener('scroll', onStaticScroll);
      };
    }

    const lenis = new Lenis({ duration: 1.0, smoothWheel: true, wheelMultiplier: 1 });
    lenisRef.current = lenis;
    lenis.scrollTo(0, { immediate: true });
    lenis.on('scroll', () => {
      enforceEntranceLatch();
      ScrollTrigger.update();
    });

    const onTick = (time) => lenis.raf(time * 1000);
    gsap.ticker.add(onTick);
    gsap.ticker.lagSmoothing(0);

    const ctx = gsap.context(() => {
      ScrollTrigger.create({
        trigger: masterTrackRef.current,
        start: 'top top',
        end: 'bottom bottom',
        scrub: 0.7,
        onUpdate: (self) => {
          enforceEntranceLatch();
          applyMasterProgress(self.progress);
        },
      });
    }, masterTrackRef);

    window.__scrollyDebug = {
      masterProgressRef,
      museumScrollRef,
      museumEntranceLockedRef,
      getEntranceScrollY,
      jumpToStage,
    };

    return () => {
      media.removeEventListener?.('change', syncReduced);
      window.removeEventListener('wheel', onCaptureWheel, { capture: true });
      window.removeEventListener('touchstart', onCaptureTouchStart, { capture: true });
      window.removeEventListener('touchmove', onCaptureTouchMove, { capture: true });
      ctx.revert();
      gsap.ticker.remove(onTick);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, [getEntranceScrollY, jumpToStage, updateEntrancePrompt]);

  // Global pointer parallax + ESC closes drawers/modals
  useEffect(() => {
    const onMove = (event) => {
      mouseRef.current = {
        x: (event.clientX / window.innerWidth - 0.5) * 2,
        y: (event.clientY / window.innerHeight - 0.5) * 2,
      };
    };
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        setAddModalOpen(false);
        setEditorOpen(false);
      }
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  const corridorExhibits = collection.exhibits.slice(0, 14);

  return (
    <div className="min-h-screen bg-[#0d1316] text-[#ece8dc]">
      <ScrollyNav
        activeStageRef={activeStageRef}
        railRefs={railRefs}
        onJump={jumpToStage}
        onToggleEditor={() => setEditorOpen((v) => !v)}
        editorAccess={collection.editorAccess}
      />

      <main>
        {/* Single Master Scrollytelling Track (650vh) */}
        <div ref={masterTrackRef} className="relative h-[650vh] bg-[#0d1316]">
          <div className="sticky top-0 h-screen w-full overflow-hidden">
            {/* Layer 1 (z-0): Stage 03 3D Museum — ALWAYS mounted & visible in DOM for instant GPU warm-up */}
            <div
              ref={stage3LayerRef}
              className="absolute inset-0 z-0"
              style={{ pointerEvents: 'none' }}
            >
              <Stage03Museum
                exhibits={corridorExhibits}
                isActiveCanvas={activeCanvasStage === 'museum'}
                museumScrollRef={museumScrollRef}
                mouseRef={mouseRef}
                reducedMotionRef={reducedMotionRef}
                entrancePromptRef={entrancePromptRef}
                onReleaseEntranceLatch={releaseEntranceLatch}
                onInspectModalChange={handleInspectModalChange}
                onScrollToStopFraction={scrollToMuseumFraction}
                onAskFollowUp={handleAskFollowUp}
                onJumpChat={() => jumpToStage('chat')}
                onOpenAddModal={() => setAddModalOpen(true)}
              />
            </div>

            {/* Layer 2 (z-10): Stage 01 Hero — visible behind Stage 02 wipe (0%-18%), stepped aside at p >= 0.24 */}
            <div
              ref={stage1LayerRef}
              className="absolute inset-0 z-10"
              style={{ opacity: 1, pointerEvents: 'auto' }}
            >
              <Stage01Hero
                isActiveCanvas={activeCanvasStage === 'home'}
                mouseRef={mouseRef}
                onJump={jumpToStage}
              />
            </div>

            {/* Layer 3 (z-30): Stage 02 AI Research Chat Curtain — GPU-composited slide */}
            <div
              ref={stage2LayerRef}
              className="absolute inset-0 z-30 will-change-transform"
              style={{
                willChange: 'transform',
                transform: 'translate3d(0, 100%, 0) translateZ(0)',
                backfaceVisibility: 'hidden',
                pointerEvents: 'none',
              }}
            >
              <Stage02AIChat
                chunksCount={collection.chunks.length}
                localEntries={localEntries}
                prefillPrompt={prefillPrompt}
                onClearPrefill={() => setPrefillPrompt('')}
                onOpenAddModal={() => setAddModalOpen(true)}
                onOpenEditorDrawer={() => setEditorOpen((v) => !v)}
                editorAccess={collection.editorAccess}
                onJumpMuseum={() => jumpToStage('museum')}
              />
            </div>
          </div>
        </div>
      </main>

      <AddKnowledgeModal
        open={addModalOpen}
        close={() => setAddModalOpen(false)}
        onSubmitEntry={handleAddKnowledgeEntry}
      />

      <EditorAccessDrawer
        open={editorOpen}
        close={() => setEditorOpen(false)}
        apiKey={apiKey}
        setApiKey={setApiKey}
        reviewerHandle={reviewerHandle}
        setReviewerHandle={setReviewerHandle}
        authStatus={authStatus}
        onUnlock={async () => {
          const data = await loadData(apiKey);
          setAuthStatus(
            data.editorAccess
              ? 'Editor mode enabled.'
              : 'Access not confirmed. Check the passkey and try again.',
          );
        }}
      />
    </div>
  );
}

createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
