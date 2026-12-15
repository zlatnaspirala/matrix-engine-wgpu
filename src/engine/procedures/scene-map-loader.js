import BlockLoader from "./block-loader.js";

/**
 * SceneMapLoader
 *
 * One scene-map parser for The Beast editor exports:
 *   - blocking cubes: { volumes: [...] }
 *   - heightfield terrain: { terrains: [...] }
 *
 * A combined scene JSON can contain both arrays:
 *   { format: "beast-scene-map-v1", volumes: [...], terrains: [...] }
 *
 * For compatibility, blockingMap and terrain may also point to the two
 * existing separate JSON exports. Both paths are normalized into the same
 * scene object and pass through the same load() implementation.
 */
export class SceneMapLoader {
  constructor(engine, meshes = {}, options = {}) {
    if(!engine || typeof engine.addMeshObj !== "function" ||
      typeof engine.addProceduralMeshObj !== "function") {
      throw new TypeError("SceneMapLoader requires a MatrixEngineWGPU instance");
    }

    this.engine = engine;
    this.meshes = meshes;
    this.options = options;
    this.blockLoader = null;
    this.terrainObjects = [];
    this.blockObjects = [];
    this.map = null;
  }

  async _readSource(source, label) {
    if(source == null) return null;
    if(typeof source === "object" && !(source instanceof URL)) return source;

    const response = await fetch(source);
    if(!response.ok) {
      throw new Error(`Unable to load ${label}: ${response.status}`);
    }
    return response.json();
  }

  _normalizeScene(blockingData, terrainData) {
    const volumes = Array.isArray(blockingData)
      ? blockingData
      : (blockingData?.volumes ?? blockingData?.blocking?.volumes ?? blockingData?.blocks ?? []);
    let terrains = [];
    if(Array.isArray(terrainData)) {
      terrains = terrainData;
    } else if(Array.isArray(terrainData?.terrains)) {
      terrains = terrainData.terrains;
    } else if(Array.isArray(terrainData?.terrain)) {
      terrains = terrainData.terrain;
    } else if(Array.isArray(terrainData?.heights)) {
      terrains = [terrainData];
    }

    return {
      ...(blockingData && !Array.isArray(blockingData) ? blockingData : {}),
      ...(terrainData && !Array.isArray(terrainData) ? terrainData : {}),
      volumes,
      terrains
    };
  }

