import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import gsap from 'gsap';
import { MIN_VIRTUAL_STOPS } from '../scrollyStore.js';
import {
  makeCorridorTunnelGeometry,
  makeEntrancePortalGeometry,
} from './wireframeArch.js';

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
const PORTAL_PHASE_END = 0.18;
const MAX_CORRIDOR_DEPTH = 280;
const ENTRANCE_Z = 18;
const CORRIDOR_STEP = 20;

const PEEL_VERTEX_SHADER = `
  uniform float uProgress;
  uniform float uPullDirection;
  uniform float uFlipAngle;
  uniform mat4 uStartMatrix;
  uniform mat4 uEndMatrix;
  uniform vec3 uCameraPos;
  uniform float uMinCamDist;
  uniform float uMaxCamDist;

  varying vec2 vUv;

  void main() {
    vUv = uv;

    vec4 startWorld = uStartMatrix * vec4(position, 1.0);

    float cs = cos(uFlipAngle);
    float sn = sin(uFlipAngle);
    vec3 flippedLocal = vec3(
      position.x * cs + position.z * sn,
      position.y,
      -position.x * sn + position.z * cs
    );
    vec4 endWorld = uEndMatrix * vec4(flippedLocal, 1.0);

    // Normalized distance d: 0.0 at leading edge closest to camera, 1.0 at trailing wall edge
    float camDist = distance(startWorld.xyz, uCameraPos);
    float d = clamp((camDist - uMinCamDist) / max(0.001, uMaxCamDist - uMinCamDist), 0.0, 1.0);

    float vProgress;
    if (uPullDirection >= 0.0) {
      // Opening sticky-peel stretch: leading edge peels off first, trailing wall edge lags behind
      vProgress = smoothstep(d * 0.38, 1.0, uProgress);
    } else {
      // Reverse snap-back (uProgress: 1.0 -> 0.0): wall-side edge snaps back in first
      float r = 1.0 - uProgress;
      float rVertex = smoothstep((1.0 - d) * 0.38, 1.0 - d * 0.38, r);
      vProgress = 1.0 - rVertex;
    }

    vec3 startNormal = normalize((uStartMatrix * vec4(0.0, 0.0, 1.0, 0.0)).xyz);
    vec3 endNormal = normalize((uEndMatrix * vec4(sn, 0.0, cs, 0.0)).xyz);
    vec3 lerpedNormal = normalize(mix(startNormal, endNormal, vProgress));

    float bow = sin(vProgress * 3.14159265) * 0.25;
    vec3 worldPos = mix(startWorld.xyz, endWorld.xyz, vProgress) + lerpedNormal * bow;

    gl_Position = projectionMatrix * viewMatrix * vec4(worldPos, 1.0);
  }
`;

const PEEL_FRAGMENT_SHADER = `
  uniform sampler2D uFrontMap;
  uniform sampler2D uBackMap;
  varying vec2 vUv;

  void main() {
    vec4 tex = gl_FrontFacing
      ? texture2D(uFrontMap, vUv)
      : texture2D(uBackMap, vec2(1.0 - vUv.x, vUv.y));
    gl_FragColor = vec4(tex.rgb, 0.96);
    #include <colorspace_fragment>
  }
`;

function computeEndTransformAndScreenRect(camera, cardWidth, cardHeight) {
  camera.updateMatrixWorld(true);
  const canvasEl = document.querySelector('#museum canvas');
  const viewRect = canvasEl?.getBoundingClientRect() || {
    left: 0,
    top: 0,
    width: window.innerWidth,
    height: window.innerHeight,
  };

  const dist = 5.4;
  const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
  const endPos = camera.position.clone().addScaledVector(forward, dist);
  const endQuat = camera.quaternion.clone();

  const vFovRad = THREE.MathUtils.degToRad(camera.fov);
  const visibleHeightAtDist = 2 * Math.tan(vFovRad / 2) * dist;
  const visibleWidthAtDist =
    visibleHeightAtDist * (viewRect.width / Math.max(1, viewRect.height));

  // Lock centered reading frame to the exact 2048 x 2560 (4:5) CanvasTexture aspect ratio
  const cardAspect = 2048 / 2560;
  const maxScreenW = Math.min(520, viewRect.width - 32);
  const maxScreenH = Math.min(650, viewRect.height - 84);
  let targetScreenW = maxScreenW;
  let targetScreenH = targetScreenW / cardAspect;
  if (targetScreenH > maxScreenH) {
    targetScreenH = maxScreenH;
    targetScreenW = targetScreenH * cardAspect;
  }

  const desiredWorldW = (targetScreenW / Math.max(1, viewRect.width)) * visibleWidthAtDist;
  const desiredWorldH = (targetScreenH / Math.max(1, viewRect.height)) * visibleHeightAtDist;

  const endScale = new THREE.Vector3(
    desiredWorldW / cardWidth,
    desiredWorldH / cardHeight,
    1,
  );
  const endMatrix = new THREE.Matrix4().compose(endPos, endQuat, endScale);

  // Project top-left (-cardWidth/2, +cardHeight/2, 0) and bottom-right (+cardWidth/2, -cardHeight/2, 0)
  const topLeftCorner = new THREE.Vector3(-cardWidth / 2, cardHeight / 2, 0)
    .applyMatrix4(endMatrix)
    .project(camera);
  const bottomRightCorner = new THREE.Vector3(cardWidth / 2, -cardHeight / 2, 0)
    .applyMatrix4(endMatrix)
    .project(camera);

  const leftPx = viewRect.left + (topLeftCorner.x * 0.5 + 0.5) * viewRect.width;
  const topPx = viewRect.top + (-topLeftCorner.y * 0.5 + 0.5) * viewRect.height;
  const rightPx = viewRect.left + (bottomRightCorner.x * 0.5 + 0.5) * viewRect.width;
  const bottomPx = viewRect.top + (-bottomRightCorner.y * 0.5 + 0.5) * viewRect.height;

  const minX = Math.min(leftPx, rightPx);
  const maxX = Math.max(leftPx, rightPx);
  const minY = Math.min(topPx, bottomPx);
  const maxY = Math.max(topPx, bottomPx);

  return {
    endMatrix,
    screenRect: {
      left: Math.round(minX),
      top: Math.round(minY),
      width: Math.round(maxX - minX),
      height: Math.round(maxY - minY),
    },
  };
}

function computeCamDistRange(startMatrix, cardWidth, cardHeight, cameraPos) {
  const hw = cardWidth / 2;
  const hh = cardHeight / 2;
  const corners = [
    new THREE.Vector3(-hw, -hh, 0),
    new THREE.Vector3(hw, -hh, 0),
    new THREE.Vector3(hw, hh, 0),
    new THREE.Vector3(-hw, hh, 0),
  ];
  let minDist = Infinity;
  let maxDist = -Infinity;
  for (const c of corners) {
    const dist = c.applyMatrix4(startMatrix).distanceTo(cameraPos);
    if (dist < minDist) minDist = dist;
    if (dist > maxDist) maxDist = dist;
  }
  return { minDist, maxDist };
}

function wrapLines(ctx, text, maxWidth, maxLines) {
  const words = String(text || '').split(/\s+/);
  const lines = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width > maxWidth && current) {
      lines.push(current);
      current = word;
    } else {
      current = candidate;
    }
  }
  if (current) lines.push(current);

  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = `${lines[maxLines - 1].replace(/[.,;:]?$/, '')}…`;
  }
  return lines;
}

