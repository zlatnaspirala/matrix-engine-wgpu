
import SceneMapLoader from "../../../src/engine/procedures/scene-map-loader.js";
import {GeometryFactory} from "../../../src/engine/geometry-factory";
import {MeshMorpher} from "../../../src/engine/procedural-mesh";

export let ground1;

export async function loadMapTrace(raceGame, meshes) {
  // One parser loads the complete editor scene: blocking cubes + terrain.
  // The loader also accepts one combined scene JSON when the editor exports it.
  const mapLoader = new SceneMapLoader(raceGame, meshes);
  // const mapInfo = await mapLoader.load({
  //   blockingMap: new URL('./res/blocking-map/test-export.json', import.meta.url),
  //   terrain: new URL('./res/blocking-map/terrain.json', import.meta.url),
  //   blockingOptions: {
  //     mode: 'physics',
  //     mass: 0
  //   },
  //   terrainOptions: {
  //     physics: {
  //       friction: 0.9
  //     }
  //   },
  //   spawn: {x: 0, z: -10}
  // });
  const mapInfo = await mapLoader.load({
    url: new URL('./res/blocking-map/big-map.json', import.meta.url),
    blockingOptions: {
      mode: 'physics',
      mass: 0
    },
    terrainOptions: {
      physics: {
        friction: 0.9
      }
    },
    spawn: {x: 0, z: -10}
  });

  ground1 = mapInfo.terrainObjects[0] || null;

  // BRM demo boundary walls are gameplay setup, not part of the editor map.
  raceGame.physicsBodiesGeneratorWall("standard",
    {x: -4.5, y: mapInfo.spawnHeight + 1, z: -10}, {x: 0, y: 0, z: 0},
    ["./res/textures/rust.jpg"],
    'my_set_walls', "5x3", true, [1, 1, 1], 2.05, 1000, "ByZ");

  return mapInfo;
}

export async function loadFlag(raceGame) {

  const W = 8;
  const H = 8;
  const NX = 10;
  const NY = 10;

  raceGame.addProceduralMeshObj({
    position: {x: 0, y: 25, z: -10},
    scale: [1, 1, 1],
    name: 'test',
    resolutionU: NX,
    resolutionV: NY,
    texturesPaths: ['./res/meshes/obj/modelpack19/hand-logo.webp'],
    meshA: MeshMorpher.clothPlane(W, H),
    meshB: MeshMorpher.clothPlane(W, H),
    physics: {
      enabled: true,
      geometry: "Cloth",
      nx: NX,
      ny: NY,
      width: W,
      height: H,
      pinTop: true
    }
  });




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
  // const checker2 = ground1.createCheckerboardTexture(256, 128, [0, 50, 50, 255], [20, 200, 200, 255]);
  // let samplerTest = raceGame.device.createSampler({
  //   magFilter: 'nearest',
  //   minFilter: 'nearest',
  //   addressModeU: 'repeat',
  //   addressModeV: 'repeat',
  // });
  // ground1.changeTexture(checker2, samplerTest);
  // ground1.setUVScale(12, 12);
}