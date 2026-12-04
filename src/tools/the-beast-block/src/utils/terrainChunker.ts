import * as THREE from 'three';
import {
  ExportedTerrainChunkPayload,
  TerrainChunkExportOptions,
  TerrainChunkingMetadata,
  TerrainChunkSize,
  TerrainMaterialExport,
  TerrainMesh,
  Vec3,
} from '../types/volume';

export const TERRAIN_CHUNK_SIZES: TerrainChunkSize[] = [16, 32, 64, 128];

export const DEFAULT_TERRAIN_CHUNKING_OPTIONS: TerrainChunkExportOptions = {
  enabled: false,
  chunkSizeCells: 32,
};

/** Max cells per chunk side to strictly guarantee (cells+1)^2 <= 65535 (uint16 index limit). */
const MAX_UINT16_CHUNK_CELLS = 250;

function r4(v: number): number {
  const n = Math.round(v * 10000) / 10000;
  return Object.is(n, -0) ? 0 : n;
}

function r5(v: number): number {
  const n = Math.round(v * 100000) / 100000;
  return Object.is(n, -0) ? 0 : n;
}

/**
 * Splits a terrain heightfield mesh into contiguous rectangular chunks with:
 * - Typed-array vertex/index generation respecting uint16 index limits (<= 65,535 vertices/chunk)
 * - Exact shared boundary positions between neighboring chunks (zero cracks/overlaps)
 * - Smooth normals computed once over the full terrain grid (continuous across chunk boundaries)
 * - Continuous global UV coordinates across chunk boundaries
 * - World-space coordinates & world-space AABB bounds ready for per-entity CPU/GPU culling
 */