function cleanExhibitCopy(text) {
  return String(text || '')
    .replace(/```[a-zA-Z]*\s*/g, '')
    .replace(/```/g, '')
    .replace(/^#{1,6}\s*/gm, '')
    .replace(/#{2,6}\s*/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/\s+/g, ' ')
    .trim();
}

function configureCardTexture(canvas, maxAnisotropy) {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.anisotropy = Math.max(1, maxAnisotropy || 1);
  texture.needsUpdate = true;
  return texture;
}

function drawArchitecturalFrame(ctx, W, H, accentColor) {
  ctx.fillStyle = '#0f1619';
  ctx.fillRect(0, 0, W, H);

  const glow = ctx.createRadialGradient(W * 0.86, H * 0.12, 40, W * 0.86, H * 0.12, W * 0.82);
  glow.addColorStop(0, 'rgba(215, 173, 114, 0.11)');
  glow.addColorStop(1, 'rgba(15, 22, 25, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, W, H);

  // Crisp DPR-scaled 1px architectural border + corner ticks
  const pad = 44;
  ctx.strokeStyle = accentColor;
  ctx.lineWidth = 3;
  ctx.strokeRect(pad, pad, W - pad * 2, H - pad * 2);

  const t = 44;
  const inset = 24;
  ctx.strokeStyle = '#ece8dc';
  ctx.lineWidth = 4;
  ctx.beginPath();
  // top-left
  ctx.moveTo(inset, inset + t);
  ctx.lineTo(inset, inset);
  ctx.lineTo(inset + t, inset);
  // top-right
  ctx.moveTo(W - inset - t, inset);
  ctx.lineTo(W - inset, inset);
  ctx.lineTo(W - inset, inset + t);
  // bottom-left
  ctx.moveTo(inset, H - inset - t);
  ctx.lineTo(inset, H - inset);
  ctx.lineTo(inset + t, H - inset);
  // bottom-right
  ctx.moveTo(W - inset - t, H - inset);
  ctx.lineTo(W - inset, H - inset);
  ctx.lineTo(W - inset, H - inset - t);
  ctx.stroke();
}

function makeExhibitTexture(
  exhibit,
  index,
  maxAnisotropy,
  showWallHint = false,
  targetW = 2048,
  targetH = 2560,
) {
  const W = 2048;
  const H = 2560;

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return configureCardTexture(canvas, maxAnisotropy);

  ctx.save();
  ctx.scale(targetW / W, targetH / H);

  drawArchitecturalFrame(ctx, W, H, '#d7ad72');

  const padX = 112;
  const contentW = W - padX * 2;

  ctx.fillStyle = '#d7ad72';
  ctx.font = '500 44px "DM Mono", ui-monospace, monospace';
  ctx.fillText(
    `EXHIBIT ${String(index + 1).padStart(2, '0')} · ${(exhibit.category || 'SOURCE').toUpperCase()}`,
    padX,
    180,
  );

  // Header divider rule
  ctx.strokeStyle = 'rgba(169, 200, 179, 0.24)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, 250);
  ctx.lineTo(W - padX, 250);
  ctx.stroke();

  ctx.fillStyle = '#a9c8b3';
  ctx.font = '500 34px "DM Mono", ui-monospace, monospace';
  ctx.fillText('ARCHIVE RECORD · QUESTION / TOPIC', padX, 370);

  ctx.fillStyle = '#ece8dc';
  ctx.font = '400 104px Georgia, serif';
  const titleLines = wrapLines(ctx, exhibit.title, contentW, 4);
  titleLines.forEach((line, i) => ctx.fillText(line, padX, 504 + i * 130));

  const summaryStartY = 504 + Math.max(1, titleLines.length) * 130 + 96;
  ctx.fillStyle = '#d0d5cd';
  ctx.font = '400 58px Manrope, sans-serif';
  const summaryLines = wrapLines(ctx, cleanExhibitCopy(exhibit.summary), contentW, 9);
  summaryLines.forEach((line, i) => ctx.fillText(line, padX, summaryStartY + i * 88));

  // Bottom architectural dock divider (DOM action buttons dock cleanly underneath)
  const footerRuleY = 2240;
  ctx.strokeStyle = 'rgba(169, 200, 179, 0.24)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, footerRuleY);
  ctx.lineTo(W - padX, footerRuleY);
  ctx.stroke();

  if (showWallHint) {
    ctx.fillStyle = '#d7ad72';
    ctx.font = '500 42px "DM Mono", ui-monospace, monospace';
    ctx.fillText('CLICK FRAME TO INSPECT ↗', padX, 2384);
  }

  ctx.restore();
  return configureCardTexture(canvas, maxAnisotropy);
}

function makeBackProofTexture(
  exhibit,
  maxAnisotropy,
  targetW = 2048,
  targetH = 2560,
) {
  const W = 2048;
  const H = 2560;

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) return configureCardTexture(canvas, maxAnisotropy);

  ctx.save();
  ctx.scale(targetW / W, targetH / H);

  drawArchitecturalFrame(ctx, W, H, '#a9c8b3');

  const padX = 112;
  const contentW = W - padX * 2;
  const pct = Math.round((exhibit.confidenceScore || 0.94) * 100);

  ctx.fillStyle = '#a9c8b3';
  ctx.font = '500 44px "DM Mono", ui-monospace, monospace';
  ctx.fillText(`VERIFIED ANSWER · ${pct}% MATCH`, padX, 180);

  // Header divider rule
  ctx.strokeStyle = 'rgba(169, 200, 179, 0.24)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, 250);
  ctx.lineTo(W - padX, 250);
  ctx.stroke();

  ctx.fillStyle = '#d7ad72';
  ctx.font = '500 34px "DM Mono", ui-monospace, monospace';
  ctx.fillText('GROUNDED RESPONSE', padX, 370);

  ctx.fillStyle = '#f2efe6';
  ctx.font = '400 60px Georgia, serif';
  const ansLines = wrapLines(ctx, cleanExhibitCopy(exhibit.answer), contentW, 11);
  ansLines.forEach((line, i) => ctx.fillText(line, padX, 494 + i * 92));

  // Source Proof highlight block
  const proofBoxY = 1650;
  const proofBoxH = 440;
  ctx.fillStyle = '#172327';
  ctx.fillRect(padX, proofBoxY, contentW, proofBoxH);
  ctx.strokeStyle = 'rgba(215, 173, 114, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(padX, proofBoxY, contentW, proofBoxH);
  ctx.fillStyle = '#d7ad72';
  ctx.fillRect(padX, proofBoxY, 12, proofBoxH);

  ctx.fillStyle = '#d7ad72';
  ctx.font = '500 36px "DM Mono", ui-monospace, monospace';
  ctx.fillText('SOURCE PROOF CITATION', padX + 52, proofBoxY + 86);

  ctx.fillStyle = '#e0e5dd';
  ctx.font = '500 44px "DM Mono", ui-monospace, monospace';
  const citeLines = wrapLines(
    ctx,
    exhibit.sourceCitation || 'Archive Citation',
    contentW - 104,
    3,
  );
  citeLines.forEach((line, i) =>
    ctx.fillText(line, padX + 52, proofBoxY + 178 + i * 74),
  );

  // Bottom architectural dock divider (DOM action buttons dock cleanly underneath)
  const footerRuleY = 2240;
  ctx.strokeStyle = 'rgba(169, 200, 179, 0.24)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, footerRuleY);
  ctx.lineTo(W - padX, footerRuleY);
  ctx.stroke();

  ctx.restore();
  return configureCardTexture(canvas, maxAnisotropy);
}

function MuseumWarmupController({ warmupDone, onWarmupDone, exhibitsLength }) {
  const { gl, scene, camera, invalidate } = useThree();
  const framesRenderedRef = useRef(0);
  const compiledRef = useRef(false);

  // Warm-up dummy material using PEEL_VERTEX_SHADER / PEEL_FRAGMENT_SHADER so custom shaders pre-compile on load
  const peelPrecompileMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: PEEL_VERTEX_SHADER,
        fragmentShader: PEEL_FRAGMENT_SHADER,
        side: THREE.DoubleSide,
        transparent: true,
        uniforms: {
          uProgress: { value: 0 },
          uPullDirection: { value: 1 },
          uFlipAngle: { value: 0 },
          uStartMatrix: { value: new THREE.Matrix4() },
          uEndMatrix: { value: new THREE.Matrix4() },
          uCameraPos: { value: new THREE.Vector3() },
          uMinCamDist: { value: 1 },
          uMaxCamDist: { value: 10 },
          uFrontMap: { value: new THREE.DataTexture(new Uint8Array([15, 22, 25, 255]), 1, 1) },
          uBackMap: { value: new THREE.DataTexture(new Uint8Array([15, 22, 25, 255]), 1, 1) },
        },
      }),
    [],
  );

  useEffect(
    () => () => {
      peelPrecompileMat.uniforms.uFrontMap.value?.dispose?.();
      peelPrecompileMat.uniforms.uBackMap.value?.dispose?.();
      peelPrecompileMat.dispose();
    },
    [peelPrecompileMat],
  );

  // Compile all corridor, arch, frame, and custom shaders immediately on initial mount
  useEffect(() => {
    if (compiledRef.current) return;
    compiledRef.current = true;
    try {
      gl.compile(scene, camera);
    } catch {
      // Safe fallback if driver compiles lazily
    }
  }, [gl, scene, camera]);

  // Compile and paint whenever exhibits arrive while still off-screen
  useEffect(() => {
    if (exhibitsLength > 0) {
      try {
        gl.compile(scene, camera);
      } catch {
        // Ignore
      }
      invalidate();
    }
  }, [exhibitsLength, gl, scene, camera, invalidate]);

  // Render 2 warm-up frames on initial startup before pausing off-screen loop
  useFrame(() => {
    if (warmupDone) return;
    framesRenderedRef.current += 1;
    window.__museumDebug = {
      ...(window.__museumDebug || {}),
      warmupFrames: framesRenderedRef.current,
      warmupDone: framesRenderedRef.current >= 2,
    };
    if (framesRenderedRef.current >= 2) {
      onWarmupDone?.();
    }
  });

  // Pre-compile custom peel shader behind the entrance camera without appearing in view
  return (
    <mesh position={[0, 0, ENTRANCE_Z + 20]} scale={[0.001, 0.001, 0.001]} material={peelPrecompileMat}>
      <planeGeometry args={[1, 1, 2, 2]} />
    </mesh>
  );
}

