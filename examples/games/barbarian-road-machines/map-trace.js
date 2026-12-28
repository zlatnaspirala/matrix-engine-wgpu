import SceneMapLoader from "../../../src/engine/procedures/scene-map-loader.js";
import {GeometryFactory} from "../../../src/engine/geometry-factory";
import {MeshMorpher} from "../../../src/engine/procedural-mesh";

var ground1;
var BRM_WORLD_CONFIG = {
  GRID_SIZE: 7,
  HALF_GRID: 3,
  CHUNK_CELLS: 24,
  ELEMENT_SIZE: 6,
  CHUNK_WORLD: 24 * 6, // 144m per chunk -> 1008m x 1008m active sliding window
  ROAD_HALF_WIDTH: 11.5,
  SHOULDER_WIDTH: 5.5,
  BASE_ROAD_Y: 6.5,
  DEFAULT_CULL_RAD: 520,
  BIOME_SPAN: 950
};

var BRM_BIOMES = [
  {
    name: "RED CANYON",
    sky: { r: 0.24, g: 0.14, b: 0.12, a: 1 },
    road: [0.22, 0.21, 0.22],
    shoulder: [0.76, 0.49, 0.29],
    low: [0.78, 0.44, 0.24],
    mid: [0.62, 0.27, 0.16],
    high: [0.85, 0.57, 0.36],
    cliff: [0.42, 0.19, 0.13]
  },
  {
    name: "SOLAR DUNES",
    sky: { r: 0.28, g: 0.21, b: 0.12, a: 1 },
    road: [0.20, 0.20, 0.23],
    shoulder: [0.87, 0.72, 0.42],
    low: [0.92, 0.76, 0.42],
    mid: [0.81, 0.60, 0.28],
    high: [0.96, 0.85, 0.58],
    cliff: [0.58, 0.38, 0.20]
  },
  {
    name: "HIGHLAND PASS",
    sky: { r: 0.14, g: 0.22, b: 0.29, a: 1 },
    road: [0.19, 0.20, 0.22],
    shoulder: [0.49, 0.47, 0.37],
    low: [0.26, 0.48, 0.23],
    mid: [0.20, 0.37, 0.19],
    high: [0.54, 0.56, 0.53],
    cliff: [0.35, 0.34, 0.33]
  },
  {
    name: "FROST RIDGE",
    sky: { r: 0.13, g: 0.19, b: 0.28, a: 1 },
    road: [0.23, 0.26, 0.31],
    shoulder: [0.64, 0.71, 0.78],
    low: [0.52, 0.62, 0.72],
    mid: [0.70, 0.79, 0.88],
    high: [0.92, 0.95, 0.99],
    cliff: [0.34, 0.41, 0.50]
  }
];

function _brmSmoothstep(edge0, edge1, x) {
  const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
  return t * t * (3 - 2 * t);
}

function _brmLerp(a, b, t) {
  return a + (b - a) * t;
}

