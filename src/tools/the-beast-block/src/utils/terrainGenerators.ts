import * as THREE from 'three';
import { TerrainBrushConfig, TerrainMesh } from '../types/volume';
import {
  DEFAULT_AMBIENT_COLOR,
  DEFAULT_BLEND_ALPHA,
  DEFAULT_IS_BLEND,
  DEFAULT_TERRAIN_PHYSICS,
  DEFAULT_TEX_PATH,
  roundNum,
} from './snap';

export const TERRAIN_MIN_SIZE = 4;
export const TERRAIN_MAX_SIZE = 50000;
export const TERRAIN_MAX_SEGMENTS = 192;
export const TERRAIN_MAX_HEIGHT_SCALE = 100;

export interface CustomFlatTerrainInput {
  name?: string;
  width: number;
  depth: number;
  segmentsX?: number;
  segmentsZ?: number;
  baseHeight?: number;
  idx?: number;
}

export interface TerrainPresetMeta {
  id: 'flat' | 'rolling-hills' | 'canyon-basin' | 'terraced-steps' | 'mountain-ridge';
  name: string;
  description: string;
  build: (idx?: number) => TerrainMesh;
}

function hash2D(x: number, z: number, seed = 1337): number {
  const n = Math.sin(x * 127.1 + z * 311.7 + seed * 74.7) * 43758.5453123;
  return n - Math.floor(n);
}

function valueNoise2D(x: number, z: number, seed = 1337): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);

  const a = hash2D(ix, iz, seed);
  const b = hash2D(ix + 1, iz, seed);
  const c = hash2D(ix, iz + 1, seed);
  const d = hash2D(ix + 1, iz + 1, seed);

  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

function fbm2D(x: number, z: number, octaves = 4, seed = 1337): number {
  let value = 0;
  let amplitude = 0.5;
  let freq = 1;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    value += amplitude * valueNoise2D(x * freq, z * freq, seed + i * 19);
    norm += amplitude;
    amplitude *= 0.5;
    freq *= 2.05;
  }
  return value / norm;
}

function makeBaseTerrain(
  idPrefix: string,
  name: string,
  width: number,
  depth: number,
  segmentsX: number,
  segmentsZ: number,
  generator: (nx: number, nz: number) => number
): TerrainMesh {
  const cols = segmentsX + 1;
  const rows = segmentsZ + 1;
  const heights = new Array<number>(cols * rows);

  for (let row = 0; row < rows; row++) {
    const nz = row / segmentsZ - 0.5; // -0.5..0.5
    for (let col = 0; col < cols; col++) {
      const nx = col / segmentsX - 0.5; // -0.5..0.5
      heights[row * cols + col] = roundNum(generator(nx, nz), 4);
    }
  }

  return {
    id: `${idPrefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`,
    name,
    position: [0, 0, 0],
    rotation: [0, 0, 0],
    width,
    depth,
    segmentsX,
    segmentsZ,
    heightScale: 1,
    heights,
    ambientColor: [...DEFAULT_AMBIENT_COLOR],
    isBlend: DEFAULT_IS_BLEND,
    blendAlpha: DEFAULT_BLEND_ALPHA,
    texPath: DEFAULT_TEX_PATH,
    wireframe: false,
    physics: { ...DEFAULT_TERRAIN_PHYSICS },
  };
}

export function createCustomFlatTerrain(input: CustomFlatTerrainInput): TerrainMesh {
  const idx = input.idx ?? 1;
  const width = roundNum(
    Math.min(TERRAIN_MAX_SIZE, Math.max(TERRAIN_MIN_SIZE, Number(input.width) || 120)),
    2
  );
  const depth = roundNum(
    Math.min(TERRAIN_MAX_SIZE, Math.max(TERRAIN_MIN_SIZE, Number(input.depth) || 120)),
    2
  );
  const segmentsX = Math.min(
    TERRAIN_MAX_SEGMENTS,
    Math.max(4, Math.round(Number(input.segmentsX) || 48))
  );
  const segmentsZ = Math.min(
    TERRAIN_MAX_SEGMENTS,
    Math.max(4, Math.round(Number(input.segmentsZ) || 48))
  );
  const baseHeight = roundNum(
    Number.isFinite(Number(input.baseHeight)) ? Number(input.baseHeight) : 0,
    4
  );
  const trimmedName = input.name?.trim();
  const name = trimmedName || `Flat Terrain ${idx}`;

  return makeBaseTerrain('terr_flat', name, width, depth, segmentsX, segmentsZ, () => baseHeight);
}