function OverlayWarmupController({ active }) {
  const { gl, scene, camera, invalidate } = useThree();
  const compiledRef = useRef(false);
  const warmupMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: PEEL_VERTEX_SHADER,
        fragmentShader: PEEL_FRAGMENT_SHADER,
        side: THREE.DoubleSide,
        transparent: true,
        uniforms: {
          uProgress: { value: 0 },
          uPullDirection: { value: 1 },
          uFlipAngle: { value: 0 },
          uStartMatrix: { value: new THREE.Matrix4() },
          uEndMatrix: { value: new THREE.Matrix4() },
          uCameraPos: { value: new THREE.Vector3() },
          uMinCamDist: { value: 1 },
          uMaxCamDist: { value: 10 },
          uFrontMap: { value: new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1) },
          uBackMap: { value: new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1) },
        },
      }),
    [],
  );

  useEffect(() => () => {
    warmupMat.uniforms.uFrontMap.value?.dispose?.();
    warmupMat.uniforms.uBackMap.value?.dispose?.();
    warmupMat.dispose();
  }, [warmupMat]);

  useEffect(() => {
    if (compiledRef.current) return;
    compiledRef.current = true;
    try {
      gl.compile(scene, camera);
    } catch {
      // Safe fallback
    }
  }, [gl, scene, camera]);

  // Clear transparent z-45 overlay framebuffer whenever inspection ends
  useEffect(() => {
    if (!active) {
      gl.setRenderTarget(null);
      gl.clear(true, true, true);
      invalidate();
    }
  }, [active, gl, invalidate]);

  if (active) return null;
  return (
    <mesh position={[0, 0, ENTRANCE_Z + 20]} scale={[0.0001, 0.0001, 0.0001]} material={warmupMat}>
      <planeGeometry args={[1, 1, 2, 2]} />
    </mesh>
  );
}

function OverlayCameraSync({ cameraSnapshot }) {
  const { camera } = useThree();
  useLayoutEffect(() => {
    if (!cameraSnapshot) return;
    camera.position.copy(cameraSnapshot.position);
    camera.quaternion.copy(cameraSnapshot.quaternion);
    camera.fov = cameraSnapshot.fov;
    camera.near = cameraSnapshot.near;
    camera.far = cameraSnapshot.far;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld(true);
  }, [camera, cameraSnapshot]);
  return null;
}

