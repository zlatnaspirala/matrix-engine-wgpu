
/**
 *
 * GeometryFactory - can be reused for any level of pipeline integration.
 * It is already integrated with level of 'mewgpu effects subsystem'.
 */
export class GeometryFactory {
  static create(type, size = 1, segments = 16, options = {}) {
    switch(type) {
      case "heightfield": return GeometryFactory.heightfield(options.heightData, options.columns, options.rows, options.elementSize || 1);
      case "terrain": return GeometryFactory.createTerrain(options.preset || "rollingHills", options);
      case "rollingHills": return GeometryFactory.createRollingHills(options);
      case "halfPipe": return GeometryFactory.createHalfPipe(options);
      case "bigHill": return GeometryFactory.createBigHill(options);
      case "valley": return GeometryFactory.createValley(options);
      case "ridge": return GeometryFactory.createRidge(options);
      case "crater": return GeometryFactory.createCrater(options);
      case "quad": return GeometryFactory.quad(size);
      case "cube": return GeometryFactory.cube(size);
      case "sphere": return GeometryFactory.sphere(size, segments);
      case "pyramid": return GeometryFactory.pyramid(size);
      case "star": return GeometryFactory.star(size);
      case "circle": return GeometryFactory.circle(size, segments);
      case "circle2": return GeometryFactory.circle2(size, segments);
      case "diamond": return GeometryFactory.diamond(size);
      case "meteor": return GeometryFactory.meteor(size, options.detail || 6);
      case "rock": return GeometryFactory.rock(size, options.detail || 3);
      case "thunder": return GeometryFactory.thunder(size);
      case "shard": return GeometryFactory.shard(size);
      case "circlePlane": return GeometryFactory.circlePlane(size, segments);
      case "ring": return GeometryFactory.ring(size, options.innerRatio || 0.7, segments, options.height || 0.05);
      case "icosahedron": return GeometryFactory.icosahedron(size);
      case "dodecahedron": return GeometryFactory.dodecahedron(size);
      case "torusKnot": return GeometryFactory.torusKnot(size, options.tube || 0.2, options.p || 2, options.q || 3, segments, options.tubularSeg || 16);
      case "mobius": return GeometryFactory.mobius(size, options.width || 0.3, segments, options.twists || 1);
      case "crystal": return GeometryFactory.crystal(size, options.spikes || 5);
      case "starPrism": return GeometryFactory.starPrism(size, options.height || 1);
      case "crescent": return GeometryFactory.crescent(size, options.innerRatio || 0.5, segments);
      case "pyramidFractal": return GeometryFactory.pyramidFractal(size, options.levels || 2);
      // DESTRUCTION
      case "shatter": return GeometryFactory.shatter(size, options.pieces || 8);
      case "crumble": return GeometryFactory.crumble(size, options.detail || 4);
      case "splinter": return GeometryFactory.splinter(size, options.count || 12);
      case "implode": return GeometryFactory.implode(size, options.scale || 0.1);
      case "scatter": return GeometryFactory.scatter(size, options.spread || 0.3);
      default: throw new Error(`Unknown geometry: ${type}`);
    }
  }

  static heightfield(heightData, columns, rows, elementSize = 1) {
    if(!heightData || !Number.isInteger(columns) || !Number.isInteger(rows) ||
      columns < 2 || rows < 2 || heightData.length !== columns * rows) {
      throw new RangeError('heightfield requires heightData with columns * rows samples and dimensions >= 2');
    }
    const positions = new Float32Array(columns * rows * 3);
    const uvs = new Float32Array(columns * rows * 2);
    const vertexCount = columns * rows;
    if(vertexCount > 65535) {
      throw new RangeError('ProceduralMeshObj currently uses uint16 indices; heightfield must contain <= 65535 vertices');
    }
    const indices = new Uint16Array((columns - 1) * (rows - 1) * 6);
    const halfX = (columns - 1) * elementSize * 0.5;
    const halfZ = (rows - 1) * elementSize * 0.5;
    for(let z = 0;z < rows;z++) {
      for(let x = 0;x < columns;x++) {
        const i = z * columns + x;
        positions[i * 3] = x * elementSize - halfX;
        positions[i * 3 + 1] = heightData[i];
        positions[i * 3 + 2] = z * elementSize - halfZ;
        uvs[i * 2] = x / (columns - 1);
        uvs[i * 2 + 1] = z / (rows - 1);
      }
    }
    let t = 0;
    for(let z = 0;z < rows - 1;z++) {
      for(let x = 0;x < columns - 1;x++) {
        const a = z * columns + x, b = a + 1, c = a + columns, d = c + 1;
        // Winding faces upward in the engine's Y-up coordinate system.
        indices[t++] = a; indices[t++] = c; indices[t++] = b;
        indices[t++] = b; indices[t++] = c; indices[t++] = d;
      }
    }
    return {positions, uvs, indices};
  }