export const TERRAIN_PRESETS: TerrainPresetMeta[] = [
  {
    id: 'flat',
    name: 'Flat Heightfield',
    description: '120×120 clean 48×48 grid ready for custom brush sculpting',
    build: (idx = 1) =>
      makeBaseTerrain('terr_flat', `Flat Terrain ${idx}`, 120, 120, 48, 48, () => 0),
  },
  {
    id: 'rolling-hills',
    name: 'Rolling Hills',
    description: '120×120 gentle organic dunes, ridges & playable valleys',
    build: (idx = 1) =>
      makeBaseTerrain('terr_hills', `Rolling Hills ${idx}`, 120, 120, 48, 48, (nx, nz) => {
        const n = fbm2D(nx * 4.5 + 3.2, nz * 4.5 + 1.7, 4, 42);
        const swell = Math.sin(nx * Math.PI * 2.2) * Math.cos(nz * Math.PI * 1.8) * 3.5;
        return Math.max(0, n * 16 + swell - 3.5);
      }),
  },
  {
    id: 'canyon-basin',
    name: 'Canyon Basin',
    description: '140×140 sunken Quake arena floor ringed by steep perimeter cliffs',
    build: (idx = 1) =>
      makeBaseTerrain('terr_canyon', `Canyon Basin ${idx}`, 140, 140, 48, 48, (nx, nz) => {
        const dist = Math.max(Math.abs(nx * 2), Math.abs(nz * 2));
        const rim = Math.max(0, (dist - 0.52) / 0.48);
        const cliff = Math.pow(rim, 1.7) * 26;
        const detail = (fbm2D(nx * 6 + 7, nz * 6 + 2, 4, 91) - 0.45) * 8;
        const floor = Math.max(0, cliff + detail * (0.2 + rim * 0.8));
        return floor;
      }),
  },
  {
    id: 'terraced-steps',
    name: 'Terraced Plateaus',
    description: '120×120 stepped tactical elevation tiers for vertical combat',
    build: (idx = 1) =>
      makeBaseTerrain('terr_step', `Terraced Plateaus ${idx}`, 120, 120, 48, 48, (nx, nz) => {
        const raw = fbm2D(nx * 3.6 + 1.4, nz * 3.6 + 5.1, 3, 207) * 20;
        const stepSize = 3.0;
        const stepped = Math.floor(raw / stepSize) * stepSize;
        const frac = (raw % stepSize) / stepSize;
        const smoothStep = frac < 0.25 ? frac / 0.25 : 1;
        return Math.max(0, stepped - stepSize + smoothStep * stepSize);
      }),
  },
  {
    id: 'mountain-ridge',
    name: 'Mountain Ridge',
    description: '140×140 dramatic central spine peak with sloping foothills',
    build: (idx = 1) =>
      makeBaseTerrain('terr_ridge', `Mountain Ridge ${idx}`, 140, 140, 56, 56, (nx, nz) => {
        const ridgeDist = Math.abs(nx * 0.8 + nz * 0.6);
        const spine = Math.exp(-ridgeDist * ridgeDist * 14) * 26;
        const detail = fbm2D(nx * 6.5 + 4, nz * 6.5 + 8, 4, 555) * 14;
        const falloff = Math.max(0, 1 - Math.hypot(nx * 1.4, nz * 1.4));
        return Math.max(0, (spine + detail * 0.65) * (0.35 + falloff * 0.8));
      }),
  },
];