function _brmHash2(x, z) {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function sampleRoadCenterX(wz) {
  // Smooth ease-in near spawn so the start straight is dead-ahead and dramatic
  const leadIn = _brmSmoothstep(20, 140, Math.abs(wz));
  const raw = Math.sin(wz * 0.0044) * 62 + Math.sin(wz * 0.0019 + 0.9) * 38 + Math.cos(wz * 0.00095 - 0.6) * 20 - 20 * Math.cos(-0.6);
  return raw * leadIn;
}

function sampleRoadTangentYawDeg(wz) {
  const eps = 2.0;
  const x0 = sampleRoadCenterX(wz + eps);
  const x1 = sampleRoadCenterX(wz - eps);
  const dx = x1 - x0;
  const dz = -2 * eps;
  // Car local +Z points along yaw; at yaw=180 car faces -Z.
  return Math.atan2(dx, dz) * (180 / Math.PI);
}

function sampleRoadElevation(wz) {
  const leadIn = _brmSmoothstep(10, 120, Math.abs(wz));
  const hills =
    Math.sin(wz * 0.0068) * 5.2 +
    Math.sin(wz * 0.0155 + 0.7) * 2.1 +
    Math.cos(wz * 0.0028) * 3.4 -
    3.4;
  return BRM_WORLD_CONFIG.BASE_ROAD_Y + hills * leadIn;
}

function getBiomeBlend(wz) {
  const dist = Math.max(0, -wz);
  const pos = dist / BRM_WORLD_CONFIG.BIOME_SPAN;
  const idx0 = Math.floor(pos) % BRM_BIOMES.length;
  const idx1 = (idx0 + 1) % BRM_BIOMES.length;
  const frac = pos - Math.floor(pos);
  const blend = _brmSmoothstep(0.68, 1.0, frac);
  return { a: BRM_BIOMES[idx0], b: BRM_BIOMES[idx1], t: blend, index: idx0, name: blend > 0.5 ? BRM_BIOMES[idx1].name : BRM_BIOMES[idx0].name };
}

function sampleWorldHeight(wx, wz) {
  const roadX = sampleRoadCenterX(wz);
  const roadY = sampleRoadElevation(wz);
  const distFromRoad = Math.abs(wx - roadX);

  const hw = BRM_WORLD_CONFIG.ROAD_HALF_WIDTH;
  const sw = BRM_WORLD_CONFIG.SHOULDER_WIDTH;
  const roadBlend = _brmSmoothstep(hw, hw + sw + 22, distFromRoad);

  // Rolling dunes / canyon walls / ridges outside the highway corridor
  const macro =
    Math.sin(wx * 0.012 + wz * 0.009) * 9.5 +
    Math.cos(wx * 0.008 - wz * 0.011) * 8.0 +
    Math.sin((wx * 0.021 - wz * 0.017) + 1.3) * 3.4;
  const ridge = Math.pow(Math.abs(Math.sin(wx * 0.0062 + Math.cos(wz * 0.0052) * 1.4)), 1.6) * 20.0;
  const canyonWall = _brmSmoothstep(hw + 18, hw + 135, distFromRoad) * (10.0 + Math.abs(Math.sin(wz * 0.0085 + wx * 0.004)) * 24.0);
  const rawOffroad = Math.max(2.2, roadY + macro * 0.85 + ridge * 0.55 + canyonWall - 3.5);

  // Subtle camber on roadbed for smooth stable driving
  const camber = (1 - _brmSmoothstep(0, hw, distFromRoad)) * 0.12;
  const h = _brmLerp(roadY + camber, rawOffroad, roadBlend);
  // Always stay safely above the worker's default flat ground box at y = -1
  return Math.max(2.0, h);
}

function sampleWorldNormal(wx, wz) {
  const eps = 2.0;
  const hL = sampleWorldHeight(wx - eps, wz);
  const hR = sampleWorldHeight(wx + eps, wz);
  const hD = sampleWorldHeight(wx, wz - eps);
  const hU = sampleWorldHeight(wx, wz + eps);
  const nx = hL - hR;
  const ny = 2.0 * eps;
  const nz = hD - hU;
  const invLen = 1.0 / (Math.hypot(nx, ny, nz) || 1.0);
  return [nx * invLen, ny * invLen, nz * invLen];
}

function sampleWorldColor(wx, wz, h, ny) {
  const roadX = sampleRoadCenterX(wz);
  const distFromRoad = Math.abs(wx - roadX);
  const hw = BRM_WORLD_CONFIG.ROAD_HALF_WIDTH;
  const sw = BRM_WORLD_CONFIG.SHOULDER_WIDTH;
  const biome = getBiomeBlend(wz);
  const pick = (k) => [
    _brmLerp(biome.a[k][0], biome.b[k][0], biome.t),
    _brmLerp(biome.a[k][1], biome.b[k][1], biome.t),
    _brmLerp(biome.a[k][2], biome.b[k][2], biome.t)
  ];

  // Crisp subtle road surface & centerline glow bands
  if (distFromRoad < hw) {
    const base = pick("road");
    const edgeFactor = _brmSmoothstep(hw - 2.6, hw - 0.6, distFromRoad);
    const centerDash = distFromRoad < 1.9 && (Math.sin(wz * 0.32) > 0.15) ? 1 : 0;
    const grain = (_brmHash2(Math.floor(wx * 0.5), Math.floor(wz * 0.5)) - 0.5) * 0.04;
    let r = base[0] + grain;
    let g = base[1] + grain;
    let b = base[2] + grain;
    if (centerDash) {
      r = _brmLerp(r, 0.96, 0.85);
      g = _brmLerp(g, 0.72, 0.85);
      b = _brmLerp(b, 0.16, 0.85);
    } else if (edgeFactor > 0.25) {
      r = _brmLerp(r, 0.92, edgeFactor * 0.7);
      g = _brmLerp(g, 0.88, edgeFactor * 0.7);
      b = _brmLerp(b, 0.80, edgeFactor * 0.7);
    }
    return [Math.min(1, Math.max(0.05, r)), Math.min(1, Math.max(0.05, g)), Math.min(1, Math.max(0.05, b)), 1];
  }

  // Shoulder gravel transition
  if (distFromRoad < hw + sw) {
    const t = _brmSmoothstep(hw, hw + sw, distFromRoad);
    const sh = pick("shoulder");
    const lo = pick("low");
    return [
      _brmLerp(sh[0], lo[0], t),
      _brmLerp(sh[1], lo[1], t),
      _brmLerp(sh[2], lo[2], t),
      1
    ];
  }

  // Terrain elevation + slope shading
  const lo = pick("low");
  const mid = pick("mid");
  const hi = pick("high");
  const cliff = pick("cliff");
  const elevT = _brmSmoothstep(6, 22, h);
  const peakT = _brmSmoothstep(22, 46, h);
  let r = _brmLerp(lo[0], mid[0], elevT);
  let g = _brmLerp(lo[1], mid[1], elevT);
  let b = _brmLerp(lo[2], mid[2], elevT);
  r = _brmLerp(r, hi[0], peakT);
  g = _brmLerp(g, hi[1], peakT);
  b = _brmLerp(b, hi[2], peakT);

  const slopeT = _brmSmoothstep(0.92, 0.62, ny);
  r = _brmLerp(r, cliff[0], slopeT * 0.85);
  g = _brmLerp(g, cliff[1], slopeT * 0.85);
  b = _brmLerp(b, cliff[2], slopeT * 0.85);

  // Subtle strata banding for huge scale feel
  const strata = Math.sin(h * 0.65 + wx * 0.02) * 0.045;
  return [
    Math.min(1, Math.max(0.04, r + strata)),
    Math.min(1, Math.max(0.04, g + strata)),
    Math.min(1, Math.max(0.04, b + strata)),
    1
  ];
}

function createProceduralTerrainTextureUrl() {
  try {
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext("2d");
    const img = ctx.createImageData(size, size);
    const d = img.data;
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const idx = (y * size + x) * 4;
        const n = _brmHash2(x, y);
        const macro = Math.sin(x * 0.24) * Math.cos(y * 0.24) * 10;
        const v = Math.min(255, Math.max(198, Math.round(230 + (n - 0.5) * 34 + macro)));
        d[idx] = v;
        d[idx + 1] = v;
        d[idx + 2] = Math.min(255, Math.max(195, v - 2));
        d[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return canvas.toDataURL("image/png");
  } catch (err) {
    return null;
  }
}

function buildChunkPayload(cx, cz, reuse) {
  const cells = BRM_WORLD_CONFIG.CHUNK_CELLS;
  const cols = cells + 1;
  const rows = cells + 1;
  const elem = BRM_WORLD_CONFIG.ELEMENT_SIZE;
  const worldSize = BRM_WORLD_CONFIG.CHUNK_WORLD;
  const half = worldSize * 0.5;
  const centerX = cx * worldSize;
  const centerZ = cz * worldSize;
  const vertCount = cols * rows;

  const heightData = reuse?.heightData || new Float32Array(vertCount);
  const vertices = reuse?.vertices || new Float32Array(vertCount * 3);
  const normals = reuse?.normals || new Float32Array(vertCount * 3);
  const vertexColors = reuse?.vertexColors || new Float32Array(vertCount * 4);

  let minHeight = Infinity;
  let maxHeight = -Infinity;

  for (let iz = 0; iz < rows; iz++) {
    const localZ = iz * elem - half;
    const wz = centerZ + localZ;
    for (let ix = 0; ix < cols; ix++) {
      const localX = ix * elem - half;
      const wx = centerX + localX;
      const i = iz * cols + ix;
      const h = sampleWorldHeight(wx, wz);
      heightData[i] = h;
      if (h < minHeight) minHeight = h;
      if (h > maxHeight) maxHeight = h;

      const v3 = i * 3;
      vertices[v3] = localX;
      vertices[v3 + 1] = h;
      vertices[v3 + 2] = localZ;

      const n = sampleWorldNormal(wx, wz);
      normals[v3] = n[0];
      normals[v3 + 1] = n[1];
      normals[v3 + 2] = n[2];

      const c = sampleWorldColor(wx, wz, h, n[1]);
      const v4 = i * 4;
      vertexColors[v4] = c[0];
      vertexColors[v4 + 1] = c[1];
      vertexColors[v4 + 2] = c[2];
      vertexColors[v4 + 3] = c[3];
    }
  }

  const midY = (minHeight + maxHeight) * 0.5;
  const halfY = (maxHeight - minHeight) * 0.5;
  const boundingRadius = Math.hypot(half, halfY, half) + 4;

  return {
    cx,
    cz,
    centerX,
    centerZ,
    centerY: 0,
    columns: cols,
    rows,
    elementSize: elem,
    heightData,
    vertices,
    normals,
    vertexColors,
    minHeight,
    maxHeight,
    cullCenterOffsetY: midY,
    boundingRadius
  };
}

class EndlessTerrainWorld {
  constructor(engine, meshes) {
    this.engine = engine;
    this.meshes = meshes;
    this.slots = [];
    this.activeKeys = new Set();
    this.recycleQueue = [];
    this.centerCX = 0;
    this.centerCZ = 0;
    this.streamedCount = 0;
    this.visibleChunks = 0;
    this.culledChunks = 0;
    this.lastStatsTime = 0;
    this.textureUrl = createProceduralTerrainTextureUrl();
    this.props = {
      checkpoints: [],
      beacons: [],
      ramps: [],
      boostPads: []
    };
    this.nextCheckpointIndex = 1;
  }

  async init(spawnX, spawnZ) {
    const half = BRM_WORLD_CONFIG.HALF_GRID;
    const worldSize = BRM_WORLD_CONFIG.CHUNK_WORLD;
    this.centerCX = Math.round(spawnX / worldSize);
    this.centerCZ = Math.round(spawnZ / worldSize);

    const initPromises = [];
    for (let dz = -half; dz <= half; dz++) {
      for (let dx = -half; dx <= half; dx++) {
        const cx = this.centerCX + dx;
        const cz = this.centerCZ + dz;
        const slotIndex = this.slots.length;
        const payload = buildChunkPayload(cx, cz);
        const key = `${cx},${cz}`;
        this.activeKeys.add(key);

        const chunkMesh = this.engine.addProceduralMeshObj({
          name: `endless-chunk-${slotIndex}`,
          material: { type: "standard", share: true },
          position: { x: payload.centerX, y: 0, z: payload.centerZ },
          rotation: { x: 0, y: 0, z: 0 },
          scale: [1, 1, 1],
          texturesPaths: this.textureUrl ? [this.textureUrl] : [],
          vertexColorsEnabled: true,
          vertexColors: payload.vertexColors,
          geometryA: {
            type: "heightfield",
            size: worldSize,
            segments: BRM_WORLD_CONFIG.CHUNK_CELLS,
            options: {
              heightData: payload.heightData,
              columns: payload.columns,
              rows: payload.rows,
              elementSize: payload.elementSize
            }
          },
          primitive: {
            topology: "triangle-list",
            cullMode: "none",
            frontFace: "ccw"
          },
          physics: { enabled: false }
        });
        chunkMesh._isStaticTerrainChunk = true;
        chunkMesh._cullCenterOffsetY = payload.cullCenterOffsetY;
        chunkMesh.boundingSphere = { center: [0, payload.cullCenterOffsetY, 0], radius: payload.boundingRadius };

        const slot = {
          index: slotIndex,
          cx,
          cz,
          key,
          mesh: chunkMesh,
          bodyIdx: -1,
          busy: false,
          cullCenterX: payload.centerX,
          cullCenterY: payload.cullCenterOffsetY,
          cullCenterZ: payload.centerZ,
          cullRadius: payload.boundingRadius,
          buffers: {
            heightData: payload.heightData,
            vertices: payload.vertices,
            normals: payload.normals,
            vertexColors: payload.vertexColors
          }
        };
        this.slots.push(slot);

        const p = this.engine.matrixPhysics.addHeightfield({
          heightData: payload.heightData,
          columns: payload.columns,
          rows: payload.rows,
          elementSize: payload.elementSize,
          position: { x: payload.centerX, y: 0, z: payload.centerZ },
          minHeight: payload.minHeight,
          maxHeight: payload.maxHeight,
          friction: 1.05,
          name: `endless-hf-${slotIndex}`
        }).then((idx) => {
          slot.bodyIdx = idx;
        });
        initPromises.push(p);
      }
    }

    await Promise.all(initPromises);
    ground1 = this.slots[Math.floor(this.slots.length / 2)]?.mesh || null;
    await this._createRoadProps();
    this.updateProps(spawnZ);
    return {
      spawnHeight: sampleWorldHeight(spawnX, spawnZ),
      terrainCount: this.slots.length,
      blockCount: 0,
      terrainObjects: this.slots.map((s) => s.mesh),
      blockObjects: [],
      objects: this.slots.map((s) => s.mesh),
      world: this
    };
  }

  async _createRoadProps() {
    const meshes = this.meshes;
    const phys = this.engine.matrixPhysics;
    const makeBox = (name, scale, tex) => this.engine.addMeshObj({
      name,
      material: { type: "standard", share: true },
      position: { x: 0, y: -500, z: 0 },
      scale,
      texturesPaths: [tex],
      mesh: meshes.cube,
      physics: { enabled: false }
    });

    // Varied real textures for checkpoint pillars & crossbars
    const pillarTexVariants = [
      "./res/textures/dark-rock.webp",
      "./res/textures/metal/metal1.webp",
      "./res/textures/metal/metal2.webp",
      "./res/textures/rust.jpg",
      "./res/textures/tex01.webp",
      "./res/textures/tex02.webp"
    ];
    const barTexVariants = [
      "./res/textures/red1.webp",
      "./res/textures/wal1.webp",
      "./res/textures/cube-g1.webp"
    ];
    const rampTexVariants = [
      "./res/textures/metal/metal2.webp",
      "./res/textures/cube-g1.webp",
      "./res/textures/tex01.webp"
    ];

    const physPromises = [];

    // 6 recycled checkpoint arches — EVERY pillar has a real solid static Ammo Cube collider!
    for (let i = 0; i < 6; i++) {
      const pTex = pillarTexVariants[i % pillarTexVariants.length];
      const bTex = barTexVariants[i % barTexVariants.length];
      const leftPillar = makeBox(`cp-left-${i}`, [1.2, 8.5, 1.2], pTex);
      const rightPillar = makeBox(`cp-right-${i}`, [1.2, 8.5, 1.2], pTex);
      const topBar = makeBox(`cp-bar-${i}`, [13.2, 1.1, 1.1], bTex);
      const orbL = this.engine.addMeshObj({
        name: `cp-orb-l-${i}`,
        material: { type: "standard", share: true },
        position: { x: 0, y: -500, z: 0 },
        scale: [1.5, 1.5, 1.5],
        texturesPaths: ["./res/textures/gold-2.webp"],
        mesh: meshes.ball,
        physics: { enabled: false }
      });
      const orbR = this.engine.addMeshObj({
        name: `cp-orb-r-${i}`,
        material: { type: "standard", share: true },
        position: { x: 0, y: -500, z: 0 },
        scale: [1.5, 1.5, 1.5],
        texturesPaths: ["./res/textures/gold-2.webp"],
        mesh: meshes.ball,
        physics: { enabled: false }
      });
      const arch = {
        id: i + 1,
        wz: 0,
        passed: false,
        leftPillar,
        rightPillar,
        topBar,
        orbL,
        orbR,
        leftBodyIdx: -1,
        rightBodyIdx: -1
      };
      this.props.checkpoints.push(arch);

      physPromises.push(
        phys.addStaticBody({
          geometry: "Cube",
          scale: [1.25, 8.5, 1.25],
          position: { x: 0, y: -500, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          friction: 0.72,
          restitution: 0.14,
          name: `cp-left-phys-${i}`
        }).then((idx) => { arch.leftBodyIdx = idx; })
      );
      physPromises.push(
        phys.addStaticBody({
          geometry: "Cube",
          scale: [1.25, 8.5, 1.25],
          position: { x: 0, y: -500, z: 0 },
          rotation: { x: 0, y: 0, z: 0 },
          friction: 0.72,
          restitution: 0.14,
          name: `cp-right-phys-${i}`
        }).then((idx) => { arch.rightBodyIdx = idx; })
      );
    }

    // 18 pairs of roadside marker beacons with contrasting metal/red variants
    for (let i = 0; i < 18; i++) {
      const tex = i % 2 === 0 ? "./res/textures/white-metal2.webp" : "./res/textures/red1.webp";
      this.props.beacons.push({
        idx: i,
        left: makeBox(`beacon-l-${i}`, [0.45, 2.6, 0.45], tex),
        right: makeBox(`beacon-r-${i}`, [0.45, 2.6, 0.45], tex)
      });
    }

    // 4 nitro boost pads along the highway
    for (let i = 0; i < 4; i++) {
      const pad = makeBox(`boost-pad-${i}`, [4.6, 0.18, 8.5], "./res/textures/matrix.png");
      this.props.boostPads.push({
        idx: i,
        wz: 0,
        wx: 0,
        wy: 0,
        cooldown: 0,
        mesh: pad
      });
    }

    // 5 solid ConvexHull jump ramps alternating jumper2.obj (smooth highway) and jumper1.obj (steep kicker)
    const rampConfigs = [
      { mesh: meshes.ramp1, scale: [1.4, 1.15, 1.4], label: "highway" },
      { mesh: meshes.ramp2 || meshes.ramp1, scale: meshes.ramp2 ? [4.8, 1.35, 5.8] : [1.4, 1.15, 1.4], label: "kicker" }
    ];
    for (let i = 0; i < 5; i++) {
      const cfg = rampConfigs[i % rampConfigs.length];
      const rTex = rampTexVariants[i % rampTexVariants.length];
      const ramp = this.engine.addMeshObj({
        name: `endless-ramp-${i}`,
        material: { type: "standard", share: true },
        position: { x: 0, y: -500, z: 0 },
        scale: cfg.scale,
        texturesPaths: [rTex],
        mesh: cfg.mesh,
        physics: { enabled: false }
      });
      const rampEntry = {
        idx: i,
        wz: 0,
        wx: 0,
        wy: 0,
        cooldown: 0,
        mesh: ramp,
        bodyIdx: -1
      };
      this.props.ramps.push(rampEntry);

      const verts = cfg.mesh?.vertices;
      if (verts && verts.length >= 12) {
        physPromises.push(
          phys.addStaticBody({
            geometry: "ConvexHull",
            vertices: Array.from(verts),
            scale: cfg.scale,
            position: { x: 0, y: -500, z: 0 },
            rotation: { x: 0, y: 0, z: 0 },
            friction: 0.92,
            restitution: 0.04,
            name: `endless-ramp-phys-${cfg.label}-${i}`
          }).then((idx) => { rampEntry.bodyIdx = idx; })
        );
      }
    }

    await Promise.all(physPromises);
  }

  _placeArch(arch, cpIndex) {
    const wz = -140 - (cpIndex - 1) * 180;
    const wx = sampleRoadCenterX(wz);
    const wy = sampleWorldHeight(wx, wz);
    const yawDeg = sampleRoadTangentYawDeg(wz) - 180;
    const yawRad = yawDeg * (Math.PI / 180);
    const cosY = Math.cos(yawRad);
    const sinY = Math.sin(yawRad);
    const halfSpan = BRM_WORLD_CONFIG.ROAD_HALF_WIDTH + 1.0;

    arch.id = cpIndex;
    arch.wz = wz;
    arch.passed = false;

    const lx = wx - halfSpan * cosY;
    const lz = wz + halfSpan * sinY;
    const rx = wx + halfSpan * cosY;
    const rz = wz - halfSpan * sinY;

    arch.leftPillar.position.setPosition(lx, wy + 7.5, lz);
    arch.leftPillar.rotation.y = yawDeg;
    arch.rightPillar.position.setPosition(rx, wy + 7.5, rz);
    arch.rightPillar.rotation.y = yawDeg;
    arch.topBar.position.setPosition(wx, wy + 15.6, wz);
    arch.topBar.rotation.y = yawDeg;
    arch.orbL.position.setPosition(lx, wy + 16.5, lz);
    arch.orbR.position.setPosition(rx, wy + 16.5, rz);

    // Move real solid Ammo pillar colliders right along with the visual arch
    if (arch.leftBodyIdx >= 0) {
      this.engine.matrixPhysics.setStaticTransform(arch.leftBodyIdx, lx, wy + 7.5, lz, yawDeg);
    }
    if (arch.rightBodyIdx >= 0) {
      this.engine.matrixPhysics.setStaticTransform(arch.rightBodyIdx, rx, wy + 7.5, rz, yawDeg);
    }
  }

  updateProps(carZ) {
    // Checkpoints every 180m ahead of player
    const baseCp = Math.max(1, Math.floor(Math.max(0, -carZ - 60) / 180) + 1);
    for (let i = 0; i < this.props.checkpoints.length; i++) {
      const arch = this.props.checkpoints[i];
      const targetCp = baseCp + i;
      if (arch.id !== targetCp || arch.wz === 0) {
        this._placeArch(arch, targetCp);
      }
    }

    // Roadside guide beacons every 36m ahead of player
    const baseBeacon = Math.floor((carZ + 72) / 36);
    const edgeOffset = BRM_WORLD_CONFIG.ROAD_HALF_WIDTH + 1.4;
    for (let i = 0; i < this.props.beacons.length; i++) {
      const b = this.props.beacons[i];
      const wz = (baseBeacon - i) * 36;
      const wx = sampleRoadCenterX(wz);
      const yawRad = (sampleRoadTangentYawDeg(wz) - 180) * (Math.PI / 180);
      const cosY = Math.cos(yawRad);
      const sinY = Math.sin(yawRad);
      const lx = wx - edgeOffset * cosY;
      const lz = wz + edgeOffset * sinY;
      const rx = wx + edgeOffset * cosY;
      const rz = wz - edgeOffset * sinY;
      b.left.position.setPosition(lx, sampleWorldHeight(lx, lz) + 2.2, lz);
      b.right.position.setPosition(rx, sampleWorldHeight(rx, rz) + 2.2, rz);
    }

    // Boost pads every 210m
    const basePad = Math.max(0, Math.floor(Math.max(0, -carZ - 40) / 210));
    for (let i = 0; i < this.props.boostPads.length; i++) {
      const pad = this.props.boostPads[i];
      const slotId = basePad + i;
      const wz = -105 - slotId * 210;
      if (Math.abs(pad.wz - wz) > 1) {
        const laneShift = ((slotId % 3) - 1) * 4.5;
        const wx = sampleRoadCenterX(wz) + laneShift;
        const wy = sampleWorldHeight(wx, wz);
        pad.wz = wz;
        pad.wx = wx;
        pad.wy = wy;
        pad.cooldown = 0;
        pad.mesh.position.setPosition(wx, wy + 0.16, wz);
        pad.mesh.rotation.y = sampleRoadTangentYawDeg(wz) - 180;
      }
      if (pad.cooldown > 0) pad.cooldown -= 1;
    }

    // Physical ConvexHull jump ramps every 240m
    const baseRamp = Math.max(0, Math.floor(Math.max(0, -carZ - 50) / 240));
    for (let i = 0; i < this.props.ramps.length; i++) {
      const r = this.props.ramps[i];
      const slotId = baseRamp + i;
      const wz = -160 - slotId * 240;
      if (Math.abs(r.wz - wz) > 1) {
        const laneShift = ((slotId % 2) === 0 ? -3.0 : 3.0);
        const wx = sampleRoadCenterX(wz) + laneShift;
        const wy = sampleWorldHeight(wx, wz);
        const yawDeg = sampleRoadTangentYawDeg(wz) - 180;
        r.wz = wz;
        r.wx = wx;
        r.wy = wy;
        r.cooldown = 0;
        r.mesh.position.setPosition(wx, wy - 0.1, wz);
        r.mesh.rotation.y = yawDeg;
        if (r.bodyIdx >= 0) {
          this.engine.matrixPhysics.setStaticTransform(r.bodyIdx, wx, wy - 0.1, wz, yawDeg);
        }
      }
      if (r.cooldown > 0) r.cooldown -= 1;
    }
  }

  streamAround(carX, carZ) {
    const worldSize = BRM_WORLD_CONFIG.CHUNK_WORLD;
    const half = BRM_WORLD_CONFIG.HALF_GRID;
    const newCX = Math.round(carX / worldSize);
    const newCZ = Math.round(carZ / worldSize);

    if (newCX !== this.centerCX || newCZ !== this.centerCZ) {
      this.centerCX = newCX;
      this.centerCZ = newCZ;

      // Determine which grid coordinates are desired
      const desiredKeys = new Set();
      const missingCoords = [];
      for (let dz = -half; dz <= half; dz++) {
        for (let dx = -half; dx <= half; dx++) {
          const cx = newCX + dx;
          const cz = newCZ + dz;
          const key = `${cx},${cz}`;
          desiredKeys.add(key);
          if (!this.activeKeys.has(key)) {
            missingCoords.push({
              cx,
              cz,
              key,
              distSq: (cx * worldSize - carX) ** 2 + (cz * worldSize - carZ) ** 2
            });
          }
        }
      }

      missingCoords.sort((a, b) => a.distSq - b.distSq);

      // Find recyclable slots outside the desired window
      const freeSlots = [];
      for (const slot of this.slots) {
        if (!desiredKeys.has(slot.key) && !slot.busy) {
          freeSlots.push(slot);
        }
      }

      // Queue pair assignments (closest missing coords first)
      const pendingTargets = new Set(this.recycleQueue.map((j) => j.targetKey));
      for (const target of missingCoords) {
        if (pendingTargets.has(target.key)) continue;
        const slot = freeSlots.pop();
        if (!slot) break;
        this.recycleQueue.push({
          slot,
          targetCX: target.cx,
          targetCZ: target.cz,
          targetKey: target.key
        });
        pendingTargets.add(target.key);
      }
    }

    // Recycle up to 2 chunks per frame for buttery-smooth frame times
    let processed = 0;
    while (processed < 2 && this.recycleQueue.length > 0) {
      const job = this.recycleQueue.shift();
      const { slot, targetCX, targetCZ, targetKey } = job;
      if (slot.busy || slot.bodyIdx < 0) continue;
      if (this.activeKeys.has(targetKey)) continue;

      slot.busy = true;
      const oldKey = slot.key;
      this.activeKeys.delete(oldKey);
      this.activeKeys.add(targetKey);
      slot.cx = targetCX;
      slot.cz = targetCZ;
      slot.key = targetKey;

      const payload = buildChunkPayload(targetCX, targetCZ, slot.buffers);
      slot.cullCenterX = payload.centerX;
      slot.cullCenterY = payload.cullCenterOffsetY;
      slot.cullCenterZ = payload.centerZ;
      slot.cullRadius = payload.boundingRadius;

      // Update WebGPU buffers in-place (zero allocation, zero indirect slot leak)
      slot.mesh.updateTerrainChunkBuffers(payload);

      // Update Ammo heightfield in-place (zero WASM leak, preserves all body indices)
      this.engine.matrixPhysics.replaceHeightfield(slot.bodyIdx, {
        heightData: payload.heightData,
        columns: payload.columns,
        rows: payload.rows,
        elementSize: payload.elementSize,
        position: { x: payload.centerX, y: 0, z: payload.centerZ },
        minHeight: payload.minHeight,
        maxHeight: payload.maxHeight,
        friction: 1.05,
        name: `endless-hf-${slot.index}`
      }).finally(() => {
        slot.busy = false;
      });

      this.streamedCount++;
      processed++;
    }
  }

  updateCullingStats(camera, maxDistance) {
    const now = performance.now();
    if (now - this.lastStatsTime < 120) return;
    this.lastStatsTime = now;
    if (!camera || !camera.view || !camera.projectionMatrix) return;

    const vm = camera.view;
    const pm = camera.projectionMatrix;
    const cp = camera.position;
    let visible = 0;

    for (let i = 0; i < this.slots.length; i++) {
      const s = this.slots[i];
      const dx = s.cullCenterX - cp[0];
      const dy = s.cullCenterY - cp[1];
      const dz = s.cullCenterZ - cp[2];
      const dist = Math.hypot(dx, dy, dz);
      if (dist - s.cullRadius >= maxDistance) continue;

      const vx = vm[0] * s.cullCenterX + vm[4] * s.cullCenterY + vm[8] * s.cullCenterZ + vm[12];
      const vy = vm[1] * s.cullCenterX + vm[5] * s.cullCenterY + vm[9] * s.cullCenterZ + vm[13];
      const vz = vm[2] * s.cullCenterX + vm[6] * s.cullCenterY + vm[10] * s.cullCenterZ + vm[14];

      const cx = pm[0] * vx + pm[4] * vy + pm[8] * vz + pm[12];
      const cy = pm[1] * vx + pm[5] * vy + pm[9] * vz + pm[13];
      const cz = pm[2] * vx + pm[6] * vy + pm[10] * vz + pm[14];
      const cw = pm[3] * vx + pm[7] * vy + pm[11] * vz + pm[15];

      if (cw <= s.cullRadius) {
        visible++;
        continue;
      }
      const invW = 1 / Math.max(cw, 1e-4);
      const nx = cx * invW;
      const ny = cy * invW;
      const nz = cz * invW;
      const mx = s.cullRadius * Math.abs(pm[0]) * invW;
      const my = s.cullRadius * Math.abs(pm[5]) * invW;
      const mz = s.cullRadius * invW;
      if (nx >= -1 - mx && nx <= 1 + mx && ny >= -1 - my && ny <= 1 + my && nz >= -mz && nz <= 1 + mz) {
        visible++;
      }
    }

    this.visibleChunks = visible;
    this.culledChunks = this.slots.length - visible;
  }
}

async function loadMapTrace(raceGame, meshes) {
  const spawnX = sampleRoadCenterX(-10);
  const spawnZ = -10;
  const world = new EndlessTerrainWorld(raceGame, meshes);
  const mapInfo = await world.init(spawnX, spawnZ);

  // Classic BRM breakable crate wall off the start shoulder
  try {
    raceGame.physicsBodiesGeneratorWall(
      "standard",
      { x: spawnX - 9.0, y: mapInfo.spawnHeight + 1.2, z: -26 },
      { x: 0, y: 0, z: 0 },
      ["./res/textures/rust.jpg"],
      "my_set_walls",
      "4x2",
      true,
      [1, 1, 1],
      2.05,
      650,
      "ByZ"
    );
  } catch (err) {
    console.warn("Optional starter wall skipped:", err);
  }

  return mapInfo;
}


export {ground1, loadMapTrace};
export {BRM_WORLD_CONFIG, _brmLerp, getBiomeBlend, sampleRoadCenterX, sampleRoadTangentYawDeg, sampleWorldHeight};
