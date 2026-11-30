
import {GeometryFactory} from "../../../src/engine/geometry-factory";
import {sleep} from "../../../src/engine/utils";

export let ground1;


export async function loadMapTrace(raceGame) {
  const columns = 165, rows = 65, elementSize = 1;
  const terrain = GeometryFactory.create("ridge", 2, 16, {
    columns,
    rows,
    elementSize
  });
  const heightData = new Float32Array(terrain.heightData.length);
  // You can switch "ridge" to "rollingHills", "halfPipe", "bigHill", "valley", or "crater".
  ground1 = raceGame.addProceduralMeshObj({
    name: 'cannon-heightfield-visual',
    position: {x: 0, y: 0, z: -10},
    scale: [1, 1, 1],
    geometryA: {
      type: 'halfPipe',
      options: {
        columns,
        rows,
        elementSize,
        baseHeight: 0,
        heightScale: 2.5 * 2
      }
    },
    texturesPaths: ['res/icons/editor/chatgpt-gen-bg-inv.webp'],
    material: {type: 'standard'},
    physics: {enabled: true, geometry: 'Heightfield', friction: 0.9},
    raycast: {enabled: true, radius: 1}
  });

  await sleep(300);
  const checker2 = ground1.createCheckerboardTexture(256, 128, [0, 50, 50, 255], [20, 200, 200, 255]);
  let samplerTest = raceGame.device.createSampler({
    magFilter: 'nearest',
    minFilter: 'nearest',
    addressModeU: 'repeat',
    addressModeV: 'repeat',
  });
  ground1.changeTexture(checker2, samplerTest);
  ground1.setUVScale(12, 12);
}

export async function loadMapTraceORI(raceGame) {
  const columns = 65, rows = 65, elementSize = 1;
  const terrain = GeometryFactory.create("ridge", 2, 16, {
    columns,
    rows,
    elementSize
  });
  const heightData = new Float32Array(terrain.heightData.length);
  // You can switch "ridge" to "rollingHills", "halfPipe", "bigHill", "valley", or "crater".
  ground1 = raceGame.addProceduralMeshObj({
    name: 'cannon-heightfield-visual',
    position: {x: 0, y: 0, z: -10},
    scale: [1, 1, 1],
    geometryA: {
      type: 'valley',
      options: {
        columns,
        rows,
        elementSize,
        baseHeight: 0,
        heightScale: 2.5 * 2
      }
    },
    texturesPaths: ['res/icons/editor/chatgpt-gen-bg-inv.webp'],
    material: {type: 'standard'},
    physics: {enabled: true, geometry: 'Heightfield', friction: 0.9},
    raycast: {enabled: true, radius: 1}
  });

  await sleep(300);
  const checker2 = ground1.createCheckerboardTexture(256, 128, [0, 50, 50, 255], [20, 200, 200, 255]);
  let samplerTest = raceGame.device.createSampler({
    magFilter: 'nearest',
    minFilter: 'nearest',
    addressModeU: 'repeat',
    addressModeV: 'repeat',
  });
  ground1.changeTexture(checker2, samplerTest);
  ground1.setUVScale(12, 12);
}