export function resampleHeights(
  oldHeights: number[],
  oldSegX: number,
  oldSegZ: number,
  newSegX: number,
  newSegZ: number
): number[] {
  const oldCols = oldSegX + 1;
  const oldRows = oldSegZ + 1;
  const newCols = newSegX + 1;
  const newRows = newSegZ + 1;
  const next = new Array<number>(newCols * newRows);

  for (let r = 0; r < newRows; r++) {
    const v = (r / newSegZ) * oldSegZ;
    const r0 = Math.min(oldRows - 1, Math.floor(v));
    const r1 = Math.min(oldRows - 1, r0 + 1);
    const ty = v - r0;

    for (let c = 0; c < newCols; c++) {
      const u = (c / newSegX) * oldSegX;
      const c0 = Math.min(oldCols - 1, Math.floor(u));
      const c1 = Math.min(oldCols - 1, c0 + 1);
      const tx = u - c0;

      const h00 = oldHeights[r0 * oldCols + c0] ?? 0;
      const h10 = oldHeights[r0 * oldCols + c1] ?? 0;
      const h01 = oldHeights[r1 * oldCols + c0] ?? 0;
      const h11 = oldHeights[r1 * oldCols + c1] ?? 0;

      const top = h00 + (h10 - h00) * tx;
      const bot = h01 + (h11 - h01) * tx;
      next[r * newCols + c] = roundNum(top + (bot - top) * ty, 4);
    }
  }
  return next;
}

export function smoothTerrainHeights(
  heights: number[],
  segmentsX: number,
  segmentsZ: number,
  passes = 1
): number[] {
  const cols = segmentsX + 1;
  const rows = segmentsZ + 1;
  let current = [...heights];

  for (let p = 0; p < passes; p++) {
    const next = [...current];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        let sum = 0;
        let count = 0;
        for (let dr = -1; dr <= 1; dr++) {
          const rr = r + dr;
          if (rr < 0 || rr >= rows) continue;
          for (let dc = -1; dc <= 1; dc++) {
            const cc = c + dc;
            if (cc < 0 || cc >= cols) continue;
            const weight = dr === 0 && dc === 0 ? 4 : dr === 0 || dc === 0 ? 2 : 1;
            sum += (current[rr * cols + cc] ?? 0) * weight;
            count += weight;
          }
        }
        next[r * cols + c] = roundNum(sum / Math.max(1, count), 4);
      }
    }
    current = next;
  }

  return current;
}

export function flattenTerrainHeights(heights: number[], targetHeight = 0): number[] {
  const val = roundNum(targetHeight, 4);
  return heights.map(() => val);
}

export function addNoiseToTerrainHeights(
  heights: number[],
  segmentsX: number,
  segmentsZ: number,
  amplitude = 4,
  seed = Date.now() % 10000
): number[] {
  const cols = segmentsX + 1;
  const rows = segmentsZ + 1;
  const next = new Array<number>(cols * rows);
  for (let r = 0; r < rows; r++) {
    const nz = r / segmentsZ - 0.5;
    for (let c = 0; c < cols; c++) {
      const nx = c / segmentsX - 0.5;
      const n = (fbm2D(nx * 5.2 + 2.1, nz * 5.2 + 3.7, 4, seed) - 0.35) * amplitude * 2;
      next[r * cols + c] = roundNum(Math.max(-30, (heights[r * cols + c] ?? 0) + n), 4);
    }
  }
  return next;
}

export function computeHeightStats(heights: number[], heightScale = 1): {
  min: number;
  max: number;
  vertexCount: number;
} {
  let min = Infinity;
  let max = -Infinity;
  const s = heightScale || 1;
  for (let i = 0; i < heights.length; i++) {
    const v = heights[i] * s;
    if (v < min) min = v;
    if (v > max) max = v;
  }
  return {
    min: Number.isFinite(min) ? roundNum(min, 2) : 0,
    max: Number.isFinite(max) ? roundNum(max, 2) : 0,
    vertexCount: heights.length,
  };
}

const _invMat = new THREE.Matrix4();
const _euler = new THREE.Euler();
const _pos = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _scale = new THREE.Vector3(1, 1, 1);
const _localHit = new THREE.Vector3();

/**
 * Applies a single sculpt dab in-place onto `heights` using cosine falloff.
 * Converts world-space `hitPoint` into terrain local coordinates so rotated/moved terrains sculpt accurately.
 */
