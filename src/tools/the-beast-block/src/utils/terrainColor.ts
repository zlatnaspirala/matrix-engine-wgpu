import * as THREE from 'three';
import { TerrainHeightStop, TerrainMaterialExport, TerrainMesh, Vec3 } from '../types/volume';

export const TERRAIN_MATERIAL_SPEC = {
  lowHex: '#233240',
  midHex: '#35664e',
  highHex: '#57b864',
  midStopT: 0.45,
  offsetY: 4,
  rangeY: 28,
  roughness: 0.84,
  metalness: 0.06,
  wireframeOverlayColor: '#00ff00',
} as const;

const _cLow = new THREE.Color(TERRAIN_MATERIAL_SPEC.lowHex);
const _cMid = new THREE.Color(TERRAIN_MATERIAL_SPEC.midHex);
const _cHigh = new THREE.Color(TERRAIN_MATERIAL_SPEC.highHex);
const _cVert = new THREE.Color();
const _tmpColor = new THREE.Color();

function r4(v: number): number {
  const n = Math.round(v * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
}

function r3(v: number): number {
  const n = Math.round(v * 1000) / 1000;
  return Object.is(n, -0) ? 0 : n;
}

function clamp01Local(v: number): number {
  return Math.min(1, Math.max(0, Number.isFinite(v) ? v : 0));
}

export function getTerrainAmbientMultiplier(ambientColor?: Vec3): Vec3 {
  const amb = ambientColor ?? [0.5, 0.5, 0.5];
  return [
    THREE.MathUtils.clamp(amb[0] * 2, 0.1, 2),
    THREE.MathUtils.clamp(amb[1] * 2, 0.1, 2),
    THREE.MathUtils.clamp(amb[2] * 2, 0.1, 2),
  ];
}

/**
 * Evaluates the exact linear-sRGB vertex color used by Viewport3D for a single vertex height.
 * Writes normalized linear RGB [0..1] into `out` and returns `out`.
 */
export function evaluateTerrainVertexColorLinear(
  scaledLocalY: number,
  ambMultX: number,
  ambMultY: number,
  ambMultZ: number,
  out: THREE.Color = _cVert
): THREE.Color {
  const t = THREE.MathUtils.clamp(
    (scaledLocalY + TERRAIN_MATERIAL_SPEC.offsetY) / TERRAIN_MATERIAL_SPEC.rangeY,
    0,
    1
  );
  if (t < TERRAIN_MATERIAL_SPEC.midStopT) {
    out.lerpColors(_cLow, _cMid, t / TERRAIN_MATERIAL_SPEC.midStopT);
  } else {
    out.lerpColors(
      _cMid,
      _cHigh,
      (t - TERRAIN_MATERIAL_SPEC.midStopT) / (1 - TERRAIN_MATERIAL_SPEC.midStopT)
    );
  }
  out.setRGB(
    Math.min(1, out.r * ambMultX),
    Math.min(1, out.g * ambMultY),
    Math.min(1, out.b * ambMultZ)
  );
  return out;
}

function makeStop(t: number, hex: string): TerrainHeightStop {
  _tmpColor.set(hex);
  const lin: Vec3 = [r4(_tmpColor.r), r4(_tmpColor.g), r4(_tmpColor.b)];
  const srgbColor = _tmpColor.clone().convertLinearToSRGB();
  const srgb: Vec3 = [r4(srgbColor.r), r4(srgbColor.g), r4(srgbColor.b)];
  const elevationY = r3(t * TERRAIN_MATERIAL_SPEC.rangeY - TERRAIN_MATERIAL_SPEC.offsetY);
  return {
    t,
    elevationY,
    colorHex: hex,
    colorSrgb: srgb,
    colorLinear: lin,
  };
}

function inferImageFormat(path: string): string {
  const clean = path.split('?')[0].split('#')[0];
  const dot = clean.lastIndexOf('.');
  if (dot < 0) return 'unknown';
  return clean.slice(dot + 1).toLowerCase() || 'unknown';
}

export function buildTerrainMaterialExport(terrain: TerrainMesh): TerrainMaterialExport {
  const hScale = terrain.heightScale || 1;
  const amb = terrain.ambientColor ?? [0.5, 0.5, 0.5];
  const [mr, mg, mb] = getTerrainAmbientMultiplier(amb);

  const cols = terrain.segmentsX + 1;
  const rows = terrain.segmentsZ + 1;
  const count = cols * rows;
  const rgbaData = new Array<number>(count * 4);
  for (let i = 0; i < count; i++) {
    const localY = (terrain.heights[i] ?? 0) * hScale;
    const c = evaluateTerrainVertexColorLinear(localY, mr, mg, mb, _cVert);
    const base = i * 4;
    rgbaData[base] = r4(c.r);
    rgbaData[base + 1] = r4(c.g);
    rgbaData[base + 2] = r4(c.b);
    rgbaData[base + 3] = 1;
  }

  const blendAlpha = r3(clamp01Local(terrain.blendAlpha ?? 0.5));
  const opacity = terrain.isBlend ? blendAlpha : 1;
  const transparent = Boolean(terrain.isBlend) && opacity < 0.999;
  const texPath = terrain.texPath || './res/textures/blankgray2.webp';

  const stops: TerrainHeightStop[] = [
    makeStop(0, TERRAIN_MATERIAL_SPEC.lowHex),
    makeStop(TERRAIN_MATERIAL_SPEC.midStopT, TERRAIN_MATERIAL_SPEC.midHex),
    makeStop(1, TERRAIN_MATERIAL_SPEC.highHex),
  ];

  const midElevation = r3(
    TERRAIN_MATERIAL_SPEC.midStopT * TERRAIN_MATERIAL_SPEC.rangeY - TERRAIN_MATERIAL_SPEC.offsetY
  );
  const lowElevation = -TERRAIN_MATERIAL_SPEC.offsetY;
  const highElevation = TERRAIN_MATERIAL_SPEC.rangeY - TERRAIN_MATERIAL_SPEC.offsetY;

  return {
    version: 'terrain-material-v1',
    colorMode: 'height-gradient-vertex-colors',
    colorSpace: 'linear-srgb',
    lightingModel: 'pbr-standard',
    vertexColors: {
      format: 'rgba-normalized',
      colorSpace: 'linear-srgb',
      order: 'row-major-z-by-x',
      alphaChannelSource: 'constant-1.0 (use blendSettings.opacity for transparency)',
      count,
      data: rgbaData,
    },
    colorMap: null,
    splatMap: null,
    heightGradient: {
      formula: 't = clamp((localY + offsetY) / rangeY, 0, 1)',
      interpolationSpace: 'linear-srgb',
      offsetY: TERRAIN_MATERIAL_SPEC.offsetY,
      rangeY: TERRAIN_MATERIAL_SPEC.rangeY,
      stops,
    },
    heightThresholds: [
      {
        name: 'low-basin',
        minElevationY: lowElevation,
        maxElevationY: midElevation,
        normalizedStart: 0,
        normalizedEnd: TERRAIN_MATERIAL_SPEC.midStopT,
        colorHex: TERRAIN_MATERIAL_SPEC.lowHex,
      },
      {
        name: 'mid-slope',
        minElevationY: midElevation,
        maxElevationY: highElevation,
        normalizedStart: TERRAIN_MATERIAL_SPEC.midStopT,
        normalizedEnd: 1,
        colorHex: TERRAIN_MATERIAL_SPEC.midHex,
      },
      {
        name: 'high-ridge',
        minElevationY: highElevation,
        maxElevationY: highElevation,
        normalizedStart: 1,
        normalizedEnd: 1,
        colorHex: TERRAIN_MATERIAL_SPEC.highHex,
      },
    ],
    slopeThresholds: null,
    layers: [
      {
        name: 'low-basin',
        elevationRangeY: [lowElevation, midElevation],
        normalizedRange: [0, TERRAIN_MATERIAL_SPEC.midStopT],
        colorHex: TERRAIN_MATERIAL_SPEC.lowHex,
        textureRef: null,
        weightMode: 'height-lerp',
      },
      {
        name: 'mid-slope',
        elevationRangeY: [midElevation, highElevation],
        normalizedRange: [TERRAIN_MATERIAL_SPEC.midStopT, 1],
        colorHex: TERRAIN_MATERIAL_SPEC.midHex,
        textureRef: null,
        weightMode: 'height-lerp',
      },
      {
        name: 'high-ridge',
        elevationRangeY: [highElevation, highElevation],
        normalizedRange: [1, 1],
        colorHex: TERRAIN_MATERIAL_SPEC.highHex,
        textureRef: null,
        weightMode: 'height-lerp',
      },
    ],
    textures: [
      {
        role: 'albedo-metadata',
        path: texPath,
        usedInEditorPreview: false,
        uvScale: [1, 1],
        uvOffset: [0, 0],
        uvFormula: 'u = col / segmentsX, v = 1 - row / segmentsZ',
        wrapS: 'repeat',
        wrapT: 'repeat',
        dimensions: null,
        format: inferImageFormat(texPath),
      },
    ],
    blendSettings: {
      isBlend: Boolean(terrain.isBlend),
      blendAlpha,
      opacity,
      transparent,
      depthWrite: !transparent,
      blendMode: 'normal',
    },
    materialParameters: {
      roughness: TERRAIN_MATERIAL_SPEC.roughness,
      metalness: TERRAIN_MATERIAL_SPEC.metalness,
      side: 'double',
      vertexColorsEnabled: true,
      ambientColor: {
        r: r3(clamp01Local(amb[0])),
        g: r3(clamp01Local(amb[1])),
        b: r3(clamp01Local(amb[2])),
      },
      ambientMultiplier: {
        r: r3(mr),
        g: r3(mg),
        b: r3(mb),
      },
      wireframe: Boolean(terrain.wireframe),
      wireframeOverlayColor: TERRAIN_MATERIAL_SPEC.wireframeOverlayColor,
      environmentLighting: {
        toneMapping: 'ACESFilmic',
        toneMappingExposure: 1.05,
        hemisphereLight: {
          skyColor: '#9dbce0',
          groundColor: '#181c24',
          intensity: 0.85,
        },
        keyLight: {
          color: '#fff3e2',
          intensity: 1.85,
          position: [60, 95, 55],
        },
        rimLight: {
          color: '#7db3ff',
          intensity: 0.65,
          position: [-55, 42, -55],
        },
      },
    },
  };
}
