import assert from "node:assert/strict";
import test from "node:test";
import {updateConservativeInstanceBounds} from "../src/engine/indirect-core.js";

function makeInstance(position, scale = [1, 1, 1]) {
  const data = new Float32Array(20);
  data[0] = scale[0];
  data[5] = scale[1];
  data[10] = scale[2];
  data[12] = position[0];
  data[13] = position[1];
  data[14] = position[2];
  return data;
}

test("computes a conservative sphere for translated and scaled instances", () => {
  const instances = new Float32Array(40);
  instances.set(makeInstance([0, 0, 0]), 0);
  instances.set(makeInstance([3, 4, 0], [2, 1, 1]), 20);
  const bounds = {center: new Float32Array(3), radius: 0};

  updateConservativeInstanceBounds(instances, 2, 20, 1, bounds);

  assert.deepEqual(Array.from(bounds.center), [1.5, 2, 0]);
  assert.equal(bounds.radius, 4.5);
  assert.ok(Math.hypot(3 - bounds.center[0], 4 - bounds.center[1]) + 2 <= bounds.radius);
});

test("supports a single instance without inflating its center", () => {
  const instance = makeInstance([2, -3, 4], [1, 2, 1]);
  const bounds = {center: new Float32Array(3), radius: 0};

  updateConservativeInstanceBounds(instance, 1, 20, 0.5, bounds);

  assert.deepEqual(Array.from(bounds.center), [2, -3, 4]);
  assert.equal(bounds.radius, 1);
});
