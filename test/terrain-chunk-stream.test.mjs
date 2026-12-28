import assert from "node:assert/strict";
import test from "node:test";
import {
  TerrainChunkStream,
  terrainChunkKey,
  worldToTerrainChunk
} from "../src/engine/terrain/terrain-chunk-stream.js";

test("converts world positions with floor semantics, including negatives", () => {
  assert.equal(worldToTerrainChunk(0, 144), 0);
  assert.equal(worldToTerrainChunk(143.99, 144), 0);
  assert.equal(worldToTerrainChunk(144, 144), 1);
  assert.equal(worldToTerrainChunk(-0.01, 144), -1);
  assert.equal(terrainChunkKey(-2, 3), "-2,3");
});

test("creates a bounded square pool around the requested center", async () => {
  const created = [];
  const stream = new TerrainChunkStream({
    chunkSize: 100,
    radius: 1,
    createChunk: async target => {
      const chunk = { id: created.length };
      created.push({ chunk, target });
      return chunk;
    },
    updateChunk: async () => {}
  });

  const result = await stream.updateAround(10, 10);

  assert.equal(result.activeCount, 9);
  assert.equal(result.created, 9);
  assert.equal(result.recycled, 0);
  assert.equal(stream.capacity, 9);
  assert.equal(stream.slots.length, 9);
  assert.deepEqual(
    stream.getActiveChunks().map(({ chunkX, chunkZ }) => [chunkX, chunkZ]).sort(),
    [
      [-1, -1], [-1, 0], [-1, 1],
      [0, -1], [0, 0], [0, 1],
      [1, -1], [1, 0], [1, 1]
    ]
  );
});

test("recycles only slots outside the new window", async () => {
  const updates = [];
  const stream = new TerrainChunkStream({
    chunkSize: 100,
    radius: 1,
    createChunk: target => ({ initial: target.key }),
    updateChunk: async (chunk, target) => {
      updates.push({ chunk, target });
    }
  });

  await stream.updateAround(10, 10);
  const originalResources = stream.slots.map(slot => slot.chunk);
  const result = await stream.updateAround(110, 10);

  assert.equal(result.activeCount, 9);
  assert.equal(result.created, 0);
  assert.equal(result.recycled, 3);
  assert.equal(stream.slots.length, 9);
  assert.equal(updates.length, 3);
  assert.deepEqual(
    stream.getActiveChunks().map(({ chunkX, chunkZ }) => [chunkX, chunkZ]).sort(),
    [
      [0, -1], [0, 0], [0, 1],
      [1, -1], [1, 0], [1, 1],
      [2, -1], [2, 0], [2, 1]
    ]
  );
  assert.deepEqual(new Set(stream.slots.map(slot => slot.chunk)), new Set(originalResources));
});

test("limits work per update and reports remaining chunks", async () => {
  let createCount = 0;
  const stream = new TerrainChunkStream({
    chunkSize: 10,
    radius: 1,
    maxUpdatesPerTick: 2,
    createChunk: () => ({ id: createCount++ }),
    updateChunk: async () => {}
  });

  const first = await stream.updateAround(0, 0);
  assert.equal(first.activeCount, 2);
  assert.equal(first.pending.length, 7);

  const second = await stream.updateAround(0, 0);
  assert.equal(second.activeCount, 4);
  assert.equal(second.pending.length, 5);
});

test("does not publish a recycled slot when its update callback fails", async () => {
  let shouldFail = false;
  const stream = new TerrainChunkStream({
    chunkSize: 10,
    radius: 0,
    createChunk: target => ({ originalKey: target.key }),
    updateChunk: async () => {
      if (shouldFail) throw new Error("update failed");
    }
  });

  await stream.updateAround(0, 0);
  shouldFail = true;
  await assert.rejects(stream.updateAround(10, 0), /update failed/);
  assert.equal(stream.active.size, 0);
  assert.equal(stream.slots[0].key, "0,0");
});

test("disposes resources once and rejects later updates", async () => {
  const disposed = [];
  const stream = new TerrainChunkStream({
    chunkSize: 10,
    radius: 0,
    createChunk: () => ({ id: 1 }),
    updateChunk: async () => {},
    disposeChunk: async chunk => disposed.push(chunk)
  });

  await stream.updateAround(0, 0);
  await stream.dispose();
  await stream.dispose();

  assert.equal(disposed.length, 1);
  assert.equal(stream.slots.length, 0);
  await assert.rejects(stream.updateAround(0, 0), /disposed/);
});