export function buildTerrainChunks(
  terrain: TerrainMesh,
  parentMaterial: TerrainMaterialExport,
  requestedChunkCells: TerrainChunkSize
): {
  chunking: TerrainChunkingMetadata;
  chunks: ExportedTerrainChunkPayload[];
} {
  const chunkSizeCells = Math.max(
    1,
    Math.min(MAX_UINT16_CHUNK_CELLS, Math.round(requestedChunkCells) || 32)
  );

  const segX = Math.max(1, terrain.segmentsX);
  const segZ = Math.max(1, terrain.segmentsZ);
  const totalCols = segX + 1;
  const totalRows = segZ + 1;
  const totalVerts = totalCols * totalRows;
  const hScale = terrain.heightScale || 1;
  const halfW = terrain.width * 0.5;
  const halfD = terrain.depth * 0.5;
  const cellW = terrain.width / segX;
  const cellD = terrain.depth / segZ;

  // Transform matching Viewport3D terrain mesh placement (XYZ Euler, Y-up)
  const euler = new THREE.Euler(
    THREE.MathUtils.degToRad(terrain.rotation[0]),
    THREE.MathUtils.degToRad(terrain.rotation[1]),
    THREE.MathUtils.degToRad(terrain.rotation[2]),
    'XYZ'
  );
  const quat = new THREE.Quaternion().setFromEuler(euler);
  const pos = new THREE.Vector3(
    terrain.position[0],
    terrain.position[1],
    terrain.position[2]
  );
  const worldMat = new THREE.Matrix4().compose(pos, quat, new THREE.Vector3(1, 1, 1));
  const me = worldMat.elements;

  // 1. Build full-terrain world positions and global UVs in typed arrays
  const globalPositions = new Float32Array(totalVerts * 3);
  const globalUvs = new Float32Array(totalVerts * 2);
  const globalNormals = new Float32Array(totalVerts * 3);

  for (let r = 0; r < totalRows; r++) {
    const lz = -halfD + r * cellD;
    const v = 1 - r / segZ;
    for (let c = 0; c < totalCols; c++) {
      const idx = r * totalCols + c;
      const lx = -halfW + c * cellW;
      const ly = (Number.isFinite(terrain.heights[idx]) ? terrain.heights[idx] : 0) * hScale;

      // World-space transform: M * (lx, ly, lz, 1)
      const wx = me[0] * lx + me[4] * ly + me[8] * lz + me[12];
      const wy = me[1] * lx + me[5] * ly + me[9] * lz + me[13];
      const wz = me[2] * lx + me[6] * ly + me[10] * lz + me[14];

      const pBase = idx * 3;
      globalPositions[pBase] = wx;
      globalPositions[pBase + 1] = wy;
      globalPositions[pBase + 2] = wz;

      const uvBase = idx * 2;
      globalUvs[uvBase] = c / segX;
      globalUvs[uvBase + 1] = v;
    }
  }

  // 2. Accumulate smooth area-weighted vertex normals across ALL full-terrain triangles
  // Matches Viewport3D's CCW quad triangulation: (a, cIdx, b) and (b, cIdx, d)
  // so boundary vertices receive exact contributions from neighboring chunks' triangles.
  for (let r = 0; r < segZ; r++) {
    for (let c = 0; c < segX; c++) {
      const a = r * totalCols + c;
      const b = a + 1;
      const cIdx = (r + 1) * totalCols + c;
      const d = cIdx + 1;

      const ax = globalPositions[a * 3];
      const ay = globalPositions[a * 3 + 1];
      const az = globalPositions[a * 3 + 2];

      const bx = globalPositions[b * 3];
      const by = globalPositions[b * 3 + 1];
      const bz = globalPositions[b * 3 + 2];

      const cx = globalPositions[cIdx * 3];
      const cy = globalPositions[cIdx * 3 + 1];
      const cz = globalPositions[cIdx * 3 + 2];

      const dx = globalPositions[d * 3];
      const dy = globalPositions[d * 3 + 1];
      const dz = globalPositions[d * 3 + 2];

      // Tri 1: (a, cIdx, b) -> (cIdx - a) x (b - a)
      const e1x = cx - ax;
      const e1y = cy - ay;
      const e1z = cz - az;
      const e2x = bx - ax;
      const e2y = by - ay;
      const e2z = bz - az;
      const n1x = e1y * e2z - e1z * e2y;
      const n1y = e1z * e2x - e1x * e2z;
      const n1z = e1x * e2y - e1y * e2x;

      globalNormals[a * 3] += n1x;
      globalNormals[a * 3 + 1] += n1y;
      globalNormals[a * 3 + 2] += n1z;
      globalNormals[cIdx * 3] += n1x;
      globalNormals[cIdx * 3 + 1] += n1y;
      globalNormals[cIdx * 3 + 2] += n1z;
      globalNormals[b * 3] += n1x;
      globalNormals[b * 3 + 1] += n1y;
      globalNormals[b * 3 + 2] += n1z;

      // Tri 2: (b, cIdx, d) -> (cIdx - b) x (d - b)
      const f1x = cx - bx;
      const f1y = cy - by;
      const f1z = cz - bz;
      const f2x = dx - bx;
      const f2y = dy - by;
      const f2z = dz - bz;
      const n2x = f1y * f2z - f1z * f2y;
      const n2y = f1z * f2x - f1x * f2z;
      const n2z = f1x * f2y - f1y * f2x;

      globalNormals[b * 3] += n2x;
      globalNormals[b * 3 + 1] += n2y;
      globalNormals[b * 3 + 2] += n2z;
      globalNormals[cIdx * 3] += n2x;
      globalNormals[cIdx * 3 + 1] += n2y;
      globalNormals[cIdx * 3 + 2] += n2z;
      globalNormals[d * 3] += n2x;
      globalNormals[d * 3 + 1] += n2y;
      globalNormals[d * 3 + 2] += n2z;
    }
  }

  for (let i = 0; i < totalVerts; i++) {
    const base = i * 3;
    const nx = globalNormals[base];
    const ny = globalNormals[base + 1];
    const nz = globalNormals[base + 2];
    const len = Math.hypot(nx, ny, nz);
    if (len > 1e-8) {
      globalNormals[base] = nx / len;
      globalNormals[base + 1] = ny / len;
      globalNormals[base + 2] = nz / len;
    } else {
      globalNormals[base] = 0;
      globalNormals[base + 1] = 1;
      globalNormals[base + 2] = 0;
    }
  }

  // 3. Slice full terrain into contiguous rectangular cell chunks
  const chunkCountX = Math.ceil(segX / chunkSizeCells);
  const chunkCountZ = Math.ceil(segZ / chunkSizeCells);
  const chunks: ExportedTerrainChunkPayload[] = [];
  const parentVcData = parentMaterial.vertexColors.data;

  for (let cz = 0; cz < chunkCountZ; cz++) {
    const startCellZ = cz * chunkSizeCells;
    const endCellZ = Math.min(segZ, startCellZ + chunkSizeCells);
    const cellsZ = endCellZ - startCellZ;
    const chunkRows = cellsZ + 1;

    for (let cx = 0; cx < chunkCountX; cx++) {
      const startCellX = cx * chunkSizeCells;
      const endCellX = Math.min(segX, startCellX + chunkSizeCells);
      const cellsX = endCellX - startCellX;
      const chunkCols = cellsX + 1;

      const vertexCount = chunkCols * chunkRows;
      const triangleCount = cellsX * cellsZ * 2;
      const indexCount = triangleCount * 3;

      const chunkPosArr = new Float32Array(vertexCount * 3);
      const chunkNormArr = new Float32Array(vertexCount * 3);
      const chunkUvArr = new Float32Array(vertexCount * 2);
      const chunkIndicesArr = new Uint16Array(indexCount);
      const chunkColors = new Array<number>(vertexCount * 4);

      let minX = Infinity;
      let minY = Infinity;
      let minZ = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let maxZ = -Infinity;

      let uMin = Infinity;
      let uMax = -Infinity;
      let vMin = Infinity;
      let vMax = -Infinity;

      for (let lr = 0; lr < chunkRows; lr++) {
        const gr = startCellZ + lr;
        for (let lc = 0; lc < chunkCols; lc++) {
          const gc = startCellX + lc;
          const gIdx = gr * totalCols + gc;
          const lIdx = lr * chunkCols + lc;

          const px = globalPositions[gIdx * 3];
          const py = globalPositions[gIdx * 3 + 1];
          const pz = globalPositions[gIdx * 3 + 2];

          chunkPosArr[lIdx * 3] = px;
          chunkPosArr[lIdx * 3 + 1] = py;
          chunkPosArr[lIdx * 3 + 2] = pz;

          if (px < minX) minX = px;
          if (py < minY) minY = py;
          if (pz < minZ) minZ = pz;
          if (px > maxX) maxX = px;
          if (py > maxY) maxY = py;
          if (pz > maxZ) maxZ = pz;

          chunkNormArr[lIdx * 3] = globalNormals[gIdx * 3];
          chunkNormArr[lIdx * 3 + 1] = globalNormals[gIdx * 3 + 1];
          chunkNormArr[lIdx * 3 + 2] = globalNormals[gIdx * 3 + 2];

          const u = globalUvs[gIdx * 2];
          const v = globalUvs[gIdx * 2 + 1];
          chunkUvArr[lIdx * 2] = u;
          chunkUvArr[lIdx * 2 + 1] = v;

          if (u < uMin) uMin = u;
          if (u > uMax) uMax = u;
          if (v < vMin) vMin = v;
          if (v > vMax) vMax = v;

          const gVcBase = gIdx * 4;
          const lVcBase = lIdx * 4;
          chunkColors[lVcBase] = parentVcData[gVcBase] ?? 0;
          chunkColors[lVcBase + 1] = parentVcData[gVcBase + 1] ?? 0;
          chunkColors[lVcBase + 2] = parentVcData[gVcBase + 2] ?? 0;
          chunkColors[lVcBase + 3] = parentVcData[gVcBase + 3] ?? 1;
        }
      }

      let ptr = 0;
      for (let lr = 0; lr < cellsZ; lr++) {
        for (let lc = 0; lc < cellsX; lc++) {
          const a = lr * chunkCols + lc;
          const b = a + 1;
          const cIdx = (lr + 1) * chunkCols + lc;
          const d = cIdx + 1;
          chunkIndicesArr[ptr++] = a;
          chunkIndicesArr[ptr++] = cIdx;
          chunkIndicesArr[ptr++] = b;
          chunkIndicesArr[ptr++] = b;
          chunkIndicesArr[ptr++] = cIdx;
          chunkIndicesArr[ptr++] = d;
        }
      }

      const positions = new Array<number>(chunkPosArr.length);
      for (let i = 0; i < chunkPosArr.length; i++) positions[i] = r4(chunkPosArr[i]);

      const normals = new Array<number>(chunkNormArr.length);
      for (let i = 0; i < chunkNormArr.length; i++) normals[i] = r5(chunkNormArr[i]);

      const uvs = new Array<number>(chunkUvArr.length);
      for (let i = 0; i < chunkUvArr.length; i++) uvs[i] = r5(chunkUvArr[i]);

      const indices = Array.from(chunkIndicesArr);

      const minVec: Vec3 = [r4(minX), r4(minY), r4(minZ)];
      const maxVec: Vec3 = [r4(maxX), r4(maxY), r4(maxZ)];
      const centerVec: Vec3 = [
        r4((minX + maxX) * 0.5),
        r4((minY + maxY) * 0.5),
        r4((minZ + maxZ) * 0.5),
      ];
      const halfExtentsVec: Vec3 = [
        r4((maxX - minX) * 0.5),
        r4((maxY - minY) * 0.5),
        r4((maxZ - minZ) * 0.5),
      ];

      chunks.push({
        id: `${terrain.id}_chunk_${cx}_${cz}`,
        terrainId: terrain.id,
        terrainName: terrain.name,
        chunkIndex: [cx, cz],
        gridStart: { col: startCellX, row: startCellZ },
        gridCells: { x: cellsX, z: cellsZ },
        vertexDimensions: {
          cols: chunkCols,
          rows: chunkRows,
          vertexCount,
          triangleCount,
          indexCount,
        },
        coordinateSpace: 'world-space',
        position: [0, 0, 0],
        rotationDeg: [0, 0, 0],
        rotationRad: [0, 0, 0],
        boundingBox: {
          min: minVec,
          max: maxVec,
          center: centerVec,
          halfExtents: halfExtentsVec,
        },
        uvBounds: {
          uMin: r5(uMin),
          uMax: r5(uMax),
          vMin: r5(vMin),
          vMax: r5(vMax),
        },
        geometry: {
          vertexCount,
          indexCount,
          indexFormat: 'uint16',
          windingOrder: 'ccw',
          positions,
          normals,
          uvs,
          indices,
          vertexColors: {
            format: 'rgba-normalized',
            colorSpace: 'linear-srgb',
            order: 'row-major-z-by-x',
            count: vertexCount,
            data: chunkColors,
          },
        },
        material: {
          parentMaterialRef: `${terrain.id}:material`,
          version: parentMaterial.version,
          colorMode: parentMaterial.colorMode,
          colorSpace: parentMaterial.colorSpace,
          lightingModel: parentMaterial.lightingModel,
          texPath: terrain.texPath || parentMaterial.textures[0]?.path || './res/textures/blankgray2.webp',
          textures: parentMaterial.textures,
          ambientColor: { ...parentMaterial.materialParameters.ambientColor },
          blendSettings: { ...parentMaterial.blendSettings },
          materialParameters: parentMaterial.materialParameters,
        },
      });
    }
  }

  return {
    chunking: {
      enabled: true,
      chunkSizeCells,
      chunkCountX,
      chunkCountZ,
      totalChunks: chunks.length,
      indexFormat: 'uint16',
      coordinateSpace: 'world-space',
    },
    chunks,
  };
}