  /**
   * Procedural heightmap presets.
   * All presets return standard heightfield geometry: positions, uvs and indices.
   * options: columns, rows, elementSize, baseHeight, heightScale, seed-independent shape controls.
   */
  static createTerrain(type = "rollingHills", options = {}) {
    const columns = options.columns || 65;
    const rows = options.rows || 65;
    const elementSize = options.elementSize ?? 2;
    const baseHeight = options.baseHeight ?? 2.5;
    const heightScale = options.heightScale ?? 1;
    if(!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 2 || rows < 2) {
      throw new RangeError("Terrain columns and rows must be integers >= 2");
    }
    if(columns * rows > 65535) {
      throw new RangeError("Terrain must contain <= 65535 vertices for uint16 heightfield indices");
    }
    const heights = new Float32Array(columns * rows);
    const maxX = (columns - 1) * 0.5;
    const maxZ = (rows - 1) * 0.5;
    const smooth = (a, b, x) => {
      const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
      return t * t * (3 - 2 * t);
    };
    const gauss = (x, z, cx, cz, sx, sz) => {
      const dx = (x - cx) / sx, dz = (z - cz) / sz;
      return Math.exp(-(dx * dx + dz * dz) * 0.5);
    };
    for(let z = 0;z < rows;z++) {
      for(let x = 0;x < columns;x++) {
        const nx = (x - maxX) / maxX;
        const nz = (z - maxZ) / maxZ;
        const radial = Math.sqrt(nx * nx + nz * nz);
        let h = 0;
        switch(type) {
          case "rollingHills":
          case "hills":
            h = Math.sin(nx * 5.2) * Math.cos(nz * 4.4) * 1.15 +
              Math.sin((nx + nz) * 3.1) * 0.55 +
              Math.max(0, 1 - radial * radial) * 0.8;
            break;
          case "halfPipe": {
            // Long U-shaped channel running along Z; smooth raised walls.
            const edge = Math.abs(nx);
            const bowl = Math.pow(Math.min(1, edge), 1.75);
            const wall = smooth(options.wallStart ?? 0.48, options.wallEnd ?? 0.9, edge);
            h = bowl * (options.depth ?? 3.2) + wall * (options.wallHeight ?? 1.4);
            h += Math.sin(nz * 5 + nx * 2) * 0.08;
            break;
          }
          case "bigHill":
          case "mountain": {
            const peak = gauss(nx, nz, options.peakX ?? 0, options.peakZ ?? 0, options.width ?? 0.34, options.depth ?? 0.34);
            const shoulder = gauss(nx, nz, options.peakX ?? 0, options.peakZ ?? 0, 0.68, 0.62);
            h = peak * (options.height ?? 7.5) + shoulder * 1.25;
            h += Math.sin(nx * 10 + nz * 4) * Math.cos(nz * 8) * peak * 0.35;
            break;
          }
          case "valley": {
            const valleyWidth = options.valleyWidth ?? 0.24;
            const ridgeL = gauss(nx, nz, -0.62, 0, 0.36, 0.95);
            const ridgeR = gauss(nx, nz, 0.62, 0, 0.36, 0.95);
            const valley = smooth(valleyWidth, valleyWidth + 0.5, Math.abs(nx));
            h = (ridgeL + ridgeR) * (options.ridgeHeight ?? 4.5) - valley * (options.valleyDepth ?? 1.2);
            h += Math.sin(nz * 6 + nx * 2) * 0.22;
            break;
          }
          case "ridge": {
            const ridgeLine = Math.sin(nz * (options.winding ?? 2.4)) * 0.28;
            const distance = Math.abs(nx - ridgeLine);
            h = Math.exp(-distance * (options.sharpness ?? 10)) * (options.height ?? 5);
            h += Math.sin(nz * 9) * Math.exp(-distance * 4) * 0.35;
            break;
          }
          case "crater": {
            const radius = options.radius ?? 0.48;
            const rim = Math.exp(-Math.pow((radial - radius) / (options.rimWidth ?? 0.09), 2)) * (options.rimHeight ?? 2.4);
            const basin = -Math.exp(-Math.pow(radial / (radius * 0.72), 2)) * (options.craterDepth ?? 2.2);
            h = rim + basin + gauss(nx, nz, 0, 0, 0.95, 0.95) * 0.4;
            break;
          }
          default:
            throw new Error(`Unknown terrain preset: ${type}`);
        }
        heights[z * columns + x] = baseHeight + h * heightScale;
      }
    }
    const geometry = GeometryFactory.heightfield(heights, columns, rows, elementSize);
    geometry.heightData = heights;
    geometry.columns = columns;
    geometry.rows = rows;
    geometry.elementSize = elementSize;
    return geometry;
  }

  static createRollingHills(options = {}) {return GeometryFactory.createTerrain("rollingHills", options);}
  static createHalfPipe(options = {}) {return GeometryFactory.createTerrain("halfPipe", options);}
  static createBigHill(options = {}) {return GeometryFactory.createTerrain("bigHill", options);}
  static createValley(options = {}) {return GeometryFactory.createTerrain("valley", options);}
  static createRidge(options = {}) {return GeometryFactory.createTerrain("ridge", options);}
  static createCrater(options = {}) {return GeometryFactory.createTerrain("crater", options);}

  static computeFlatNormals(positions, indices) {
    const normals = new Float32Array(positions.length);
    for(let i = 0;i < indices.length;i += 3) {
      const a = indices[i] * 3;
      const b = indices[i + 1] * 3;
      const c = indices[i + 2] * 3;

      const ux = positions[b] - positions[a];
      const uy = positions[b + 1] - positions[a + 1];
      const uz = positions[b + 2] - positions[a + 2];

      const vx = positions[c] - positions[a];
      const vy = positions[c + 1] - positions[a + 1];
      const vz = positions[c + 2] - positions[a + 2];

      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;

      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;

      normals[a] = nx; normals[a + 1] = ny; normals[a + 2] = nz;
      normals[b] = nx; normals[b + 1] = ny; normals[b + 2] = nz;
      normals[c] = nx; normals[c + 1] = ny; normals[c + 2] = nz;
    }
    return normals;
  }

  static computeSmoothNormals(positions, indices) {
    const normals = new Float32Array(positions.length);
    const counts = new Uint16Array(positions.length / 3);
    for(let i = 0;i < indices.length;i += 3) {
      const ia = indices[i], ib = indices[i + 1], ic = indices[i + 2];
      const ax = positions[ia * 3], ay = positions[ia * 3 + 1], az = positions[ia * 3 + 2];
      const bx = positions[ib * 3], by = positions[ib * 3 + 1], bz = positions[ib * 3 + 2];
      const cx = positions[ic * 3], cy = positions[ic * 3 + 1], cz = positions[ic * 3 + 2];
      const ux = bx - ax, uy = by - ay, uz = bz - az;
      const vx = cx - ax, vy = cy - ay, vz = cz - az;
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      for(const idx of [ia, ib, ic]) {
        normals[idx * 3] += nx;
        normals[idx * 3 + 1] += ny;
        normals[idx * 3 + 2] += nz;
        counts[idx]++;
      }
    }
    for(let i = 0;i < counts.length;i++) {
      const len = Math.hypot(normals[i * 3], normals[i * 3 + 1], normals[i * 3 + 2]) || 1;
      normals[i * 3] /= len;
      normals[i * 3 + 1] /= len;
      normals[i * 3 + 2] /= len;
    }
    return normals;
  }

