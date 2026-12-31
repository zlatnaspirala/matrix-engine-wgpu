importScripts('ammo.js');

const degToRad = d => d * (Math.PI / 180);
const radToDeg = r => r * (180 / Math.PI);
const FLOATS_PER_BODY = 8;

class MatrixAmmoWorker {
  constructor() {
    this.Ammo = null;
    this.dynamicsWorld = null;
    this.rigidBodies = [];
    this.speedUp = 1;
    this.speedUpSimulation = (v) => {this.speedUp = v;}
    this.maxSubSteps = 1;
    this.options = {roundDimensionX: 100, roundDimensionY: 100, gravity: -10};
    this._snapshot = null;
    this._useSAB = false;
    this._sab = null;
    this._trans = null;
    this._transform = null;
    this._origin = null;
    this._quat = null;
    this._axis = null;
    this._pivotsA = null;
    this._pivotsB = null;
    this.lastCollisionState = new Set();
    this._currentCollisions = new Set();
    this._keyColl = '';
    this.cloths = [];
    this.clothDataPackets = [];
    this.softBodies = [];
    this.softBodyDataPackets = [];
    this._heightfieldAllocations = []; // btHeightfieldTerrainShape keeps a pointer into Ammo.HEAPF32.
    this._heightfieldAllocationsByIdx = new Map();
    this._freeHeightfieldPtrs = new Map(); // byteLength -> number[] freelist when Ammo._free is absent
  }

  _allocHeightfieldBuffer(byteLength) {
    const Ammo = this.Ammo;
    const pool = this._freeHeightfieldPtrs?.get(byteLength);
    if(pool && pool.length > 0) {
      return pool.pop();
    }
    return Ammo._malloc(byteLength);
  }

  _releaseHeightfieldBuffer(ptr, byteLength) {
    if(!ptr) return;
    const Ammo = this.Ammo;
    if(typeof Ammo._free === 'function') {
      Ammo._free(ptr);
      return;
    }
    if(!this._freeHeightfieldPtrs) this._freeHeightfieldPtrs = new Map();
    let pool = this._freeHeightfieldPtrs.get(byteLength);
    if(!pool) {
      pool = [];
      this._freeHeightfieldPtrs.set(byteLength, pool);
    }
    pool.push(ptr);
  }

  async init(options = {}) {
    Object.assign(this.options, options);
    self.Ammo = await Ammo();
    this.Ammo = self.Ammo;
    this._trans = new Ammo.btTransform();
    this._transform = new Ammo.btTransform();
    this._transform2 = new Ammo.btTransform();
    this._zero = new Ammo.btVector3(0, 0, 0);
    this._origin = new Ammo.btVector3(0, 0, 0);
    this._quat = new Ammo.btQuaternion();
    this._axis = new Ammo.btVector3(0, 0, 0);
    this._origin2 = new Ammo.btVector3(0, 0, 0);
    this._origin3 = new Ammo.btVector3(0, 0, 0);
    this._pivotsA = new Ammo.btVector3(0, 0, 0);
    this._pivotsB = new Ammo.btVector3(0, 0, 0);
    this.inertia = new Ammo.btVector3(0, 0, 0);
    this._initPhysics(options.groundY ?? -1);
  }

