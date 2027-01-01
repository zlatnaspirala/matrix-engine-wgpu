const FLOATS_PER_BODY = 8;

const LAYER_WORLD = 1;    // 1 << 0
const LAYER_MOVING = 2;   // 1 << 1
const LAYER_ANCHOR = 4;   // 1 << 2
const LAYER_FLIPPER = 8;  // 1 << 3
const LAYER_BALL = 16;    // 1 << 4
const SOFT_BODY_COLLISION_BITS = 0x1FFFFE00; // bits 9–28

const MASK = {
  [LAYER_WORLD]: LAYER_BALL | LAYER_FLIPPER | LAYER_MOVING,
  [LAYER_MOVING]: -1,
  [LAYER_ANCHOR]: 0,
  [LAYER_FLIPPER]: LAYER_BALL,
  [LAYER_BALL]: LAYER_WORLD | LAYER_FLIPPER | LAYER_MOVING,
};

const degToRad = d => d * (Math.PI / 180);

function buildConeVerts(radius, height, segments = 16) {
  const verts = [];
  const half = height / 2;
  for(let i = 0;i < segments;i++) {
    const a = (i / segments) * Math.PI * 2;
    verts.push(Math.cos(a) * radius, -half, Math.sin(a) * radius);
  }
  verts.push(0, half, 0);
  return verts;
}

function getHingeAngle(bodyA, bodyB, axis) {
  const qA = bodyA.quaternion;
  const qB = bodyB.quaternion;
  const qRel = qA.inverse().mult(qB);
  const axisWorld = axis.clone();
  bodyA.quaternion.vmult(axisWorld, axisWorld);
  const angle = 2 * Math.acos(qRel.w);
  return angle;
}

function weldMesh(verts, indices, scale = [1, 1, 1], pos = {x: 0, y: 0, z: 0}, cell = 0) {
  const step = cell > 0 ? cell : 1e-4;
  const vcount = verts.length / 3;
  const world = new Float32Array(vcount * 3);
  const v2n = new Uint32Array(vcount);
  const map = new Map(), sum = [], cnt = [];
  for(let i = 0;i < vcount;i++) {
    const x = verts[i * 3] * scale[0] + (pos.x || 0);
    const y = verts[i * 3 + 1] * scale[1] + (pos.y || 0);
    const z = verts[i * 3 + 2] * scale[2] + (pos.z || 0);
    world[i * 3] = x; world[i * 3 + 1] = y; world[i * 3 + 2] = z;
    const key = Math.floor(x / step) + ',' + Math.floor(y / step) + ',' + Math.floor(z / step);
    let n = map.get(key);
    if(n === undefined) {n = cnt.length; map.set(key, n); sum.push(0, 0, 0); cnt.push(0);}
    sum[n * 3] += x; sum[n * 3 + 1] += y; sum[n * 3 + 2] += z; cnt[n]++;
    v2n[i] = n;
  }
  const count = cnt.length;
  const nodePos = new Float32Array(count * 3);
  for(let n = 0;n < count;n++) {
    nodePos[n * 3] = sum[n * 3] / cnt[n];
    nodePos[n * 3 + 1] = sum[n * 3 + 1] / cnt[n];
    nodePos[n * 3 + 2] = sum[n * 3 + 2] / cnt[n];
  }
  const offsets = new Float32Array(vcount * 3);
  for(let i = 0;i < vcount;i++) {
    const n = v2n[i];
    offsets[i * 3] = world[i * 3] - nodePos[n * 3];
    offsets[i * 3 + 1] = world[i * 3 + 1] - nodePos[n * 3 + 1];
    offsets[i * 3 + 2] = world[i * 3 + 2] - nodePos[n * 3 + 2];
  }
  const triCount = indices ? indices.length : vcount;
  const tris = new Uint32Array(triCount);
  for(let i = 0;i < triCount;i++) tris[i] = v2n[indices ? indices[i] : i];
  const seen = new Set(), edges = [];
  const addEdge = (a, b) => {
    if(a === b) return;
    const k = a < b ? a + '_' + b : b + '_' + a;
    if(seen.has(k)) return;
    seen.add(k); edges.push(a, b);
  };
  for(let t = 0;t < triCount;t += 3) {
    addEdge(tris[t], tris[t + 1]); addEdge(tris[t + 1], tris[t + 2]); addEdge(tris[t + 2], tris[t]);
  }
  return {nodePos, count, v2n, offsets, tris, edges: Uint32Array.from(edges)};
}

class MatrixCannon {
  constructor() {
    this.rigidBodies = [];
    this.constraints = [];
    this.CANNON = null;
    this.world = null;
    this.speedUp = 1;
    this.speedUpSimulation = (v) => {this.speedUp = v};
    this.options = {roundDimension: 100, gravity: 10};
    this._snapshot = null;
    this._useSAB = false;
    this._sab = null;
    this.bodyMap = new Map();
    this.clothDataPackets = [];
    this.cloths = [];
    this.vehicles = [];
    this._materialCache = new Map();
    this._contactMaterialCache = new Set();
  }

  _getMaterial(friction, restitution) {
    const f = friction !== undefined ? friction : 0.5;
    const r = restitution !== undefined ? restitution : 0.05;
    const key = `${f}:${r}`;
    let mat = this._materialCache.get(key);
    if(!mat) {
      mat = new this.CANNON.Material(`mat-${key}`);
      this._materialCache.set(key, mat);
    }
    if(this.world && !this._contactMaterialCache.has(key)) {
      this._contactMaterialCache.add(key);
      this.world.addContactMaterial(new this.CANNON.ContactMaterial(
        this.world.defaultMaterial, mat,
        {friction: f, restitution: r}
      ));
    }
    return mat;
  }

  _allocBuffer(bodyCount) {
    const FLOATS = bodyCount * FLOATS_PER_BODY;
    const bytes = 4 + FLOATS * 4;
    if(typeof SharedArrayBuffer !== 'undefined') {
      const newSab = new SharedArrayBuffer(bytes);
      const newSnap = new Float32Array(newSab, 4);
      if(this._snapshot) newSnap.set(this._snapshot);
      this._sab = newSab;
      this._snapshot = newSnap;
      this._useSAB = true;
      new Uint32Array(this._sab, 0, 1)[0] = bodyCount;
    } else {
      const newSnap = new Float32Array(FLOATS);
      if(this._snapshot) newSnap.set(this._snapshot);
      this._snapshot = newSnap;
      this._useSAB = false;
    }
  }

  async init(options = {}) {
    Object.assign(this.options, options);
    const module = await import('https://cdn.jsdelivr.net/npm/cannon-es@0.20.0/dist/cannon-es.js');
    this.CANNON = module;
    this._initPhysics(options.groundY ?? 0, options.iterations ?? 7, options.tolerance ?? 0.1);
  }