  static torus(R = 1, tubeRadius = 0.3, radialSegments = 32, tubularSegments = 16) {
    const positions = [], uvs = [], indices = [];
    for(let j = 0;j <= radialSegments;j++) {
      const v = (j / radialSegments) * Math.PI * 2;
      const cosV = Math.cos(v), sinV = Math.sin(v);
      for(let i = 0;i <= tubularSegments;i++) {
        const u = (i / tubularSegments) * Math.PI * 2;
        const cosU = Math.cos(u), sinU = Math.sin(u);
        const x = (R + tubeRadius * cosV) * cosU;
        const y = tubeRadius * sinV;
        const z = (R + tubeRadius * cosV) * sinU;
        positions.push(x, y, z);
        uvs.push(i / tubularSegments, j / radialSegments);
      }
    }
    for(let j = 0;j < radialSegments;j++) {
      for(let i = 0;i < tubularSegments;i++) {
        const a = j * (tubularSegments + 1) + i;
        const b = a + tubularSegments + 1;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    return {positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint16Array(indices)};
  }

  static mobius(R = 1, width = 0.3, segments = 64, twists = 1) {
    const positions = [], uvs = [], indices = [];
    for(let i = 0;i <= segments;i++) {
      const t = i / segments * Math.PI * 2;
      for(let j = -1;j <= 1;j += 2) {
        const s = j * width / 2;
        const x = (R + s * Math.cos(t * twists / 2)) * Math.cos(t);
        const y = (R + s * Math.cos(t * twists / 2)) * Math.sin(t);
        const z = s * Math.sin(t * twists / 2);
        positions.push(x, y, z);
        uvs.push(i / segments, (j + 1) / 2);
      }
    }
    for(let i = 0;i < segments;i++) {
      const a = i * 2, b = i * 2 + 1, c = (i + 1) * 2, d = (i + 1) * 2 + 1;
      indices.push(a, b, c, b, d, c);
    }
    return {positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint16Array(indices)};
  }

  static crystal(S = 1, spikes = 5) {
    const positions = [0, 0, 0], uvs = [0.5, 0.5], indices = [];
    for(let i = 0;i < spikes;i++) {
      const angle = (i / spikes) * Math.PI * 2;
      const x = Math.cos(angle) * S, y = S, z = Math.sin(angle) * S;
      positions.push(x, 0, z, x, y, z);
      uvs.push(0, 0, 1, 1);
      const idx = 1 + i * 2;
      indices.push(0, idx, idx + 1);
    }
    return {positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint16Array(indices)};
  }

  static starPrism(S = 1, H = 1) {
    const top = [], bottom = [], positions = [0, 0, 0], uvs = [0.5, 0.5], indices = [];
    for(let i = 0;i < 10;i++) {
      const angle = (i / 10) * Math.PI * 2;
      const r = i % 2 === 0 ? S : S * 0.4;
      const x = Math.cos(angle) * r, y = Math.sin(angle) * r;
      top.push([x, H / 2, y]);
      bottom.push([x, -H / 2, y]);
      positions.push(x, H / 2, y);
      positions.push(x, -H / 2, y);
      uvs.push((x / S + 1) / 2, (y / S + 1) / 2, (x / S + 1) / 2, (y / S + 1) / 2);
    }
    for(let i = 0;i < 10;i++) {
      const a = i * 2, b = (i * 2 + 2) % 20, c = a + 1, d = (i * 2 + 3) % 20;
      indices.push(a, b, c, b, d, c);
    }
    return {positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint16Array(indices)};
  }

  static crescent(R = 1, innerRatio = 0.5, segments = 32) {
    const positions = [0, 0, 0], uvs = [0.5, 0.5], indices = [];
    for(let i = 0;i <= segments;i++) {
      const a = i / segments * Math.PI * 2;
      const x = Math.cos(a) * R, y = Math.sin(a) * R;
      positions.push(x, y, 0);
      uvs.push((x / R + 1) / 2, (y / R + 1) / 2);
      const xi = Math.cos(a) * R * innerRatio, yi = Math.sin(a) * R * innerRatio;
      positions.push(xi, yi, 0);
      uvs.push((xi / (R * innerRatio) + 1) / 2, (yi / (R * innerRatio) + 1) / 2);
      if(i > 0) {
        const o = (i - 1) * 2 + 1;
        indices.push(o - 1, o, o + 1, o, o + 2, o + 1);
      }
    }
    return {positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint16Array(indices)};
  }

  static pyramidFractal(S = 1, levels = 2) {
    const positions = [];
    const uvs = [];
    const indices = [];
    let vertexIndex = 0;
    const generate = (x = 0, y = 0, z = 0, s = S, level = levels) => {
      if(level <= 0) return;
      const halfS = s / 2;
      const verts = [
        x - halfS, y, z - halfS,  // 0: bottom-left
        x + halfS, y, z - halfS,  // 1: bottom-right
        x + halfS, y, z + halfS,  // 2: top-right
        x - halfS, y, z + halfS,  // 3: top-left
        x, y + s, z               // 4: apex
      ];
      const vertUVs = [
        0, 0,     // 0: bottom-left corner
        1, 0,     // 1: bottom-right corner
        1, 1,     // 2: top-right corner
        0, 1,     // 3: top-left corner
        0.5, 0.5  // 4: apex (center)
      ];
      const baseIdx = vertexIndex;
      const tris = [
        baseIdx + 0, baseIdx + 1, baseIdx + 4,  // Front face
        baseIdx + 1, baseIdx + 2, baseIdx + 4,  // Right face
        baseIdx + 2, baseIdx + 3, baseIdx + 4,  // Back face
        baseIdx + 3, baseIdx + 0, baseIdx + 4,  // Left face
      ];
      positions.push(...verts);
      uvs.push(...vertUVs);
      indices.push(...tris);
      vertexIndex += 5;
      if(level > 1) {
        generate(x, y + s, z, halfS, level - 1);
      }
    };
    generate();
    return {
      positions: new Float32Array(positions),
      uvs: new Float32Array(uvs),
      indices: new Uint16Array(indices)
    };
  }

  static pyramidSierpinski(S = 1, levels = 2) {
    const positions = [];
    const uvs = [];
    const indices = [];
    let vertexIndex = 0;
    const generate = (x = 0, y = 0, z = 0, s = S, level = levels) => {
      if(level <= 0) {
        const halfS = s / 2;
        const verts = [
          x - halfS, y, z - halfS,
          x + halfS, y, z - halfS,
          x + halfS, y, z + halfS,
          x - halfS, y, z + halfS,
          x, y + s, z
        ];
        const vertUVs = [0, 0, 1, 0, 1, 1, 0, 1, 0.5, 0.5];
        const baseIdx = vertexIndex;
        const tris = [
          baseIdx + 0, baseIdx + 1, baseIdx + 4,
          baseIdx + 1, baseIdx + 2, baseIdx + 4,
          baseIdx + 2, baseIdx + 3, baseIdx + 4,
          baseIdx + 3, baseIdx + 0, baseIdx + 4,
          // Base (optional - makes it solid)
          baseIdx + 0, baseIdx + 2, baseIdx + 1,
          baseIdx + 0, baseIdx + 3, baseIdx + 2,
        ];
        positions.push(...verts);
        uvs.push(...vertUVs);
        indices.push(...tris);
        vertexIndex += 5;
        return;
      }
      const halfS = s / 2;
      const quarterS = s / 4;
      // Bottom 4
      generate(x - quarterS, y, z - quarterS, halfS, level - 1); // Front-left
      generate(x + quarterS, y, z - quarterS, halfS, level - 1); // Front-right
      generate(x + quarterS, y, z + quarterS, halfS, level - 1); // Back-right
      generate(x - quarterS, y, z + quarterS, halfS, level - 1); // Back-left
      // Top
      generate(x, y + halfS, z, halfS, level - 1);
    };
    generate();
    return {
      positions: new Float32Array(positions),
      uvs: new Float32Array(uvs),
      indices: new Uint16Array(indices)
    };
  }

  static dodecahedronFlat(R = 1) {
    const geo = GeometryFactory.dodecahedron(R);
    const positions = [];
    const uvs = [];
    const indices = [];
    for(let i = 0;i < geo.indices.length;i += 3) {
      const i0 = geo.indices[i] * 3;
      const i1 = geo.indices[i + 1] * 3;
      const i2 = geo.indices[i + 2] * 3;
      // Add 3 vertices for this triangle
      positions.push(
        geo.positions[i0], geo.positions[i0 + 1], geo.positions[i0 + 2],
        geo.positions[i1], geo.positions[i1 + 1], geo.positions[i1 + 2],
        geo.positions[i2], geo.positions[i2 + 1], geo.positions[i2 + 2]
      );
      // Add UVs
      const u0 = geo.uvs[(geo.indices[i]) * 2];
      const v0 = geo.uvs[(geo.indices[i]) * 2 + 1];
      const u1 = geo.uvs[(geo.indices[i + 1]) * 2];
      const v1 = geo.uvs[(geo.indices[i + 1]) * 2 + 1];
      const u2 = geo.uvs[(geo.indices[i + 2]) * 2];
      const v2 = geo.uvs[(geo.indices[i + 2]) * 2 + 1];
      uvs.push(u0, v0, u1, v1, u2, v2);
      const baseIdx = (i / 3) * 3;
      indices.push(baseIdx, baseIdx + 1, baseIdx + 2);
    }
    return {
      positions: new Float32Array(positions),
      uvs: new Float32Array(uvs),
      indices: new Uint16Array(indices)
    };
  }

  static cone(radius = 1, height = 2, segments = 32) {
    const positions = [0, height, 0];
    const uvs = [0.5, 1];
    const indices = [];
    for(let i = 0;i <= segments;i++) {
      const angle = (i / segments) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      positions.push(x, 0, z);
      uvs.push((x / radius + 1) / 2, (z / radius + 1) / 2);
    }
    for(let i = 1;i <= segments;i++) {
      indices.push(0, i, i + 1 <= segments ? i + 1 : 1); // triangles to top
    }
    const baseIndex = positions.length / 3;
    positions.push(0, 0, 0);
    uvs.push(0.5, 0.5);
    for(let i = 1;i <= segments;i++) {
      const next = i + 1 <= segments ? i + 1 : 1;
      indices.push(baseIndex, next, i);
    }
    return {positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint16Array(indices)};
  }

  static cylinder(radius = 1, height = 2, segments = 32) {
    const positions = [], uvs = [], indices = [];
    const halfH = height / 2;
    for(let i = 0;i <= segments;i++) {
      const angle = (i / segments) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      positions.push(x, -halfH, z, x, halfH, z);
      uvs.push(i / segments, 0, i / segments, 1);
    }
    for(let i = 0;i < segments;i++) {
      const a = i * 2, b = a + 1, c = a + 2, d = a + 3;
      indices.push(a, b, c, b, d, c);
    }
    // Caps
    const baseIndex = positions.length / 3;
    positions.push(0, -halfH, 0, 0, halfH, 0);
    uvs.push(0.5, 0.5, 0.5, 0.5);
    for(let i = 0;i < segments;i++) {
      const next = (i + 1) % segments;
      indices.push(baseIndex, i * 2, next * 2); // bottom
      indices.push(baseIndex + 1, next * 2 + 1, i * 2 + 1); // top
    }
    return {positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint16Array(indices)};
  }

  static capsule(radius = 0.5, height = 2, segments = 16) {
    const positions = [], uvs = [], indices = [];
    // Generate top hemisphere
    for(let y = 0;y <= segments;y++) {
      const theta = (y / segments) * Math.PI / 2;
      for(let x = 0;x <= segments;x++) {
        const phi = (x / segments) * Math.PI * 2;
        const px = Math.cos(phi) * Math.sin(theta) * radius;
        const py = Math.cos(theta) * radius + height / 2;
        const pz = Math.sin(phi) * Math.sin(theta) * radius;
        positions.push(px, py, pz);
        uvs.push(x / segments, y / segments);
      }
    }
    // Bottom mirror top
    const offset = positions.length / 3;
    for(let y = 0;y <= segments;y++) {
      const theta = (y / segments) * Math.PI / 2;
      for(let x = 0;x <= segments;x++) {
        const phi = (x / segments) * Math.PI * 2;
        const px = Math.cos(phi) * Math.sin(theta) * radius;
        const py = -Math.cos(theta) * radius - height / 2;
        const pz = Math.sin(phi) * Math.sin(theta) * radius;
        positions.push(px, py, pz);
        uvs.push(x / segments, y / segments);
      }
    }
    return {positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint16Array(indices)};
  }

  static icosahedron(R = 1) {
    const t = (1 + Math.sqrt(5)) / 2;
    const verts = [
      -1, t, 0, 1, t, 0, -1, -t, 0, 1, -t, 0,
      0, -1, t, 0, 1, t, 0, -1, -t, 0, 1, -t,
      t, 0, -1, t, 0, 1, -t, 0, -1, -t, 0, 1
    ];
    for(let i = 0;i < verts.length;i += 3) {
      const len = Math.sqrt(
        verts[i] * verts[i] +
        verts[i + 1] * verts[i + 1] +
        verts[i + 2] * verts[i + 2]
      );
      verts[i] = (verts[i] / len) * R;
      verts[i + 1] = (verts[i + 1] / len) * R;
      verts[i + 2] = (verts[i + 2] / len) * R;
    }
    const indices = [
      0, 11, 5, 0, 5, 1, 0, 1, 7, 0, 7, 10, 0, 10, 11,
      1, 5, 9, 5, 11, 4, 11, 10, 2, 10, 7, 6, 7, 1, 8,
      3, 9, 4, 3, 4, 2, 3, 2, 6, 3, 6, 8, 3, 8, 9,
      4, 9, 5, 2, 4, 11, 6, 2, 10, 8, 6, 7, 9, 8, 1
    ];
    const uvs = [];
    for(let i = 0;i < verts.length;i += 3) {
      const x = verts[i];
      const y = verts[i + 1];
      const z = verts[i + 2];
      const u = 0.5 + Math.atan2(z, x) / (2 * Math.PI);
      const v = 0.5 - Math.asin(y / R) / Math.PI;
      uvs.push(u, v);
    }
    return {
      positions: new Float32Array(verts),
      uvs: new Float32Array(uvs),
      indices: new Uint16Array(indices)
    };
  }

  static dodecahedron(R = 1) {
    const phi = (1 + Math.sqrt(5)) / 2;
    let verts = [];
    const p = [-1, 1];
    for(let i of p) {
      for(let j of p) {
        for(let k of p) {
          verts.push(i, j, k);
        }
      }
    }
    verts.push(0, 1 / phi, phi, 0, 1 / phi, -phi, 0, -1 / phi, phi, 0, -1 / phi, -phi);
    verts.push(1 / phi, phi, 0, 1 / phi, -phi, 0, -1 / phi, phi, 0, -1 / phi, -phi, 0);
    verts.push(phi, 0, 1 / phi, phi, 0, -1 / phi, -phi, 0, 1 / phi, -phi, 0, -1 / phi);
    // normalize to R
    for(let i = 0;i < verts.length;i += 3) {
      const len = Math.sqrt(verts[i] * verts[i] + verts[i + 1] * verts[i + 1] + verts[i + 2] * verts[i + 2]);
      verts[i] = verts[i] / len * R;
      verts[i + 1] = verts[i + 1] / len * R;
      verts[i + 2] = verts[i + 2] / len * R;
    }
    const uvs = new Float32Array(verts.length / 3 * 2).fill(0);
    return {positions: new Float32Array(verts), uvs, indices: new Uint16Array([])};
  }

  static torusKnot(R = 1, tube = 0.2, p = 2, q = 3, radialSeg = 128, tubularSeg = 16) {
    const positions = [], uvs = [], indices = [];
    for(let i = 0;i <= radialSeg;i++) {
      const u = i / radialSeg * Math.PI * 2;
      const cu = Math.cos(u), su = Math.sin(u);
      const quOverP = q / p * u;
      const r = 0.5 * (2 + Math.sin(quOverP));
      const x = r * cu * R, y = r * su * R, z = Math.cos(quOverP) * R * 0.5;
      for(let j = 0;j <= tubularSeg;j++) {
        const v = j / tubularSeg * Math.PI * 2;
        const cx = x + tube * Math.cos(v);
        const cy = y + tube * Math.sin(v);
        const cz = z;
        positions.push(cx, cy, cz);
        uvs.push(i / radialSeg, j / tubularSeg);
      }
    }
    for(let i = 0;i < radialSeg;i++) {
      for(let j = 0;j < tubularSeg;j++) {
        const a = i * (tubularSeg + 1) + j;
        const b = (i + 1) * (tubularSeg + 1) + j;
        indices.push(a, b, a + 1, b, b + 1, a + 1);
      }
    }
    return {positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint16Array(indices)};
  }

  static heart(S = 1, segments = 32) {
    const positions = [0, 0, 0];
    const uvs = [0.5, 0.5];
    const indices = [];
    for(let i = 0;i <= segments;i++) {
      const t = (i / segments) * Math.PI * 2;
      const x = 16 * Math.pow(Math.sin(t), 3) * S * 0.05;
      const y = (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * S * 0.05;
      positions.push(x, y, 0);
      uvs.push((x / S + 1) / 2, (y / S + 1) / 2);
      if(i > 1) indices.push(0, i, i + 1);
    }
    return {positions: new Float32Array(positions), uvs: new Float32Array(uvs), indices: new Uint16Array(indices)};
  }

  static quad(S = 1) {
    const positions = new Float32Array([
      -S, S, 0, S, S, 0, -S, -S, 0, S, -S, 0
    ]);
    const uvs = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
    const indices = new Uint16Array([0, 2, 1, 1, 2, 3]);
    return {positions, uvs, indices};
  }

  static cube(S = 1) {
    const p = S / 2;
    const positions = new Float32Array([
      // Front
      -p, -p, p, p, -p, p, p, p, p, -p, p, p,
      // Back
      -p, -p, -p, -p, p, -p, p, p, -p, p, -p, -p,
      // Top
      -p, p, -p, -p, p, p, p, p, p, p, p, -p,
      // Bottom
      -p, -p, -p, p, -p, -p, p, -p, p, -p, -p, p,
      // Right
      p, -p, -p, p, p, -p, p, p, p, p, -p, p,
      // Left
      -p, -p, -p, -p, -p, p, -p, p, p, -p, p, -p
    ]);
    const uvs = new Float32Array([
      // Front
      0, 0, 1, 0, 1, 1, 0, 1,
      // Back
      0, 0, 1, 0, 1, 1, 0, 1,
      // Top
      0, 0, 1, 0, 1, 1, 0, 1,
      // Bottom
      0, 0, 1, 0, 1, 1, 0, 1,
      // Right
      0, 0, 1, 0, 1, 1, 0, 1,
      // Left
      0, 0, 1, 0, 1, 1, 0, 1,
    ]);
    const indices = new Uint16Array([
      0, 1, 2, 0, 2, 3,
      4, 5, 6, 4, 6, 7,
      8, 9, 10, 8, 10, 11,
      12, 13, 14, 12, 14, 15,
      16, 17, 18, 16, 18, 19,
      20, 21, 22, 20, 22, 23
    ]);
    const normals = this.computeSmoothNormals(positions, indices);
    return {positions, uvs, indices, normals};
  }

  static sphere(R = 0.1, seg = 16) {
    const p = [], uv = [], ind = [];
    for(let y = 0;y <= seg;y++) {
      const v = y / seg, te = v * Math.PI;
      for(let x = 0;x <= seg;x++) {
        const u = x / seg, teta = u * Math.PI * 2;
        p.push(R * Math.sin(te) * Math.cos(teta), R * Math.cos(te), R * Math.sin(te) * Math.sin(teta));
        uv.push(u, v);
      }
    }
    for(let y = 0;y < seg;y++) {
      for(let x = 0;x < seg;x++) {
        const i = y * (seg + 1) + x;
        ind.push(i, i + seg + 1, i + 1, i + 1, i + seg + 1, i + seg + 2);
      }
    }
    return {positions: new Float32Array(p), uvs: new Float32Array(uv), indices: new Uint16Array(ind)};
  }

  static pyramid(S = 1) {
    const h = S, p = S / 2;
    const pos = new Float32Array([
      -p, 0, -p, p, 0, -p, p, 0, p, -p, 0, p, 0, h, 0
    ]);
    const uv = new Float32Array([0, 0, 1, 0, 1, 1, 0, 1, 0.5, 0]);
    const idx = new Uint16Array([0, 1, 2, 0, 2, 3, 0, 1, 4, 1, 2, 4, 2, 3, 4, 3, 0, 4]);
    return {positions: pos, uvs: uv, indices: idx};
  }

  static star(S = 1) {
    const outer = S;
    const inner = S * 0.4;
    const positions = [0, 0, 0];
    const uvs = [0.5, 0.5];
    const indices = [];
    for(let i = 0;i < 10;i++) {
      const angle = (i / 10) * Math.PI * 2;
      const radius = i % 2 === 0 ? outer : inner;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      positions.push(x, y, 0);
      uvs.push((x / outer + 1) / 2, (y / outer + 1) / 2);
    }
    for(let i = 1;i <= 10;i++) {
      const next = i < 10 ? i + 1 : 1; // wrap last to first
      indices.push(0, i, next);
    }
    return {
      positions: new Float32Array(positions),
      uvs: new Float32Array(uvs),
      indices: new Uint16Array(indices)
    };
  }

  static circle(R = 1, seg = 32) {
    const p = [0, 0, 0], uv = [0.5, 0.5], ind = [];
    for(let i = 0;i <= seg;i++) {
      const a = i / seg * Math.PI * 2;
      p.push(Math.cos(a) * R, Math.sin(a) * R, 0);
      uv.push((Math.cos(a) + 1) / 2, (Math.sin(a) + 1) / 2);
      if(i > 1) ind.push(0, i - 1, i);
    }
    return {positions: new Float32Array(p), uvs: new Float32Array(uv), indices: new Uint16Array(ind)};
  }

  static circle2(radius = 1, segments = 64) {
    const positions = [0, 0, 0];
    const uvs = [0.5, 0.5];
    const indices = [];
    for(let i = 0;i <= segments;i++) {
      const angle = (i / segments) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const y = Math.sin(angle) * radius;
      positions.push(x, y, 0);
      // map to circular UV range [0,1]
      uvs.push((x / radius + 1) / 2, (y / radius + 1) / 2);
      if(i > 0) {
        // center = 0, connect previous outer vertex with current outer vertex
        indices.push(0, i, i + 1);
      }
    }
    // close the circle (last triangle connects to first outer vertex)
    // we already pushed (segments + 1) outer vertices, so last index = segments + 1
    // but first outer vertex is index 1
    // gpt suggest comment this line !?
    indices.push(0, segments + 1, 1);
    return {
      positions: new Float32Array(positions),
      uvs: new Float32Array(uvs),
      indices: new Uint16Array(indices)
    };
  }

  static diamond(S = 1) {
    const h = S, p = S / 2;
    const pos = new Float32Array([
      0, h, 0,    // 0: Top
      -p, 0, -p,  // 1: Mid Left-Back
      p, 0, -p,   // 2: Mid Right-Back
      p, 0, p,    // 3: Mid Right-Front
      -p, 0, p,   // 4: Mid Left-Front
      0, -h, 0    // 5: Bottom
    ]);
    const uv = new Float32Array([
      0.5, 1,   // Top
      0, 0.5,   // Sides...
      1, 0.5,
      0, 0.5,
      1, 0.5,
      0.5, 0    // Bottom
    ]);
    const idx = new Uint16Array([
      0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1, // Top pyramid
      5, 2, 1, 5, 3, 2, 5, 4, 3, 5, 1, 4  // Bottom pyramid
    ]);
    return {positions: pos, uvs: uv, indices: idx};
  }

  static thunder(S = 1) {
    const pts = [0, 0, 0];
    for(let i = 1;i < 8;i++) {
      const x = (Math.random() - 0.5) * 0.2 * S;
      const y = i * (S / 7);
      const z = (Math.random() - 0.5) * 0.1 * S;
      pts.push(x, y, z);
    }
    const p = [], uv = [], ind = [];
    for(let i = 0;i < pts.length / 3 - 1;i++) {
      const x1 = pts[i * 3], y1 = pts[i * 3 + 1], z1 = pts[i * 3 + 2];
      const x2 = pts[(i + 1) * 3], y2 = pts[(i + 1) * 3 + 1], z2 = pts[(i + 1) * 3 + 2];
      const w = 0.03 * S;
      p.push(x1 - w, y1, z1, x1 + w, y1, z1, x2 - w, y2, z2, x2 + w, y2, z2);
      uv.push(0, 0, 1, 0, 0, 1, 1, 1);
      const o = i * 4;
      ind.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
    return {positions: new Float32Array(p), uvs: new Float32Array(uv), indices: new Uint16Array(ind)};
  }

  static rock(S = 1, detail = 4) {
    const sphere = GeometryFactory.sphere(S, detail);
    const positions = new Float32Array(sphere.positions);
    for(let i = 0;i < positions.length;i += 3) {
      const n = (Math.random() * 0.3 + 0.85);
      positions[i] *= n;
      positions[i + 1] *= n;
      positions[i + 2] *= n;
    }
    return {
      positions,
      uvs: sphere.uvs,
      indices: sphere.indices
    };
  }

  static meteor(S = 1, detail = 6) {
    const sphere = GeometryFactory.sphere(S, detail);
    const positions = new Float32Array(sphere.positions.length);
    const normals = new Float32Array(sphere.positions.length);
    for(let i = 0;i < sphere.positions.length;i += 3) {
      const x = sphere.positions[i];
      const y = sphere.positions[i + 1];
      const z = sphere.positions[i + 2];
      const len = Math.sqrt(x * x + y * y + z * z);
      normals[i] = x / len;
      normals[i + 1] = y / len;
      normals[i + 2] = z / len;
    }
    for(let i = 0;i < positions.length;i += 3) {
      const offset = 0.05 + Math.random() * 0.1;
      positions[i] = sphere.positions[i] + normals[i] * offset;
      positions[i + 1] = sphere.positions[i + 1] + normals[i + 1] * offset;
      positions[i + 2] = sphere.positions[i + 2] + normals[i + 2] * offset;
    }
    for(let i = 0;i < positions.length;i += 3) {positions[i + 1] *= 1.5;}
    return {
      positions,
      uvs: sphere.uvs,
      indices: sphere.indices
    };
  }

  static shard(S = 1) {
    const positions = new Float32Array([
      0, 0, 0,
      S * 0.3, 0, S * 0.2,
      -S * 0.2, 0, S * 0.3,
      0, S * 1.2, 0
    ]);
    const uvs = new Float32Array([
      0.5, 0,
      1, 0.5,
      0, 0.5,
      0.5, 1
    ]);
    const indices = new Uint16Array([
      0, 1, 2,
      1, 2, 3,
      0, 2, 3,
      0, 1, 3
    ]);
    return {positions, uvs, indices};
  }

  static circlePlane(radius = 1, segments = 32) {
    const positions = [];
    const uvs = [];
    const indices = [];
    positions.push(0, 0, 0);
    uvs.push(0.5, 0.5);
    // Outer ring vertices
    for(let i = 0;i <= segments;i++) {
      const angle = (i / segments) * Math.PI * 2;
      const x = Math.cos(angle) * radius;
      const y = 0;
      const z = Math.sin(angle) * radius;
      positions.push(x, y, z);
      uvs.push((x / radius + 1) / 2, (z / radius + 1) / 2);
    }
    for(let i = 1;i <= segments;i++) {indices.push(0, i, i + 1)}
    return {
      positions: new Float32Array(positions),
      uvs: new Float32Array(uvs),
      indices: new Uint16Array(indices)
    };
  }

  static ring(outerRadius = 4, innerRadiusRatio = 0.7, segments = 48, height = 0.05) {
    const innerRadius = outerRadius * innerRadiusRatio;
    const positions = [];
    const uvs = [];
    const indices = [];

    for(let i = 0;i <= segments;i++) {
      const angle = (i / segments) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);

      // outer edge
      positions.push(cos * outerRadius, 0, sin * outerRadius);
      uvs.push((cos + 1) / 2, (sin + 1) / 2);

      // inner edge (slightly higher if you want a bit of volume)
      positions.push(cos * innerRadius, height, sin * innerRadius);
      uvs.push((cos * innerRadius / outerRadius + 1) / 2, (sin * innerRadius / outerRadius + 1) / 2);
    }

    // Triangles
    for(let i = 0;i < segments * 2;i += 2) {
      indices.push(i, i + 1, i + 2);
      indices.push(i + 1, i + 3, i + 2);
    }

    return {
      positions: new Float32Array(positions),
      uvs: new Float32Array(uvs),
      indices: new Uint16Array(indices)
    };
  }

  /**
     * Shatter: breaks into radial chunks, splayed outward
     * Good for: explosions, hard breaks
     * Returns a parametric function for MeshMorpher compatibility
     */
  static shatter(S = 1, pieces = 8) {
    // Pre-compute random offsets for determinism
    const offsets = [];
    for(let p = 0;p < pieces;p++) {
      const angle = (p / pieces) * Math.PI * 2;
      offsets.push({
        x: Math.cos(angle) * S * 0.6,
        y: (Math.random() - 0.5) * S * 0.4,
        z: Math.sin(angle) * S * 0.6
      });
    }

    return (u, v) => {
      const sliceSize = 1 / pieces;
      const pieceIndex = Math.min(Math.floor(u / sliceSize), pieces - 1);
      const offset = offsets[pieceIndex];
      const uLocal = (u - pieceIndex * sliceSize) / sliceSize;

      // Base sphere surface
      const theta = uLocal * Math.PI * 2;
      const phi = v * Math.PI;
      const x = S * 0.3 * Math.sin(phi) * Math.cos(theta) + offset.x;
      const y = S * 0.3 * Math.cos(phi) + offset.y;
      const z = S * 0.3 * Math.sin(phi) * Math.sin(theta) + offset.z;

      return [x, y, z];
    };
  }

  /**
   * Crumble: breaks into small chunks, stays roughly in place
   * Good for: stone/brick crumbling, dust formations
   */
  static crumble(S = 1, detail = 4) {
    // Pre-compute chunk grid with random jitter
    const chunks = [];
    for(let ix = 0;ix < detail;ix++) {
      for(let iy = 0;iy < detail;iy++) {
        for(let iz = 0;iz < detail;iz++) {
          chunks.push({
            x: (ix - detail / 2) + (Math.random() - 0.5) * 0.3,
            y: (iy - detail / 2) + (Math.random() - 0.5) * 0.3,
            z: (iz - detail / 2) + (Math.random() - 0.5) * 0.3
          });
        }
      }
    }

    const chunkSize = 2 / detail;

    return (u, v) => {
      const chunkIndex = Math.floor(u * chunks.length) % chunks.length;
      const chunk = chunks[chunkIndex];
      const uLocal = (u * chunks.length - Math.floor(u * chunks.length)) % 1;

      // Small cube for each chunk
      const s = chunkSize * 0.2;
      const theta = uLocal * Math.PI * 2;
      const phi = v * Math.PI;

      const x = chunk.x * chunkSize + s * Math.sin(phi) * Math.cos(theta);
      const y = chunk.y * chunkSize + s * Math.cos(phi);
      const z = chunk.z * chunkSize + s * Math.sin(phi) * Math.sin(theta);

      return [x * S * 0.5, y * S * 0.5, z * S * 0.5];
    };
  }

  /**
   * Splinter: thin shards radiating from center
   * Good for: ice/glass shattering, crystalline breaks
   */
  static splinter(S = 1, count = 12) {
    // Pre-compute shard directions
    const shards = [];
    for(let i = 0;i < count;i++) {
      const angle = (i / count) * Math.PI * 2;
      const phi = Math.random() * Math.PI;
      shards.push({
        dirX: Math.sin(phi) * Math.cos(angle),
        dirY: Math.sin(phi) * Math.sin(angle),
        dirZ: Math.cos(phi),
        length: S * (0.5 + Math.random() * 0.5)
      });
    }

    return (u, v) => {
      const shardIndex = Math.floor(u * count) % count;
      const shard = shards[shardIndex];
      const uLocal = (u * count - Math.floor(u * count)) % 1;
      const width = S * 0.08;

      // Shard as elongated quad
      const tipX = shard.dirX * shard.length;
      const tipY = shard.dirY * shard.length;
      const tipZ = shard.dirZ * shard.length;

      const perpX = -shard.dirY;
      const perpY = shard.dirX;
      const perpZ = 0;

      // Taper from base to tip
      const taper = v;
      const offsetX = perpX * width * (1 - taper) * 0.5;
      const offsetY = perpY * width * (1 - taper) * 0.5;
      const offsetZ = perpZ * width * (1 - taper) * 0.5;

      const x = tipX * taper + offsetX * Math.cos(uLocal * Math.PI * 2);
      const y = tipY * taper + offsetY * Math.cos(uLocal * Math.PI * 2);
      const z = tipZ * taper + offsetZ * Math.cos(uLocal * Math.PI * 2);

      return [x, y, z];
    };
  }

  /**
   * Implode: shrinks to near-zero point (singularity effect)
   * Good for: magic absorption, black hole, vortex
   */
  static implode(S = 1, scale = 0.1) {
    return (u, v) => {
      const theta = -u * Math.PI * 2;
      const phi = -v * Math.PI;
      const x = scale * S * Math.sin(phi) * Math.cos(theta);
      const y = scale * S * Math.cos(phi);
      const z = scale * S * Math.sin(phi) * Math.sin(theta);

      return [x, y, z];
    };
  }

  /**
   * Scatter: random cloud of small pieces
   * Good for: dust, particle explosion, disintegration
   */
  static scatter(S = 1, spread = 0.3) {
    const particleCount = 20;
    const particles = [];

    for(let p = 0;p < particleCount;p++) {
      particles.push({
        x: (Math.random() - 0.5) * spread,
        y: (Math.random() - 0.5) * spread,
        z: (Math.random() - 0.5) * spread,
        size: 0.05 + Math.random() * 0.15
      });
    }

    return (u, v) => {
      const particleIndex = Math.floor(u * particleCount) % particleCount;
      const particle = particles[particleIndex];
      const uLocal = (u * particleCount - Math.floor(u * particleCount)) % 1;

      // Small sphere for each particle
      const theta = uLocal * Math.PI * 2;
      const phi = v * Math.PI;
      const r = particle.size;

      const x = (particle.x + r * Math.sin(phi) * Math.cos(theta)) * S;
      const y = (particle.y + r * Math.cos(phi)) * S;
      const z = (particle.z + r * Math.sin(phi) * Math.sin(theta)) * S;

      return [x, y, z];
    };
  }

  static icosahedronSubdivided(R = 1, subdivisions = 1) {
    // Start with base icosahedron
    let geo = GeometryFactory.icosahedron(R);

    // Subdivide each triangle
    for(let s = 0;s < subdivisions;s++) {
      geo = subdivideTriangles(geo, R);
    }

    return geo;

    // Helper: Subdivide each triangle into 4 smaller triangles
    function subdivideTriangles(geo, radius) {
      const oldPos = [...geo.positions];
      const oldIdx = [...geo.indices];

      const newPos = [];
      const newUvs = [];
      const newIdx = [];
      const midpoints = new Map();

      function getMidpoint(i0, i1) {
        const key = i0 < i1 ? `${i0}_${i1}` : `${i1}_${i0}`;
        if(midpoints.has(key)) return midpoints.get(key);

        const x0 = oldPos[i0 * 3], y0 = oldPos[i0 * 3 + 1], z0 = oldPos[i0 * 3 + 2];
        const x1 = oldPos[i1 * 3], y1 = oldPos[i1 * 3 + 1], z1 = oldPos[i1 * 3 + 2];

        // Midpoint
        let mx = (x0 + x1) / 2;
        let my = (y0 + y1) / 2;
        let mz = (z0 + z1) / 2;

        // Normalize to sphere surface
        const len = Math.sqrt(mx * mx + my * my + mz * mz);
        mx = (mx / len) * radius;
        my = (my / len) * radius;
        mz = (mz / len) * radius;

        const newIdx = newPos.length / 3;
        newPos.push(mx, my, mz);

        // UV for new vertex
        const u = 0.5 + Math.atan2(mz, mx) / (2 * Math.PI);
        const v = 0.5 - Math.asin(my / radius) / Math.PI;
        newUvs.push(u, v);

        midpoints.set(key, newIdx);
        return newIdx;
      }

      // Copy original vertices
      for(let i = 0;i < oldPos.length;i++) {
        newPos.push(oldPos[i]);
      }
      for(let i = 0;i < geo.uvs.length;i++) {
        newUvs.push(geo.uvs[i]);
      }

      // Subdivide each triangle
      for(let i = 0;i < oldIdx.length;i += 3) {
        const v0 = oldIdx[i];
        const v1 = oldIdx[i + 1];
        const v2 = oldIdx[i + 2];

        const m01 = getMidpoint(v0, v1);
        const m12 = getMidpoint(v1, v2);
        const m20 = getMidpoint(v2, v0);

        // 4 new triangles
        newIdx.push(v0, m01, m20);
        newIdx.push(v1, m12, m01);
        newIdx.push(v2, m20, m12);
        newIdx.push(m01, m12, m20);
      }

      return {
        positions: new Float32Array(newPos),
        uvs: new Float32Array(newUvs),
        indices: new Uint16Array(newIdx)
      };
    }
  }
}

export function alignTo256(n) {return Math.ceil(n / 256) * 256;}

export const geometryTypes = Object.freeze({
  "quad": "quad",
  "cube": "cube",
  "sphere": "sphere",
  "pyramid": "pyramid",
  "star": "star",
  "circle": "circle",
  "diamond": "diamond",
  "rock": "rock",
  "meteor": "meteor",
  "thunder": "thunder",
  "shard": "shard",
  "circlePlane": "circlePlane",
  "ring": "ring",
  "icosahedron": "icosahedron",
  "torusKnot": "torusKnot",
  "mobius": "mobius",
  "crystal": "crystal",
  "starPrism": "starPrism",
  "crescent": "crescent",
  "pyramidFractal": "pyramidFractal",
});

export const geoTypesForMorph = Object.freeze({
  cube: "cube",
  sphere: "sphere",
  mobius: "mobius",
  cylinder: "cylinder",
  plane: "plane",
  capsule: "capsule",
  cone: "cone",
  torus: "torus",
  wavePlane: "wavePlane",
  supershape: "supershape",
  pyramid: "pyramid",
  diamond: "diamond",
  icosahedron: "icosahedron",
  circlePlane: "circlePlane",
  rock: "rock",
  star: "star",
  star3d: "star3d",
  littleStar: "littleStar",
  flatStar: "flatStar",
  klein: "klein",
  shell: "shell",
  rippleSphere: "rippleSphere",
  twistedTorus: "twistedTorus",
  tornado: "tornado",
  galaxySpiral: "galaxySpiral"
});