function ElasticPeelMesh({
  session,
  exhibitIndex,
  frameStartGetterRef,
  backdropRef,
  onArrivedAtCamera,
  onFinishedClose,
  registerCloseTrigger,
  registerFlipTrigger,
}) {
  const { camera, gl, scene } = useThree();
  const maxAnisotropy = useMemo(() => gl.capabilities.getMaxAnisotropy(), [gl]);
  const meshRef = useRef(null);
  const isClosingRef = useRef(false);
  const arrivedNotifiedRef = useRef(false);
  const progressTweenRef = useRef(null);
  const flipTweenRef = useRef(null);

  const width = session.cardWidth;
  const height = session.cardHeight;

  // Generate ultra-sharp 2048x2560 textures synchronously on demand for the active inspected card
  const frontTexture = useMemo(
    () => makeExhibitTexture(session.exhibit, exhibitIndex, maxAnisotropy, false, 2048, 2560),
    [session.exhibit, exhibitIndex, maxAnisotropy],
  );
  const backTexture = useMemo(
    () => makeBackProofTexture(session.exhibit, maxAnisotropy, 2048, 2560),
    [session.exhibit, maxAnisotropy],
  );

  useEffect(
    () => () => {
      frontTexture.dispose();
      backTexture.dispose();
    },
    [frontTexture, backTexture],
  );

  const shaderMaterial = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: PEEL_VERTEX_SHADER,
        fragmentShader: PEEL_FRAGMENT_SHADER,
        side: THREE.DoubleSide,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        uniforms: {
          uProgress: { value: 0 },
          uPullDirection: { value: 1 },
          uFlipAngle: { value: 0 },
          uStartMatrix: { value: new THREE.Matrix4() },
          uEndMatrix: { value: new THREE.Matrix4() },
          uCameraPos: { value: new THREE.Vector3() },
          uMinCamDist: { value: 1 },
          uMaxCamDist: { value: 10 },
          uFrontMap: { value: frontTexture },
          uBackMap: { value: backTexture },
        },
      }),
    [frontTexture, backTexture],
  );

  useEffect(() => () => shaderMaterial.dispose(), [shaderMaterial]);

  const onArrivedRef = useRef(onArrivedAtCamera);
  const onFinishedCloseRef = useRef(onFinishedClose);
  onArrivedRef.current = onArrivedAtCamera;
  onFinishedCloseRef.current = onFinishedClose;

  // Launch opening GSAP peel animation (uProgress: 0.0 -> 1.0, symmetric 0.7s power3.inOut)
  useEffect(() => {
    isClosingRef.current = false;
    arrivedNotifiedRef.current = false;
    const startMat =
      frameStartGetterRef.current[session.exhibit.id]?.() || session.startMatrix;
    const { endMatrix, screenRect } = computeEndTransformAndScreenRect(
      camera,
      width,
      height,
    );
    const { minDist, maxDist } = computeCamDistRange(
      startMat,
      width,
      height,
      camera.position,
    );

    shaderMaterial.uniforms.uStartMatrix.value.copy(startMat);
    shaderMaterial.uniforms.uEndMatrix.value.copy(endMatrix);
    shaderMaterial.uniforms.uCameraPos.value.copy(camera.position);
    shaderMaterial.uniforms.uMinCamDist.value = minDist;
    shaderMaterial.uniforms.uMaxCamDist.value = maxDist;
    shaderMaterial.uniforms.uPullDirection.value = 1.0;
    shaderMaterial.uniforms.uFlipAngle.value = 0.0;
    shaderMaterial.uniforms.uProgress.value = 0.0;

    if (backdropRef?.current) {
      backdropRef.current.style.opacity = '0';
      backdropRef.current.style.pointerEvents = 'none';
    }

    flipTweenRef.current?.kill();
    progressTweenRef.current?.kill();
    progressTweenRef.current = gsap.to(shaderMaterial.uniforms.uProgress, {
      value: 1.0,
      duration: 0.7,
      ease: 'power3.inOut',
      onUpdate: () => {
        const p = shaderMaterial.uniforms.uProgress.value;
        if (backdropRef?.current) {
          backdropRef.current.style.opacity = String(p * 0.65);
          backdropRef.current.style.pointerEvents =
            p >= 0.98 && !isClosingRef.current ? 'auto' : 'none';
        }
        if (!arrivedNotifiedRef.current && p >= 0.98 && !isClosingRef.current) {
          arrivedNotifiedRef.current = true;
          onArrivedRef.current?.(screenRect);
        }
      },
      onComplete: () => {
        if (!arrivedNotifiedRef.current && !isClosingRef.current) {
          arrivedNotifiedRef.current = true;
          onArrivedRef.current?.(screenRect);
        }
        if (backdropRef?.current && !isClosingRef.current) {
          backdropRef.current.style.opacity = '0.65';
          backdropRef.current.style.pointerEvents = 'auto';
        }
      },
    });

    return () => {
      flipTweenRef.current?.kill();
      progressTweenRef.current?.kill();
    };
  }, [session, camera, width, height, shaderMaterial, frameStartGetterRef, backdropRef]);

  // Smoothly flip the 3D card mesh itself (rotation.y: 0 <-> Math.PI)
  const triggerFlip = useCallback(
    (nextFlipped) => {
      if (isClosingRef.current) return;
      flipTweenRef.current?.kill();
      flipTweenRef.current = gsap.to(shaderMaterial.uniforms.uFlipAngle, {
        value: nextFlipped ? Math.PI : 0.0,
        duration: 0.6,
        ease: 'power2.inOut',
      });
    },
    [shaderMaterial],
  );

  // Guard camera-relative transforms strictly to active uProgress > 0.001; reset when inactive or closed
  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    const p = shaderMaterial.uniforms.uProgress.value;

    if (!session?.exhibit?.id || (isClosingRef.current && p <= 0.001)) {
      shaderMaterial.uniforms.uProgress.value = 0.0;
      shaderMaterial.uniforms.uFlipAngle.value = 0.0;
      mesh.rotation.set(0, 0, 0);
      mesh.scale.set(1, 1, 1);
      mesh.visible = false;
      return;
    }

    if (p <= 0.001) return;

    mesh.visible = true;
    const liveStartMat =
      frameStartGetterRef.current[session.exhibit.id]?.() || session.startMatrix;
    const { endMatrix } = computeEndTransformAndScreenRect(camera, width, height);
    shaderMaterial.uniforms.uStartMatrix.value.copy(liveStartMat);
    shaderMaterial.uniforms.uEndMatrix.value.copy(endMatrix);
    shaderMaterial.uniforms.uCameraPos.value.copy(camera.position);
  });

  // Trigger reverse snap-back animation (untwist 0.35s if flipped, then uProgress: 1.0 -> 0.0 in 0.7s)
  const triggerClose = useCallback(() => {
    if (isClosingRef.current) return;
    isClosingRef.current = true;

    const liveStartMat =
      frameStartGetterRef.current[session.exhibit.id]?.() || session.startMatrix;
    const { endMatrix } = computeEndTransformAndScreenRect(camera, width, height);
    const { minDist, maxDist } = computeCamDistRange(
      liveStartMat,
      width,
      height,
      camera.position,
    );

    shaderMaterial.uniforms.uStartMatrix.value.copy(liveStartMat);
    shaderMaterial.uniforms.uEndMatrix.value.copy(endMatrix);
    shaderMaterial.uniforms.uCameraPos.value.copy(camera.position);
    shaderMaterial.uniforms.uMinCamDist.value = minDist;
    shaderMaterial.uniforms.uMaxCamDist.value = maxDist;
    shaderMaterial.uniforms.uPullDirection.value = -1.0;

    if (backdropRef?.current) {
      backdropRef.current.style.pointerEvents = 'none';
    }

    flipTweenRef.current?.kill();
    progressTweenRef.current?.kill();

    const tl = gsap.timeline({
      onComplete: () => {
        if (meshRef.current) {
          meshRef.current.visible = false;
          meshRef.current.rotation.set(0, 0, 0);
          meshRef.current.scale.set(1, 1, 1);
        }
        shaderMaterial.uniforms.uProgress.value = 0.0;
        shaderMaterial.uniforms.uFlipAngle.value = 0.0;
        gl.setRenderTarget(null);
        gl.clear(true, true, true);
        gl.render(scene, camera);
        if (backdropRef?.current) {
          backdropRef.current.style.opacity = '0';
          backdropRef.current.style.pointerEvents = 'none';
        }
        onFinishedCloseRef.current?.();
      },
    });

    if (Math.abs(shaderMaterial.uniforms.uFlipAngle.value) > 0.02) {
      tl.to(shaderMaterial.uniforms.uFlipAngle, {
        value: 0.0,
        duration: 0.35,
        ease: 'power2.inOut',
      });
    }

    tl.to(shaderMaterial.uniforms.uProgress, {
      value: 0.0,
      duration: 0.7,
      ease: 'power3.inOut',
      onUpdate: () => {
        if (backdropRef?.current) {
          backdropRef.current.style.opacity = String(
            shaderMaterial.uniforms.uProgress.value * 0.65,
          );
          backdropRef.current.style.pointerEvents = 'none';
        }
      },
    });

    progressTweenRef.current = tl;
  }, [session, camera, gl, scene, width, height, shaderMaterial, frameStartGetterRef, backdropRef]);

  useEffect(() => {
    registerCloseTrigger(triggerClose);
    registerFlipTrigger(triggerFlip);
    return () => {
      registerCloseTrigger(null);
      registerFlipTrigger(null);
    };
  }, [registerCloseTrigger, triggerClose, registerFlipTrigger, triggerFlip]);

  return (
    <mesh
      ref={meshRef}
      frustumCulled={false}
      renderOrder={999}
      material={shaderMaterial}
    >
      <planeGeometry args={[width, height, 24, 24]} />
    </mesh>
  );
}

