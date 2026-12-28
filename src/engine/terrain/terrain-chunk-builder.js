import { sampleTerrainNormal } from "./terrain-generator.js";

/**
 * Build reusable CPU-side buffers for one regular heightfield terrain chunk.
 * World-specific shape, color and biome rules are supplied as callbacks.
 */
export function buildTerrainChunkPayload({
  cx,
  cz,
  config,
  sampleHeight,
  sampleNormal,
  sampleColor,
  reuse
} = {}) {
  if (!Number.isInteger(cx) || !Number.isInteger(cz)) {
    throw new TypeError("chunk coordinates cx and cz must be integers");
  }
  if (!config || !Number.isInteger(config.cells) || config.cells <= 0) {
    throw new RangeError("config.cells must be a positive integer");
  }
  if (!Number.isFinite(config.elementSize) || config.elementSize <= 0) {
    throw new RangeError("config.elementSize must be a finite number greater than zero");
  }
  if (!Number.isFinite(config.chunkSize) || config.chunkSize <= 0) {
    throw new RangeError("config.chunkSize must be a finite number greater than zero");
  }
  if (typeof sampleHeight !== "function") {
    throw new TypeError("sampleHeight callback is required");
  }
  if (sampleNormal !== undefined && typeof sampleNormal !== "function") {
    throw new TypeError("sampleNormal must be a function when provided");
  }
  if (sampleColor !== undefined && typeof sampleColor !== "function") {
    throw new TypeError("sampleColor must be a function when provided");
  }

  const cells = config.cells;
  const columns = cells + 1;
  const rows = cells + 1;
  const elementSize = config.elementSize;
  const chunkSize = config.chunkSize;
  const half = chunkSize * 0.5;
  const centerX = cx * chunkSize;
  const centerZ = cz * chunkSize;
  const vertexCount = columns * rows;

  const heightData = reuse?.heightData?.length === vertexCount
    ? reuse.heightData : new Float32Array(vertexCount);
  const vertices = reuse?.vertices?.length === vertexCount * 3
    ? reuse.vertices : new Float32Array(vertexCount * 3);
  const normals = reuse?.normals?.length === vertexCount * 3
    ? reuse.normals : new Float32Array(vertexCount * 3);
  const vertexColors = reuse?.vertexColors?.length === vertexCount * 4
    ? reuse.vertexColors : new Float32Array(vertexCount * 4);

  let minHeight = Infinity;
  let maxHeight = -Infinity;
  const getNormal = sampleNormal || ((x, z) =>
    sampleTerrainNormal(sampleHeight, x, z, config.normalStep ?? 2));

  for (let iz = 0; iz < rows; iz++) {
    const localZ = iz * elementSize - half;
    const worldZ = centerZ + localZ;
    for (let ix = 0; ix < columns; ix++) {
      const localX = ix * elementSize - half;
      const worldX = centerX + localX;
      const i = iz * columns + ix;
      const height = sampleHeight(worldX, worldZ);
      heightData[i] = height;
      if (height < minHeight) minHeight = height;
      if (height > maxHeight) maxHeight = height;

      const vertexOffset = i * 3;
      vertices[vertexOffset] = localX;
      vertices[vertexOffset + 1] = height;
      vertices[vertexOffset + 2] = localZ;

      const normal = getNormal(worldX, worldZ);
      normals[vertexOffset] = normal[0];
      normals[vertexOffset + 1] = normal[1];
      normals[vertexOffset + 2] = normal[2];

      const color = sampleColor
        ? sampleColor(worldX, worldZ, height, normal[1], normal)
        : [1, 1, 1, 1];
      const colorOffset = i * 4;
      vertexColors[colorOffset] = color[0];
      vertexColors[colorOffset + 1] = color[1];
      vertexColors[colorOffset + 2] = color[2];
      vertexColors[colorOffset + 3] = color[3] ?? 1;
    }
  }

  const centerY = (minHeight + maxHeight) * 0.5;
  const halfY = (maxHeight - minHeight) * 0.5;
  const boundingRadius = Math.hypot(half, halfY, half) + (config.boundingPadding ?? 4);

  return {
    cx,
    cz,
    centerX,
    centerZ,
    centerY: 0,
    columns,
    rows,
    elementSize,
    heightData,
    vertices,
    normals,
    vertexColors,
    minHeight,
    maxHeight,
    cullCenterOffsetY: centerY,
    boundingRadius
  };
}
