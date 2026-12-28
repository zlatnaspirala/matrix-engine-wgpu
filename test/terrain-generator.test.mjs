import assert from "node:assert/strict";
import test from "node:test";
import {
  hash2,
  lerp,
  sampleTerrainNormal,
  smoothstep
} from "../src/engine/terrain/terrain-generator.js";
import { blendBiomesAtDistance } from "../src/engine/terrain/terrain-biomes.js";
import { buildTerrainChunkPayload } from "../src/engine/terrain/terrain-chunk-builder.js";

test("shared scalar helpers preserve interpolation and reversed smoothstep", () => {
  assert.equal(lerp(10, 20, 0.25), 12.5);
  assert.equal(smoothstep(0, 1, 0.5), 0.5);
  assert.equal(smoothstep(1, 0, 0.75), 0.15625);
  assert.ok(Math.abs(hash2(12, -4) - 0.3000805328556453) < 1e-12);
});

test("samples an upward normal from a height callback", () => {
  const normal = sampleTerrainNormal((x, z) => 2 * x + 3 * z, 0, 0, 1);
  const length = Math.hypot(...normal);
  assert.ok(Math.abs(length - 1) < 1e-12);
  assert.ok(normal[1] > 0);
  assert.ok(normal[0] < 0);
  assert.ok(normal[2] < 0);
});

test("blends cyclic biomes and clamps before the first biome", () => {
  const biomes = [{ name: "A" }, { name: "B" }, { name: "C" }];
  const start = blendBiomesAtDistance(-10, biomes, 100);
  assert.equal(start.a.name, "A");
  assert.equal(start.b.name, "B");
  assert.equal(start.t, 0);
  const transition = blendBiomesAtDistance(90, biomes, 100);
  assert.equal(transition.a.name, "A");
  assert.equal(transition.b.name, "B");
  assert.ok(transition.t > 0.5);
  const wrap = blendBiomesAtDistance(300, biomes, 100);
  assert.equal(wrap.a.name, "A");
  assert.equal(wrap.b.name, "B");
});

test("builds chunk buffers and reuses compatible allocations", () => {
  const options = {
    cx: -1,
    cz: 2,
    config: { cells: 2, elementSize: 2, chunkSize: 4 },
    sampleHeight: (x, z) => x + z,
    sampleColor: (_x, _z, h) => [h, 0.5, 0.25, 1]
  };
  const first = buildTerrainChunkPayload(options);
  assert.equal(first.columns, 3);
  assert.equal(first.rows, 3);
  assert.equal(first.centerX, -4);
  assert.equal(first.centerZ, 8);
  assert.equal(first.minHeight, 0);
  assert.equal(first.maxHeight, 8);
  assert.equal(first.heightData.length, 9);
  assert.equal(first.vertices.length, 27);
  assert.equal(first.normals.length, 27);
  assert.equal(first.vertexColors.length, 36);
  const second = buildTerrainChunkPayload({ ...options, reuse: first });
  assert.equal(second.heightData, first.heightData);
  assert.equal(second.vertices, first.vertices);
  assert.equal(second.normals, first.normals);
  assert.equal(second.vertexColors, first.vertexColors);
});
