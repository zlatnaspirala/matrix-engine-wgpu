
import BlockLoader from "../../../src/engine/block-loader";
import {GeometryFactory} from "../../../src/engine/geometry-factory";
import {MeshMorpher} from "../../../src/engine/procedural-mesh";
import {sleep} from "../../../src/engine/utils";

export let ground1;


export async function loadMapTrace(raceGame, meshes) {


  const loader = new BlockLoader(
    raceGame,
    meshes.cube
  );

  const response = await fetch('./res/blocking-map/test-export.json');
  const mapData = await response.json();

  loader.load(mapData, {
    mode: 'physics',
    mass: 0
  });

  // loadFlag(raceGame)
  const columns = 45, rows = 45, elementSize = 21;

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


  raceGame.physicsBodiesGeneratorWall("standard",
    {x: -4.5, y: 1, z: -10}, {x: 0, y: 0, z: 0},
    ["./res/textures/rust.jpg",],
    'my_set_walls', "5x3", true, [1, 1, 1], 2.05, 1000, "ByZ");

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