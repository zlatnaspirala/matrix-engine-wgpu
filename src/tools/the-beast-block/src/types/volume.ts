export type Vec3 = [number, number, number];

export type VolumeCategory = 'solid' | 'trigger' | 'clip' | 'hazard' | 'obj' | 'glb';

export type PhysicsMeshType =
  | 'SoftBody'
  | 'Cloth'
  | 'Heightfield'
  | 'Sphere'
  | 'Cube'
  | 'Capsule'
  | 'Cylinder'
  | 'Cone'
  | 'ConvexHull'
  | 'BvhMesh';

export interface VolumePhysics {
  enabled: boolean;
  mass: number;
  group: number;
  meshType: PhysicsMeshType;
}

export interface VolumeMaterialProps {
  /** Ambient RGB tint [r, g, b] in 0..1 range (default [0.5, 0.5, 0.5]) */
  ambientColor: Vec3;
  /** Whether alpha blending is enabled */
  isBlend: boolean;
  /** Blend alpha opacity in 0..1 range */
  blendAlpha: number;
  /** Asset file path for obj / glb items */
  filePath?: string;
  /** Texture path for obj / glb / terrain items */
  texPath?: string;
  /** Engine physics attributes */
  physics: VolumePhysics;
}

export interface BlockingVolume extends VolumeMaterialProps {
  id: string;
  name: string;
  category: VolumeCategory;
  /** World center position [x, y, z] */
  position: Vec3;
  /** Euler rotation in degrees [rx, ry, rz] (XYZ order) */
  rotation: Vec3;
  /** Scale multiplier relative to natural -1..+1 unit cube (default [1, 1, 1] -> 2x2x2 world units) */
  scale: Vec3;
}

export interface PlacementConfig extends VolumeMaterialProps {
  /** Additional position offset [dx, dy, dz] applied when placing a new cube */
  positionOffset: Vec3;
  /** Initial Euler rotation in degrees [rx, ry, rz] */
  rotation: Vec3;
  /** Initial scale [sx, sy, sz] relative to -1..1 cube */
  scale: Vec3;
  /** Collision / asset category for newly placed cubes */
  category: VolumeCategory;
}

export type TerrainSculptTool = 'raise' | 'lower' | 'smooth' | 'flatten' | 'noise';

export interface TerrainBrushConfig {
  tool: TerrainSculptTool;
  /** World-space brush radius */
  radius: number;
  /** Sculpt strength per dab (0.05..3) */
  strength: number;
  /** Target elevation when using Flatten tool */
  flattenTarget: number;
}

export interface TerrainMesh {
  id: string;
  name: string;
  /** World center position [x, y, z] */
  position: Vec3;
  /** Euler rotation in degrees [rx, ry, rz] (XYZ order) */
  rotation: Vec3;
  /** World width along local X axis */
  width: number;
  /** World depth along local Z axis */
  depth: number;
  /** Grid subdivisions along X (columns = segmentsX + 1) */
  segmentsX: number;
  /** Grid subdivisions along Z (rows = segmentsZ + 1) */
  segmentsZ: number;
  /** Elevation multiplier applied to height samples */
  heightScale: number;
  /** Row-major elevation samples of length (segmentsZ + 1) * (segmentsX + 1) */
  heights: number[];
  /** Ambient RGB tint [r, g, b] in 0..1 range */
  ambientColor: Vec3;
  isBlend: boolean;
  blendAlpha: number;
  texPath: string;
  wireframe: boolean;
  physics: VolumePhysics;
}

export type DrawMode = 'click' | 'drag' | 'hover' | 'select' | 'erase' | 'sculpt';

export type GizmoMode = 'translate' | 'rotate' | 'scale';

export type CameraPreset = 'perspective' | 'top' | 'front' | 'iso';

export type SnapStep = 0 | 0.25 | 0.5 | 1 | 2;

export interface VolumeTransform {
  position: Vec3;
  rotation: Vec3;
  scale: Vec3;
}

