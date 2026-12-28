import { smoothstep } from "./terrain-generator.js";

/** Blend a cyclic biome list along a non-negative world-distance axis. */
export function blendBiomesAtDistance(
  distance,
  biomes,
  span,
  blendStart = 0.68,
  blendEnd = 1
) {
  if (!Number.isFinite(distance)) {
    throw new TypeError("distance must be finite");
  }
  if (!Array.isArray(biomes) || biomes.length === 0) {
    throw new TypeError("biomes must be a non-empty array");
  }
  if (!Number.isFinite(span) || span <= 0) {
    throw new RangeError("span must be a finite number greater than zero");
  }
  if (!Number.isFinite(blendStart) || !Number.isFinite(blendEnd) || blendEnd <= blendStart) {
    throw new RangeError("blendEnd must be greater than blendStart");
  }

  const position = Math.max(0, distance) / span;
  const whole = Math.floor(position);
  const index = whole % biomes.length;
  const nextIndex = (index + 1) % biomes.length;
  const t = smoothstep(blendStart, blendEnd, position - whole);
  return {
    a: biomes[index],
    b: biomes[nextIndex],
    t,
    index,
    name: t > 0.5 ? biomes[nextIndex].name : biomes[index].name
  };
}
