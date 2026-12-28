/** Shared scalar and sampling helpers for procedural terrain generators. */

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function smoothstep(edge0, edge1, value) {
  if (edge0 === edge1) return value < edge0 ? 0 : 1;
  const t = Math.max(0, Math.min(1, (value - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

export function hash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Estimate an upward-facing terrain normal from a height sampling callback. */
export function sampleTerrainNormal(sampleHeight, worldX, worldZ, step = 2) {
  if (typeof sampleHeight !== "function") {
    throw new TypeError("sampleHeight must be a function");
  }
  if (!Number.isFinite(step) || step <= 0) {
    throw new RangeError("step must be a finite number greater than zero");
  }

  const hL = sampleHeight(worldX - step, worldZ);
  const hR = sampleHeight(worldX + step, worldZ);
  const hD = sampleHeight(worldX, worldZ - step);
  const hU = sampleHeight(worldX, worldZ + step);
  const nx = hL - hR;
  const ny = 2 * step;
  const nz = hD - hU;
  const invLength = 1 / (Math.hypot(nx, ny, nz) || 1);
  return [nx * invLength, ny * invLength, nz * invLength];
}