  /**
   * Load a combined scene JSON or the two legacy JSON exports.
   *
   * @param {object} sources
   * @param {string|URL|object} [sources.url] Combined scene JSON URL or data
   * @param {string|URL|object} [sources.data] Already parsed combined scene
   * @param {string|URL|object} [sources.blockingMap] Legacy blocking export
   * @param {string|URL|object} [sources.terrain] Legacy terrain export
   * @param {object} [sources.blockingOptions] BlockLoader options
   * @param {object} [sources.terrainOptions] Terrain material/physics options
   * @param {object} [sources.spawn] X/Z position used to sample initial terrain height
   */
  async load(sources = {}) {
    const settings = {...this.options, ...sources};
    let sceneData;

    if(settings.data) {
      sceneData = settings.data;
    } else if(settings.url) {
      sceneData = await this._readSource(settings.url, "scene map JSON");
    } else if(settings.blockingMap || settings.terrain) {
      const [blockingData, terrainData] = await Promise.all([
        this._readSource(settings.blockingMap, "blocking map JSON"),
        this._readSource(settings.terrain, "terrain JSON")
      ]);
      sceneData = this._normalizeScene(blockingData, terrainData);
    } else {
      throw new TypeError("SceneMapLoader.load requires url, data, blockingMap, or terrain");
    }

    // A single combined scene object is the canonical format. Separate legacy
    // exports are normalized above, so both formats use this same parser.
    const scene = this._normalizeScene(sceneData, sceneData);
    if(scene.volumes.length === 0 && scene.terrains.length === 0) {
      throw new Error("Scene map contains neither blocking volumes nor terrains");
    }

    const blockingOptions = {
      mode: "physics",
      mass: 0,
      ...(settings.blockingOptions || {})
    };
    const terrainOptions = settings.terrainOptions || {};
    const spawn = settings.spawn || {x: 0, z: -10};
    let spawnHeight = 0;

    this.blockObjects = [];
    this.terrainObjects = [];
    this.map = scene;

    if(scene.volumes.length > 0) {
      if(!this.meshes.cube) {
        throw new Error("SceneMapLoader needs meshes.cube when the scene contains blocking volumes");
      }
      this.blockLoader = new BlockLoader(
        this.engine,
        this.meshes.cube,
        settings.collisionSystem || null
      );
      const blockResult = this.blockLoader.load(
        {volumes: scene.volumes},
        blockingOptions
      );
      this.blockObjects = blockResult.objects;
    }

    for(let i = 0; i < scene.terrains.length; i++) {
      const terrain = scene.terrains[i];
      const columns = Number(terrain.cols ?? (Number(terrain.segmentsX) + 1));
      const rows = Number(terrain.rows ?? (Number(terrain.segmentsZ) + 1));
      const elementSizeX = Number(terrain.cellSizeX);
      const elementSizeZ = Number(terrain.cellSizeZ);
      const terrainName = terrain.name || terrain.id || i;

      if(!Number.isInteger(columns) || !Number.isInteger(rows) ||
        columns < 2 || rows < 2 || !Array.isArray(terrain.heights) ||
        terrain.heights.length !== columns * rows) {
        throw new Error(`Invalid exported heightfield grid: ${terrainName}`);
      }
      if(!Number.isFinite(elementSizeX) || elementSizeX <= 0 ||
        !Number.isFinite(elementSizeZ) || elementSizeZ <= 0 ||
        Math.abs(elementSizeX - elementSizeZ) > 0.0001) {
        throw new Error("Heightfields currently require matching positive X/Z cell sizes");
      }

      const rawHeightScale = Number(terrain.heightScale);
      const heightScale = Number.isFinite(rawHeightScale) ? rawHeightScale : 1;
      const heightData = Float32Array.from(terrain.heights, value => Number(value) * heightScale);

      // Only pass exported vertex colors when the terrain explicitly enables them.
      // Without color data, ProceduralMeshObj selects its regular fragment shader.
      const vertexColorsEnabled = terrain.material?.vertexColorsEnabled !== false;
      let vertexColors = null;
      const exportedVertexColors = terrain.material?.vertexColors;
      if(vertexColorsEnabled && terrain.material?.colorMode === "height-gradient-vertex-colors") {
        const expectedCount = columns * rows;
        if(!exportedVertexColors || exportedVertexColors.count !== expectedCount ||
          !Array.isArray(exportedVertexColors.data) ||
          exportedVertexColors.data.length !== expectedCount * 4) {
          throw new Error(`Invalid terrain vertex colors for ${terrainName}: expected ${expectedCount} RGBA colors`);
        }
        vertexColors = Float32Array.from(exportedVertexColors.data);
      }

      const positionArray = terrain.position || [0, 0, 0];
      const rotationArray = terrain.rotationDeg || [0, 0, 0];
      const position = {
        x: Number(positionArray[0]) || 0,
        y: Number(positionArray[1]) || 0,
        z: Number(positionArray[2]) || 0
      };
      const rotation = {
        x: Number(rotationArray[0]) || 0,
        y: Number(rotationArray[1]) || 0,
        z: Number(rotationArray[2]) || 0
      };
      const exportedMaterial = terrain.material?.materialParameters || {};
      const exportedAmbient = exportedMaterial.ambientColor || {r: 0.5, g: 0.5, b: 0.5};
      const materialOptions = terrainOptions.material || {};
      const physicsOptions = terrainOptions.physics || {};
      const elementSize = elementSizeX;

      const terrainChunks = terrain.chunking?.enabled === true && Array.isArray(terrain.chunks)
        ? terrain.chunks
        : null;

      if(terrainChunks?.length) {
        // Each exported chunk is its own ProceduralMeshObj. This is important:
        // the renderer's existing per-object culling can now reject distant chunks.
        // Chunk vertex positions are exported in world space, so rebase X/Z around
        // the chunk center and keep the entity transform at that center.
        for(const chunk of terrainChunks) {
          const geometry = chunk.geometry;
          const chunkColumns = Number(chunk.vertexDimensions?.cols ?? (Number(chunk.gridCells?.x) + 1));
          const chunkRows = Number(chunk.vertexDimensions?.rows ?? (Number(chunk.gridCells?.z) + 1));
          const chunkVertexCount = chunkColumns * chunkRows;
          if(!geometry || !Array.isArray(geometry.positions) ||
            geometry.positions.length !== chunkVertexCount * 3 ||
            !Array.isArray(geometry.normals) || geometry.normals.length !== chunkVertexCount * 3 ||
            !Array.isArray(geometry.uvs) || geometry.uvs.length !== chunkVertexCount * 2 ||
            !Array.isArray(geometry.indices) ||
            !Number.isInteger(chunkColumns) || !Number.isInteger(chunkRows) ||
            chunkColumns < 2 || chunkRows < 2) {
            throw new Error(`Invalid exported terrain chunk: ${chunk.id || terrainName}`);
          }

          const bounds = chunk.boundingBox;
          const center = bounds?.center;
          if(!Array.isArray(center) || center.length < 3) {
            throw new Error(`Terrain chunk is missing world-space bounds: ${chunk.id || terrainName}`);
          }
          const chunkPosition = {x: Number(center[0]), y: 0, z: Number(center[2])};
          const chunkHeightData = new Float32Array(chunkVertexCount);
          for(let vertex = 0;vertex < chunkVertexCount;vertex++) {
            chunkHeightData[vertex] = Number(geometry.positions[vertex * 3 + 1]);
          }
          const halfChunkX = (chunkColumns - 1) * elementSize * 0.5;
          const halfChunkZ = (chunkRows - 1) * elementSize * 0.5;
          let maxAbsHeight = 0;
          for(const height of chunkHeightData) {
            maxAbsHeight = Math.max(maxAbsHeight, Math.abs(height));
          }
          const chunkRadius = Math.hypot(halfChunkX, maxAbsHeight, halfChunkZ);
          const rawChunkColors = vertexColorsEnabled
            ? (chunk.vertexColors?.data ?? geometry.vertexColors?.data)
            : null;
          const chunkColors = rawChunkColors?.length === chunkVertexCount * 4
            ? Float32Array.from(rawChunkColors)
            : null;

          const chunkMesh = this.engine.addProceduralMeshObj({
            name: `scene-terrain-chunk-${chunk.id || this.terrainObjects.length}`,
            position: chunkPosition,
            rotation: {x: 0, y: 0, z: 0},
            scale: [1, 1, 1],
            geometryA: {
              type: "heightfield",
              size: 1,
              segments: chunkColumns - 1,
              options: {
                heightData: chunkHeightData,
                columns: chunkColumns,
                rows: chunkRows,
                elementSize
              }
            },
            vertexColorsEnabled,
            vertexColors: chunkColors,
            // An empty texture list prevents addProceduralMeshObj from injecting
            // its default image when vertex colors are the terrain's base color.
            // Explicit terrain texture paths still work and are multiplied by vertex colors.
            texturesPaths: terrainOptions.texturesPaths ?? terrain.texturesPaths ?? (chunkColors ? [] : undefined),
            material: {
              type: "standard",
              ...materialOptions,
              metalness: Number(materialOptions.metalness ?? exportedMaterial.metalness ?? 1.5),
              roughness: Number(materialOptions.roughness ?? exportedMaterial.roughness ?? 1.5),
              ambientColor: materialOptions.ambientColor || [
                Number(exportedAmbient.r ?? 1.5),
                Number(exportedAmbient.g ?? 1.5),
                Number(exportedAmbient.b ?? 1.5)
              ]
            },
            physics: {
              enabled: physicsOptions.enabled ?? (terrain.physics?.enabled !== false),
              geometry: "Heightfield",
              heightData: chunkHeightData,
              columns: chunkColumns,
              rows: chunkRows,
              elementSize,
              mass: 0,
              friction: Number(physicsOptions.friction ?? 0.9)
            },
            raycast: terrainOptions.raycast || {enabled: true, radius: 1}
          });
          chunkMesh.boundingSphere = {
            center: [0, 0, 0],
            radius: chunkRadius
          };
          this.terrainObjects.push(chunkMesh);
        }
      } else {
        const terrainMesh = this.engine.addProceduralMeshObj({
          name: `scene-heightfield-${terrain.id || i}`,
          position,
          rotation,
          scale: terrainOptions.scale || [1, 1, 1],
          geometryA: {
            type: "heightfield",
            size: 1,
            segments: columns - 1,
            options: {heightData, columns, rows, elementSize}
          },
          vertexColorsEnabled,
          vertexColors,
          // Keep the default texture for ordinary terrain, but use the neutral
          // 1x1 white texture when vertex colors are the only color source.
          texturesPaths: terrainOptions.texturesPaths ?? terrain.texturesPaths ?? (vertexColors ? [] : undefined),
          material: {
            type: "standard",
            ...materialOptions,
            metalness: Number(materialOptions.metalness ?? exportedMaterial.metalness ?? 1.5),
            roughness: Number(materialOptions.roughness ?? exportedMaterial.roughness ?? 1.5),
            ambientColor: materialOptions.ambientColor || [
              Number(exportedAmbient.r ?? 1.5),
              Number(exportedAmbient.g ?? 1.5),
              Number(exportedAmbient.b ?? 1.5)
            ]
          },
          physics: {
            enabled: physicsOptions.enabled ?? (terrain.physics?.enabled !== false),
            geometry: "Heightfield",
            heightData,
            columns,
            rows,
            elementSize,
            mass: Number(physicsOptions.mass ?? terrain.physics?.mass ?? 0),
            friction: Number(physicsOptions.friction ?? 0.9)
          },
          raycast: terrainOptions.raycast || {enabled: true, radius: 1}
        });
        this.terrainObjects.push(terrainMesh);
      }

      if(i === 0) {
        // Bilinear sample at the requested spawn X/Z. Height samples use the
        // editor's row-major order: z * columns + x.
        const spawnX = Number(spawn.x) || 0;
        const spawnZ = Number(spawn.z) || 0;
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
    }

    const allObjects = [...this.blockObjects, ...this.terrainObjects];
    await Promise.all(allObjects.map(object => object?.ready));

    return {
      spawnHeight,
      terrainCount: this.terrainObjects.length,
      blockCount: this.blockObjects.length,
      terrainObjects: this.terrainObjects,
      blockObjects: this.blockObjects,
      objects: allObjects,
      map: scene
    };
  }

  dispose() {
    this.blockLoader?.dispose();
    for(const object of this.terrainObjects) {
      if(object?.name) this.engine.removeSceneObjectByName?.(object.name);
    }
    this.blockLoader = null;
    this.blockObjects.length = 0;
    this.terrainObjects.length = 0;
    this.map = null;
  }
}

export default SceneMapLoader;
