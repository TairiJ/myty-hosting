import * as THREE from 'three';

/**
 * Shared wireframe entrance portal (concentric vaulted ribs + perspective floor grid).
 * Used identically by Stage 01 Hero (stationary) and Stage 03 Museum entrance (z = +18 -> 0).
 */
export function makeEntrancePortalGeometry() {
  const vertices = [];
  const add = (a, b) => vertices.push(...a, ...b);

  const rings = 5;
  const radialSteps = 32;
  const zPositions = [6.5, 4.2, 2.0];

  for (const z of zPositions) {
    for (let r = 0; r < rings; r += 1) {
      const rx = 4.6 + r * 0.42;
      const ry = 3.9 + r * 0.34;
      add([-rx, -3.8, z], [-rx, 0.5, z]);
      add([rx, -3.8, z], [rx, 0.5, z]);

      for (let i = 0; i < radialSteps; i += 1) {
        const a0 = Math.PI - (Math.PI * i) / radialSteps;
        const a1 = Math.PI - (Math.PI * (i + 1)) / radialSteps;
        add(
          [Math.cos(a0) * rx, 0.5 + Math.sin(a0) * ry, z],
          [Math.cos(a1) * rx, 0.5 + Math.sin(a1) * ry, z],
        );
      }
    }
  }

  for (let i = 0; i <= 12; i += 1) {
    const a = Math.PI - (Math.PI * i) / 12;
    const x = Math.cos(a) * 4.6;
    const y = 0.5 + Math.sin(a) * 3.9;
    add([x, y, zPositions[0]], [x, y, zPositions[2]]);
  }

  add([-4.6, -3.8, zPositions[0]], [-4.6, -3.8, zPositions[2]]);
  add([4.6, -3.8, zPositions[0]], [4.6, -3.8, zPositions[2]]);

  // Perspective approach floor grid extending in front of the arch (+24 -> -4)
  const floorY = -3.8;
  for (let x = -12; x <= 12; x += 2.4) {
    add([x, floorY, 24], [x, floorY, -4]);
  }
  for (let z = 24; z >= -4; z -= 3.2) {
    add([-12, floorY, z], [12, floorY, z]);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  return geometry;
}

export function makeCorridorTunnelGeometry(width, height, length, minSegments = 14) {
  const vertices = [];
  const add = (a, b) => vertices.push(...a, ...b);
  const divisionsX = 10;
  const divisionsY = 6;
  const segmentsZ = Math.max(minSegments, Math.ceil(length / 10));

  for (let i = 0; i <= divisionsX; i += 1) {
    const x = -width / 2 + (width * i) / divisionsX;
    add([x, -height / 2, 2], [x, height / 2, 2]);
    add([x, -height / 2, 2], [x, -height / 2, -length]);
    add([x, height / 2, 2], [x, height / 2, -length]);
  }

  for (let i = 0; i <= divisionsY; i += 1) {
    const y = -height / 2 + (height * i) / divisionsY;
    add([-width / 2, y, 2], [width / 2, y, 2]);
    add([-width / 2, y, 2], [-width / 2, y, -length]);
    add([width / 2, y, 2], [width / 2, y, -length]);
  }

  for (let i = 0; i <= segmentsZ; i += 1) {
    const z = 2 - ((length + 2) * i) / segmentsZ;
    add([-width / 2, -height / 2, z], [width / 2, -height / 2, z]);
    add([-width / 2, height / 2, z], [width / 2, height / 2, z]);
    add([-width / 2, -height / 2, z], [-width / 2, height / 2, z]);
    add([width / 2, -height / 2, z], [width / 2, height / 2, z]);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  return geometry;
}