function ExhibitFrame({
  exhibit,
  index,
  activeIndex,
  isFlipped,
  isDetached,
  pulseTimestamp,
  frameStartGetterRef,
  onSelect,
  narrow,
}) {
  const { gl } = useThree();
  const maxAnisotropy = useMemo(() => gl.capabilities.getMaxAnisotropy(), [gl]);
  const groupRef = useRef(null);
  const flipGroupRef = useRef(null);
  const frameMatRef = useRef(null);
  const frontMatRef = useRef(null);
  const backMatRef = useRef(null);
  const frontGeoRef = useRef(null);
  const backGeoRef = useRef(null);
  const [hovered, setHovered] = useState(false);

  const slot = index % 4;
  const isActive = hovered || activeIndex === index;

  // Draw crisp 1024x1280 wall card textures synchronously inside useMemo (never null)
  const frontTexture = useMemo(
    () => makeExhibitTexture(exhibit, index, maxAnisotropy, true, 1024, 1280),
    [exhibit, index, maxAnisotropy],
  );
  const backTexture = useMemo(
    () => makeBackProofTexture(exhibit, maxAnisotropy, 1024, 1280),
    [exhibit, maxAnisotropy],
  );

  useEffect(
    () => () => {
      frontTexture.dispose();
      backTexture.dispose();
    },
    [frontTexture, backTexture],
  );

  // Force material update whenever map binds or swaps so cards never render solid white
  useEffect(() => {
    if (frontMatRef.current) frontMatRef.current.needsUpdate = true;
    if (backMatRef.current) backMatRef.current.needsUpdate = true;
  }, [frontTexture, backTexture]);

  const z = -18 - index * CORRIDOR_STEP;
  const width = narrow ? 2.4 : 2.88;
  const height = narrow ? 3.0 : 3.6;

  // Recompute bounding spheres on subdivided card planes so R3F raycasting hits reliably
  useEffect(() => {
    frontGeoRef.current?.computeBoundingSphere();
    backGeoRef.current?.computeBoundingSphere();
  }, [width, height]);

  let position = [-6.0, 0.1 + (index % 2) * 0.4, z];
  let rotation = [0, Math.PI / 2, 0];

  if (slot === 1) {
    position = [6.0, 0.1 + (index % 2) * 0.4, z];
    rotation = [0, -Math.PI / 2, 0];
  } else if (slot === 2) {
    position = [0, 3.45, z];
    rotation = [Math.PI / 2, 0, index % 2 ? 0.04 : -0.04];
  } else if (slot === 3) {
    position = [0, -3.45, z];
    rotation = [-Math.PI / 2, 0, index % 2 ? -0.04 : 0.04];
  }

  useEffect(() => {
    const mapRef = frameStartGetterRef.current;
    mapRef[exhibit.id] = () => {
      groupRef.current?.updateMatrixWorld(true);
      return groupRef.current?.matrixWorld.clone() || new THREE.Matrix4();
    };
    return () => {
      delete mapRef[exhibit.id];
    };
  }, [exhibit.id, frameStartGetterRef]);

  useFrame((state, delta) => {
    const dt = Math.min(delta, 0.05);
    if (groupRef.current) {
      groupRef.current.position.z = THREE.MathUtils.damp(
        groupRef.current.position.z,
        z + (hovered && !isDetached ? 0.28 : 0) + Math.sin(state.clock.elapsedTime * 0.75 + index) * 0.03,
        6,
        dt,
      );
    }
    if (flipGroupRef.current) {
      flipGroupRef.current.scale.set(1, 1, 1);
      if (!isFlipped && Math.abs(flipGroupRef.current.rotation.y) < 0.002) {
        flipGroupRef.current.rotation.set(0, 0, 0);
      } else {
        flipGroupRef.current.rotation.y = THREE.MathUtils.damp(
          flipGroupRef.current.rotation.y,
          isFlipped ? Math.PI : 0,
          7,
          dt,
        );
      }
    }
    if (frameMatRef.current) {
      const pulsing = pulseTimestamp && performance.now() < pulseTimestamp;
      if (isDetached) {
        frameMatRef.current.opacity = 0.22;
        frameMatRef.current.color.set('#a9c8b3');
      } else if (pulsing) {
        const remaining = (pulseTimestamp - performance.now()) / 550;
        frameMatRef.current.opacity = 0.72 + Math.sin(remaining * Math.PI) * 0.28;
        frameMatRef.current.color.set('#ffe2a8');
      } else {
        frameMatRef.current.opacity = isActive || isFlipped ? 1 : 0.72;
        frameMatRef.current.color.set(isFlipped || isActive ? '#e8c48d' : '#a9c8b3');
      }
    }
  });

  return (
    <group
      ref={groupRef}
      position={position}
      rotation={rotation}
      onPointerOver={(event) => {
        event.stopPropagation();
        setHovered(true);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        setHovered(false);
        document.body.style.cursor = 'auto';
      }}
      onClick={(event) => {
        event.stopPropagation();
        groupRef.current?.updateMatrixWorld(true);
        onSelect(exhibit, index, groupRef.current?.matrixWorld.clone(), width, height);
      }}
    >
      <group ref={flipGroupRef}>
        <mesh position={[0, 0, 0.02]} visible={!isDetached}>
          <planeGeometry ref={frontGeoRef} args={[width, height, 24, 24]} />
          <meshBasicMaterial
            ref={frontMatRef}
            key={frontTexture.uuid}
            map={frontTexture}
            color="#ffffff"
            side={THREE.FrontSide}
          />
        </mesh>
        <mesh position={[0, 0, -0.02]} rotation={[0, Math.PI, 0]} visible={!isDetached}>
          <planeGeometry ref={backGeoRef} args={[width, height, 24, 24]} />
          <meshBasicMaterial
            ref={backMatRef}
            key={backTexture.uuid}
            map={backTexture}
            color="#ffffff"
            side={THREE.FrontSide}
          />
        </mesh>
        <lineSegments>
          <edgesGeometry args={[new THREE.PlaneGeometry(width + 0.08, height + 0.08)]} />
          <lineBasicMaterial
            ref={frameMatRef}
            color="#a9c8b3"
            transparent
            opacity={0.72}
          />
        </lineSegments>
      </group>
    </group>
  );
}

function MuseumCameraRig({
  museumScrollRef,
  walkRef,
  keysRef,
  mouseRef,
  liveCameraRef,
  isActiveCanvas,
  isInspecting,
  reducedMotionRef,
  maxDepth,
  exhibitsLength,
  telemetryRefs,
  narrow,
}) {
  const archMatRef = useRef(null);

  useFrame((state, delta) => {
    if (liveCameraRef) liveCameraRef.current = state.camera;
    const dt = Math.min(Math.max(delta, 0.001), 0.05);
    const keys = keysRef.current;
    const walk = walkRef.current;

    if (isActiveCanvas && !isInspecting) {
      const zSpeed = 34 * dt;
      const xSpeed = 7.5 * dt;
      if (keys.w || keys.arrowup) walk.z = clamp(walk.z + zSpeed, -ENTRANCE_Z - maxDepth, maxDepth);
      if (keys.s || keys.arrowdown) walk.z = clamp(walk.z - zSpeed, -ENTRANCE_Z - maxDepth, maxDepth);
      if (keys.a) walk.x = clamp(walk.x - xSpeed, -3.2, 3.2);
      if (keys.d) walk.x = clamp(walk.x + xSpeed, -3.2, 3.2);
    }

    const p = clamp(museumScrollRef.current, 0, 1);
    let scrollZ;
    if (p <= PORTAL_PHASE_END) {
      const phase1 = p / PORTAL_PHASE_END;
      scrollZ = ENTRANCE_Z * (1 - phase1);
    } else {
      const phase2 = (p - PORTAL_PHASE_END) / (1 - PORTAL_PHASE_END);
      scrollZ = -phase2 * maxDepth;
    }

    const targetZ = clamp(scrollZ - walk.z, -maxDepth, ENTRANCE_Z);
    const portalBlend = clamp(targetZ / ENTRANCE_Z, 0, 1);

    const pointer = isInspecting ? { x: 0, y: 0 } : mouseRef.current;
    const targetX = walk.x + pointer.x * 0.22 + portalBlend * 1.1;
    const targetY = portalBlend * 0.22 + pointer.y * 0.13;
    const targetYaw = walk.yaw - pointer.x * 0.028 - portalBlend * 0.05;
    const targetPitch = walk.pitch + pointer.y * 0.018;

    const dampSpeed = reducedMotionRef.current ? 20 : 7;

    if (!isInspecting) {
      state.camera.position.x = THREE.MathUtils.damp(state.camera.position.x, targetX, dampSpeed, dt);
      state.camera.position.y = THREE.MathUtils.damp(state.camera.position.y, targetY, dampSpeed, dt);
      state.camera.position.z = THREE.MathUtils.damp(state.camera.position.z, targetZ, dampSpeed, dt);
      state.camera.rotation.y = THREE.MathUtils.damp(state.camera.rotation.y, targetYaw, dampSpeed, dt);
      state.camera.rotation.x = THREE.MathUtils.damp(state.camera.rotation.x, targetPitch, dampSpeed, dt);
      state.camera.fov = THREE.MathUtils.damp(state.camera.fov, narrow ? 70 : 58, 5, dt);
      state.camera.updateProjectionMatrix();
    }

    if (archMatRef.current) {
      archMatRef.current.opacity = 0.42 + Math.sin(state.clock.elapsedTime * 1.1) * 0.05;
    }

    if (telemetryRefs.titleOverlayEl?.current) {
      const fade = clamp(1 - p / PORTAL_PHASE_END, 0, 1);
      telemetryRefs.titleOverlayEl.current.style.opacity = String(fade);
      telemetryRefs.titleOverlayEl.current.style.transform = `translate3d(0, ${(1 - fade) * -28}px, 0)`;
    }

    const tunnelDepth = clamp(-targetZ, 0, maxDepth);
    const virtualCount = Math.max(MIN_VIRTUAL_STOPS, exhibitsLength);
    const stopIdx = clamp(
      Math.round((tunnelDepth / Math.max(1, maxDepth)) * (virtualCount - 1)),
      0,
      virtualCount - 1,
    );
    const exIdx = exhibitsLength > 0 ? clamp(stopIdx, 0, exhibitsLength - 1) : 0;
    const counterText = exhibitsLength > 0
      ? `${String(exIdx + 1).padStart(2, '0')} / ${String(exhibitsLength).padStart(2, '0')}`
      : '01 / 00';

    if (telemetryRefs.depthEl?.current) {
      const signedStr =
        targetZ > 0.5
          ? `+${Math.round(targetZ)}m`
          : `−${String(Math.round(tunnelDepth)).padStart(2, '0')}m`;
      telemetryRefs.depthEl.current.textContent = `Z: ${signedStr} / −${Math.round(maxDepth)}m`;
    }
    if (telemetryRefs.stopEl?.current) {
      telemetryRefs.stopEl.current.textContent = `STOP ${String(stopIdx + 1).padStart(2, '0')} / ${String(virtualCount).padStart(2, '0')}`;
    }
    if (telemetryRefs.counterEl?.current) {
      telemetryRefs.counterEl.current.textContent = `EXHIBIT ${counterText}`;
    }
    if (telemetryRefs.progressBarEl?.current) {
      telemetryRefs.progressBarEl.current.style.height = `${clamp((tunnelDepth / Math.max(1, maxDepth)) * 100, 0, 100)}%`;
    }
  });

  const archGeo = useMemo(() => makeEntrancePortalGeometry(), []);
  useEffect(() => () => archGeo.dispose(), [archGeo]);

  return (
    <lineSegments geometry={archGeo} position={[1.4, 0, 0]}>
      <lineBasicMaterial ref={archMatRef} color="#d7ad72" transparent opacity={0.44} />
    </lineSegments>
  );
}