export type HistoryAction =
  | {
      id: string;
      type: 'place';
      label: string;
      timestamp: number;
      volumes: BlockingVolume[];
    }
  | {
      id: string;
      type: 'delete';
      label: string;
      timestamp: number;
      volumes: BlockingVolume[];
    }
  | {
      id: string;
      type: 'transform';
      label: string;
      timestamp: number;
      volumeId: string;
      before: VolumeTransform;
      after: VolumeTransform;
    }
  | {
      id: string;
      type: 'category';
      label: string;
      timestamp: number;
      volumeId: string;
      before: VolumeCategory;
      after: VolumeCategory;
    }
  | {
      id: string;
      type: 'properties';
      label: string;
      timestamp: number;
      volumeId: string;
      before: Partial<BlockingVolume>;
      after: Partial<BlockingVolume>;
    }
  | {
      id: string;
      type: 'replaceAll';
      label: string;
      timestamp: number;
      before: BlockingVolume[];
      after: BlockingVolume[];
    }
  | {
      id: string;
      type: 'terrainAdd';
      label: string;
      timestamp: number;
      terrain: TerrainMesh;
    }
  | {
      id: string;
      type: 'terrainDelete';
      label: string;
      timestamp: number;
      terrain: TerrainMesh;
    }
  | {
      id: string;
      type: 'terrainSculpt';
      label: string;
      timestamp: number;
      terrainId: string;
      beforeHeights: number[];
      afterHeights: number[];
    }
  | {
      id: string;
      type: 'terrainUpdate';
      label: string;
      timestamp: number;
      terrainId: string;
      before: TerrainMesh;
      after: TerrainMesh;
    }
  | {
      id: string;
      type: 'replaceScene';
      label: string;
      timestamp: number;
      beforeVolumes: BlockingVolume[];
      afterVolumes: BlockingVolume[];
      beforeTerrains: TerrainMesh[];
      afterTerrains: TerrainMesh[];
    };

export interface TerrainHeightStop {
  t: number;
  elevationY: number;
  colorHex: string;
  colorSrgb: Vec3;
  colorLinear: Vec3;
}

export interface TerrainMaterialExport {
  version: 'terrain-material-v1';
  colorMode: 'height-gradient-vertex-colors';
  colorSpace: 'linear-srgb';
  lightingModel: 'pbr-standard';
  vertexColors: {
    format: 'rgba-normalized';
    colorSpace: 'linear-srgb';
    order: 'row-major-z-by-x';
    alphaChannelSource: 'constant-1.0 (use blendSettings.opacity for transparency)';
    count: number;
    data: number[];
  };
  colorMap: null;
  splatMap: null;
  heightGradient: {
    formula: 't = clamp((localY + offsetY) / rangeY, 0, 1)';
    interpolationSpace: 'linear-srgb';
    offsetY: number;
    rangeY: number;
    stops: TerrainHeightStop[];
  };
  heightThresholds: Array<{
    name: string;
    minElevationY: number;
    maxElevationY: number;
    normalizedStart: number;
    normalizedEnd: number;
    colorHex: string;
  }>;
  slopeThresholds: null;
  layers: Array<{
    name: string;
    elevationRangeY: [number, number];
    normalizedRange: [number, number];
    colorHex: string;
    textureRef: string | null;
    weightMode: 'height-lerp';
  }>;
  textures: Array<{
    role: 'albedo-metadata';
    path: string;
    usedInEditorPreview: boolean;
    uvScale: [number, number];
    uvOffset: [number, number];
    uvFormula: string;
    wrapS: 'repeat';
    wrapT: 'repeat';
    dimensions: null;
    format: string;
  }>;
  blendSettings: {
    isBlend: boolean;
    blendAlpha: number;
    opacity: number;
    transparent: boolean;
    depthWrite: boolean;
    blendMode: 'normal';
  };
  materialParameters: {
    roughness: number;
    metalness: number;
    side: 'double';
    vertexColorsEnabled: boolean;
    ambientColor: { r: number; g: number; b: number };
    ambientMultiplier: { r: number; g: number; b: number };
    wireframe: boolean;
    wireframeOverlayColor: string;
    environmentLighting: {
      toneMapping: 'ACESFilmic';
      toneMappingExposure: number;
      hemisphereLight: { skyColor: string; groundColor: string; intensity: number };
      keyLight: { color: string; intensity: number; position: Vec3 };
      rimLight: { color: string; intensity: number; position: Vec3 };
    };
  };
}