export function applyTerrainBrushStroke(
  terrain: TerrainMesh,
  heights: number[],
  worldHitPoint: THREE.Vector3,
  brush: TerrainBrushConfig,
  flattenHeightWorld?: number
): { modified: boolean; centerLocalY: number } {
  _euler.set(
    THREE.MathUtils.degToRad(terrain.rotation[0]),
    THREE.MathUtils.degToRad(terrain.rotation[1]),
    THREE.MathUtils.degToRad(terrain.rotation[2]),
    'XYZ'
  );
  _quat.setFromEuler(_euler);
  _pos.set(terrain.position[0], terrain.position[1], terrain.position[2]);
  _invMat.compose(_pos, _quat, _scale).invert();
  _localHit.copy(worldHitPoint).applyMatrix4(_invMat);

  const { width, depth, segmentsX, segmentsZ } = terrain;
  const cols = segmentsX + 1;
  const rows = segmentsZ + 1;
  const cellW = width / segmentsX;
  const cellD = depth / segmentsZ;
  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const radius = Math.max(0.5, brush.radius);
  const radiusSq = radius * radius;
  const strength = Math.max(0.05, brush.strength);
  const hScale = Math.max(0.05, terrain.heightScale || 1);

  const minCol = Math.max(0, Math.floor((_localHit.x - radius + halfW) / cellW));
  const maxCol = Math.min(segmentsX, Math.ceil((_localHit.x + radius + halfW) / cellW));
  const minRow = Math.max(0, Math.floor((_localHit.z - radius + halfD) / cellD));
  const maxRow = Math.min(segmentsZ, Math.ceil((_localHit.z + radius + halfD) / cellD));

  if (minCol > maxCol || minRow > maxRow) {
    return { modified: false, centerLocalY: _localHit.y };
  }

  let snapshot: number[] | null = null;
  if (brush.tool === 'smooth') {
    snapshot = [...heights];
  }

  const targetLocal =
    flattenHeightWorld !== undefined
      ? (flattenHeightWorld - terrain.position[1]) / hScale
      : brush.flattenTarget / hScale;

  let modified = false;
  for (let r = minRow; r <= maxRow; r++) {
    const vz = -halfD + r * cellD;
    const dz = vz - _localHit.z;
    for (let c = minCol; c <= maxCol; c++) {
      const vx = -halfW + c * cellW;
      const dx = vx - _localHit.x;
      const distSq = dx * dx + dz * dz;
      if (distSq > radiusSq) continue;

      const dist = Math.sqrt(distSq);
      const falloff = 0.5 + 0.5 * Math.cos((Math.PI * dist) / radius);
      const idx = r * cols + c;
      const prevH = heights[idx] ?? 0;
      let nextH = prevH;

      if (brush.tool === 'raise') {
        nextH = prevH + (strength * falloff) / hScale;
      } else if (brush.tool === 'lower') {
        nextH = prevH - (strength * falloff) / hScale;
      } else if (brush.tool === 'flatten') {
        const blend = Math.min(1, falloff * Math.min(0.85, strength * 0.35));
        nextH = prevH + (targetLocal - prevH) * blend;
      } else if (brush.tool === 'smooth' && snapshot) {
        let sum = 0;
        let count = 0;
        for (let dr = -1; dr <= 1; dr++) {
          const rr = r + dr;
          if (rr < 0 || rr >= rows) continue;
          for (let dc = -1; dc <= 1; dc++) {
            const cc = c + dc;
            if (cc < 0 || cc >= cols) continue;
            sum += snapshot[rr * cols + cc] ?? 0;
            count++;
          }
        }
        const avg = sum / Math.max(1, count);
        const blend = Math.min(1, falloff * Math.min(0.85, strength * 0.45));
        nextH = prevH + (avg - prevH) * blend;
      } else if (brush.tool === 'noise') {
        const jitter = (hash2D(vx + performance.now() * 0.001, vz, 77) - 0.48) * 1.4;
        nextH = prevH + (jitter * strength * falloff) / hScale;
      }

      nextH = Math.max(-500, Math.min(1000, roundNum(nextH, 4)));
      if (Math.abs(nextH - prevH) > 1e-5) {
        heights[idx] = nextH;
        modified = true;
      }
    }
  }

  return { modified, centerLocalY: _localHit.y };
}
