
import BlockLoader from "../../../src/engine/block-loader";
import {GeometryFactory} from "../../../src/engine/geometry-factory";
import {MeshMorpher} from "../../../src/engine/procedural-mesh";

export let ground1;


export async function loadMapTrace(raceGame, meshes) {
  // Load both editor exports through this single map-loading entry point.
  // BlockLoader owns cube parsing; the terrain section below owns heightfields.
  const blockLoader = new BlockLoader(raceGame, meshes.cube);
  const blockMapUrl = new URL('./res/blocking-map/test-export.json', import.meta.url);
  const blockMapResponse = await fetch(blockMapUrl);
  if(!blockMapResponse.ok) {
    throw new Error(`Unable to load BRM block map: ${blockMapResponse.status}`);
  }
  const blockMapData = await blockMapResponse.json();
  const blockMapResult = blockLoader.load(blockMapData, {mode: 'physics', mass: 0});
  await Promise.all(blockMapResult.objects.map(object => object.ready));

  // The Beast Block exports height samples in row-major order (z * cols + x).
  // Keep the exact same Float32Array for render geometry and native physics.
  const terrainUrl = new URL('./res/blocking-map/terrain.json', import.meta.url);
  const terrainResponse = await fetch(terrainUrl);
  if(!terrainResponse.ok) {
    throw new Error(`Unable to load BRM terrain.json: ${terrainResponse.status}`);
  }
  const terrainExport = await terrainResponse.json();
  if(!Array.isArray(terrainExport.terrains) || terrainExport.terrains.length === 0) {
    throw new Error('BRM terrain.json contains no exported terrains');
  }

  const terrains = terrainExport.terrains;
  let spawnHeight = 0;
  const spawnX = 0, spawnZ = -10;

  for(let i = 0; i < terrains.length; i++) {
    const terrain = terrains[i];
    const columns = Number(terrain.cols ?? terrain.segmentsX + 1);
    const rows = Number(terrain.rows ?? terrain.segmentsZ + 1);
    const elementSizeX = Number(terrain.cellSizeX);
    const elementSizeZ = Number(terrain.cellSizeZ);
    if(!Number.isInteger(columns) || !Number.isInteger(rows) ||
      columns < 2 || rows < 2 || !Array.isArray(terrain.heights) ||
      terrain.heights.length !== columns * rows) {
      throw new Error(`Invalid exported heightfield grid: ${terrain.name || terrain.id || i}`);
    }
    if(!Number.isFinite(elementSizeX) || elementSizeX <= 0 ||
      !Number.isFinite(elementSizeZ) || elementSizeZ <= 0 ||
      Math.abs(elementSizeX - elementSizeZ) > 0.0001) {
      throw new Error('BRM heightfields currently require matching positive X/Z cell sizes');
    }

    const heightScale = Number.isFinite(Number(terrain.heightScale)) ? Number(terrain.heightScale) : 1;
    const heightData = Float32Array.from(terrain.heights, value => Number(value) * heightScale);

    // Consume the editor's real exported linear-sRGB vertex colors.
    let vertexColors = null;
    const exportedVertexColors = terrain.material?.vertexColors;
    if(terrain.material?.colorMode === 'height-gradient-vertex-colors') {
      const expectedCount = columns * rows;
      if(!exportedVertexColors || exportedVertexColors.count !== expectedCount ||
        !Array.isArray(exportedVertexColors.data) || exportedVertexColors.data.length !== expectedCount * 4) {
        throw new Error(`Invalid terrain vertex colors for ${terrain.name || terrain.id || i}: expected ${expectedCount} RGBA colors`);
      }
      vertexColors = Float32Array.from(exportedVertexColors.data);
    }

    const positionArray = terrain.position || [0, 0, 0];
    const rotationArray = terrain.rotationDeg || [0, 0, 0];
    const position = {x: Number(positionArray[0]) || 0, y: Number(positionArray[1]) || 0, z: Number(positionArray[2]) || 0};
    const rotation = {x: Number(rotationArray[0]) || 0, y: Number(rotationArray[1]) || 0, z: Number(rotationArray[2]) || 0};
    const elementSize = elementSizeX;
    const exportedMaterial = terrain.material?.materialParameters || {};
    const exportedAmbient = exportedMaterial.ambientColor || {r: 0.5, g: 0.5, b: 0.5};

    const terrainMesh = raceGame.addProceduralMeshObj({
      name: `brm-exported-heightfield-${terrain.id || i}`,
      position,
      rotation,
      scale: [1, 1, 1],
      geometryA: {
        type: 'heightfield',
        size: 1,
        segments: columns - 1,
        options: {heightData, columns, rows, elementSize}
      },
      // No albedo texture: the exported vertex colors are the terrain's base color.
      vertexColors,
      material: {
        type: 'standard',
        metalness: Number(exportedMaterial.metalness ?? 0.5),
        roughness: Number(exportedMaterial.roughness ?? 0.5),
        ambientColor: [
          Number(exportedAmbient.r ?? 0.5),
          Number(exportedAmbient.g ?? 0.5),
          Number(exportedAmbient.b ?? 0.5)
        ]
      },
      physics: {
        enabled: terrain.physics?.enabled !== false,
        geometry: 'Heightfield',
        heightData,
        columns,
        rows,
        elementSize,
        mass: Number(terrain.physics?.mass ?? 0),
        friction: 0.9
      },
      raycast: {enabled: true, radius: 1}
    });

    if(i === 0) {
      ground1 = terrainMesh;
      // Bilinear sample the exported surface at the car's initial X/Z.
      const sampleX = Math.max(0, Math.min(columns - 1,
        (spawnX - position.x) / elementSize + (columns - 1) * 0.5));
      const sampleZ = Math.max(0, Math.min(rows - 1,
        (spawnZ - position.z) / elementSize + (rows - 1) * 0.5));
      const x0 = Math.floor(sampleX), z0 = Math.floor(sampleZ);
      const x1 = Math.min(columns - 1, x0 + 1), z1 = Math.min(rows - 1, z0 + 1);
      const tx = sampleX - x0, tz = sampleZ - z0;
      const h00 = heightData[z0 * columns + x0], h10 = heightData[z0 * columns + x1];
      const h01 = heightData[z1 * columns + x0], h11 = heightData[z1 * columns + x1];
      const h0 = h00 + (h10 - h00) * tx;
      const h1 = h01 + (h11 - h01) * tx;
      spawnHeight = position.y + h0 + (h1 - h0) * tz;
    }

    await terrainMesh.ready;
  }


  raceGame.physicsBodiesGeneratorWall("standard",
    {x: -4.5, y: spawnHeight + 1, z: -10}, {x: 0, y: 0, z: 0},
    ["./res/textures/rust.jpg"],
    'my_set_walls', "5x3", true, [1, 1, 1], 2.05, 1000, "ByZ");

  return {spawnHeight, terrainCount: terrains.length, blockCount: blockMapResult.count};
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