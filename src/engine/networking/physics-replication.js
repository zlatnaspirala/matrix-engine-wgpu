/**
 * Generic pose replication for paired local/remote physics bodies.
 * Defaults preserve the paired-video public-chat convention; options can
 * provide engine-specific ownership, remote-name, and body-selection rules.
 */
export function activatePhysicsReplication(engine, net, options = {}) {
  const interval = Math.max(25, options.interval || 50);
  const poseMessageType = options.messageType || 'beast-physics-pose';
  const inputMessageType = options.inputMessageType || 'beast-physics-input';
  const visualMode = options.replicationMode === 'visual';
  const remoteBodies = new Set();
  const lastSequence = new Map();
  const inFlight = new Set();
  const visualTargets = new Map();
  const maxInputMagnitude = Number.isFinite(options.maxInputMagnitude) && options.maxInputMagnitude > 0
    ? options.maxInputMagnitude
    : 25000;
  let visualUpdater = null;
  let timer = null;
  let started = false;
  let disposed = false;
  let sequence = 0;

  const sanitizeVector = (raw, maxMag) => {
    const x = Number(raw?.x ?? 0);
    const y = Number(raw?.y ?? 0);
    const z = Number(raw?.z ?? 0);
    if(![x, y, z].every(Number.isFinite)) return null;
    const mag = Math.hypot(x, y, z);
    if(mag === 0) return null;
    if(mag > maxMag) {
      const s = maxMag / mag;
      return {x: x * s, y: y * s, z: z * s};
    }
    return {x, y, z};
  };

  const physics = () => engine?.matrixPhysics;
  const peerId = () => String(net?.id || '');
  const bodyKey = (name, remoteName) => [String(name), String(remoteName)].sort().join('|');

  const findBody = name => {
    for(const [idx, object] of physics()?._bodyIndexMap || []) {
      if(object?.name === name) return {idx, object};
    }
    if(visualMode && typeof engine?.getSceneObjectByName === 'function') {
      const object = engine.getSceneObjectByName(name);
      if(object) return {idx: null, object};
    }
    return null;
  };

  const ownerFor = (object, localPeerId = peerId()) => {
    if(typeof options.ownerFor === 'function') {
      return String(options.ownerFor(object, localPeerId) || '');
    }
    const name = String(object?.name || '');
    const remoteName = String(object?.position?.remoteName || '');
    if(name.startsWith('local-video-')) return name.slice('local-video-'.length);
    if(remoteName.startsWith('local-video-')) return remoteName.slice('local-video-'.length);
    return '';
  };

  const remoteNameFor = (object, localPeerId = peerId()) => {
    if(typeof options.remoteNameFor === 'function') {
      return String(options.remoteNameFor(object, localPeerId) || '');
    }
    return String(object?.position?.remoteName || '');
  };

  const isReplicated = (object, localPeerId = peerId()) => {
    if(typeof options.isReplicated === 'function') {
      return options.isReplicated(object, localPeerId);
    }
    return typeof object?.position?.remoteName === 'string' && !!object.position.remoteName;
  };

  const sendTo = (message, target) => {
    if(net?.send) net.send({...message, toRemote: [target]}, [target]);
  };

  const setReplicaMode = (idx, isOwner) => {
    if(visualMode) return;
    const p = physics();
    if(isOwner) {
      if(remoteBodies.has(idx)) {
        p?.switchToDinamic?.(idx);
        remoteBodies.delete(idx);
      }
    } else if(!remoteBodies.has(idx)) {
      p?.switchToKinematic?.(idx);
      remoteBodies.add(idx);
    }
  };

  const receive = event => {
    const message = event.detail?.data;
    const sender = String(event.detail?.peerId || '');
    if(!started || !message || message.room !== net?.sessionName || !sender) return;
    const p = physics();
    if(!p) return;

    if(message.type === poseMessageType) {
      if(message.ownerPeerId !== sender || message.ownerPeerId === peerId()) return;
      if(typeof message.remoteName !== 'string' || !message.remoteName ||
         !message.position || !message.quaternion) return;
      const pos = message.position, q = message.quaternion;
      if(![pos.x, pos.y, pos.z, q.x, q.y, q.z, q.w].every(Number.isFinite)) return;

      const body = findBody(message.remoteName);
      if(!body || ownerFor(body.object) !== message.ownerPeerId) return;
      const seqKey = sender + '|' + message.remoteName;
      const previous = lastSequence.get(seqKey) || 0;
      if(Number(message.seq) <= previous) return;
      lastSequence.set(seqKey, Number(message.seq) || previous + 1);

      setReplicaMode(body.idx, false);
      if(visualMode) {
        const yaw = Math.atan2(
          2 * (q.w * q.y + q.x * q.z),
          1 - 2 * (q.y * q.y + q.z * q.z)
        ) * 180 / Math.PI;
        visualTargets.set(message.remoteName, {
          object: body.object,
          position: {x: pos.x, y: pos.y, z: pos.z},
          yaw
        });
        if(!body.object.__brmVisualInitialized) {
          body.object.position?.setPosition?.(pos.x, pos.y, pos.z, false);
          if(body.object.rotation) body.object.rotation.y = yaw;
          body.object.__brmVisualInitialized = true;
        }
        return;
      }
      if(typeof p.setKinematicPose === 'function') {
        p.setKinematicPose(body.idx, pos.x, pos.y, pos.z, q.x, q.y, q.z, q.w);
      } else {
        p.setKinematicTransform?.(body.idx, pos.x, pos.y, pos.z);
        p.setKinematicRotation?.(body.idx, q.x, q.y, q.z, q.w);
      }
      return;
    }

    if(message.type === inputMessageType) {
      if(message.ownerPeerId !== peerId() || !message.targetName) return;
      const target = findBody(message.targetName);
      if(!target || ownerFor(target.object) !== peerId()) return;
      const v = sanitizeVector(message.vector, maxInputMagnitude);
      if(!v) return;
      if(message.action === 'impulse') p.applyImpulse?.(target.idx, v);
      else if(message.action === 'torque') p.applyTorque?.(target.idx, v);
    }
  };

  const publish = async () => {
    const p = physics();
    const me = peerId();
    if(disposed || !started || !me || !net?.send || !p?._bodyIndexMap) return;

    for(const [idx, object] of p._bodyIndexMap) {
      if(!isReplicated(object, me)) continue;
      const remoteName = remoteNameFor(object, me);
      if(!remoteName) continue;
      const owner = ownerFor(object, me);
      if(!owner) continue;
      const isOwner = owner === me;
      setReplicaMode(idx, isOwner);
      if(!isOwner || inFlight.has(idx)) continue;

      inFlight.add(idx);
      try {
        let position, quaternion;
        if(typeof options.getPose === 'function') {
          const pose = await options.getPose(object, idx);
          position = pose?.position;
          quaternion = pose?.quaternion;
        }
        if(!position || !quaternion) {
          [position, quaternion] = await Promise.all([
            p.getPosition?.(idx),
            p.getQuaternion?.(idx)
          ]);
        }
        if(disposed || !position || !quaternion ||
           ![position.x, position.y, position.z,
             quaternion.x, quaternion.y, quaternion.z, quaternion.w].every(Number.isFinite)) continue;
        net.send({
          type: poseMessageType,
          room: net.sessionName,
          seq: ++sequence,
          ownerPeerId: me,
          sceneName: object.name,
          remoteName,
          bodyKey: bodyKey(object.name, remoteName),
          position,
          quaternion
        });
      } catch(error) {
        console.warn('[physics-replication] pose read failed:', object?.name, error);
      } finally {
        inFlight.delete(idx);
      }
    }
  };

  const forwardInput = (action, idx, vector) => {
    const object = physics()?._bodyIndexMap?.get(idx);
    const remoteName = remoteNameFor(object, peerId());
    const owner = ownerFor(object, peerId());
    if(!object || !remoteName || !owner || owner === peerId()) return false;
    const clean = sanitizeVector(vector, maxInputMagnitude);
    if(!clean) return true;
    sendTo({
      type: inputMessageType,
      room: net.sessionName,
      ownerPeerId: owner,
      targetName: remoteName,
      action,
      vector: clean,
      seq: ++sequence
    }, owner);
    return true;
  };

  const p = physics();
  const originalImpulse = p?.applyImpulse?.bind(p);
  const originalTorque = p?.applyTorque?.bind(p);
  if(p && originalImpulse) {
    p.applyImpulse = (idx, vector) => {
      if(forwardInput('impulse', idx, vector)) return;
      return originalImpulse(idx, vector);
    };
  }
  if(p && originalTorque) {
    p.applyTorque = (idx, vector) => {
      if(forwardInput('torque', idx, vector)) return;
      return originalTorque(idx, vector);
    };
  }

  const start = () => {
    if(disposed || started || !peerId()) return;
    started = true;
    if(visualMode && !visualUpdater) {
      visualUpdater = {
        update: () => {
          for(const target of visualTargets.values()) {
            const object = target.object;
            if(!object?.position) continue;
            const position = object.position;
            const blend = 0.24;
            position.setPosition(
              position.x + (target.position.x - position.x) * blend,
              position.y + (target.position.y - position.y) * blend,
              position.z + (target.position.z - position.z) * blend,
              false
            );
            if(object.rotation) {
              let delta = ((target.yaw - object.rotation.y + 540) % 360) - 180;
              object.rotation.y += delta * blend;
            }
          }
        }
      };
      engine?.autoUpdate?.push?.(visualUpdater);
    }
    timer = setInterval(publish, interval);
    publish();
  };

  addEventListener('webrtc-message', receive);
  addEventListener('net-ready', start);
  if(peerId()) start();

  return {
    clearRemoteObject(remoteName) {
      if(typeof remoteName === 'string' && remoteName) {
        visualTargets.delete(remoteName);
        const suffix = '|' + remoteName;
        for(const key of lastSequence.keys()) {
          if(key.endsWith(suffix)) lastSequence.delete(key);
        }
      }
    },
    dispose() {
      disposed = true;
      if(timer) clearInterval(timer);
      removeEventListener('webrtc-message', receive);
      removeEventListener('net-ready', start);
      if(p && originalImpulse) p.applyImpulse = originalImpulse;
      if(p && originalTorque) p.applyTorque = originalTorque;
      remoteBodies.clear();
      lastSequence.clear();
      inFlight.clear();
      visualTargets.clear();
      if(visualUpdater && engine?.autoUpdate) {
        const index = engine.autoUpdate.indexOf(visualUpdater);
        if(index !== -1) engine.autoUpdate.splice(index, 1);
      }
      visualUpdater = null;
    }
  };
}