  _initPhysics(GROUND_Y, iterations = 5, tolerance) {
    const CANNON = this.CANNON;

    this._vecTemp1 = new this.CANNON.Vec3(0, 0, 0);
    this._v1 = new CANNON.Vec3();
    this._v2 = new CANNON.Vec3();
    this._q1 = new CANNON.Quaternion();

    this.world = new CANNON.World();
    this.world.gravity.set(0, -this.options.gravity, 0);
    const solver = new CANNON.GSSolver();
    solver.iterations = iterations;
    solver.tolerance = tolerance;
    this.world.solver = solver;
    this.world.defaultContactMaterial.contactEquationStiffness = 1e6;
    this.world.defaultContactMaterial.contactEquationRelaxation = 10;
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = true;
    const groundShape = new CANNON.Box(
      new CANNON.Vec3(this.options.roundDimension, 1, this.options.roundDimension)
    );
    const groundBody = new CANNON.Body({mass: 0, shape: groundShape});
    groundBody.position.set(0, GROUND_Y, 0);
    groundBody.collisionFilterGroup = LAYER_WORLD;
    groundBody.collisionFilterMask = LAYER_BALL | LAYER_FLIPPER | LAYER_MOVING |
      SOFT_BODY_COLLISION_BITS;
    groundBody.name = 'ground';
    const idx = this.rigidBodies.length;
    this.rigidBodies.push(groundBody);
    this.bodyMap.set(groundBody, idx);
    this._allocBuffer(this.rigidBodies.length);
    if(this._snapshot) {
      const base = idx * FLOATS_PER_BODY;
      this._snapshot[base + 0] = 0;
      this._snapshot[base + 1] = 0;
      this._snapshot[base + 2] = 0;
    }
    this.world.addBody(groundBody);
    this.world.addEventListener('beginContact', (e) => {
      const b1Idx = this.bodyMap.get(e.bodyA);
      const b2Idx = this.bodyMap.get(e.bodyB);
      if(b1Idx !== undefined && b2Idx !== undefined) {
        const b1 = this.rigidBodies[b1Idx];
        const b2 = this.rigidBodies[b2Idx];
        if(!b1.name) b1.name = "NO_NAME";
        if(!b2.name) b2.name = "NO_NAME";
        const ni = e.contact?.ni;
        self.postMessage({
          cmd: "collision",
          body0Name: b1.name,
          body1Name: b2.name,
          normal: ni ? [ni.x, ni.y, ni.z] : null,
          manifold: null
        });
      }
    });
    this.restQuaternion = new CANNON.Quaternion();
    this.restQuaternion.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), -15);
    this.restQuaternion2 = new CANNON.Quaternion();
    this.restQuaternion2.setFromAxisAngle(new CANNON.Vec3(0, 1, 0), 15);
  }

  addBody(pOptions) {
    let body = null;
    switch(pOptions.geometry) {
      case 'SoftBody': return this._addSoftBody(pOptions);
      case 'Sphere': body = this._addSphere(pOptions); break;
      case 'Cube': body = this._addBox(pOptions); break;
      case 'Capsule': body = this._addCapsule(pOptions); break;
      case 'Cylinder': body = this._addCylinder(pOptions); break;
      case 'Cone': body = this._addCone(pOptions); break;
      case 'ConvexHull': body = this._addConvexHull(pOptions); break;
      case 'BvhMesh': body = this._addBvhMesh(pOptions); break;
      case 'Chain': body = this._createChain(pOptions); break;
      case 'Cloth': body = this._addCloth(pOptions); break;
      case 'Heightfield': body = this._addHeightfield(pOptions); break;
      default: return -1;
    }
    return body ? this.rigidBodies.length - 1 : -1;
  }

  addVehicle(pOptions) {
    const CANNON = this.CANNON;
    const cfg = pOptions.vehicle || {};
    const s = pOptions.scale || [1, 0.5, 2];
    const chassisShape = new CANNON.Box(new CANNON.Vec3(s[0], s[1], s[2]));
    const chassis = this._createBody({
      ...pOptions,
      geometry: 'Cube',
      mass: pOptions.mass ?? 800
    }, chassisShape);
    chassis.allowSleep = false;
    chassis.wakeUp();
    chassis.angularDamping = cfg.angularDamping ?? 0.35;
    chassis.linearDamping = cfg.linearDamping ?? 0.05;
    const chassisIdx = this.rigidBodies.length - 1;

    const vehicle = new CANNON.RaycastVehicle({
      chassisBody: chassis,
      indexRightAxis: 0,
      indexUpAxis: 1,
      indexForwardAxis: 2
    });
    const radius = cfg.wheelRadius ?? 0.5;
    const rest = cfg.suspensionRestLength ?? 0.6;
    const wx = s[0] * 0.9, wy = cfg.wheelConnectionY ?? -s[1] * 0.9, wz = s[2] * 0.7;
    const wheels = cfg.wheels ?? [
      {pos: [wx, wy, wz], front: true},
      {pos: [-wx, wy, wz], front: true},
      {pos: [wx, wy, -wz], front: false},
      {pos: [-wx, wy, -wz], front: false}
    ];
    const frontIdx = [], rearIdx = [];
    for(let i = 0;i < wheels.length;i++) {
      const wheel = wheels[i];
      vehicle.addWheel({
        chassisConnectionPointLocal: new CANNON.Vec3(wheel.pos[0], wheel.pos[1], wheel.pos[2]),
        isFrontWheel: !!wheel.front,
        directionLocal: new CANNON.Vec3(0, -1, 0),
        axleLocal: new CANNON.Vec3(-1, 0, 0),
        radius: wheel.radius ?? radius,
        suspensionStiffness: cfg.suspensionStiffness ?? 30,
        suspensionRestLength: wheel.suspensionRestLength ?? rest,
        frictionSlip: cfg.frictionSlip ?? 5,
        dampingRelaxation: cfg.dampingRelaxation ?? 2.3,
        dampingCompression: cfg.dampingCompression ?? 4.4,
        maxSuspensionForce: cfg.maxSuspensionForce ?? 100000,
        rollInfluence: cfg.rollInfluence ?? 0.01,
        maxSuspensionTravel: cfg.maxSuspensionTravel ?? 1,
        customSlidingRotationalSpeed: cfg.customSlidingRotationalSpeed ?? -30,
        useCustomSlidingRotationalSpeed: cfg.useCustomSlidingRotationalSpeed ?? true
      });
      (wheel.front ? frontIdx : rearIdx).push(i);
    }
    const driveIdx = cfg.allWheelDrive ? wheels.map((_, i) => i) : rearIdx;
    vehicle.addToWorld(this.world);

    const wheelStart = this.rigidBodies.length;
    for(let i = 0;i < wheels.length;i++) this.rigidBodies.push(null);
    this._allocBuffer(this.rigidBodies.length);

    const vid = this.vehicles.length;
    this.vehicles.push({
      vehicle,
      chassisIdx,
      wheelStart,
      count: wheels.length,
      frontIdx,
      rearIdx: driveIdx,
      maxAngularSpeed: cfg.maxAngularSpeed ?? 0,
      spinDamping: cfg.spinDamping ?? 0.9
    });
    return {idx: chassisIdx, vid, wheelStart, count: wheels.length, sab: this._useSAB ? this._sab : undefined};
  }

  vehicleControl(vid, engine = 0, steering = 0, brake = 0) {
    const v = this.vehicles[vid];
    if(!v) return;
    for(const i of v.frontIdx) v.vehicle.setSteeringValue(steering, i);
    for(const i of v.rearIdx) v.vehicle.applyEngineForce(engine, i);
    for(let i = 0;i < v.count;i++) v.vehicle.setBrake(brake, i);
    this.rigidBodies[v.chassisIdx]?.wakeUp();
  }

  resetVehicle(vid, position, yawDeg = 180) {
    const v = this.vehicles[vid];
    if(!v) return;
    const chassis = this.rigidBodies[v.chassisIdx];
    if(!chassis) return;
    chassis.position.set(position?.x ?? 0, position?.y ?? 10, position?.z ?? 0);
    chassis.quaternion.setFromEuler(0, degToRad(yawDeg), 0);
    chassis.velocity.set(0, 0, 0);
    chassis.angularVelocity.set(0, 0, 0);
    chassis.force.set(0, 0, 0);
    chassis.torque.set(0, 0, 0);
    chassis.aabbNeedsUpdate = true;
    chassis.wakeUp();
    if(v.vehicle) {
      for(let i = 0;i < v.count;i++) {
        v.vehicle.setBrake(0, i);
        v.vehicle.applyEngineForce(0, i);
        v.vehicle.updateWheelTransform(i);
      }
    }
  }

  applyVehicleBoost(vid, ix, iy, iz, maxSpeed = 62) {
    const v = this.vehicles[vid];
    if(!v) return;
    const chassis = this.rigidBodies[v.chassisIdx];
    if(!chassis) return;
    const vel = chassis.velocity;
    const speed = Math.hypot(vel.x, vel.y, vel.z);
    if(speed < maxSpeed) {
      this._v1.set(ix, iy, iz);
      // cannon-es applyImpulse takes a point RELATIVE to the body center, not world position.
      this._v2.set(0, 0, 0);
      chassis.applyImpulse(this._v1, this._v2);
      chassis.wakeUp();
    }
  }

  getVehicleSpeed(vid, msgID) {
    const v = this.vehicles[vid];
    self.postMessage({
      cmd: 'getVehicleSpeed',
      id: msgID,
      speed: v ? v.vehicle.currentVehicleSpeedKmHour : 0
    });
  }

  _writeVehicleWheels(snap) {
    for(const v of this.vehicles) {
      for(let i = 0;i < v.count;i++) {
        v.vehicle.updateWheelTransform(i);
        const transform = v.vehicle.wheelInfos[i].worldTransform;
        const p = transform.position, q = transform.quaternion;
        const base = (v.wheelStart + i) * FLOATS_PER_BODY;
        snap[base + 0] = p.x; snap[base + 1] = p.y; snap[base + 2] = p.z;
        snap[base + 3] = q.x; snap[base + 4] = q.y; snap[base + 5] = q.z; snap[base + 6] = q.w;
        snap[base + 7] = 1;
      }
    }
  }

  _registerBody(cannonBody, pOptions, deferAlloc = false) {
    cannonBody.name = pOptions.name;
    const idx = this.rigidBodies.length;
    this.rigidBodies.push(cannonBody);
    this.bodyMap.set(cannonBody, idx);
    this._allocBuffer(this.rigidBodies.length);
    if(this._snapshot) {
      const base = idx * FLOATS_PER_BODY;
      this._snapshot[base + 0] = pOptions.position?.x ?? 0;
      this._snapshot[base + 1] = pOptions.position?.y ?? 0;
      this._snapshot[base + 2] = pOptions.position?.z ?? 0;
    }
    return cannonBody;
  }

  _createBody(pOptions, shape) {
    const CANNON = this.CANNON;
    const pos = pOptions.position || {x: 0, y: 0, z: 0};
    const rot = pOptions.rotation || {x: 0, y: 0, z: 0};
    const rx = degToRad(rot.x || 0);
    const ry = degToRad(rot.y || 0);
    const rz = degToRad(rot.z || 0);

    const quat = new CANNON.Quaternion();
    quat.setFromEuler(rx, ry, rz);
    const isKinematic = pOptions.kinematic || pOptions.state === 4;
    const mass = isKinematic ? 0 : (pOptions.mass !== 0 ? (pOptions.mass || 1) : 0);
    const group = pOptions.group ?? 2;
    const mask = pOptions.mask ?? -1;

    const bodyOptions = {
      mass: mass,
      type: isKinematic ? CANNON.Body.KINEMATIC : (mass === 0 ? CANNON.Body.STATIC : CANNON.Body.DYNAMIC),
      shape: shape,
      collisionFilterGroup: group,
      collisionFilterMask: mask,
      allowSleep: !isKinematic
    };

    if(pOptions.restitution !== undefined || pOptions.friction !== undefined) {
      bodyOptions.material = this._getMaterial(pOptions.friction, pOptions.restitution);
    }

    const body = new CANNON.Body(bodyOptions);
    if(pOptions.sensor) body.isSensor = true;
    body.position.set(pos.x, pos.y, pos.z);
    body.quaternion.copy(quat);
    body.isKinematic = isKinematic;
    body.allowSleep = !isKinematic;
    body.sleepSpeedLimit = 0.1;
    body.sleepTimeLimit = 0.5;
    body.angularDamping = 0.5;
    body.linearDamping = 0.8;
    if(isKinematic) body.wakeUp();
    this.world.addBody(body);
    this.world.broadphase.dirty = true;
    this.world.broadphase.needsUpdate = true;
    return this._registerBody(body, pOptions);
  }

  _addSphere(pOptions) {
    const shape = new this.CANNON.Sphere(pOptions.scale[0]);
    return this._createBody(pOptions, shape);
  }

  _addBox(pOptions) {
    const shape = new this.CANNON.Box(new this.CANNON.Vec3(
      pOptions.scale[0],
      pOptions.scale[1],
      pOptions.scale[2]));
    return this._createBody(pOptions, shape);
  }

  _addCapsule(pOptions) {
    const CANNON = this.CANNON;
    const halfHeight = (pOptions.height || 1) * 0.5;
    const radius = pOptions.radius || 1;
    const body = new CANNON.Body({mass: pOptions.mass || 1});
    body.addShape(new CANNON.Sphere(radius), new CANNON.Vec3(0, halfHeight, 0));
    body.addShape(new CANNON.Sphere(radius), new CANNON.Vec3(0, -halfHeight, 0));
    body.addShape(new CANNON.Cylinder(radius, radius, halfHeight * 2, 8), new CANNON.Vec3(0, 0, 0));
    const pos = pOptions.position || {x: 0, y: 0, z: 0};
    body.position.set(pos.x, pos.y, pos.z);
    this.world.addBody(body);
    return this._registerBody(body, pOptions);
  }

  _addCylinder(pOptions) {
    const CANNON = this.CANNON;
    const halfHeight = pOptions.scale ? pOptions.scale[1] : (pOptions.height || 2) * 0.5;
    const radius = pOptions.scale ? pOptions.scale[0] : (pOptions.radius || 1);
    const shape = new CANNON.Cylinder(radius, radius, halfHeight * 2, 8);
    return this._createBody(pOptions, shape);
  }

  _addCone(pOptions) {
    const CANNON = this.CANNON;
    const segments = 16;
    const verts = buildConeVerts(pOptions.radius, pOptions.height, segments);
    const vertices = [];
    for(let i = 0;i < verts.length;i += 3) {
      vertices.push(new CANNON.Vec3(verts[i], verts[i + 1], verts[i + 2]));
    }
    const faces = [];
    const tipIndex = segments;
    for(let i = 0;i < segments;i++) {
      const next = (i + 1) % segments;
      faces.push([next, i, tipIndex]);
    }
    for(let i = 1;i < segments - 1;i++) {
      faces.push([0, i, i + 1]);
    }
    const shape = new CANNON.ConvexPolyhedron({vertices, faces});
    shape.computeNormals();
    return this._createBody(pOptions, shape);
  }

  _addConvexHull(pOptions) {
    const CANNON = this.CANNON;
    const v = pOptions.vertices;
    const idx = pOptions.indices;
    const [sx, sy, sz] = pOptions.scale ?? [1, 1, 1];
    const scaled = [];
    for(let i = 0;i < v.length;i += 3) {
      scaled.push(v[i] * sx, v[i + 1] * sy, v[i + 2] * sz);
    }
    const vertCount = Math.floor(scaled.length / 3);
    const triIndices = (idx && idx.length >= 3)
      ? Array.from(idx)
      : Array.from({length: vertCount - (vertCount % 3)}, (_, i) => i);

    if((pOptions.mass ?? 0) === 0 && triIndices.length >= 3) {
      const shape = new CANNON.Trimesh(scaled, triIndices);
      return this._createBody({...pOptions, mass: 0}, shape);
    }

    const vertices = [];
    for(let i = 0;i < scaled.length;i += 3) {
      vertices.push(new CANNON.Vec3(scaled[i], scaled[i + 1], scaled[i + 2]));
    }
    const faces = [];
    for(let i = 0;i + 2 < triIndices.length;i += 3) {
      faces.push([triIndices[i], triIndices[i + 1], triIndices[i + 2]]);
    }
    const shape = new CANNON.ConvexPolyhedron({vertices, faces});
    return this._createBody(pOptions, shape);
  }

  _addBvhMesh(pOptions) {
    const CANNON = this.CANNON;
    const v = pOptions.vertices;
    const idx = pOptions.indices;
    const [sx, sy, sz] = pOptions.scale ?? [1, 1, 1];
    const vertices = [];
    for(let i = 0;i < v.length;i += 3) {
      vertices.push(v[i] * sx, v[i + 1] * sy, v[i + 2] * sz);
    }
    const indices = [];
    for(let i = 0;i < idx.length;i += 3) {
      indices.push([idx[i], idx[i + 1], idx[i + 2]]);
    }
    const shape = new CANNON.Trimesh(vertices, indices);
    const body = new CANNON.Body({mass: 0});
    body.addShape(shape);
    const pos = pOptions.position || {x: 0, y: 0, z: 0};
    body.position.set(pos.x, pos.y, pos.z);
    this.world.addBody(body);
    return this._registerBody(body, pOptions);
  }

  _buildHeightfieldBody(pOptions) {
    const CANNON = this.CANNON;
    const {heightData, columns, rows} = pOptions;
    const elementSize = pOptions.elementSize ?? 1;
    if(!(heightData instanceof Float32Array) || !Number.isInteger(columns) ||
      !Number.isInteger(rows) || columns < 2 || rows < 2 ||
      heightData.length !== columns * rows || !Number.isFinite(elementSize) || elementSize <= 0) {
      throw new TypeError('Invalid Cannon heightfield data or dimensions');
    }

    // cannon-es Heightfield uses local XY as its grid and local Z as elevation.
    // Rotate it into the engine's Y-up world, and reverse rows so +local Y maps to +world Z.
    const data = new Array(columns);
    for(let x = 0;x < columns;x++) {
      data[x] = new Array(rows);
      for(let z = 0;z < rows;z++) {
        data[x][z] = heightData[(rows - 1 - z) * columns + x];
      }
    }

    const shape = new CANNON.Heightfield(data, {elementSize});
    const body = new CANNON.Body({
      mass: 0,
      collisionFilterGroup: pOptions.group ?? LAYER_WORLD,
      collisionFilterMask: pOptions.mask ?? -1
    });
    const orientation = new CANNON.Quaternion();
    orientation.setFromAxisAngle(new CANNON.Vec3(1, 0, 0), -Math.PI / 2);
    const pos = pOptions.position || {x: 0, y: 0, z: 0};
    const width = (columns - 1) * elementSize;
    const depth = (rows - 1) * elementSize;

    // Keep the rigid-body origin at the procedural mesh origin.
    body.addShape(
      shape,
      new CANNON.Vec3(-width * 0.5, 0, depth * 0.5),
      orientation
    );
    body.position.set(pos.x, pos.y, pos.z);
    body.name = pOptions.name || 'heightfield';

    if(pOptions.friction !== undefined) {
      body.material = this._getMaterial(pOptions.friction, pOptions.restitution ?? 0);
    }
    return body;
  }

  _addHeightfield(pOptions) {
    const body = this._buildHeightfieldBody(pOptions);
    this.world.addBody(body);
    this.world.broadphase.dirty = true;
    this.world.broadphase.needsUpdate = true;
    return this._registerBody(body, pOptions);
  }

  replaceHeightfield(idx, pOptions) {
    if(!Number.isInteger(idx) || idx < 0 || idx >= this.rigidBodies.length) {
      return -1;
    }
    const oldBody = this.rigidBodies[idx];
    if(oldBody) {
      this.world.removeBody(oldBody);
      this.bodyMap.delete(oldBody);
    }
    let body;
    try {
      body = this._buildHeightfieldBody(pOptions);
    } catch(error) {
      console.error('[cannon-worker] replaceHeightfield failed:', error);
      this.rigidBodies[idx] = null;
      return -1;
    }
    this.world.addBody(body);
    this.world.broadphase.dirty = true;
    this.world.broadphase.needsUpdate = true;
    this.rigidBodies[idx] = body;
    this.bodyMap.set(body, idx);
    if(this._snapshot) {
      const base = idx * FLOATS_PER_BODY;
      this._snapshot[base + 0] = body.position.x;
      this._snapshot[base + 1] = body.position.y;
      this._snapshot[base + 2] = body.position.z;
    }
    return idx;
  }

  _addCloth(pOptions) {
    const CANNON = this.CANNON;
    const nx = pOptions.nx || 10;
    const ny = pOptions.ny || 10;
    const width = pOptions.width || 5;
    const height = pOptions.height || 5;
    const spacingX = width / nx;
    const spacingY = height / ny;
    const particleMass = (pOptions.mass || 1) / ((nx + 1) * (ny + 1));
    const radius = pOptions.radius || 0.05;

    this._clothGroupCount = (this._clothGroupCount || 0) + 1;
    const clothGroup = 1 << (8 + (this._clothGroupCount % 20));

    const particles = [];
    const pos = pOptions.position || {x: 0, y: 0, z: 0};
    const pinTop = pOptions.pinTop !== false;

    // Record the starting index for this cloth block
    const startIndex = this.rigidBodies.length;

    for(let y = 0;y <= ny;y++) {
      for(let x = 0;x <= nx;x++) {
        const px = pos.x + (x - nx / 2) * spacingX;
        const py = pos.y + (ny / 2 - y) * spacingY;
        const pz = pos.z;

        const isPinned = (pinTop && y === 0) || (pOptions.pinnedIndices && pOptions.pinnedIndices.includes(y * (nx + 1) + x));
        const mass = isPinned ? 0 : particleMass;

        const shape = new CANNON.Sphere(radius);
        const body = new CANNON.Body({
          mass: mass,
          shape: shape,
          linearDamping: pOptions.linearDamping ?? 0.4,
          angularDamping: pOptions.angularDamping ?? 0.4
        });

        body.position.set(px, py, pz);
        // body.collisionFilterGroup = pOptions.group ?? LAYER_MOVING;
        // body.collisionFilterMask = pOptions.mask ?? -1;
        body.collisionFilterGroup = clothGroup;
        body.collisionFilterMask = (pOptions.mask ?? -1) & ~clothGroup;

        this.world.addBody(body);
        this._registerBody(body, {
          name: pOptions.name ? `${pOptions.name}_${x}_${y}` : `cloth_${x}_${y}`,
          position: {x: px, y: py, z: pz}
        });

        particles.push(body);
      }
    }

    // Constraints setup (same as before)...
    for(let y = 0;y <= ny;y++) {
      for(let x = 0;x <= nx;x++) {
        const bodyA = particles[y * (nx + 1) + x];

        if(x < nx) {
          const bodyB = particles[y * (nx + 1) + (x + 1)];
          const constraint = new CANNON.DistanceConstraint(bodyA, bodyB, spacingX);
          this.world.addConstraint(constraint);
          this.constraints.push(constraint);
        }

        if(y < ny) {
          const bodyB = particles[(y + 1) * (nx + 1) + x];
          const constraint = new CANNON.DistanceConstraint(bodyA, bodyB, spacingY);
          this.world.addConstraint(constraint);
          this.constraints.push(constraint);
        }

        if(pOptions.shear && x < nx && y < ny) {
          const bodyB = particles[(y + 1) * (nx + 1) + (x + 1)];
          const dist = Math.sqrt(spacingX * spacingX + spacingY * spacingY);
          const constraint = new CANNON.DistanceConstraint(bodyA, bodyB, dist);
          this.world.addConstraint(constraint);
          this.constraints.push(constraint);
        }
      }
    }

    this.world.broadphase.dirty = true;
    this.world.broadphase.needsUpdate = true;
    const positions = new Float32Array(particles.length * 3);
    this.cloths.push({startIndex, nx, ny, count: particles.length, positions, packet: {startIndex, positions}});
    // console.log('worker cloths: ', this.cloths)
    return startIndex;
  }

  applyClothForce(startIndex, x, y, z) {
    const c = this.cloths.find(c => c.startIndex === startIndex);
    if(!c) return;
    this._v1.set(x, y, z);
    this._v2.set(0, 0, 0);
    for(let i = 0;i < c.count;i++) {
      const b = this.rigidBodies[c.startIndex + i];
      if(b.mass > 0) b.applyImpulse(this._v1, this._v2);
    }
  }

  applyImpulse(idx, x, y, z) {
    const b = this.rigidBodies[idx];
    if(b) {
      this._v1.set(x, y, z);
      this._v2.set(0, 0, 0);
      b.applyImpulse(this._v1, this._v2);
    }
  }

  applyTorque(idx, x, y, z) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.angularVelocity.x += x;
      b.angularVelocity.y += y;
      b.angularVelocity.z += z;
    }
  }

  shootBody(idx, lx, ly, lz, ax, ay, az) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.wakeUp();
      b.velocity.set(lx, ly, lz);
      b.angularVelocity.set(ax, ay, az);
    }
  }

  setLinearVelocity(idx, x, y, z) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.velocity.set(x, y, z);
    }
  }

  setBodyAngularVelocity(idx, x, y, z) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.angularVelocity.set(x, y, z);
    }
  }

  setActivationState(idx, state) {
    const b = this.rigidBodies[idx];
    if(b && state === 1) {
      b.wakeUp();
    }
  }

  activate(idx, force) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.wakeUp();
    }
  }

  setDamping(idx, linear, angular) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.linearDamping = linear;
      b.angularDamping = angular;
    }
  }

  setRestitution(idx, s) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.restitution = s;
    }
  }

  setFriction(idx, s) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.friction = s;
    }
  }

  removeRigidBody(idx) {
    const b = this.rigidBodies[idx];
    if(!b) return;
    this.world.removeBody(b);
    this.bodyMap.delete(b);
    this.rigidBodies[idx] = null;
    for(let i = 0;i < this.constraints.length;i++) {
      const constraint = this.constraints[i];
      if(constraint && (constraint.bodyA === b || constraint.bodyB === b)) {
        this.world.removeConstraint(constraint);
        this.constraints[i] = null;
      }
    }
  }

  setGravity(x, y, z) {
    if(this.world) {
      this.world.gravity.set(x, y, z);
    }
  }

  setGravityScale(idx, scale) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.gravityScale = scale;
    }
  }

  setBodyTransform(idx, x, y, z) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.position.set(x, y, z);
      b.wakeUp();
    }
  }

  setKinematicTransform(idx, x, y, z) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.position.set(x, y, z);
      b.velocity.set(0, 0, 0);
      b.angularVelocity.set(0, 0, 0);
      b.aabbNeedsUpdate = true;
      b.wakeUp();
    }
  }

  setKinematicPose(idx, x, y, z, qx, qy, qz, qw = 1) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.position.set(x, y, z);
      b.quaternion.set(qx, qy, qz, qw);
      b.velocity.set(0, 0, 0);
      b.angularVelocity.set(0, 0, 0);
      b.aabbNeedsUpdate = true;
      b.wakeUp();
    }
  }

  setStaticTransform(idx, x, y, z, yawDeg = 0) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.position.set(x ?? 0, y ?? 0, z ?? 0);
      b.quaternion.setFromEuler(0, degToRad(yawDeg || 0), 0);
      b.velocity.set(0, 0, 0);
      b.angularVelocity.set(0, 0, 0);
      b.aabbNeedsUpdate = true;
      this.world.broadphase.dirty = true;
      this.world.broadphase.needsUpdate = true;
    }
  }

  clearBody(idx) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.velocity.set(0, 0, 0);
      b.angularVelocity.set(0, 0, 0);
    }
  }

  explode(idx, x, y, z, radius, strength) {
    const b = this.rigidBodies[idx];
    if(!b) return;

    const dx = b.position.x - x;
    const dy = b.position.y - y;
    const dz = b.position.z - z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    if(dist < radius && dist > 0) {
      const force = (1 - dist / radius) * strength;
      this.applyImpulse(idx, (dx / dist) * force, (dy / dist) * force, (dz / dist) * force);
    }
  }

  explodeAll(idxs, x, y, z, radius, strength) {
    for(const idx of idxs) {
      const b = this.rigidBodies[idx];
      if(!b) continue;

      const dx = b.position.x - x;
      const dy = b.position.y - y;
      const dz = b.position.z - z;
      const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

      if(dist < radius && dist > 0) {
        const force = (1 - dist / radius) * strength;
        this.applyImpulse(idx, (dx / dist) * force, (dy / dist) * force, (dz / dist) * force);
      }
    }
  }

  _nextSoftBit() {
    this._softBits = (this._softBits || 0) + 1;
    return 1 << (8 + (this._softBits % 20));
  }

  _addSoftBody(pOptions) {
    const CANNON = this.CANNON;
    if(!pOptions.vertices) {console.warn('[cannon] SoftBody needs vertices'); return -1;}

    const w = weldMesh(pOptions.vertices, pOptions.indices, pOptions.scale, pOptions.position, pOptions.nodeSpacing || 0);
    // ...
    const count = w.count;
    const mass = (pOptions.mass || 1) / count;
    // Cannon.Sphere requires a finite scalar radius. Mesh scale is a vec3
    // and must never be passed through as the particle collision radius.
    const requestedRadius = pOptions.radius;
    const defaultRadius = pOptions.nodeSpacing > 0 ? pOptions.nodeSpacing * 0.4 : 0.05;
    const radius = Number.isFinite(requestedRadius) && requestedRadius > 0
      ? requestedRadius
      : defaultRadius;
    const bit = this._nextSoftBit();
    const startIndex = this.rigidBodies.length;
    const P = w.nodePos;

    let cx = 0, cy = 0, cz = 0;
    for(let i = 0;i < count;i++) {cx += P[i * 3]; cy += P[i * 3 + 1]; cz += P[i * 3 + 2];}
    cx /= count; cy /= count; cz /= count;

    const nodes = [];
    for(let i = 0;i < count;i++) {
      const b = new CANNON.Body({
        mass, shape: new CANNON.Sphere(radius),
        collisionFilterGroup: bit, collisionFilterMask: ~bit,
        // SoftBody particles need stronger velocity damping to settle after
        // impact instead of oscillating for a long time. Keep it configurable.
        linearDamping: pOptions.linearDamping ?? 0.85,
        angularDamping: 0.4, allowSleep: false
        // allowSleep: true, 
        // // sleepSpeedLimit: 0.15, sleepTimeLimit: 1
      });
      b.position.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);

      this.world.addBody(b);
      this._registerBody(b, {name: `${pOptions.name}_${i}`, position: {x: P[i * 3], y: P[i * 3 + 1], z: P[i * 3 + 2]}}, true);
      nodes.push(b);




    }

    const E = w.edges;
    for(let e = 0;e < E.length;e += 2) {
      const a = nodes[E[e]], b = nodes[E[e + 1]];
      const c = new CANNON.DistanceConstraint(a, b, a.position.distanceTo(b.position));
      this.world.addConstraint(c);
      this.constraints.push(c);
    }

    if(pOptions.hub !== false) {
      const hub = new CANNON.Body({
        mass: mass * 2, shape: new CANNON.Sphere(radius),
        collisionFilterGroup: bit, collisionFilterMask: 0,
        linearDamping: pOptions.linearDamping ?? 0.85,
        allowSleep: false
      });
      hub.position.set(cx, cy, cz);
      this.world.addBody(hub);
      this._registerBody(hub, {name: `${pOptions.name}_hub`, position: {x: cx, y: cy, z: cz}}, true);
      for(const n of nodes) {
        const c = new CANNON.DistanceConstraint(hub, n, hub.position.distanceTo(n.position));
        this.world.addConstraint(c);
        this.constraints.push(c);
      }
    }

    this._allocBuffer(this.rigidBodies.length);
    this.world.broadphase.dirty = true;
    this.world.broadphase.needsUpdate = true;
    // this.cloths.push({startIndex, nx: 0, ny: 0, count, v2n: w.v2n});
    const positions = new Float32Array(count * 3);
    this.cloths.push({startIndex, nx: 0, ny: 0, count, v2n: w.v2n, offsets: w.offsets, positions, packet: {startIndex, positions}});
    return startIndex;
  }

  addHingeConstraint(idxA, idxB, opts, msgID) {
    const CANNON = this.CANNON;
    const bodyA = this.rigidBodies[idxA];
    const bodyB = this.rigidBodies[idxB];
    if(!bodyA || !bodyB) return;
    bodyA.velocity.set(0, 0, 0);
    bodyA.angularVelocity.set(0, 0, 0);
    bodyA.angularDamping = 0.9;
    bodyA.linearDamping = 0.2;
    const constraint = new CANNON.PointToPointConstraint(
      bodyA,
      new CANNON.Vec3(0, 0, 0),
      bodyB,
      new CANNON.Vec3(0, 0, 0),
      {
        collideConnected: false
      }
    );
    this.world.addConstraint(constraint);
    this.constraints.push(constraint);
    self.postMessage({cmd: 'constraintAdded', id: msgID, idx: this.constraints.length - 1});
  }

  enableAngularMotor(idx, enable, targetVel, maxTorque) {
    const c = this.constraints[idx];
    if(!c || !c.enableMotor) return;
    if(enable) {
      c.enableMotor();
    } else {
      c.bodyA.quaternion.copy(this.restQuaternion2);
      c.disableMotor();
    }
    c.setMotorSpeed(targetVel);
    if(maxTorque != null) c.setMotorMaxForce(maxTorque);
  }

  getPosition(idx, msgID) {
    const body = this.rigidBodies[idx];
    if(!body) {
      self.postMessage({cmd: 'getPosition', id: msgID, position: null});
      return;
    }
    const pos = body.position;
    self.postMessage({
      cmd: 'getPosition',
      id: msgID,
      position: {x: pos.x, y: pos.y, z: pos.z}
    });
  }

  getQuaternion(idx, msgID) {
    const body = this.rigidBodies[idx];
    if(!body) {
      self.postMessage({cmd: 'getQuaternion', id: msgID, position: null});
      return;
    }
    const r = body.quaternion;
    self.postMessage({
      cmd: 'getQuaternion',
      id: msgID,
      quaternion: {x: r.x, y: r.y, z: r.z, w: r.w}
    });
  }

  getDiceFace(idx, msgID) {
    const body = this.rigidBodies[idx];
    const q = body.quaternion;

    const faces = [
      {face: 5, v: [0, 1, 0]},
      {face: 3, v: [0, -1, 0]},
      {face: 2, v: [1, 0, 0]},
      {face: 6, v: [-1, 0, 0]},
      {face: 1, v: [0, 0, 1]},
      {face: 4, v: [0, 0, -1]}
    ];

    let maxDot = -Infinity;
    let bestFace = 1;

    for(const f of faces) {
      const [vx, vy, vz] = f.v;
      const tx = 2 * (q.y * vz - q.z * vy);
      const ty = 2 * (q.z * vx - q.x * vz);
      const tz = 2 * (q.x * vy - q.y * vx);
      const rx = vx + q.w * tx + (q.y * tz - q.z * ty);
      const ry = vy + q.w * ty + (q.z * tx - q.x * tz);

      if(ry > maxDot) {
        maxDot = ry;
        bestFace = f.face;
      }
    }

    self.postMessage({
      cmd: 'getDiceFace',
      id: msgID,
      face: bestFace
    });
  }

  createChain(ids, size = 0.5, marginSpace = 0.05) {
    const CANNON = this.CANNON;
    const space = marginSpace * size;
    for(let i = 1;i < ids.length;i++) {
      const bodyA = this.rigidBodies[ids[i]];
      const bodyB = this.rigidBodies[ids[i - 1]];
      if(!bodyA || !bodyB) continue;
      const c1 = new CANNON.PointToPointConstraint(
        bodyA, new CANNON.Vec3(-size, size + space, 0),
        bodyB, new CANNON.Vec3(-size, -size - space, 0)
      );
      const c2 = new CANNON.PointToPointConstraint(
        bodyA, new CANNON.Vec3(size, size + space, 0),
        bodyB, new CANNON.Vec3(size, -size - space, 0)
      );
      this.world.addConstraint(c1);
      this.world.addConstraint(c2);
      this.constraints.push(c1, c2);
    }
    const anchor = this.rigidBodies[ids[0]];
    if(anchor) {
      anchor.mass = 0;
      anchor.type = CANNON.Body.STATIC;
      anchor.updateMassProperties();
      anchor.velocity.set(0, 0, 0);
      anchor.angularVelocity.set(0, 0, 0);
    }
  }

  createBoundedSpace(ids, pos, size) {
    const CANNON = this.CANNON;
    const wallGroup = 1 << (this._boundedSpaceCount || 0);
    this._boundedSpaceCount = (this._boundedSpaceCount || 0) + 1;
    const wallThickness = 0.6;

    const addWall = (sx, sy, sz, px, py, pz) => {
      const shape = new CANNON.Box(new CANNON.Vec3(sx * 0.5, sy * 0.5, sz * 0.5));
      const body = new CANNON.Body({mass: 0, shape});
      body.position.set(pos.x + px, pos.y + py, pos.z + pz);
      body.collisionFilterGroup |= wallGroup;
      body.collisionFilterMask |= wallGroup;
      this.world.addBody(body);
      return body;
    };

    addWall(size.x * 2, wallThickness, size.z * 2, 0, -size.y, 0);
    addWall(wallThickness, size.y * 2, size.z * 2, -size.x, 0, 0);
    addWall(wallThickness, size.y * 2, size.z * 2, size.x, 0, 0);
    addWall(size.x * 2, size.y * 2, wallThickness, 0, 0, -size.z);
    addWall(size.x * 2, size.y * 2, wallThickness, 0, 0, size.z);

    ids.forEach(id => {
      const body = this.rigidBodies[id];
      if(!body) return;
      body.collisionFilterGroup |= wallGroup;
      body.collisionFilterMask |= wallGroup;
    });
  }

  shake(ids, strength = 5) {
    ids.forEach(id => {
      const body = this.rigidBodies[id];
      if(!body) return;
      body.applyImpulse(
        new this.CANNON.Vec3(
          (Math.random() - 0.5) * strength,
          (Math.random() - 0.5) * strength,
          (Math.random() - 0.5) * strength
        ),
        body.position
      );
    });
  }

  lotteryMachineShake(ids, strength = 5) {
    ids.forEach(id => {
      const body = this.rigidBodies[id];
      if(!body) return;
      const force = new this.CANNON.Vec3(
        (Math.random() - 0.5) * 2,
        Math.random() * 2,
        (Math.random() - 0.5) * 2
      );
      body.applyForce(force, body.position);
    });
  }

  getBodyState(idx, msgID) {
    const body = this.rigidBodies[idx];
    if(!body) { self.postMessage({cmd: 'getBodyState', id: msgID, state: null}); return; }
    self.postMessage({cmd: 'getBodyState', id: msgID, state: {
      position: {x: body.position.x, y: body.position.y, z: body.position.z},
      quaternion: {x: body.quaternion.x, y: body.quaternion.y, z: body.quaternion.z, w: body.quaternion.w},
      linearVelocity: {x: body.velocity.x, y: body.velocity.y, z: body.velocity.z},
      angularVelocity: {x: body.angularVelocity.x, y: body.angularVelocity.y, z: body.angularVelocity.z},
      sleeping: body.sleepState === 2
    }});
  }

  setKinematicRotation(idx, x, y, z, w = 1) {
    const body = this.rigidBodies[idx];
    if(!body) return;
    body.quaternion.set(x, y, z, w);
    body.aabbNeedsUpdate = true;
    body.wakeUp();
  }

  isSleeping(idx, msgID) {
    const b = this.rigidBodies[idx];
    if(b) {
      if(b.sleepState === 2) {
        self.postMessage({cmd: 'isSleeping', id: msgID, isSleeping: true});
      } else {
        self.postMessage({cmd: 'isSleeping', id: msgID, isSleeping: false});
      }
    }
  }

  switchToKinematic(idx) {
    const b = this.rigidBodies[idx];
    if(b) {
      if(b.type !== this.CANNON.Body.KINEMATIC) b._beastDynamicMass = b.mass > 0 ? b.mass : 1;
      b.type = this.CANNON.Body.KINEMATIC;
      b.mass = 0;
      b.updateMassProperties();
      b.velocity.set(0, 0, 0);
      b.angularVelocity.set(0, 0, 0);
    }
  }

  switchToDinamic(idx) {
    const b = this.rigidBodies[idx];
    if(b) {
      b.type = this.CANNON.Body.DYNAMIC;
      b.mass = b._beastDynamicMass || 1;
      b.updateMassProperties();
      b.wakeUp();
    }
  }

  createSphereBoundary(ids, center, radius) {
    this.world.addEventListener('postStep', () => {
      ids.forEach(id => {
        const body = this.rigidBodies[id];
        if(!body) return;

        const dx = body.position.x - center.x;
        const dy = body.position.y - center.y;
        const dz = body.position.z - center.z;

        const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

        if(dist > radius) {
          const nx = dx / dist;
          const ny = dy / dist;
          const nz = dz / dist;

          body.position.set(
            center.x + nx * radius,
            center.y + ny * radius,
            center.z + nz * radius
          );
        }
      });
    });
  }

  step() {
    if(!this.world) return;
    for(let i = 0;i < this.speedUp;i++) {
      this.world.step(1 / 60);
    }
    for(const v of this.vehicles) {
      if(v.maxAngularSpeed > 0) {
        const chassis = this.rigidBodies[v.chassisIdx];
        if(chassis) {
          const av = chassis.angularVelocity;
          const mag = Math.hypot(av.x, av.y, av.z);
          if(mag > v.maxAngularSpeed) {
            const s = v.maxAngularSpeed / mag;
            av.set(av.x * s, av.y * s, av.z * s);
          }
        }
      }
    }
    const snap = this._snapshot;
    if(!snap) return;
    const count = this.rigidBodies.length;
    for(let i = 0;i < count;i++) {
      const base = i * FLOATS_PER_BODY;
      const body = this.rigidBodies[i];
      if(!body) {snap[base + 7] = 0; continue;}
      if(body.sleepState === 2) {
        snap[base + 7] = 0;
        continue;
      }
      snap[base + 0] = body.position.x;
      snap[base + 1] = body.position.y;
      snap[base + 2] = body.position.z;
      snap[base + 3] = body.quaternion.x;
      snap[base + 4] = body.quaternion.y;
      snap[base + 5] = body.quaternion.z;
      snap[base + 6] = body.quaternion.w;
      snap[base + 7] = 1;
    }

    this._writeVehicleWheels(snap);

    this.clothDataPackets.length = 0;
    if(this.cloths) {
      for(const cloth of this.cloths) {
        const positions = cloth.positions;
        for(let i = 0;i < cloth.count;i++) {
          const body = this.rigidBodies[cloth.startIndex + i];
          const offset = i * 3;
          if(!body) {positions[offset] = positions[offset + 1] = positions[offset + 2] = 0; continue;}
          positions[offset] = body.position.x;
          positions[offset + 1] = body.position.y;
          positions[offset + 2] = body.position.z;
        }
        this.clothDataPackets.push(cloth.packet);
      }
    }
  }
}

