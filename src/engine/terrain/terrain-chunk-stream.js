/**
 * Backend-agnostic fixed-pool terrain chunk streamer.
 *
 * This class owns chunk coordinates and reusable slots only. The supplied
 * callbacks own generation, render resources, physics bodies, and disposal.
 */

export function terrainChunkKey(chunkX, chunkZ) {
  if (!Number.isInteger(chunkX) || !Number.isInteger(chunkZ)) {
    throw new TypeError("chunk coordinates must be integers");
  }
  return `${chunkX},${chunkZ}`;
}

export function worldToTerrainChunk(worldPosition, chunkSize) {
  if (!Number.isFinite(worldPosition)) {
    throw new TypeError("world position must be finite");
  }
  if (!Number.isFinite(chunkSize) || chunkSize <= 0) {
    throw new RangeError("chunkSize must be a finite number greater than zero");
  }
  return Math.floor(worldPosition / chunkSize);
}

export class TerrainChunkStream {
  constructor({
    chunkSize,
    radius = 1,
    maxUpdatesPerTick = Number.POSITIVE_INFINITY,
    createChunk,
    updateChunk,
    disposeChunk
  } = {}) {
    if (!Number.isFinite(chunkSize) || chunkSize <= 0) {
      throw new RangeError("chunkSize must be a finite number greater than zero");
    }
    if (!Number.isInteger(radius) || radius < 0) {
      throw new RangeError("radius must be a non-negative integer");
    }
    if (!(maxUpdatesPerTick === Number.POSITIVE_INFINITY ||
      (Number.isInteger(maxUpdatesPerTick) && maxUpdatesPerTick > 0))) {
      throw new RangeError("maxUpdatesPerTick must be a positive integer or Infinity");
    }
    if (typeof createChunk !== "function" || typeof updateChunk !== "function") {
      throw new TypeError("createChunk and updateChunk callbacks are required");
    }
    if (disposeChunk !== undefined && typeof disposeChunk !== "function") {
      throw new TypeError("disposeChunk must be a function when provided");
    }

    this.chunkSize = chunkSize;
    this.radius = radius;
    this.maxUpdatesPerTick = maxUpdatesPerTick;
    this.createChunk = createChunk;
    this.updateChunk = updateChunk;
    this.disposeChunk = disposeChunk;

    this.slots = [];
    this.active = new Map();
    this.center = null;
    this.disposed = false;
    this._updating = false;
  }

  get capacity() {
    const diameter = this.radius * 2 + 1;
    return diameter * diameter;
  }

  async updateAround(worldX, worldZ) {
    if (this.disposed) throw new Error("TerrainChunkStream has been disposed");
    if (this._updating) throw new Error("TerrainChunkStream update is already in progress");

    const centerX = worldToTerrainChunk(worldX, this.chunkSize);
    const centerZ = worldToTerrainChunk(worldZ, this.chunkSize);
    const desired = [];
    const desiredKeys = new Set();

    for (let dz = -this.radius; dz <= this.radius; dz++) {
      for (let dx = -this.radius; dx <= this.radius; dx++) {
        const chunkX = centerX + dx;
        const chunkZ = centerZ + dz;
        const key = terrainChunkKey(chunkX, chunkZ);
        desired.push({ chunkX, chunkZ, key });
        desiredKeys.add(key);
      }
    }

    // Retain only chunks inside the new window. Their slots remain available
    // for recycling; no render or physics resource is destroyed here.
    for (const key of this.active.keys()) {
      if (!desiredKeys.has(key)) this.active.delete(key);
    }

    this.center = { chunkX: centerX, chunkZ: centerZ };
    this._updating = true;

    let created = 0;
    let recycled = 0;
    let processed = 0;
    const pending = [];

    try {
      for (const target of desired) {
        if (this.active.has(target.key)) continue;
        if (processed >= this.maxUpdatesPerTick) {
          pending.push(target);
          continue;
        }

        const activeSlots = new Set(this.active.values());
        let slot = this.slots.find(candidate => !activeSlots.has(candidate));

        if (!slot) {
          const chunk = await this.createChunk(target);
          if (chunk === undefined || chunk === null) {
            throw new Error("createChunk must return a chunk resource");
          }
          slot = {
            chunk,
            key: target.key,
            chunkX: target.chunkX,
            chunkZ: target.chunkZ
          };
          this.slots.push(slot);
          created++;
        } else {
          const previous = {
            key: slot.key,
            chunkX: slot.chunkX,
            chunkZ: slot.chunkZ
          };
          await this.updateChunk(slot.chunk, {
            ...target,
            previous
          });
          slot.key = target.key;
          slot.chunkX = target.chunkX;
          slot.chunkZ = target.chunkZ;
          recycled++;
        }

        this.active.set(target.key, slot);
        processed++;
      }
    } finally {
      this._updating = false;
    }

    return {
      center: { ...this.center },
      activeCount: this.active.size,
      created,
      recycled,
      pending
    };
  }

  getActiveChunks() {
    return Array.from(this.active.values(), slot => ({
      chunk: slot.chunk,
      key: slot.key,
      chunkX: slot.chunkX,
      chunkZ: slot.chunkZ
    }));
  }

  async dispose() {
    if (this._updating) {
      throw new Error("Cannot dispose TerrainChunkStream during an update");
    }
    if (this.disposed) return;

    this.disposed = true;
    this.active.clear();

    if (this.disposeChunk) {
      await Promise.all(this.slots.map(slot => this.disposeChunk(slot.chunk)));
    }
    this.slots.length = 0;
    this.center = null;
  }
}