  _initPhysics(GROUND_Y) {
    const Ammo = this.Ammo;
    // const cc = new Ammo.btDefaultCollisionConfiguration();
    // const dispatcher = new Ammo.btCollisionDispatcher(cc);
    // const broadphase = new Ammo.btDbvtBroadphase();
    // const solver = new Ammo.btSequentialImpulseConstraintSolver();
    // this.dynamicsWorld = new Ammo.btDiscreteDynamicsWorld(dispatcher, broadphase, solver, cc);
    const cc = new Ammo.btSoftBodyRigidBodyCollisionConfiguration();
    const dispatcher = new Ammo.btCollisionDispatcher(cc);
    const broadphase = new Ammo.btDbvtBroadphase();
    const solver = new Ammo.btSequentialImpulseConstraintSolver();
    this.softSolver = new Ammo.btDefaultSoftBodySolver();
    this.dynamicsWorld = new Ammo.btSoftRigidDynamicsWorld(dispatcher, broadphase, solver, cc, this.softSolver);
    const g = new Ammo.btVector3(0, this.options.gravity, 0);
    this.dynamicsWorld.setGravity(g);
    this.dynamicsWorld.getWorldInfo().set_m_gravity(g);
    this.softHelpers = new Ammo.btSoftBodyHelpers();
    // Keep the soft-body world gravity aligned with the rigid-body world gravity.

    // Ground
    const groundShape = new Ammo.btBoxShape(
      new Ammo.btVector3(this.options.roundDimensionX, 1, this.options.roundDimensionY)
    );
    const groundTransform = new Ammo.btTransform();
    groundTransform.setIdentity();
    groundTransform.setOrigin(new Ammo.btVector3(0, GROUND_Y, 0));
    const groundBody = new Ammo.btRigidBody(
      new Ammo.btRigidBodyConstructionInfo(0, new Ammo.btDefaultMotionState(groundTransform), groundShape, new Ammo.btVector3(0, 0, 0))
    );
    groundBody.name = 'ground';
    const group = 1;
    const mask = -1;
    this.dynamicsWorld.addRigidBody(groundBody, group, mask);
    if(!this.ptrToName) this.ptrToName = new Map();
    this.ptrToName.set(Ammo.getPointer(groundBody), 'ground');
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

  addBody(pOptions) {
    const Ammo = this.Ammo;
    let body = null;
    switch(pOptions.geometry) {
      case 'Cloth': return this._addCloth(pOptions);
      case 'SoftBody': return this._addSoftBody(pOptions);
      case 'Sphere': body = this._addSphere(pOptions); break;
      case 'Cube': body = this._addBox(pOptions); break;
      case 'Capsule':
      case 'CapsuleX':
      case 'CapsuleZ': body = this._addCapsule(pOptions); break;
      case 'Cylinder':
      case 'CylinderX':
      case 'CylinderZ': body = this._addCylinder(pOptions); break;
      case 'Cone':
      case 'ConeX':
      case 'ConeZ': body = this._addCone(pOptions); break;
      case 'ConvexHull': body = this._addConvexHull(pOptions); break;
      case 'BvhMesh': body = this._addBvhMesh(pOptions); break;
      case 'StaticPlane': body = this._addStaticPlane(pOptions); break;
      case 'Heightfield': body = this._addHeightfield(pOptions); break;
      default:
        console.warn('[ammo-worker] unknown geometry:', pOptions.geometry);
        return -1;
    }
    if(!body) return -1;
    return this.rigidBodies.length - 1;
  }

  _applyBodyFlags(body, pOptions) {
    const CF_STATIC = 1;
    const CF_KINEMATIC = 2;
    body._beastDynamicMass = Number(pOptions.mass) > 0 ? Number(pOptions.mass) : (body._beastDynamicMass || 1);
    if(pOptions.mass === 0 && !pOptions.state) {
      body.setCollisionFlags(CF_STATIC);
      body.setActivationState(1);
      body.isKinematic = false;
      return;
    }
    if(pOptions.state === 4) {
      body.setCollisionFlags(CF_KINEMATIC);
      body.setMassProps(0, this._zero);
      body.updateInertiaTensor();
      body.setActivationState(4);
      body.isKinematic = true;
      return;
    }
    body.setCollisionFlags(0);
    body.setActivationState(1);
    body.isKinematic = false;
  }

  _registerBody(body, pOptions) {
    body.name = pOptions.name;
    const group = pOptions.group ?? 1;
    const mask = pOptions.mask ?? -1;
    this.dynamicsWorld.addRigidBody(body, group, mask);
    this.rigidBodies.push(body);
    if(!this.ptrToName) this.ptrToName = new Map();
    this.ptrToName.set(Ammo.getPointer(body), pOptions.name);
    this._allocBuffer(this.rigidBodies.length);
    const idx = this.rigidBodies.length - 1;
    if(this._snapshot) {
      const base = idx * FLOATS_PER_BODY;
      this._snapshot[base + 0] = pOptions.position?.x ?? 0;
      this._snapshot[base + 1] = pOptions.position?.y ?? 0;
      this._snapshot[base + 2] = pOptions.position?.z ?? 0;
      this._snapshot[base + 7] = 1; // mark as active
    }
    return body;
  }

  _addSphere(pOptions) {
    const Ammo = this.Ammo;
    const shape = new Ammo.btSphereShape(
      Array.isArray(pOptions.radius) ? pOptions.radius[0] : pOptions.scale?.[0]
    );
    this._transform.setIdentity();
    this._origin.setValue(pOptions.position.x, pOptions.position.y, pOptions.position.z);
    this._transform.setOrigin(this._origin);
    this.inertia.setValue(0, 0, 0);
    const mass = pOptions.mass ?? 1;
    if(mass > 0) shape.calculateLocalInertia(mass, this.inertia);
    const motionState = new Ammo.btDefaultMotionState(this._transform);
    const rbInfo = new Ammo.btRigidBodyConstructionInfo(mass, motionState, shape, this.inertia);
    const body = new Ammo.btRigidBody(rbInfo);

    body.setCcdMotionThreshold(0.1);
    body.setCcdSweptSphereRadius(0.05);

    Ammo.destroy(rbInfo);
    this._applyBodyFlags(body, pOptions);
    return this._registerBody(body, pOptions);
  }

  _addHeightfield(pOptions) {
    const Ammo = this.Ammo;
    const columns = pOptions.columns, rows = pOptions.rows;
    const source = pOptions.heightData;
    if(!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 2 || rows < 2 ||
      !source || source.length !== columns * rows) {
      console.error('[ammo-worker] invalid Heightfield dimensions/data');
      return null;
    }
    const heights = source instanceof Float32Array ? source : new Float32Array(source);
    let minHeight = pOptions.minHeight ?? Infinity;
    let maxHeight = pOptions.maxHeight ?? -Infinity;
    for(let i = 0;i < heights.length;i++) {
      const h = heights[i];
      if(!Number.isFinite(h)) {
        console.error('[ammo-worker] Heightfield contains a non-finite height');
        return null;
      }
      if(pOptions.minHeight === undefined) minHeight = Math.min(minHeight, h);
      if(pOptions.maxHeight === undefined) maxHeight = Math.max(maxHeight, h);
    }
    if(!Number.isFinite(minHeight) || !Number.isFinite(maxHeight) || minHeight > maxHeight) {
      console.error('[ammo-worker] invalid Heightfield minHeight/maxHeight');
      return null;
    }

    // Bullet reads the height samples directly from WASM memory. Keep both the allocation
    // and shape alive for as long as the body exists; never pass a temporary JS array here.
    const byteLength = heights.length * Float32Array.BYTES_PER_ELEMENT;
    const ptr = this._allocHeightfieldBuffer(byteLength);
    if(!ptr) {
      console.error('[ammo-worker] unable to allocate Heightfield sample buffer');
      return null;
    }
    Ammo.HEAPF32.set(heights, ptr >> 2);

    let shape;
    try {
      shape = new Ammo.btHeightfieldTerrainShape(
        columns, rows, ptr, 1, minHeight, maxHeight, 1, Ammo.PHY_FLOAT ?? 0, false
      );
    } catch(error) {
      this._releaseHeightfieldBuffer(ptr, byteLength);
      console.error('[ammo-worker] btHeightfieldTerrainShape creation failed:', error);
      return null;
    }

    const elementSize = pOptions.elementSize ?? 1;
    const localScale = new Ammo.btVector3(elementSize, 1, elementSize);
    shape.setLocalScaling(localScale);
    Ammo.destroy(localScale);

    const pos = pOptions.position || {x: 0, y: 0, z: 0};
    // Bullet centers heightfield samples around its local origin on all three axes.
    this._origin.setValue(pos.x ?? 0, (pos.y ?? 0) + (minHeight + maxHeight) * 0.5, pos.z ?? 0);
    this._transform2.setIdentity();
    this._transform2.setOrigin(this._origin);
    this._quat.setEulerZYX(0, 0, 0);
    this._transform2.setRotation(this._quat);

    const inertia = new Ammo.btVector3(0, 0, 0);
    const motionState = new Ammo.btDefaultMotionState(this._transform2);
    const rbInfo = new Ammo.btRigidBodyConstructionInfo(0, motionState, shape, inertia);
    const body = new Ammo.btRigidBody(rbInfo);
    Ammo.destroy(rbInfo);
    Ammo.destroy(inertia);
    if(pOptions.friction !== undefined) body.setFriction(pOptions.friction);
    if(pOptions.restitution !== undefined) body.setRestitution(pOptions.restitution);
    this._applyBodyFlags(body, {...pOptions, mass: 0});
    this._heightfieldAllocations.push({ptr, byteLength, shape});
    const registered = this._registerBody(body, {...pOptions, mass: 0});
    this._heightfieldAllocationsByIdx.set(this.rigidBodies.length - 1, {ptr, byteLength, shape, motionState, body});
    return registered;
  }

  _freeHeightfieldAt(idx, keepPtr = false) {
    const alloc = this._heightfieldAllocationsByIdx?.get(idx);
    if(!alloc) return null;
    const Ammo = this.Ammo;
    try {
      if(alloc.body) {
        this.ptrToName?.delete(Ammo.getPointer(alloc.body));
        this.dynamicsWorld.removeRigidBody(alloc.body);
        Ammo.destroy(alloc.body);
      }
      if(alloc.motionState) Ammo.destroy(alloc.motionState);
      if(alloc.shape) Ammo.destroy(alloc.shape);
      if(!keepPtr && alloc.ptr) this._releaseHeightfieldBuffer(alloc.ptr, alloc.byteLength || 0);
    } catch(err) {
      console.warn('[ammo-worker] failed to free heightfield slot', idx, err);
    }
    this._heightfieldAllocationsByIdx.delete(idx);
    const listIdx = this._heightfieldAllocations.findIndex(a => a.ptr === alloc.ptr);
    if(listIdx !== -1) this._heightfieldAllocations.splice(listIdx, 1);
    return keepPtr ? alloc : null;
  }

  replaceHeightfield(idx, pOptions) {
    const Ammo = this.Ammo;
    if(!Number.isInteger(idx) || idx < 0 || idx >= this.rigidBodies.length) {
      return -1;
    }
    const columns = pOptions.columns, rows = pOptions.rows;
    const source = pOptions.heightData;
    if(!Number.isInteger(columns) || !Number.isInteger(rows) || columns < 2 || rows < 2 ||
      !source || source.length !== columns * rows) {
      console.error('[ammo-worker] invalid replaceHeightfield dimensions/data');
      return -1;
    }
    const heights = source instanceof Float32Array ? source : new Float32Array(source);
    let minHeight = pOptions.minHeight ?? Infinity;
    let maxHeight = pOptions.maxHeight ?? -Infinity;
    for(let i = 0; i < heights.length; i++) {
      const h = heights[i];
      if(!Number.isFinite(h)) return -1;
      if(pOptions.minHeight === undefined) minHeight = Math.min(minHeight, h);
      if(pOptions.maxHeight === undefined) maxHeight = Math.max(maxHeight, h);
    }
    if(!Number.isFinite(minHeight) || !Number.isFinite(maxHeight) || minHeight > maxHeight) return -1;

    const byteLength = heights.length * Float32Array.BYTES_PER_ELEMENT;
    let ptr = 0;

    // Destroy the old native heightfield body/motionState/shape, reusing its WASM buffer when size matches.
    if(this._heightfieldAllocationsByIdx.has(idx)) {
      const existing = this._heightfieldAllocationsByIdx.get(idx);
      const canReuse = existing && existing.ptr && existing.byteLength === byteLength;
      this._freeHeightfieldAt(idx, canReuse);
      if(canReuse) ptr = existing.ptr;
    } else if(this.rigidBodies[idx]) {
      const oldBody = this.rigidBodies[idx];
      this.ptrToName?.delete(Ammo.getPointer(oldBody));
      this.dynamicsWorld.removeRigidBody(oldBody);
    }

    if(!ptr) {
      ptr = this._allocHeightfieldBuffer(byteLength);
    }
    if(!ptr) return -1;
    Ammo.HEAPF32.set(heights, ptr >> 2);

    let shape;
    try {
      shape = new Ammo.btHeightfieldTerrainShape(
        columns, rows, ptr, 1, minHeight, maxHeight, 1, Ammo.PHY_FLOAT ?? 0, false
      );
    } catch(error) {
      this._releaseHeightfieldBuffer(ptr, byteLength);
      console.error('[ammo-worker] btHeightfieldTerrainShape replace failed:', error);
      this.rigidBodies[idx] = null;
      return -1;
    }

    const elementSize = pOptions.elementSize ?? 1;
    const localScale = new Ammo.btVector3(elementSize, 1, elementSize);
    shape.setLocalScaling(localScale);
    Ammo.destroy(localScale);

    const pos = pOptions.position || {x: 0, y: 0, z: 0};
    this._origin.setValue(pos.x ?? 0, (pos.y ?? 0) + (minHeight + maxHeight) * 0.5, pos.z ?? 0);
    this._transform2.setIdentity();
    this._transform2.setOrigin(this._origin);
    this._quat.setEulerZYX(0, 0, 0);
    this._transform2.setRotation(this._quat);

    const inertia = new Ammo.btVector3(0, 0, 0);
    const motionState = new Ammo.btDefaultMotionState(this._transform2);
    const rbInfo = new Ammo.btRigidBodyConstructionInfo(0, motionState, shape, inertia);
    const body = new Ammo.btRigidBody(rbInfo);
    Ammo.destroy(rbInfo);
    Ammo.destroy(inertia);
    if(pOptions.friction !== undefined) body.setFriction(pOptions.friction);
    if(pOptions.restitution !== undefined) body.setRestitution(pOptions.restitution);
    this._applyBodyFlags(body, {...pOptions, mass: 0});
    body.name = pOptions.name || `terrain-chunk-${idx}`;
    const group = pOptions.group ?? 1;
    const mask = pOptions.mask ?? -1;
    this.dynamicsWorld.addRigidBody(body, group, mask);
    this.rigidBodies[idx] = body;
    if(!this.ptrToName) this.ptrToName = new Map();
    this.ptrToName.set(Ammo.getPointer(body), body.name);
    this._heightfieldAllocations.push({ptr, byteLength, shape});
    this._heightfieldAllocationsByIdx.set(idx, {ptr, byteLength, shape, motionState, body});
    return idx;
  }

  _addBox(pOptions) {
    const Ammo = this.Ammo;
    this._origin.setValue(pOptions.scale[0], pOptions.scale[1], pOptions.scale[2]);
    const shape = new Ammo.btBoxShape(this._origin);
    this._transform2.setIdentity();
    this._origin.setValue(pOptions.position.x, pOptions.position.y, pOptions.position.z);
    this._transform2.setOrigin(this._origin);
    this._quat.setEulerZYX(
      degToRad(pOptions.rotation?.z ?? 0),
      degToRad(pOptions.rotation?.y ?? 0),
      degToRad(pOptions.rotation?.x ?? 0)
    );
    this._transform2.setRotation(this._quat);
    const isKinematicInit = pOptions.state === 4;
    const mass = isKinematicInit ? 0 : (pOptions.mass ?? 1);
    this.inertia.setValue(0, 0, 0);
    if(mass > 0) shape.calculateLocalInertia(mass, this.inertia);
    const motionState = new Ammo.btDefaultMotionState(this._transform2);
    const rbInfo = new Ammo.btRigidBodyConstructionInfo(mass, motionState, shape, this.inertia);
    const body = new Ammo.btRigidBody(rbInfo);
    Ammo.destroy(rbInfo);
    if(pOptions.friction !== undefined) body.setFriction(pOptions.friction);
    if(pOptions.restitution !== undefined) body.setRestitution(pOptions.restitution);
    this._applyBodyFlags(body, pOptions);
    return this._registerBody(body, pOptions);
  }

  addVehicle(pOptions) {
    const Ammo = this.Ammo;
    const cfg = pOptions.vehicle || {};
    const s = pOptions.scale || [1, 0.5, 2]; // chassis half extents

    // Chassis is a regular box body, it syncs through the normal snapshot.
    const chassis = this._addBox({...pOptions, geometry: 'Cube', mass: pOptions.mass ?? 800});
    const chassisIdx = this.rigidBodies.length - 1;
    chassis.setActivationState(4); // never sleep
    chassis.setFriction(pOptions.friction ?? 0.5);
    if(cfg.restitution !== undefined) chassis.setRestitution(cfg.restitution);
    if(cfg.linearDamping !== undefined || cfg.angularDamping !== undefined) chassis.setDamping(cfg.linearDamping ?? 0, cfg.angularDamping ?? 0);

    const tuning = new Ammo.btVehicleTuning();
    const raycaster = new Ammo.btDefaultVehicleRaycaster(this.dynamicsWorld);
    const vehicle = new Ammo.btRaycastVehicle(tuning, chassis, raycaster);
    vehicle.setCoordinateSystem(0, 1, 2); // right=X, up=Y, forward=Z
    this.dynamicsWorld.addAction(vehicle);

    const radius = cfg.wheelRadius ?? 0.5;
    const rest = cfg.suspensionRestLength ?? 0.6;
    const wx = s[0] * 0.9, wy = -s[1] * 0.2, wz = s[2] * 0.7;
    const wheels = cfg.wheels ?? [
      {pos: [wx, wy, wz], front: true},
      {pos: [-wx, wy, wz], front: true},
      {pos: [wx, wy, -wz], front: false},
      {pos: [-wx, wy, -wz], front: false},
    ];

    const dir = new Ammo.btVector3(0, -1, 0);
    const axle = new Ammo.btVector3(-1, 0, 0);
    const frontIdx = [], rearIdx = [];
    wheels.forEach((w, i) => {
      const cp = new Ammo.btVector3(w.pos[0], w.pos[1], w.pos[2]);
      const wi = vehicle.addWheel(cp, dir, axle, rest, radius, tuning, !!w.front);
      wi.set_m_suspensionStiffness(cfg.suspensionStiffness ?? 20);
      wi.set_m_wheelsDampingCompression(cfg.dampingCompression ?? 4.4);
      wi.set_m_wheelsDampingRelaxation(cfg.dampingRelaxation ?? 2.3);
      wi.set_m_frictionSlip(cfg.frictionSlip ?? 1000);
      wi.set_m_rollInfluence(cfg.rollInfluence ?? 0.1);
      wi.set_m_maxSuspensionTravelCm(cfg.maxSuspensionTravelCm ?? 500);
      (w.front ? frontIdx : rearIdx).push(i);
      Ammo.destroy(cp);
    });
    Ammo.destroy(dir);
    Ammo.destroy(axle);

    // Reserve snapshot slots for the wheels. null entries are skipped by step().
    const wheelStart = this.rigidBodies.length;
    for(let i = 0;i < wheels.length;i++) this.rigidBodies.push(null);
    this._allocBuffer(this.rigidBodies.length);

    if(!this.vehicles) this.vehicles = [];
    this.vehicles.push({
      vehicle,
      chassisIdx,
      wheelStart,
      count: wheels.length,
      frontIdx,
      rearIdx,
      lastSpeed: 0,
      lastCrashAt: 0,
      maxAngularSpeed: cfg.maxAngularSpeed,
      spinDamping: cfg.spinDamping
    });
    return {idx: chassisIdx, vid: this.vehicles.length - 1, wheelStart, count: wheels.length};
  }

  vehicleControl(vid, engine = 0, steering = 0, brake = 0) {
    const v = this.vehicles?.[vid];
    if(!v) return;
    for(const i of v.frontIdx) v.vehicle.setSteeringValue(steering, i);
    for(const i of v.rearIdx) v.vehicle.applyEngineForce(engine, i);
    for(let i = 0;i < v.count;i++) v.vehicle.setBrake(brake, i);
  }

  resetVehicle(vid, position, yawDeg = 180) {
    const v = this.vehicles?.[vid];
    if(!v) return;
    const chassis = this.rigidBodies[v.chassisIdx];
    if(!chassis) return;
    const t = chassis.getWorldTransform();
    this._origin2.setValue(position.x ?? 0, position.y ?? 10, position.z ?? 0);
    t.setOrigin(this._origin2);
    this._quat.setEulerZYX(0, degToRad(yawDeg), 0);
    t.setRotation(this._quat);
    chassis.setWorldTransform(t);
    chassis.getMotionState()?.setWorldTransform(t);
    this._origin3.setValue(0, 0, 0);
    chassis.setLinearVelocity(this._origin3);
    chassis.setAngularVelocity(this._origin3);
    chassis.clearForces();
    chassis.activate();
    if(v.vehicle) {
      v.lastSpeed = 0;
      v.vehicle.resetSuspension();
      for(let i = 0; i < v.count; i++) {
        v.vehicle.setBrake(0, i);
        v.vehicle.applyEngineForce(0, i);
        v.vehicle.updateWheelTransform(i, true);
      }
    }
  }

  applyVehicleBoost(vid, ix, iy, iz, maxSpeed = 62) {
    const v = this.vehicles?.[vid];
    if(!v) return;
    const chassis = this.rigidBodies[v.chassisIdx];
    if(!chassis) return;
    const vel = chassis.getLinearVelocity();
    const speed = Math.hypot(vel.x(), vel.y(), vel.z());
    if(speed < maxSpeed) {
      this._origin3.setValue(ix, iy, iz);
      chassis.applyCentralImpulse(this._origin3);
      chassis.activate();
    }
  }

  getVehicleSpeed(vid, msgID) {
    const v = this.vehicles?.[vid];
    self.postMessage({cmd: 'getVehicleSpeed', id: msgID, speed: v ? v.vehicle.getCurrentSpeedKmHour() : 0});
  }

  _writeVehicleWheels(snap) {
    if(!this.vehicles) return;
    for(const v of this.vehicles) {
      for(let i = 0;i < v.count;i++) {
        v.vehicle.updateWheelTransform(i, true);
        const t = v.vehicle.getWheelTransformWS(i);
        const o = t.getOrigin(), r = t.getRotation();
        const base = (v.wheelStart + i) * FLOATS_PER_BODY;
        snap[base + 0] = o.x(); snap[base + 1] = o.y(); snap[base + 2] = o.z();
        snap[base + 3] = r.x(); snap[base + 4] = r.y(); snap[base + 5] = r.z(); snap[base + 6] = r.w();
        snap[base + 7] = 1;
      }
    }
  }

  addHingeConstraint(idxA, idxB, pOptions, msgID) {
    let Ammo = this.Ammo;
    if(!this.constraints) this.constraints = [];
    const bodyA = this.rigidBodies[idxA];
    const bodyB = this.rigidBodies[idxB];
    if(!bodyA || !bodyB) {
      console.warn("addHingeConstraint: bodies not found for MEObjects");
      return null;
    }
    const pivotA = pOptions.pivotA || [0, 0, 0];
    const pivotB = pOptions.pivotB || [0, 0, 0];
    bodyA.setAngularVelocity(this._zero);
    bodyA.setDamping(0.05, 0.1);
    const axis = pOptions.axis || [0, 1, 0];
    this._pivotsA.setValue(pivotA[0], pivotA[1], pivotA[2]);
    this._pivotsB.setValue(pivotB[0], pivotB[1], pivotB[2]);
    const ammoPivotA = this._pivotsA;
    const ammoPivotB = this._pivotsB;
    const ammoAxisA = new Ammo.btVector3(axis[0], axis[1], axis[2]);
    const ammoAxisB = new Ammo.btVector3(axis[0], axis[1], axis[2]);
    const hinge = new Ammo.btHingeConstraint(
      bodyA, bodyB,
      ammoPivotA, ammoPivotB,
      ammoAxisA, ammoAxisB,
      true
    );
    if(pOptions.limits) {
      hinge.setLimit(pOptions.limits[0], pOptions.limits[1]);
    }
    this.dynamicsWorld.addConstraint(hinge, true);
    hinge.enableAngularMotor(true, 0, 100);
    // hinge.setLimit(-0.8, 0.5);
    // const si = this.dynamicsWorld.getSolverInfo();
    // si.set_m_numIterations(20);
    hinge.name = pOptions.name;
    this.constraints.push(hinge);
    const constraintIdx = this.constraints.length - 1;
    self.postMessage({cmd: 'constraintAdded', id: msgID, idx: constraintIdx});
  }

  enableAngularMotor(constraintIdx, enable, targetVelocity, maxMotorImpulse) {
    this.constraints[constraintIdx].enableAngularMotor(enable, targetVelocity, maxMotorImpulse);
  }

  createChain(ids, size = 0.5, marginSpace = 0.05) {
    const Ammo = this.Ammo;
    const space = marginSpace * size;
    if(!this.constraints) this.constraints = [];

    for(let i = 1;i < ids.length;i++) {
      const bodyA = this.rigidBodies[ids[i]];
      const bodyB = this.rigidBodies[ids[i - 1]];
      if(!bodyA || !bodyB) continue;
      const pivotA1 = new Ammo.btVector3(-size, size + space, 0);
      const pivotB1 = new Ammo.btVector3(-size, -size - space, 0);
      const pivotA2 = new Ammo.btVector3(size, size + space, 0);
      const pivotB2 = new Ammo.btVector3(size, -size - space, 0);
      const c1 = new Ammo.btPoint2PointConstraint(bodyA, bodyB, pivotA1, pivotB1);
      const c2 = new Ammo.btPoint2PointConstraint(bodyA, bodyB, pivotA2, pivotB2);
      this.dynamicsWorld.addConstraint(c1, true);
      this.dynamicsWorld.addConstraint(c2, true);
      this.constraints.push(c1, c2);
    }

    const anchor = this.rigidBodies[ids[0]];
    if(anchor) {
      anchor.setMassProps(0, new Ammo.btVector3(0, 0, 0));
      anchor.setLinearVelocity(new Ammo.btVector3(0, 0, 0));
      anchor.setAngularVelocity(new Ammo.btVector3(0, 0, 0));
      anchor.setActivationState(4); // disable deactivation
    }
  }

  _addCapsule(pOptions) {
    const Ammo = this.Ammo;
    const shape = new Ammo.btCapsuleShape(pOptions.radius ?? 1, pOptions.height ?? 1);
    const t = new Ammo.btTransform();
    t.setIdentity();
    t.setOrigin(new Ammo.btVector3(pOptions.position.x, pOptions.position.y, pOptions.position.z));
    const mass = pOptions.mass ?? 1;
    this.inertia.setValue(0, 0, 0);
    if(mass > 0) shape.calculateLocalInertia(mass, this.inertia);
    const body = new Ammo.btRigidBody(
      new Ammo.btRigidBodyConstructionInfo(mass, new Ammo.btDefaultMotionState(t), shape, this.inertia)
    );
    body.setDamping(pOptions.damping ?? 0.8, pOptions.damping ?? 1);
    body.setRestitution(pOptions.restitution ?? 0.1);
    body.setFriction(pOptions.friction ?? 1.0);
    this._applyBodyFlags(body, pOptions);
    return this._registerBody(body, pOptions);
  }

  _addCylinder(pOptions) {
    const Ammo = this.Ammo;
    this._pivotsA.setValue(pOptions.scale[0], pOptions.scale[1], pOptions.scale[2]);
    const shape = new Ammo.btCylinderShape(this._pivotsA);
    const t = new Ammo.btTransform();
    this._transform2.setIdentity();
    this._origin.setValue(pOptions.position.x, pOptions.position.y, pOptions.position.z);
    this._transform2.setOrigin(this._origin);
    const mass = pOptions.mass ?? 1;
    this.inertia.setValue(0, 0, 0);
    if(mass > 0) shape.calculateLocalInertia(mass, this.inertia);
    const motionState = new Ammo.btDefaultMotionState(this._transform2);
    const rbInfo = new Ammo.btRigidBodyConstructionInfo(mass, motionState, shape, this.inertia);
    const body = new Ammo.btRigidBody(rbInfo);
    Ammo.destroy(rbInfo);
    this._applyBodyFlags(body, pOptions);
    return this._registerBody(body, pOptions);
  }

  _addCone(pOptions) {
    const Ammo = this.Ammo;
    const shape = new Ammo.btConeShape(pOptions.radius ?? 1, pOptions.height ?? 1);
    const t = new Ammo.btTransform();
    t.setIdentity();
    t.setOrigin(new Ammo.btVector3(pOptions.position.x, pOptions.position.y, pOptions.position.z));
    const mass = pOptions.mass ?? 1;
    const inertia = new Ammo.btVector3(0, 0, 0);
    if(mass > 0) shape.calculateLocalInertia(mass, inertia);
    const body = new Ammo.btRigidBody(
      new Ammo.btRigidBodyConstructionInfo(mass, new Ammo.btDefaultMotionState(t), shape, inertia)
    );
    this._applyBodyFlags(body, pOptions);
    return this._registerBody(body, pOptions);
  }

  _addConvexHull(pOptions) {
    const Ammo = this.Ammo;
    const shape = new Ammo.btConvexHullShape();
    const verts = pOptions.vertices;
    const [sx, sy, sz] = pOptions.scale ?? [1, 1, 1];
    for(let i = 0;i < verts.length;i += 3) {
      this._origin.setValue(verts[i] * sx, verts[i + 1] * sy, verts[i + 2] * sz);
      shape.addPoint(this._origin, false);
    }
    shape.recalcLocalAabb();
    this._transform2.setIdentity();
    this._origin.setValue(pOptions.position.x, pOptions.position.y, pOptions.position.z);
    this._transform2.setOrigin(this._origin);
    this._quat.setEulerZYX(
      degToRad(pOptions.rotation?.z ?? 0),
      degToRad(pOptions.rotation?.y ?? 0),
      degToRad(pOptions.rotation?.x ?? 0)
    );
    this._transform2.setRotation(this._quat);
    const mass = pOptions.mass ?? 1;
    this.inertia.setValue(0, 0, 0);
    if(mass > 0) shape.calculateLocalInertia(mass, this.inertia);
    const motionState = new Ammo.btDefaultMotionState(this._transform2);
    const rbInfo = new Ammo.btRigidBodyConstructionInfo(mass, motionState, shape, this.inertia);
    const body = new Ammo.btRigidBody(rbInfo);
    Ammo.destroy(rbInfo);
    this._applyBodyFlags(body, pOptions);
    return this._registerBody(body, pOptions);
  }

  clearBody(idx) {
    const body = this.rigidBodies[idx];
    if(!body) return;
    body.setAngularVelocity(this._zero);
    body.setLinearVelocity(this._zero);
    body.clearForces();
  }

  _addBvhMesh(pOptions) {
    const Ammo = this.Ammo;
    const triMesh = new Ammo.btTriangleMesh(true, true);
    const v = pOptions.vertices;
    const idx = pOptions.indices;
    for(let i = 0;i < idx.length;i += 3) {
      const i0 = idx[i] * 3, i1 = idx[i + 1] * 3, i2 = idx[i + 2] * 3;
      triMesh.addTriangle(
        new Ammo.btVector3(v[i0], v[i0 + 1], v[i0 + 2]),
        new Ammo.btVector3(v[i1], v[i1 + 1], v[i1 + 2]),
        new Ammo.btVector3(v[i2], v[i2 + 1], v[i2 + 2]),
        false
      );
    }
    const shape = new Ammo.btBvhTriangleMeshShape(triMesh, true, true);
    const t = new Ammo.btTransform();
    t.setIdentity();
    t.setOrigin(new Ammo.btVector3(pOptions.position.x, pOptions.position.y, pOptions.position.z));
    const body = new Ammo.btRigidBody(
      new Ammo.btRigidBodyConstructionInfo(0, new Ammo.btDefaultMotionState(t), shape, new Ammo.btVector3(0, 0, 0))
    );
    return this._registerBody(body, pOptions);
  }

  _addStaticPlane(pOptions) {
    const Ammo = this.Ammo;
    const n = pOptions.normal ?? [0, 1, 0];
    const shape = new Ammo.btStaticPlaneShape(new Ammo.btVector3(n[0], n[1], n[2]), pOptions.constant ?? 0);
    const t = new Ammo.btTransform();
    t.setIdentity();
    t.setOrigin(new Ammo.btVector3(pOptions.position?.x ?? 0, pOptions.position?.y ?? 0, pOptions.position?.z ?? 0));
    const body = new Ammo.btRigidBody(
      new Ammo.btRigidBodyConstructionInfo(0, new Ammo.btDefaultMotionState(t), shape, new Ammo.btVector3(0, 0, 0))
    );
    // body.setCollisionFlags(2);
    // body.setActivationState(2);
    return this._registerBody(body, pOptions);
  }

  explode(idx, x, y, z, radius, strength) {
    const body = this.rigidBodies[idx];
    if(!body) return;

    const p = body.getWorldTransform().getOrigin();
    const dx = p.x() - x;
    const dy = p.y() - y;
    const dz = p.z() - z;
    const dist = Math.sqrt(dx * dx + dy * dy + dz * dz);

    if(dist >= radius || dist === 0) return;

    const force = strength / (dist + 0.1);
    body.applyImpulse(new this.Ammo.btVector3(dx * force, dy * force, dz * force));
  }

  explodeAll(idxs, x, y, z, radius, strength) {
    for(const idx of idxs) {
      this.explode(idx, x, y, z, radius, strength);
    }
  }

  shootBody = (idx, lx, ly, lz, ax, ay, az) => {
    const body = this.rigidBodies[idx];
    this._origin3.setValue(lx, ly, lz);
    body.setLinearFactor(this._origin3);
    this._origin3.setValue(ax, ay, az);
    body.setAngularFactor(this._origin3);
  }

  setActivationState = (idx, s) => {
    const body = this.rigidBodies[idx];
    body.setActivationState(s);
  }

  activate = (idx, s) => {
    const body = this.rigidBodies[idx];
    body.activate(s);
  }

  setDamping = (idx, l, a) => {
    const body = this.rigidBodies[idx];
    body.setDamping(l, a);
  }

  setRestitution = (idx, s) => {
    const body = this.rigidBodies[idx];
    body.setRestitution(s);
  }

  setFriction = (idx, s) => {
    const body = this.rigidBodies[idx];
    body.setFriction(s);
  }

  setHingeLimit(idx, v0, v1, v2, v3, v4) {
    this.constraints[idx].setLimit(v0, v1, v2, v3, v4);
  }

  applyImpulse(idx, x, y, z) {
    const body = this.rigidBodies[idx];
    if(!body) return;
    if(body.isSoft) {this._softNodeImpulse(body, x, y, z); return;}
    const v = new this.Ammo.btVector3(x, y, z);
    body.activate(true);
    body.applyCentralImpulse(v);
    this.Ammo.destroy(v);
  }

  applyTorque(idx, x, y, z) {
    const body = this.rigidBodies[idx];
    if(!body) return;
    const v = new this.Ammo.btVector3(x, y, z);
    body.activate(true);
    body.applyTorqueImpulse(v);
    this.Ammo.destroy(v);
  }

  setLinearVelocity(idx, x, y, z) {
    const body = this.rigidBodies[idx];
    if(!body) return;
    this._origin2.setValue(x, y, z);
    body.setLinearVelocity(this._origin2);
  }

  setBodyAngularVelocity(idx, x, y, z) {
    const body = this.rigidBodies[idx];
    if(!body) return;
    this._origin2.setValue(x, y, z);
    body.setAngularVelocity(this._origin2);
  }

  setKinematicTransform(idx, x, y, z) {
    const body = this.rigidBodies[idx];
    if(!body || !body.isKinematic) return;
    const t = body.getWorldTransform();
    this._origin2.setValue(x, y, z);
    t.setOrigin(this._origin2);
    body.setWorldTransform(t);
    body.getMotionState()?.setWorldTransform(t);
    this.dynamicsWorld.updateSingleAabb(body);
    body.activate(true);
  }

  setKinematicPose(idx, x, y, z, qx, qy, qz, qw = 1) {
    const body = this.rigidBodies[idx];
    if(!body || !body.isKinematic) return;
    this._origin2.setValue(x, y, z);
    this._quat.setValue(qx, qy, qz, qw);
    this._transform.setIdentity();
    this._transform.setOrigin(this._origin2);
    this._transform.setRotation(this._quat);
    body.setWorldTransform(this._transform);
    body.getMotionState()?.setWorldTransform(this._transform);
    this.dynamicsWorld.updateSingleAabb(body);
    body.activate(true);
  }

  setStaticTransform(idx, x, y, z, yawDeg = 0) {
    const body = this.rigidBodies[idx];
    if(!body) return;
    this._origin2.setValue(x ?? 0, y ?? 0, z ?? 0);
    this._quat.setEulerZYX(0, degToRad(yawDeg || 0), 0);
    this._transform.setIdentity();
    this._transform.setOrigin(this._origin2);
    this._transform.setRotation(this._quat);
    body.setWorldTransform(this._transform);
    const ms = body.getMotionState();
    if(ms) ms.setWorldTransform(this._transform);
    this.dynamicsWorld.updateSingleAabb(body);
  }

  getPosition(idx, msgID) {
    const body = this.rigidBodies[idx];
    if(!body) {
      self.postMessage({cmd: 'getPosition', id: msgID, position: null});
      return;
    }
    const origin = body.getWorldTransform().getOrigin();
    self.postMessage({cmd: 'getPosition', id: msgID, position: {x: origin.x(), y: origin.y(), z: origin.z()}});
  }

  getQuaternion(idx, msgID) {
    const body = this.rigidBodies[idx];
    if(!body) {
      self.postMessage({cmd: 'getQuaternion', id: msgID, quaternion: null});
      return;
    }
    const rotation = body.getWorldTransform().getRotation();
    self.postMessage({
      cmd: 'getQuaternion',
      id: msgID,
      quaternion: {x: rotation.x(), y: rotation.y(), z: rotation.z(), w: rotation.w()}
    });
  }

  setGravity(x, y, z) {
    this._origin2.setValue(x, y, z);
    this.dynamicsWorld.setGravity(this._origin2);
  }

  activate(idx) {
    this.rigidBodies[idx]?.activate(true);
  }

  _addCloth(pOptions) {
    const Ammo = this.Ammo;
    const nx = pOptions.nx || 10, ny = pOptions.ny || 10;
    const w = pOptions.width || 5, h = pOptions.height || 5;
    const p = pOptions.position || {x: 0, y: 0, z: 0};
    const c00 = new Ammo.btVector3(p.x - w / 2, p.y + h / 2, p.z);
    const c10 = new Ammo.btVector3(p.x + w / 2, p.y + h / 2, p.z);
    const c01 = new Ammo.btVector3(p.x - w / 2, p.y - h / 2, p.z);
    const c11 = new Ammo.btVector3(p.x + w / 2, p.y - h / 2, p.z);
    const sb = this.softHelpers.CreatePatch(this.dynamicsWorld.getWorldInfo(), c00, c10, c01, c11, nx + 1, ny + 1, 0, true);
    [c00, c10, c01, c11].forEach(v => Ammo.destroy(v));

    const cfg = sb.get_m_cfg();
    cfg.set_viterations(pOptions.iterations ?? 10);
    cfg.set_piterations(pOptions.iterations ?? 10);
    cfg.set_kDP(pOptions.damping ?? 0.01);
    cfg.set_kDF(pOptions.friction ?? 0.5);
    cfg.set_collisions(0x11);
    const mat = sb.get_m_materials().at(0);
    mat.set_m_kLST(pOptions.stiffness ?? 0.9);
    mat.set_m_kAST(pOptions.stiffness ?? 0.9);
    sb.setTotalMass(pOptions.mass || 1, false);
    sb.getCollisionShape().setMargin(pOptions.margin ?? 0.05);

    const count = (nx + 1) * (ny + 1);
    const pinned = new Set(pOptions.pinnedIndices || []);
    if(pOptions.pinTop !== false) for(let x = 0;x <= nx;x++) pinned.add(x);
    pinned.forEach(i => sb.setMass(i, 0));

    this.dynamicsWorld.addSoftBody(sb, pOptions.group ?? 1, pOptions.mask ?? -1);
    sb.setActivationState(4);

    const startIndex = this.rigidBodies.length;
    for(let i = 0;i < count;i++) {
      this.rigidBodies.push({isSoft: true, soft: sb, node: i, name: `${pOptions.name}_${i}`});
    }
    this._allocBuffer(this.rigidBodies.length);
    const positions = new Float32Array(count * 3);
    this.cloths.push({startIndex, nx, ny, count, sb, positions, packet: {startIndex, positions}});
    return startIndex;
  }


  _weldSoftMesh(pOptions) {
    const verts = pOptions.vertices;
    const indices = pOptions.indices;
    if(!verts || verts.length < 9 || verts.length % 3 !== 0) {
      throw new Error('SoftBody needs a flat vertices array with at least one triangle');
    }
    const scale = pOptions.scale || [1, 1, 1];
    const spacing = pOptions.nodeSpacing > 0 ? pOptions.nodeSpacing : 1e-4;
    const vertexCount = verts.length / 3;
    const vertexToNode = new Uint32Array(vertexCount);
    const map = new Map();
    const sums = [], counts = [];
    const localPositions = new Float32Array(vertexCount * 3);
    for(let i = 0;i < vertexCount;i++) {
      const x = verts[i * 3] * scale[0];
      const y = verts[i * 3 + 1] * scale[1];
      const z = verts[i * 3 + 2] * scale[2];
      if(!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
        throw new Error(`SoftBody vertex ${i} contains a non-finite coordinate`);
      }
      localPositions[i * 3] = x;
      localPositions[i * 3 + 1] = y;
      localPositions[i * 3 + 2] = z;
      const key = `${Math.floor(x / spacing)},${Math.floor(y / spacing)},${Math.floor(z / spacing)}`;
      let node = map.get(key);
      if(node === undefined) {
        node = counts.length;
        map.set(key, node);
        sums.push(0, 0, 0);
        counts.push(0);
      }
      sums[node * 3] += x;
      sums[node * 3 + 1] += y;
      sums[node * 3 + 2] += z;
      counts[node]++;
      vertexToNode[i] = node;
    }
    const nodeCount = counts.length;
    const nodePositions = new Float32Array(nodeCount * 3);
    for(let i = 0;i < nodeCount;i++) {
      nodePositions[i * 3] = sums[i * 3] / counts[i];
      nodePositions[i * 3 + 1] = sums[i * 3 + 1] / counts[i];
      nodePositions[i * 3 + 2] = sums[i * 3 + 2] / counts[i];
    }
    const vertexOffsets = new Float32Array(vertexCount * 3);
    for(let i = 0;i < vertexCount;i++) {
      const node = vertexToNode[i];
      vertexOffsets[i * 3] = localPositions[i * 3] - nodePositions[node * 3];
      vertexOffsets[i * 3 + 1] = localPositions[i * 3 + 1] - nodePositions[node * 3 + 1];
      vertexOffsets[i * 3 + 2] = localPositions[i * 3 + 2] - nodePositions[node * 3 + 2];
    }
    const sourceIndices = indices || Array.from({length: vertexCount}, (_, i) => i);
    if(sourceIndices.length < 3 || sourceIndices.length % 3 !== 0) {
      throw new Error('SoftBody indices must contain complete triangles');
    }
    const triangles = [];
    for(let i = 0;i < sourceIndices.length;i += 3) {
      const a = sourceIndices[i], b = sourceIndices[i + 1], d = sourceIndices[i + 2];
      if(!Number.isInteger(a) || !Number.isInteger(b) || !Number.isInteger(d) ||
        a < 0 || b < 0 || d < 0 || a >= vertexCount || b >= vertexCount || d >= vertexCount) {
        throw new Error(`SoftBody triangle ${i / 3} contains an invalid vertex index`);
      }
      const na = vertexToNode[a], nb = vertexToNode[b], nd = vertexToNode[d];
      if(na !== nb && nb !== nd && nd !== na) triangles.push(na, nb, nd);
    }
    if(triangles.length === 0) throw new Error('SoftBody mesh has no valid triangles after vertex welding');
    return {nodePositions, nodeCount, vertexToNode, vertexOffsets, triangles};
  }

  _addSoftBody(pOptions) {
    const Ammo = this.Ammo;
    let mesh;
    try {
      mesh = this._weldSoftMesh(pOptions);
    } catch(error) {
      console.error('[ammo] SoftBody creation failed:', error.message);
      return -1;
    }

    // Ammo's CreateFromTriMesh expects flat world-space node positions and triangle indices.
    // Apply the same object rotation/translation used by the rigid-body constructors.
    const pos = pOptions.position || {x: 0, y: 0, z: 0};
    const rot = pOptions.rotation || {x: 0, y: 0, z: 0};
    const rx = degToRad(rot.x || 0), ry = degToRad(rot.y || 0), rz = degToRad(rot.z || 0);
    const cx = Math.cos(rx), sx = Math.sin(rx);
    const cy = Math.cos(ry), sy = Math.sin(ry);
    const cz = Math.cos(rz), sz = Math.sin(rz);
    const worldVertices = new Array(mesh.nodeCount * 3);
    for(let i = 0;i < mesh.nodeCount;i++) {
      const x = mesh.nodePositions[i * 3], y = mesh.nodePositions[i * 3 + 1], z = mesh.nodePositions[i * 3 + 2];
      // XYZ Euler rotation, matching the engine's object rotation convention.
      const y1 = y * cx - z * sx, z1 = y * sx + z * cx;
      const x2 = x * cy + z1 * sy, z2 = -x * sy + z1 * cy;
      const x3 = x2 * cz - y1 * sz, y3 = x2 * sz + y1 * cz;
      worldVertices[i * 3] = x3 + pos.x;
      worldVertices[i * 3 + 1] = y3 + pos.y;
      worldVertices[i * 3 + 2] = z2 + pos.z;
    }
    let sb;
    try {
      sb = this.softHelpers.CreateFromTriMesh(
        this.dynamicsWorld.getWorldInfo(),
        worldVertices,
        mesh.triangles,
        mesh.triangles.length / 3,
        true
      );
    } catch(error) {
      console.error('[ammo] SoftBody mesh creation failed:', error);
      return -1;
    }
    if(!sb) {
      console.error('[ammo] SoftBody mesh creation returned null');
      return -1;
    }

    const cfg = sb.get_m_cfg();
    cfg.set_viterations(pOptions.iterations ?? 16);
    cfg.set_piterations(pOptions.iterations ?? 16);
    cfg.set_kDP(pOptions.damping ?? pOptions.linearDamping ?? 0.01);
    cfg.set_kDF(pOptions.friction ?? 0.4);
    cfg.set_collisions(pOptions.collisions ?? 0x11);
    const material = sb.get_m_materials().at(0);
    if(material) {
      material.set_m_kLST(pOptions.stiffness ?? 0.9);
      material.set_m_kAST(pOptions.stiffness ?? 0.9);
    }
    sb.setTotalMass(pOptions.mass ?? 1, false);
    sb.getCollisionShape().setMargin(pOptions.margin ?? pOptions.radius ?? 0.05);

    const pinned = new Set(pOptions.pinnedIndices || []);
    if(pOptions.pinTop === true) {
      // Pinning is explicit for arbitrary meshes; pinTop is supported for regular grids.
      let topY = -Infinity;
      for(let i = 0;i < mesh.nodeCount;i++) {
        if(worldVertices[i * 3 + 1] > topY) topY = worldVertices[i * 3 + 1];
      }
      for(let i = 0;i < mesh.nodeCount;i++) {
        if(worldVertices[i * 3 + 1] >= topY - 1e-5) pinned.add(i);
      }
    }
    for(const nodeIndex of pinned) {
      if(Number.isInteger(nodeIndex) && nodeIndex >= 0 && nodeIndex < mesh.nodeCount) sb.setMass(nodeIndex, 0);
    }
    this.dynamicsWorld.addSoftBody(sb, pOptions.group ?? 1, pOptions.mask ?? -1);
    sb.setActivationState(4);

    const startIndex = this.rigidBodies.length;
    for(let i = 0;i < mesh.nodeCount;i++) {
      this.rigidBodies.push({
        isSoft: true, soft: sb, node: i,
        name: `${pOptions.name || 'softBody'}_${i}`
      });
    }
    this._allocBuffer(this.rigidBodies.length);
    const positions = new Float32Array(mesh.nodeCount * 3);
    const packet = {startIndex, positions};
    this.softBodies.push({
      startIndex, count: mesh.nodeCount, sb,
      vertexToNode: mesh.vertexToNode,
      vertexOffsets: mesh.vertexOffsets,
      positions, packet
    });
    return startIndex;
  }

  _softNodeImpulse(b, x, y, z) {
    const node = b.soft.get_m_nodes().at(b.node);
    const im = node.get_m_im();
    if(im <= 0) return;
    const v = node.get_m_v();
    v.setValue(v.x() + x * im, v.y() + y * im, v.z() + z * im);
  }

  applyClothForce(startIndex, x, y, z) {
    const c = this.cloths.find(c => c.startIndex === startIndex);
    if(!c) return;
    for(let i = 0;i < c.count;i++) this._softNodeImpulse(this.rigidBodies[startIndex + i], x, y, z);
  }

  step() {
    if(!this.dynamicsWorld) return;
    const deltaTime = 1 / 30;
    for(let i = 0;i < this.speedUp;i++) {
      this.dynamicsWorld.stepSimulation(deltaTime, this.maxSubSteps);
    }
    // Realistic vehicle crash stabilization: damp/clamp runaway spin and emit hard-impact events
    if(this.vehicles && this.vehicles.length) {
      const nowMs = Date.now();
      for(let vid = 0; vid < this.vehicles.length; vid++) {
        const v = this.vehicles[vid];
        const chassis = this.rigidBodies[v.chassisIdx];
        if(!chassis) continue;
        const av = chassis.getAngularVelocity();
        if(av && (v.maxAngularSpeed !== undefined || v.spinDamping !== undefined)) {
          let ax = av.x(), ay = av.y(), az = av.z();
          const angMag = Math.hypot(ax, ay, az);
          const maxAng = v.maxAngularSpeed ?? 2.4;
          if(angMag > 0.65) {
            // Extra roll/pitch damping so crashes settle heavily instead of spinning endlessly
            const pitchRollDamp = v.spinDamping ?? 0.88;
            ax *= pitchRollDamp;
            az *= pitchRollDamp;
            ay *= 0.92;
            const dampedMag = Math.hypot(ax, ay, az);
            if(dampedMag > maxAng) {
              const s = maxAng / dampedMag;
              ax *= s; ay *= s; az *= s;
            }
            this._origin3.setValue(ax, ay, az);
            chassis.setAngularVelocity(this._origin3);
          }
        }
        const lv = chassis.getLinearVelocity();
        if(lv) {
          const speed = Math.hypot(lv.x(), lv.y(), lv.z());
          const drop = v.lastSpeed - speed;
          if(drop > 8.5 && (nowMs - v.lastCrashAt) > 450) {
            v.lastCrashAt = nowMs;
            self.postMessage({
              cmd: 'vehicleCrash',
              vid,
              intensity: Math.min(1, (drop - 8.5) / 20)
            });
          }
          v.lastSpeed = speed;
        }
      }
    }
    const snap = this._snapshot;
    if(!snap) return;
    const bodies = this.rigidBodies;
    const numBodies = bodies.length;
    for(let i = 0;i < numBodies;i++) {
      const body = bodies[i];
      const base = i * FLOATS_PER_BODY;
      if(!body || body.isSoft) {snap[base + 7] = 0; continue;} // wheel and soft-body slots
      // Dynamic Ammo bodies become inactive when they sleep. Kinematic bodies
      // are intentionally kept in the active snapshot path.
      if(!body.isKinematic && !body.isActive()) {
        snap[base + 7] = 0;
        continue;
      }
      if(body.isKinematic) {
        body.getWorldTransform(this._trans);
      } else {
        const ms = body.getMotionState();
        if(!ms) continue;
        ms.getWorldTransform(this._trans);
      }
      const origin = this._trans.getOrigin();
      const rot = this._trans.getRotation();
      snap[base + 0] = origin.x();
      snap[base + 1] = origin.y();
      snap[base + 2] = origin.z();
      snap[base + 3] = rot.x();
      snap[base + 4] = rot.y();
      snap[base + 5] = rot.z();
      snap[base + 6] = rot.w();
      snap[base + 7] = 1;
    }

    this._writeVehicleWheels(snap);

    this.clothDataPackets.length = 0;
    for(const c of this.cloths) {
      const nodes = c.sb.get_m_nodes();
      const positions = c.positions;
      for(let i = 0;i < c.count;i++) {
        const p = nodes.at(i).get_m_x();
        const offset = i * 3;
        positions[offset] = p.x(); positions[offset + 1] = p.y(); positions[offset + 2] = p.z();
      }
      this.clothDataPackets.push(c.packet);
    }

    this.softBodyDataPackets.length = 0;
    for(const c of this.softBodies) {
      const nodes = c.sb.get_m_nodes();
      const positions = c.positions;
      for(let i = 0;i < c.count;i++) {
        const p = nodes.at(i).get_m_x();
        const offset = i * 3;
        positions[offset] = p.x(); positions[offset + 1] = p.y(); positions[offset + 2] = p.z();
      }
      this.softBodyDataPackets.push(c.packet);
    }

    this._detectCollision();
  }

  setGravityScale(idx, scale) {
    const body = this.rigidBodies[idx];
    if(!body) return;
    this._origin2.setValue(0, scale, 0);
    body.setGravity(this._origin2);
  }

  getBodyState(idx, msgID) {
    const body = this.rigidBodies[idx];
    if(!body) { self.postMessage({cmd: 'getBodyState', id: msgID, state: null}); return; }
    const transform = body.getWorldTransform();
    const origin = transform.getOrigin(), rotation = transform.getRotation();
    const linear = body.getLinearVelocity(), angular = body.getAngularVelocity();
    self.postMessage({cmd: 'getBodyState', id: msgID, state: {
      position: {x: origin.x(), y: origin.y(), z: origin.z()},
      quaternion: {x: rotation.x(), y: rotation.y(), z: rotation.z(), w: rotation.w()},
      linearVelocity: {x: linear.x(), y: linear.y(), z: linear.z()},
      angularVelocity: {x: angular.x(), y: angular.y(), z: angular.z()},
      sleeping: !body.isActive()
    }});
  }

  setKinematicRotation(idx, x, y, z, w = 1) {
    const body = this.rigidBodies[idx];
    if(!body) return;
    this._quat.setValue(x, y, z, w);
    const transform = body.getWorldTransform();
    transform.setRotation(this._quat);
    body.setWorldTransform(transform);
    body.getMotionState()?.setWorldTransform(transform);
    this.dynamicsWorld.updateSingleAabb(body);
    body.activate(true);
  }

  isSleeping(idx, msgID) {
    const body = this.rigidBodies[idx];
    if(!body) return;
    self.postMessage({cmd: 'isSleeping', id: msgID, isSleeping: !body.isActive()});
  }

  setCollisionFlags(idx, flags) {
    this.rigidBodies[idx].setCollisionFlags(flags);
  }

  switchToKinematic(idx) {
    const b = this.rigidBodies[idx];
    if(!b) return;
    if(!b.isKinematic) {
      if(typeof b.getInvMass === 'function') {
        const invMass = b.getInvMass();
        b._beastDynamicMass = invMass > 0 ? 1 / invMass : (b._beastDynamicMass || 1);
      } else {
        b._beastDynamicMass = b._beastDynamicMass || 1;
      }
    }
    b.isKinematic = true;
    b.setCollisionFlags(2);
    const localInertia = this._zero;
    b.setMassProps(0, localInertia);
    b.updateInertiaTensor();
    b.setActivationState(4);
    this.dynamicsWorld.updateSingleAabb(b);
    b.activate(true);
  }

  switchToDinamic(idx) {
    const b = this.rigidBodies[idx];
    if(!b) return;
    const mass = b._beastDynamicMass || 1;
    b.isKinematic = false;
    b.setCollisionFlags(0);
    const localInertia = this._zero;
    b.getCollisionShape().calculateLocalInertia(mass, localInertia);
    b.setMassProps(mass, localInertia);
    b.updateInertiaTensor();
    b.setActivationState(1);
    b.activate();
  }

  removeRigidBody(idx) {
    if(this._heightfieldAllocationsByIdx?.has(idx)) {
      this._freeHeightfieldAt(idx);
      this.rigidBodies[idx] = null;
      return;
    }
    const b = this.rigidBodies[idx];
    if(b) {
      this.ptrToName?.delete(this.Ammo.getPointer(b));
      this.dynamicsWorld.removeRigidBody(b);
    }
    this.rigidBodies[idx] = null;
  }

  setBodyTransform(idx, x, y, z) {
    const body = this.rigidBodies[idx];
    if(!body) return;
    const t = body.getWorldTransform();
    this._origin2.setValue(x, y, z);
    t.setOrigin(this._origin2);
    body.setWorldTransform(t);
    body.getMotionState()?.setWorldTransform(t);
    this._origin3.setValue(0, 0, 0);
    body.setLinearVelocity(this._origin3);
    body.setAngularVelocity(this._origin3);
    body.clearForces();
  }

  _detectCollision() {
    const dispatcher = this.dynamicsWorld.getDispatcher();
    const numManifolds = dispatcher.getNumManifolds();
    this._currentCollisions.clear();
    for(let i = 0;i < numManifolds;i++) {
      const manifold = dispatcher.getManifoldByIndexInternal(i);
      if(manifold.getNumContacts() === 0) continue;
      const ptr0 = Ammo.getPointer(manifold.getBody0());
      const ptr1 = Ammo.getPointer(manifold.getBody1());
      const name0 = this.ptrToName.get(ptr0);
      const name1 = this.ptrToName.get(ptr1);
      if(!name0 || !name1) continue;
      if(name0 === 'ground' || name1 === 'ground') continue;
      const key = name0 < name1
        ? name0 + "|" + name1
        : name1 + "|" + name0;
      this._currentCollisions.add(key);
      if(!this.lastCollisionState.has(key)) {
        const contact = manifold.getContactPoint(0);
        const normal = contact.get_m_normalWorldOnB();
        self.postMessage({
          cmd: 'collision', body0Name: name0, body1Name: name1,
          normal: [normal.x(), normal.y(), normal.z()]
        });
      }
    }
    let temp = this.lastCollisionState;
    this.lastCollisionState = this._currentCollisions;
    this._currentCollisions = temp;
  }
}

const ammo = new MatrixAmmoWorker();

self.onmessage = async ({data}) => {
  const {cmd, id} = data;
  switch(cmd) {
    case 'init': {
      try {
        await ammo.init(data.options);
        self.postMessage({cmd: 'ready', id});
      } catch(e) {
        console.error('[ammo-worker] init failed:', e);
      }
      break;
    }
    case 'addBody': {
      const idx = ammo.addBody(data.pOptions);
      const cloth = ammo.cloths.find(c => c.startIndex === idx);
      const softBody = ammo.softBodies.find(c => c.startIndex === idx);
      self.postMessage({
        cmd: 'bodyAdded', id, idx, sab: ammo._sab,
        count: softBody ? softBody.count : (cloth ? cloth.count : 1),
        nx: cloth?.nx, ny: cloth?.ny,
        vertexToNode: softBody?.vertexToNode,
        vertexOffsets: softBody?.vertexOffsets
      });
      break;
    }
    case 'step': {
      ammo.step();
      if(ammo._snapshot) {
        if(ammo._useSAB) {
          self.postMessage({
            cmd: 'snapshot', snap: ammo._snapshot,
            clothPackets: ammo.clothDataPackets,
            softBodyPackets: ammo.softBodyDataPackets
          });
        } else {
          const copy = ammo._snapshot.slice();
          self.postMessage({
            cmd: 'snapshot', snap: copy,
            clothPackets: ammo.clothDataPackets,
            softBodyPackets: ammo.softBodyDataPackets
          }, [copy.buffer]);
        }
      }
      break;
    }
    case 'addVehicle': {
      const r = ammo.addVehicle(data.pOptions);
      self.postMessage({cmd: 'vehicleAdded', id, sab: ammo._sab, ...r});
      break;
    }
    case 'vehicleControl': ammo.vehicleControl(data.vid, data.engine, data.steering, data.brake); break;
    case 'resetVehicle': ammo.resetVehicle(data.vid, data.position, data.yawDeg); break;
    case 'applyVehicleBoost': ammo.applyVehicleBoost(data.vid, data.ix, data.iy, data.iz, data.maxSpeed); break;
    case 'replaceHeightfield': {
      const rIdx = ammo.replaceHeightfield(data.idx, data.pOptions);
      self.postMessage({cmd: 'heightfieldReplaced', id, idx: rIdx});
      break;
    }
    case 'getVehicleSpeed': ammo.getVehicleSpeed(data.vid, data.id); break;
    case 'applyClothForce': ammo.applyClothForce(data.startIndex, data.x, data.y, data.z); break;
    case 'applyImpulse': ammo.applyImpulse(data.idx, data.x, data.y, data.z); break;
    case 'shootBody': ammo.shootBody(data.idx, data.lx, data.ly, data.lz, data.ax, data.ay, data.az); break;
    case 'setActivationState': ammo.setActivationState(data.idx, data.s); break;
    case 'activate': ammo.activate(data.idx, data.s); break;
    case 'setDamping': ammo.setDamping(data.idx, data.l, data.a); break;
    case 'setRestitution': ammo.setRestitution(data.idx, data.s); break;
    case 'setFriction': ammo.setFriction(data.idx, data.s); break;
    case 'setHingeLimit': ammo.setHingeLimit(data.idx, data.v0, data.v1, data.v2, data.v3, data.v4); break;
    case 'explode': ammo.explode(data.idx, data.x, data.y, data.z, data.radius, data.strength); break;
    case 'explodeAll': ammo.explodeAll(data.idxs, data.x, data.y, data.z, data.radius, data.strength); break;
    case 'applyTorque': ammo.applyTorque(data.idx, data.x, data.y, data.z); break;
    case 'setLinearVelocity': ammo.setLinearVelocity(data.idx, data.x, data.y, data.z); break;
    case 'setBodyAngularVelocity': ammo.setBodyAngularVelocity(data.idx, data.x, data.y, data.z); break;
    case 'setKinematicRotation': ammo.setKinematicRotation(data.idx, data.x, data.y, data.z, data.w); break;
    case 'setKinematicTransform': ammo.setKinematicTransform(data.idx, data.x, data.y, data.z); break;
    case 'setKinematicPose': ammo.setKinematicPose(data.idx, data.x, data.y, data.z, data.qx, data.qy, data.qz, data.qw); break;
    case 'setStaticTransform': ammo.setStaticTransform(data.idx, data.x, data.y, data.z, data.yawDeg ?? 0); break;
    case 'setGravity': ammo.setGravity(data.x, data.y, data.z); break;
    case 'setSleepingThresholds': ammo.setSleepingThresholds(data.idx, data.linear, data.angular); break;
    case 'setAngularFactor': ammo.setAngularFactor(data.idx, data.x, data.y, data.z); break;
    case 'setRollingFriction': ammo.setRollingFriction(data.idx, data.friction); break;
    case 'addHingeConstraint': ammo.addHingeConstraint(data.idxA, data.idxB, data.options, data.id); break;
    case 'enableAngularMotor': ammo.enableAngularMotor(data.constraintIdx, data.enable, data.targetVelocity, data.maxMotorImpulse); break;
    case 'setCollisionFlags': ammo.setCollisionFlags(data.idx, data.flags); break;
    case 'clearBody': ammo.clearBody(data.idx); break;
    case 'setBodyTransform': ammo.setBodyTransform(data.idx, data.x, data.y, data.z); break;
    case 'setGravityScale': ammo.setGravityScale(data.idx, data.scale); break;
    case 'getPosition': ammo.getPosition(data.idx, data.id); break;
    case 'removeRigidBody': ammo.removeRigidBody(data.idx, data.flags); break;
    case 'speedUpSimulation': ammo.speedUpSimulation(data.value); break;
    case 'createChain': ammo.createChain(data.ids, data.size, data.mass, data.marginSpace); break;
    case 'getQuaternion': ammo.getQuaternion(data.idx, data.id); break;
    case 'getBodyState': ammo.getBodyState(data.idx, data.id); break;
    case 'isSleeping': ammo.isSleeping(data.idx, data.id); break;
    case 'switchToKinematic': ammo.switchToKinematic(data.idx); break;
    case 'switchToDinamic': ammo.switchToDinamic(data.idx); break;
  }
};