import React from 'react';

const STAGES = [
  { id: 'home', num: '01', label: 'Archive Entry' },
  { id: 'chat', num: '02', label: 'AI Research Chat' },
  { id: 'museum', num: '03', label: '3D Museum' },
];

export default function ScrollyNav({
  activeStageRef,
  railRefs,
  onJump,
  onToggleEditor,
  editorAccess,
}) {
  return (
    <>
      <header className="fixed top-0 inset-x-0 z-40 h-[72px] px-[5vw] flex items-center justify-between border-b border-white/10 bg-[#101619]/78 backdrop-blur-md">
        <button
          type="button"
          className="flex items-center gap-3 font-mono text-[11px] tracking-[0.2em] uppercase text-[#ece8dc] cursor-pointer"
          onClick={() => onJump('home')}
        >
          <span className="w-7 h-7 rounded-full border border-[#d7ad72] grid place-items-center text-[#d7ad72] font-serif text-sm">
            A
          </span>
          <span>
            Archive <span className="text-[#777d79]">/</span> Living Knowledge
          </span>
        </button>

        <nav
          aria-label="Primary stages"
          className="hidden md:flex items-center gap-7 font-mono text-[10px] tracking-[0.15em] uppercase text-[#d4d1c8]"
        >
          {STAGES.map((stage) => (
            <button
              key={stage.id}
              type="button"
              onClick={() => onJump(stage.id)}
              className="hover:text-[#d7ad72] transition-colors cursor-pointer"
            >
              {stage.num} {stage.label}
            </button>
          ))}
        </nav>

        <button
          type="button"
          onClick={onToggleEditor}
          className="px-4 py-2.5 border border-[#d7ad72]/60 font-mono text-[10px] tracking-[0.15em] uppercase text-[#d7ad72] hover:bg-[#d7ad72]/10 cursor-pointer"
        >
          {editorAccess ? 'Editor active ✓' : 'Editor access ↗'}
        </button>
      </header>

      {/* Fixed left-edge vertical progress dots (3 stages) */}
      <aside
        aria-label="Stage progress indicators"
        className="hidden lg:flex flex-col gap-3.5 fixed left-4 top-1/2 -translate-y-1/2 z-40 pointer-events-none"
      >
        {STAGES.map((stage, index) => (
          <button
            key={stage.id}
            ref={(el) => {
              if (railRefs?.current) railRefs.current[index] = el;
            }}
            type="button"
            data-stage={stage.id}
            onClick={() => onJump(stage.id)}
            aria-label={`Jump to ${stage.num} ${stage.label}`}
            className="pointer-events-auto group flex items-center gap-2.5 font-mono text-[9px] tracking-[0.14em] uppercase text-[#9da39a] hover:text-[#d7ad72] cursor-pointer"
          >
            <span className="rail-dot w-2.5 h-2.5 rounded-full border border-[#d7ad72]/75 bg-transparent transition-all" />
            <span className="opacity-0 group-hover:opacity-100 transition-opacity bg-[#101619]/92 px-2 py-0.5 border border-[#e8e0cd]/15">
              {stage.num} · {stage.label}
            </span>
          </button>
        ))}
        <span ref={activeStageRef} className="sr-only">
          Active stage: 01 Archive Entry
        </span>
      </aside>
    </>
  );
}
