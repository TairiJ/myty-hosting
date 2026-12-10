import React, { useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import {
  makeCorridorTunnelGeometry,
  makeEntrancePortalGeometry,
} from './wireframeArch.js';

function EntranceParallaxRig({ mouseRef }) {
  const archMatRef = useRef(null);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    const pointer = mouseRef.current;

    // Stationary entrance Z (z = 18 at arch threshold) — ZERO Z travel on Stage 01 scroll
    state.camera.position.x = THREE.MathUtils.damp(
      state.camera.position.x,
      1.15 + pointer.x * 0.24,
      4,
      dt,
    );
    state.camera.position.y = THREE.MathUtils.damp(
      state.camera.position.y,
      0.25 + pointer.y * 0.14,
      4,
      dt,
    );
    state.camera.position.z = 18;
    state.camera.rotation.y = THREE.MathUtils.damp(
      state.camera.rotation.y,
      -0.06 - pointer.x * 0.03,
      4,
      dt,
    );
    state.camera.rotation.x = THREE.MathUtils.damp(
      state.camera.rotation.x,
      pointer.y * 0.018,
      4,
      dt,
    );

    if (archMatRef.current) {
      archMatRef.current.opacity = 0.42 + Math.sin(state.clock.elapsedTime * 1.1) * 0.05;
    }
  });

  const archGeo = useMemo(() => makeEntrancePortalGeometry(), []);
  const tunnelGeo = useMemo(() => makeCorridorTunnelGeometry(13.2, 7.6, 96, 10), []);

  useEffect(
    () => () => {
      archGeo.dispose();
      tunnelGeo.dispose();
    },
    [archGeo, tunnelGeo],
  );

  return (
    <>
      <lineSegments geometry={archGeo} position={[1.4, 0, 0]}>
        <lineBasicMaterial ref={archMatRef} color="#d7ad72" transparent opacity={0.44} />
      </lineSegments>
      <lineSegments geometry={tunnelGeo} position={[0, 0, 0]}>
        <lineBasicMaterial color="#a9c8b3" transparent opacity={0.28} />
      </lineSegments>
    </>
  );
}

export default function Stage01Hero({ isActiveCanvas, mouseRef, onJump }) {
  return (
    <section
      id="home"
      data-stage="home"
      className="relative h-full w-full overflow-hidden bg-[#0d1316]"
    >
      <div className="relative h-full w-full overflow-hidden">
        {/* Stationary 3D Entrance Backdrop — stays at 100% visibility behind hero copy during 0%-18% curtain wipe */}
        <div
          data-hero-backdrop
          className="pointer-events-none absolute inset-0 z-0"
        >
          <Canvas
            frameloop={isActiveCanvas ? 'always' : 'never'}
            dpr={[1, 1.5]}
            style={{ pointerEvents: 'none' }}
            camera={{ position: [1.15, 0.25, 18], fov: 58, near: 0.1, far: 140 }}
            gl={{ antialias: true, powerPreference: 'high-performance', alpha: false }}
          >
            <color attach="background" args={['#0d1316']} />
            <fogExp2 attach="fog" args={['#0d1316', 0.015]} />
            <EntranceParallaxRig mouseRef={mouseRef} />
          </Canvas>
          <div
            aria-hidden="true"
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(ellipse at 65% 44%, rgba(215,173,114,0.08), transparent 45%), linear-gradient(90deg, rgba(13,19,22,0.62) 0%, transparent 48%, rgba(13,19,22,0.45) 100%)',
            }}
          />
        </div>

        {/* Exact Hero Copy & Actions */}
        <div className="relative z-10 h-full flex items-center px-[7vw] md:px-[8.5vw] pt-16">
          <div data-hero-fade className="max-w-[660px] will-change-[transform,opacity]">
            <div className="eyebrow">A new kind of knowledge space · Est. 2026</div>
            <h1 className="mt-6 mb-5 font-light tracking-[-0.06em] leading-[0.93] text-[clamp(52px,8vw,112px)] text-[#ece8dc]">
              Enter the
              <br />
              <em className="italic font-serif font-light text-[#e3c69d]">living</em>{' '}
              archive.
            </h1>
            <p className="max-w-[440px] text-[15px] leading-relaxed text-[#c6c8c0]">
              Your codebase, research, and trusted sources—reimagined as a museum
              you can move through, question, and explore.
            </p>
            <div className="mt-9 flex flex-wrap items-center gap-4">
              <button
                type="button"
                className="museum-btn"
                onClick={() => onJump('chat')}
              >
                Begin the experience ↗
              </button>
              <button
                type="button"
                className="museum-btn ghost"
                onClick={() => onJump('museum')}
              >
                Enter 3D Museum
              </button>
            </div>
          </div>
        </div>

        <div
          data-hero-meta
          className="pointer-events-none hidden md:grid gap-2 text-right font-mono text-[10px] tracking-[0.14em] uppercase text-[#d9d4c8] absolute right-[5.2vw] bottom-[7%] z-10"
        >
          <span className="text-[#d7ad72]">01 — The collection</span>
          <span>Knowledge, made navigable</span>
          <span className="text-[#a9c8b3]">OPEN TO EXPLORE</span>
        </div>

        <div
          data-hero-meta
          className="pointer-events-none absolute left-[7vw] md:left-[8.5vw] bottom-[6%] z-10 flex items-center gap-4 font-mono text-[9px] tracking-[0.18em] uppercase text-[#c6c2b9]"
        >
          <span className="inline-block w-px h-10 bg-[#d7ad72]" aria-hidden="true" />
          <span>Scroll to open AI research chat</span>
        </div>
      </div>
    </section>
  );
}