export type TerrainChunkSize = 16 | 32 | 64 | 128;

export interface TerrainChunkExportOptions {
  enabled: boolean;
  chunkSizeCells: TerrainChunkSize;
}

export interface TerrainChunkingMetadata {
  enabled: true;
  chunkSizeCells: number;
  chunkCountX: number;
  chunkCountZ: number;
  totalChunks: number;
  indexFormat: 'uint16';
  coordinateSpace: 'world-space';
}

export interface ExportedTerrainChunkPayload {
  id: string;
  terrainId: string;
  terrainName: string;
  chunkIndex: [number, number];
  gridStart: { col: number; row: number };
  gridCells: { x: number; z: number };
  vertexDimensions: {
    cols: number;
    rows: number;
    vertexCount: number;
    triangleCount: number;
    indexCount: number;
  };
  coordinateSpace: 'world-space';
  position: Vec3;
  rotationDeg: Vec3;
  rotationRad: Vec3;
  boundingBox: {
    min: Vec3;
    max: Vec3;
    center: Vec3;
    halfExtents: Vec3;
  };
  uvBounds: {
    uMin: number;
    uMax: number;
    vMin: number;
    vMax: number;
  };
  geometry: {
    vertexCount: number;
    indexCount: number;
    indexFormat: 'uint16';
    windingOrder: 'ccw';
    positions: number[];
    normals: number[];
    uvs: number[];
    indices: number[];
    vertexColors: {
      format: 'rgba-normalized';
      colorSpace: 'linear-srgb';
      order: 'row-major-z-by-x';
      count: number;
      data: number[];
    };
  };
  material: {
    parentMaterialRef: string;
    version: TerrainMaterialExport['version'];
    colorMode: TerrainMaterialExport['colorMode'];
    colorSpace: TerrainMaterialExport['colorSpace'];
    lightingModel: TerrainMaterialExport['lightingModel'];
    texPath: string;
    textures: TerrainMaterialExport['textures'];
    ambientColor: { r: number; g: number; b: number };
    blendSettings: TerrainMaterialExport['blendSettings'];
    materialParameters: TerrainMaterialExport['materialParameters'];
  };
}

export interface ExportedTerrainPayload {
  id: string;
  name: string;
  position: Vec3;
  rotationDeg: Vec3;
  rotationRad: Vec3;
  width: number;
  depth: number;
  segmentsX: number;
  segmentsZ: number;
  rows: number;
  cols: number;
  cellSizeX: number;
  cellSizeZ: number;
  minHeight: number;
  maxHeight: number;
  heightScale: number;
  heights: number[];
  ambientColor: { r: number; g: number; b: number };
  isBlend: boolean;
  blendAlpha: number;
  texPath: string;
  wireframe: boolean;
  physics: VolumePhysics;
  material: TerrainMaterialExport;
  chunking?: TerrainChunkingMetadata;
  chunks?: ExportedTerrainChunkPayload[];
}

export interface EngineExportPayload {
  format: 'blocking-volumes-v1';
  exportedAt: string;
  coordinateSpace: {
    cubeLocalMin: Vec3;
    cubeLocalMax: Vec3;
    cubeUnitSize: Vec3;
    handedness: 'right-handed-y-up';
    rotationOrder: 'XYZ';
  };
  count: number;
  terrainCount: number;
  volumes: Array<{
    id: string;
    name: string;
    category: VolumeCategory;
    position: Vec3;
    rotationDeg: Vec3;
    rotationRad: Vec3;
    scale: Vec3;
    halfExtents: Vec3;
    localMin: Vec3;
    localMax: Vec3;
    ambientColor: { r: number; g: number; b: number };
    isBlend: boolean;
    blendAlpha: number;
    filePath?: string;
    texPath?: string;
    physics: VolumePhysics;
  }>;
  terrains: ExportedTerrainPayload[];
}