const cannon = new MatrixCannon();

self.onmessage = async ({data}) => {
  const {cmd, id} = data;
  switch(cmd) {
    case 'init': {
      await cannon.init(data.options);
      self.postMessage({cmd: 'ready', id});
      break;
    }
    case 'addBody': {
      const idx = cannon.addBody(data.pOptions);
      const clothMeta = cannon.cloths?.find(c =>
        c.startIndex === idx ||
        (c.startIndex <= idx && idx < c.startIndex + c.count));

      self.postMessage({
        cmd: 'bodyAdded', id: data.id,
        idx: clothMeta ? clothMeta.startIndex : idx,
        count: clothMeta ? clothMeta.count : 1,
        nx: clothMeta ? clothMeta.nx : undefined,
        ny: clothMeta ? clothMeta.ny : undefined,
        vertexToNode: clothMeta ? clothMeta.v2n : undefined,
        vertexOffsets: clothMeta ? clothMeta.offsets : undefined
      });

      break;
    }
    case 'addVehicle': {
      const result = cannon.addVehicle(data.pOptions);
      self.postMessage({cmd: 'vehicleAdded', id, ...result});
      break;
    }
    case 'vehicleControl':
      cannon.vehicleControl(data.vid, data.engine, data.steering, data.brake);
      break;
    case 'resetVehicle':
      cannon.resetVehicle(data.vid, data.position, data.yawDeg);
      break;
    case 'applyVehicleBoost':
      cannon.applyVehicleBoost(data.vid, data.ix, data.iy, data.iz, data.maxSpeed);
      break;
    case 'replaceHeightfield': {
      const rIdx = cannon.replaceHeightfield(data.idx, data.pOptions);
      self.postMessage({cmd: 'heightfieldReplaced', id, idx: rIdx});
      break;
    }
    case 'getVehicleSpeed':
      cannon.getVehicleSpeed(data.vid, id);
      break;
    case 'step': {
      cannon.step();
      if(cannon._snapshot) {
        // Never expose the worker's live physics buffer to the render thread.
        // With SharedArrayBuffer, the worker could overwrite positions/quaternions
        // while PhysicsBridge._syncToObjects() is reading them, causing one-frame
        // transform jumps. Send an immutable per-step snapshot instead.
        const copy = cannon._snapshot.slice();
        self.postMessage({cmd: 'snapshot', snap: copy, clothPackets: cannon.clothDataPackets}, [copy.buffer]);
      }
      break;
    }
    case 'applyImpulse': cannon.applyImpulse(data.idx, data.x, data.y, data.z); break;
    case 'shootBody': cannon.shootBody(data.idx, data.lx, data.ly, data.lz, data.ax, data.ay, data.az); break;
    case 'setActivationState': cannon.setActivationState(data.idx, data.s); break;
    case 'activate': cannon.activate(data.idx, data.s); break;
    case 'setDamping': cannon.setDamping(data.idx, data.l, data.a); break;
    case 'setRestitution': cannon.setRestitution(data.idx, data.s); break;
    case 'setFriction': cannon.setFriction(data.idx, data.s); break;
    case 'applyTorque': cannon.applyTorque(data.idx, data.x, data.y, data.z); break;
    case 'setLinearVelocity': cannon.setLinearVelocity(data.idx, data.x, data.y, data.z); break;
    case 'setBodyAngularVelocity': cannon.setBodyAngularVelocity(data.idx, data.x, data.y, data.z); break;
    case 'setKinematicRotation': cannon.setKinematicRotation(data.idx, data.x, data.y, data.z, data.w); break;
    case 'setKinematicTransform': cannon.setKinematicTransform(data.idx, data.x, data.y, data.z); break;
    case 'setKinematicPose': cannon.setKinematicPose(data.idx, data.x, data.y, data.z, data.qx, data.qy, data.qz, data.qw); break;
    case 'setStaticTransform': cannon.setStaticTransform(data.idx, data.x, data.y, data.z, data.yawDeg ?? 0); break;
    case 'setGravity': cannon.setGravity(data.x, data.y, data.z); break;
    case 'addHingeConstraint': cannon.addHingeConstraint(data.idxA, data.idxB, data.options, data.id); break;
    case 'enableAngularMotor': cannon.enableAngularMotor(data.constraintIdx, data.enable, data.targetVelocity, data.maxMotorImpulse); break;
    case 'clearBody': cannon.clearBody(data.idx); break;
    case 'setBodyTransform': cannon.setBodyTransform(data.idx, data.x, data.y, data.z); break;
    case 'setGravityScale': cannon.setGravityScale(data.idx, data.scale); break;
    case 'explode': cannon.explode(data.idx, data.x, data.y, data.z, data.radius, data.strength); break;
    case 'explodeAll': cannon.explodeAll(data.idxs, data.x, data.y, data.z, data.radius, data.strength); break;
    case 'getPosition': cannon.getPosition(data.idx, data.id); break;
    case 'getQuaternion': cannon.getQuaternion(data.idx, data.id); break;
    case 'getDiceFace': cannon.getDiceFace(data.idx, data.id); break;
    case 'speedUpSimulation': cannon.speedUpSimulation(data.value); break;
    case 'setCollisionFlags': cannon.setCollisionFlags(data.idx, data.flags); break;
    case 'removeRigidBody': cannon.removeRigidBody(data.idx, data.flags); break;
    case 'createChain': cannon.createChain(data.ids, data.size, data.mass, data.marginSpace); break;
    case 'createBoundedSpace': cannon.createBoundedSpace(data.ids, data.pos, data.size); break;
    case 'createSphereBoundary': cannon.createSphereBoundary(data.idxs, data.pos, data.radius); break;
    case 'lotteryMachineShake': cannon.lotteryMachineShake(data.ids, data.strength); break;
    case 'getBodyState': cannon.getBodyState(data.idx, data.id); break;
    case 'isSleeping': cannon.isSleeping(data.idx, data.id); break;
    case 'switchToKinematic': cannon.switchToKinematic(data.idx); break;
    case 'switchToDinamic': cannon.switchToDinamic(data.idx); break;
    case 'applyClothForce': cannon.applyClothForce(data.startIndex, data.x, data.y, data.z); break;
  }
};