export default function Stage03Museum({
  exhibits,
  isActiveCanvas,
  museumScrollRef,
  mouseRef,
  reducedMotionRef,
  entrancePromptRef,
  onReleaseEntranceLatch,
  onInspectModalChange,
  onScrollToStopFraction,
  onAskFollowUp,
  onJumpChat,
  onOpenAddModal,
}) {
  const [narrow, setNarrow] = useState(window.innerWidth < 768);
  const [activeStop, setActiveStop] = useState(0);
  const [flippedIds, setFlippedIds] = useState(() => ({}));
  const [peelSession, setPeelSession] = useState(null); // { exhibit, index, startMatrix, cardWidth, cardHeight }
  const [handOffRect, setHandOffRect] = useState(null); // { left, top, width, height }
  const [cardFlipped, setCardFlipped] = useState(false);
  const [closingPending, setClosingPending] = useState(false);
  const [pulseState, setPulseState] = useState({ id: null, until: 0 });
  const [autoFlight, setAutoFlight] = useState(false);
  const [warmupDone, setWarmupDone] = useState(false);

  const walkRef = useRef({ x: 0, z: 0, yaw: 0, pitch: 0 });
  const keysRef = useRef({});
  const dragRef = useRef({ active: false, lastX: 0, lastY: 0 });
  const frameStartGetterRef = useRef({});
  const liveCameraRef = useRef(null);
  const backdropRef = useRef(null);
  const closeMeshTriggerRef = useRef(null);
  const flipMeshTriggerRef = useRef(null);

  const telemetryRefs = useRef({
    depthEl: React.createRef(),
    stopEl: React.createRef(),
    counterEl: React.createRef(),
    progressBarEl: React.createRef(),
    titleOverlayEl: React.createRef(),
  });

  const virtualCount = Math.max(MIN_VIRTUAL_STOPS, exhibits.length);
  const maxDepth = Math.max(MAX_CORRIDOR_DEPTH, (virtualCount - 1) * CORRIDOR_STEP);
  const tunnelLength = maxDepth + 70;
  const tunnelGeometry = useMemo(
    () => makeCorridorTunnelGeometry(narrow ? 11.2 : 13.4, 7.6, tunnelLength, 14),
    [narrow, tunnelLength],
  );

  useEffect(() => () => tunnelGeometry.dispose(), [tunnelGeometry]);

  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < 768);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const startPeelInspect = useCallback(
    (exhibit, idx, explicitMatrix, explicitW, explicitH) => {
      if (!exhibit || peelSession) return;
      const startMat =
        explicitMatrix ||
        frameStartGetterRef.current[exhibit.id]?.() ||
        new THREE.Matrix4();
      const cardW = explicitW || (narrow ? 2.4 : 2.88);
      const cardH = explicitH || (narrow ? 3.0 : 3.6);
      const cam = liveCameraRef.current;
      if (cam) cam.updateMatrixWorld(true);
      const cameraSnapshot = cam
        ? {
            position: cam.position.clone(),
            quaternion: cam.quaternion.clone(),
            fov: cam.fov,
            near: cam.near,
            far: cam.far,
          }
        : null;
      setHandOffRect(null);
      setCardFlipped(false);
      setClosingPending(false);
      setPeelSession({
        exhibit,
        index: idx,
        startMatrix: startMat,
        cardWidth: cardW,
        cardHeight: cardH,
        cameraSnapshot,
      });
    },
    [narrow, peelSession],
  );

  const handleToggleInspectFlip = useCallback(() => {
    if (!peelSession || !handOffRect || closingPending) return;
    setCardFlipped((prev) => {
      const next = !prev;
      flipMeshTriggerRef.current?.(next);
      return next;
    });
  }, [peelSession, handOffRect, closingPending]);

  const beginReverseClose = useCallback(() => {
    if (!peelSession || closingPending) return;
    setClosingPending(true);
    setHandOffRect(null);
    setCardFlipped(false);
    closeMeshTriggerRef.current?.();
  }, [closingPending, peelSession]);

  const finalizeClose = useCallback((skipPulse = false) => {
    setPeelSession((prev) => {
      if (prev) {
        setFlippedIds((ids) => ({ ...ids, [prev.exhibit.id]: false }));
        if (!skipPulse) {
          setPulseState({ id: prev.exhibit.id, until: performance.now() + 550 });
        }
      }
      return null;
    });
    setHandOffRect(null);
    setCardFlipped(false);
    setClosingPending(false);
  }, []);

  useEffect(() => {
    const isLocked = Boolean(peelSession || closingPending);
    if (isLocked) {
      keysRef.current = {};
      dragRef.current.active = false;
    }
    onInspectModalChange?.(isLocked);
  }, [peelSession, closingPending, onInspectModalChange]);

  const stepStop = useCallback(
    (delta) => {
      const next = ((activeStop + delta) % virtualCount + virtualCount) % virtualCount;
      setActiveStop(next);
      const fraction =
        PORTAL_PHASE_END + (1 - PORTAL_PHASE_END) * (next / Math.max(1, virtualCount - 1));
      walkRef.current.z = 0;
      onScrollToStopFraction?.(fraction);
    },
    [activeStop, onScrollToStopFraction, virtualCount],
  );

  useEffect(() => {
    if (!autoFlight) return undefined;
    const id = window.setInterval(() => stepStop(1), 3600);
    return () => window.clearInterval(id);
  }, [autoFlight, stepStop]);

  useEffect(() => {
    const onKeyDown = (event) => {
      if (event.key === 'Escape') {
        beginReverseClose();
        return;
      }
      if (peelSession || closingPending) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!isActiveCanvas) return;

      const key = event.key.toLowerCase();
      keysRef.current[key] = true;
      if (key === 'w' || key === 'arrowup') {
        onReleaseEntranceLatch?.(false);
      }
      if (key === 'arrowleft') {
        event.preventDefault();
        stepStop(-1);
      } else if (key === 'arrowright') {
        event.preventDefault();
        stepStop(1);
      }
    };
    const onKeyUp = (event) => {
      keysRef.current[event.key.toLowerCase()] = false;
    };
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [beginReverseClose, closingPending, isActiveCanvas, onReleaseEntranceLatch, peelSession, stepStop]);

  const currentExhibit = exhibits.length
    ? exhibits[clamp(activeStop, 0, exhibits.length - 1)]
    : null;
  const currentIndex = exhibits.length ? clamp(activeStop, 0, exhibits.length - 1) : 0;

  const toggleFrameFlip = (exhibitId) => {
    if (!exhibitId) return;
    setFlippedIds((prev) => ({ ...prev, [exhibitId]: !prev[exhibitId] }));
  };

  return (
    <section
      id="museum"
      data-stage="museum"
      aria-labelledby="museumStageTitle"
      className="relative h-full w-full overflow-hidden bg-[#0d1316]"
      onPointerDown={(e) => {
        if (peelSession || closingPending) return;
        dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
      }}
      onPointerMove={(e) => {
        if (peelSession || closingPending || !dragRef.current.active) return;
        const dx = e.clientX - dragRef.current.lastX;
        const dy = e.clientY - dragRef.current.lastY;
        dragRef.current.lastX = e.clientX;
        dragRef.current.lastY = e.clientY;
        walkRef.current.yaw = clamp(walkRef.current.yaw + dx * 0.0024, -0.45, 0.45);
        walkRef.current.z = clamp(walkRef.current.z + dy * 0.16, -ENTRANCE_Z - maxDepth, maxDepth);
      }}
      onPointerUp={() => {
        dragRef.current.active = false;
      }}
      onPointerCancel={() => {
        dragRef.current.active = false;
      }}
    >
      <div className="relative h-full w-full pointer-events-auto">
        <Canvas
          frameloop={isActiveCanvas || !warmupDone ? 'always' : 'never'}
          dpr={[1, 2]}
          camera={{
            position: [1.1, 0.22, ENTRANCE_Z],
            fov: 58,
            near: 0.1,
            far: tunnelLength + 80,
          }}
          gl={{ antialias: true, powerPreference: 'high-performance', alpha: false }}
        >
          <color attach="background" args={['#0d1316']} />
          <fogExp2 attach="fog" args={['#0d1316', 0.015]} />
          <MuseumWarmupController
            warmupDone={warmupDone}
            onWarmupDone={() => setWarmupDone(true)}
            exhibitsLength={exhibits.length}
          />
          <MuseumCameraRig
            museumScrollRef={museumScrollRef}
            walkRef={walkRef}
            keysRef={keysRef}
            mouseRef={mouseRef}
            liveCameraRef={liveCameraRef}
            isActiveCanvas={isActiveCanvas}
            isInspecting={Boolean(peelSession || closingPending)}
            reducedMotionRef={reducedMotionRef}
            maxDepth={maxDepth}
            exhibitsLength={exhibits.length}
            telemetryRefs={telemetryRefs.current}
            narrow={narrow}
          />
          <lineSegments geometry={tunnelGeometry} position={[0, 0, 0]}>
            <lineBasicMaterial color="#a9c8b3" transparent opacity={0.3} />
          </lineSegments>
          {exhibits.map((exhibit, index) => (
            <ExhibitFrame
              key={exhibit.id}
              exhibit={exhibit}
              index={index}
              activeIndex={activeStop}
              isFlipped={Boolean(flippedIds[exhibit.id])}
              isDetached={peelSession?.exhibit.id === exhibit.id}
              pulseTimestamp={pulseState.id === exhibit.id ? pulseState.until : 0}
              frameStartGetterRef={frameStartGetterRef}
              onSelect={(item, idx, mat, w, h) =>
                startPeelInspect(item, idx, mat, w, h)
              }
              narrow={narrow}
            />
          ))}
        </Canvas>
      </div>

      {/* Museum Header & Action Controls */}
      <div className="pointer-events-none absolute top-24 left-[5vw] right-[5vw] z-20 flex flex-wrap items-start justify-between gap-4">
        <div
          ref={telemetryRefs.current.titleOverlayEl}
          className="will-change-[opacity,transform]"
        >
          <div className="eyebrow">Stage 03 · 3D Wireframe Museum</div>
          <h2
            id="museumStageTitle"
            className="mt-2 font-serif font-normal text-[clamp(30px,4.4vw,54px)] leading-none tracking-[-0.04em] text-[#ece8dc]"
          >
            Follow the thread.
          </h2>
          <p className="mt-2 font-mono text-[10px] tracking-[0.14em] uppercase text-[#a9c8b3]/90">
            SCROLL TO PASS THROUGH THE ARCH · W/S/A/D · ARROWS · DRAG OR CLICK ANY FRAME
          </p>
        </div>

        <div className="flex flex-wrap gap-2 pointer-events-auto">
          <button type="button" className="hud-pill" onClick={onJumpChat}>
            ↑ Back to AI Chat
          </button>
          <button type="button" className="hud-pill accent" onClick={onOpenAddModal}>
            ＋ Add to Database
          </button>
        </div>
      </div>

      {/* Right-edge interactive Minimap Node Markers + Depth Telemetry */}
      <div className="pointer-events-none hidden sm:flex flex-col items-end gap-2 absolute right-[4.2vw] top-1/2 -translate-y-1/2 z-20 font-mono text-[9px] tracking-[0.12em] uppercase text-[#a9aaa1]">
        <span ref={telemetryRefs.current.counterEl} className="text-[#d7ad72]">
          {exhibits.length
            ? `EXHIBIT 01 / ${String(exhibits.length).padStart(2, '0')}`
            : 'EXHIBIT 01 / 00'}
        </span>
        <strong ref={telemetryRefs.current.depthEl} className="text-[#ece8dc] font-normal">
          Z: +18m / −{Math.round(maxDepth)}m
        </strong>

        <div className="relative w-[2px] h-[34vh] my-2 bg-[#e8e0cd]/25">
          <i
            ref={telemetryRefs.current.progressBarEl}
            className="absolute top-0 left-0 w-[2px] bg-[#d7ad72]"
            style={{ height: '0%' }}
          />
          {Array.from({ length: virtualCount }).map((_, idx) => {
            const ex = exhibits[idx];
            const pct = virtualCount <= 1 ? 0 : (idx / (virtualCount - 1)) * 100;
            return (
              <button
                key={ex ? ex.id : `node-${idx}`}
                type="button"
                style={{ top: `${pct}%` }}
                title={ex ? ex.title : `Corridor Stop ${idx + 1}`}
                aria-label={`Jump to node ${idx + 1}`}
                onClick={() => {
                  setActiveStop(idx);
                  walkRef.current.z = 0;
                  const fraction =
                    PORTAL_PHASE_END +
                    (1 - PORTAL_PHASE_END) * (idx / Math.max(1, virtualCount - 1));
                  onScrollToStopFraction?.(fraction);
                }}
                className={`pointer-events-auto absolute left-1/2 -translate-x-1/2 -translate-y-1/2 w-3.5 h-3.5 rounded-full border cursor-pointer transition-colors ${
                  activeStop === idx
                    ? 'bg-[#d7ad72] border-[#d7ad72]'
                    : 'bg-[#0d1316] border-[#a9c8b3]/70 hover:bg-[#d7ad72]'
                }`}
              />
            );
          })}
        </div>

        <span ref={telemetryRefs.current.stopEl} className="text-[#a9c8b3]">
          STOP 01 / {String(virtualCount).padStart(2, '0')}
        </span>
      </div>

      {/* Subtle Pulsing Entrance Latch Prompt */}
      <button
        ref={entrancePromptRef}
        type="button"
        onClick={() => onReleaseEntranceLatch?.(true)}
        className="entrance-latch-prompt fixed left-1/2 bottom-28 z-30 px-5 py-2.5 border border-[#d7ad72]/70 bg-[#101619]/88 backdrop-blur-sm font-mono text-[10px] tracking-[0.18em] uppercase text-[#d7ad72] hover:bg-[#d7ad72] hover:text-[#101619] cursor-pointer"
      >
        SCROLL AGAIN TO ENTER ARCHIVE ↓
      </button>

      {/* Bottom Artifact Bar */}
      <div className="pointer-events-none absolute left-[5vw] right-[5vw] bottom-7 z-20 flex flex-wrap items-end justify-between gap-4 border-t border-[#e8e0cd]/15 pt-4 bg-gradient-to-t from-[#0d1316]/85 via-[#0d1316]/45 to-transparent">
        <div className="pointer-events-none max-w-[540px]">
          <div className="eyebrow">
            {currentExhibit
              ? `Exhibit ${currentExhibit.indexLabel} · ${currentExhibit.category}`
              : 'Empty gallery corridor active'}
          </div>
          <h3 className="mt-1 font-serif font-normal text-[22px] text-[#ece8dc]">
            {currentExhibit ? currentExhibit.title : 'Wireframe tunnel ready for entries'}
          </h3>
          <p className="mt-1 text-[12px] text-[#a9aaa1] line-clamp-2">
            {currentExhibit
              ? currentExhibit.summary
              : 'Add Q&A entries in AI Chat to spawn interactive exhibit frames along these walls.'}
          </p>
        </div>

        <div className="pointer-events-none flex flex-wrap items-center gap-2">
          <button
            type="button"
            aria-label="Previous stop"
            className="pointer-events-auto w-11 h-11 border border-[#e8e0cd]/30 bg-[#141c1f]/90 text-[#ece8dc] hover:border-[#d7ad72] hover:text-[#d7ad72] font-mono text-base cursor-pointer"
            onClick={() => stepStop(-1)}
          >
            ←
          </button>
          <button
            type="button"
            aria-label="Next stop"
            className="pointer-events-auto w-11 h-11 border border-[#e8e0cd]/30 bg-[#141c1f]/90 text-[#ece8dc] hover:border-[#d7ad72] hover:text-[#d7ad72] font-mono text-base cursor-pointer"
            onClick={() => stepStop(1)}
          >
            →
          </button>
          <button
            type="button"
            aria-label={autoFlight ? 'Pause guided flight' : 'Start guided flight'}
            className="pointer-events-auto w-11 h-11 border border-[#e8e0cd]/30 bg-[#141c1f]/90 text-[#d7ad72] hover:border-[#d7ad72] font-mono text-sm cursor-pointer"
            onClick={() => setAutoFlight((v) => !v)}
          >
            {autoFlight ? 'Ⅱ' : '▷'}
          </button>
          {currentExhibit && (
            <button
              type="button"
              className="pointer-events-auto hud-pill accent"
              onClick={() => toggleFrameFlip(currentExhibit.id)}
            >
              Flip 3D Frame ↻
            </button>
          )}
          <button
            type="button"
            className="pointer-events-auto museum-btn ghost !min-h-[44px] !px-4"
            onClick={() => {
              if (currentExhibit) startPeelInspect(currentExhibit, currentIndex);
              else onOpenAddModal();
            }}
          >
            {currentExhibit ? 'Inspect Artifact ↗' : 'Add Source Entry ↗'}
          </button>
        </div>
      </div>

      {/* Single unified backdrop driven smoothly by GSAP uProgress (opacity: uProgress * 0.65) */}
      <div
        ref={backdropRef}
        data-morph-overlay
        style={{
          opacity: 0,
          pointerEvents: 'none',
          display: peelSession ? 'block' : 'none',
        }}
        className="fixed inset-0 z-40 bg-black"
        onMouseDown={() => beginReverseClose()}
      />

      {/* Transparent z-45 overlay Canvas always mounted & compiled; [!pointer-events:none] ensures corridor raycasts pass through */}
      <div
        data-peel-canvas-wrap
        style={{
          visibility: peelSession || !warmupDone ? 'visible' : 'hidden',
        }}
        className="pointer-events-none fixed inset-0 z-[45] [&_*]:!pointer-events-none"
      >
        <Canvas
          flat
          frameloop={peelSession || !warmupDone ? 'always' : 'never'}
          dpr={[1, 2]}
          style={{
            position: 'fixed',
            inset: 0,
            pointerEvents: 'none',
          }}
          camera={{
            position: [1.1, 0.22, ENTRANCE_Z],
            fov: 58,
            near: 0.1,
            far: tunnelLength + 80,
          }}
          gl={{ antialias: true, powerPreference: 'high-performance', alpha: true }}
        >
          <OverlayWarmupController active={Boolean(peelSession)} />
          {peelSession && (
            <>
              <OverlayCameraSync cameraSnapshot={peelSession.cameraSnapshot} />
              <ElasticPeelMesh
                key={peelSession.exhibit.id}
                session={peelSession}
                exhibitIndex={peelSession.index}
                frameStartGetterRef={frameStartGetterRef}
                backdropRef={backdropRef}
                onArrivedAtCamera={(rect) => setHandOffRect(rect)}
                onFinishedClose={() => finalizeClose(false)}
                registerCloseTrigger={(fn) => {
                  closeMeshTriggerRef.current = fn;
                }}
                registerFlipTrigger={(fn) => {
                  flipMeshTriggerRef.current = fn;
                }}
              />
            </>
          )}
        </Canvas>
      </div>

      {/* Pointer-pass-through container locked 1:1 to projected card rect once uProgress >= 0.98 */}
      {peelSession && handOffRect && (
        <div
          data-peel-handoff
          aria-label={`Inspecting ${peelSession.exhibit.title}`}
          className="pointer-events-none"
          style={{
            position: 'fixed',
            left: `${handOffRect.left}px`,
            top: `${handOffRect.top}px`,
            width: `${handOffRect.width}px`,
            height: `${handOffRect.height}px`,
            zIndex: 50,
          }}
        >
          {/* Top-right × CLOSE button */}
          <button
            type="button"
            aria-label="Close card"
            onClick={beginReverseClose}
            className="pointer-events-auto absolute top-5 right-6 px-3 py-1.5 border border-[#e8e0cd]/35 bg-[#0f1619]/95 text-[#ece8dc] hover:border-[#d7ad72] hover:text-[#d7ad72] font-mono text-[10px] tracking-[0.14em] uppercase cursor-pointer transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d7ad72]"
          >
            × Close
          </button>

          {/* Clean bottom-docked action bar inside the projected card bounds */}
          <div className="pointer-events-none absolute bottom-5 left-6 right-6 flex items-center justify-between gap-2">
            <button
              type="button"
              aria-label={cardFlipped ? 'Flip to front' : 'Flip for proof'}
              onClick={handleToggleInspectFlip}
              className="pointer-events-auto px-3.5 py-2 border border-[#d7ad72]/70 bg-[#0f1619]/95 text-[#d7ad72] hover:bg-[#d7ad72] hover:text-[#0f1619] font-mono text-[10px] tracking-[0.14em] uppercase cursor-pointer transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#d7ad72]"
            >
              {cardFlipped ? 'Flip to Front ↺' : 'Flip for Proof ↻'}
            </button>

            <button
              type="button"
              aria-label="Ask follow-up in AI chat"
              onClick={() => {
                const item = peelSession.exhibit;
                finalizeClose(true);
                onAskFollowUp?.(item);
              }}
              className="pointer-events-auto px-3.5 py-2 border border-[#a9c8b3]/60 bg-[#0f1619]/95 text-[#a9c8b3] hover:bg-[#a9c8b3] hover:text-[#0f1619] font-mono text-[10px] tracking-[0.14em] uppercase cursor-pointer transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-[#a9c8b3]"
            >
              Ask Follow-Up ↗
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
