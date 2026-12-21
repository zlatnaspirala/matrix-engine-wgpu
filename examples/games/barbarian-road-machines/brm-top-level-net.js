import MatrixEngineWGPU from "../../../src/world.js";
import {downloadMeshes} from '../../../src/engine/loader-obj.js';
import {GeometryFactory} from "../../../src/engine/geometry-factory.js";
import {addRaycastsListener} from "../../../src/engine/raycast.js";
import {isMobile, PATHS, sleep} from "../../../src/engine/utils.js";
import {loadMapTrace} from "./map-trace.js";
import {MobileDOM} from "../../../src/engine/cameras.js";
import {activateNet2} from "../../../src/engine/networking/net.js";

// https://heyheythere.itch.io/vehicle-sfx

let ground1;

const multiplayerQuery = new URLSearchParams(window.location.search);
const multiplayerDefaults = {
  room: multiplayerQuery.get('room') || 'barbarian-road-machines',
  // signalingUrl: multiplayerQuery.get('signal') || `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.hostname}:2020`
  signalingUrl: multiplayerQuery.get('signal') || `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//127.0.0.1:2020`
};

function quaternionToEulerDegrees(q) {
  if(!q || ![q.x, q.y, q.z, q.w].every(Number.isFinite)) return {x: 0, y: 0, z: 0};
  // Match mesh-obj's X -> Y -> Z Euler composition (rotations are degrees).
  const sinX = 2 * (q.w * q.x - q.y * q.z);
  const cosX = 1 - 2 * (q.x * q.x + q.y * q.y);
  const sinY = Math.max(-1, Math.min(1, 2 * (q.x * q.z + q.w * q.y)));
  const sinZ = 2 * (q.w * q.z - q.x * q.y);
  const cosZ = 1 - 2 * (q.y * q.y + q.z * q.z);
  const degrees = 180 / Math.PI;
  return {
    x: Math.atan2(sinX, cosX) * degrees,
    y: Math.asin(sinY) * degrees,
    z: Math.atan2(sinZ, cosZ) * degrees
  };
}

function angleDelta(from, to) {
  return ((to - from + 540) % 360) - 180;
}

export var racegame = function() {

  console.log('RACE ');
  const raceGame = new MatrixEngineWGPU({
    canvasSize: 'fullscreen',
    // useJolt: true,
    // useCannon: true,
    useAmmo: true,
    fastRender: 0.9,
    MAX_SPOTLIGHTS: 2,
    GPUCullingRad: 1510,
    render: 'GPUInstancedDraw',
    MAX_BONES: 0,
    mainCameraParams: {noEvent: false, type: 'WASD', responseCoef: 1000, usePointerEvents: false, },
    clearColor: {r: 0, g: 0, b: 0, a: 1}
  }, () => {

    MobileDOM.addButton("RESTART", async () => {

    }, () => {}, {left: '80', bottom: '50'});

    raceGame.matrixSounds.createAudio('music', 'res/audios/hyperball_pursuit.mp3', 1);
    //  raceGame.matrixSounds.createAudio('music', 'res/audios/rpg/wizard-rider.mp3', 1)
    raceGame.matrixSounds.createAudio('push', 'res/audios/push.mp3', 1);
    // raceGame.matrixSounds.createAudio('click1', './res/audios/kenney/mp3/click1.mp3', 4);
    // raceGame.matrixSounds.createAudio('click3', './res/audios/kenney/mp3/click3.mp3', 4);
    raceGame.matrixSounds.audios.music.volume = 0.05;
    raceGame.matrixSounds.audios.music.loop = true;
    raceGame.matrixSounds.audios.push.volume = 1;
    raceGame.matrixSounds.play('music');

    addRaycastsListener();
    raceGame.addLight();
    raceGame.activateSunFlare();

    let prevent = false;
    addEventListener('PhysicsReady', () => {
      if(prevent == true) return;
      prevent = true;
      downloadMeshes({
        cube: "./res/meshes/blender/cube.obj",
        ball: "./res/meshes/shapes/sphere.obj",
        wheel: "./res/meshes/obj/4wdtire.obj",
        vehicle: './res/meshes/obj/vehicle.obj',
        ramp1: "./res/meshes/env/ramp-jumpers/jumper2.obj"
      }, onMeshesLoaded, {scale: [1, 1, 1]});
    });

    async function onMeshesLoaded(meshes) {

      const mapInfo = await loadMapTrace(raceGame, meshes);
      // Spawn the car above the imported heightfield at its starting X/Z.
      const vehicleSpawnY = mapInfo.spawnHeight + 5.2;

      // testa

      const ramp1 = raceGame.addMeshObj({
        material: {type: 'standard', share: true},
        position: {x: 4.5, y: 21, z: -46},
        scale: [1, 1, 1],
        texturesPaths: ['./res/textures/blankgray2.webp'],
        name: 'ramp1',
        mesh: meshes.ramp1,
        physics: {
          enabled: true,
          mass: 111,
          geometry: "ConvexHull",
          vertices: meshes.ramp1.vertices
        }
      });

      const chassis = raceGame.addMeshObj({
        position: {x: 0, y: vehicleSpawnY - 1.0, z: -10},
        scale: [2, 2, 2],
        texturesPaths: ['./res/textures/rust.jpg'],
        name: 'cannon-car-chassis',
        mesh: meshes.vehicle,
        physics: {enabled: false}
      });

      const wheelMeshes = [0, 1, 2, 3].map(i => raceGame.addMeshObj({
        position: {x: 0, y: vehicleSpawnY - 0.7, z: -10},
        scale: [0.2, 0.2, 0.2],
        texturesPaths: ['./res/textures/gold-1.webp'],
        name: 'cannon-car-wheel-' + i,
        mesh: meshes.wheel,
        physics: {enabled: false}
      }));


      // jolt setup
      const vehicleId = await raceGame.matrixPhysics.addVehicle(chassis, wheelMeshes, {
        name: 'car',
        position: {x: 0, y: vehicleSpawnY, z: -10},
        rotation: {x: 0, y: 180, z: 0},
        scale: [2, 1, 3],
        mass: 500, // 180,
        friction: 0.5,
        vehicle: {
          wheelRadius: 0.9,
          suspensionRestLength: 0.6,
          wheelConnectionY: -0.5,
          suspensionStiffness: 30,
          frictionSlip: 15,
          rollInfluence: 0.001
        }
      });

      // ammo and cannosjs setup
      // const vehicleId = await raceGame.matrixPhysics.addVehicle(chassis, wheelMeshes, {
      //   name: 'car',
      //   position: {x: 0, y: vehicleSpawnY, z: -10},
      //   rotation: {x: 0, y: 180, z: 0},
      //   scale: [2, 1, 3],
      //   mass: 180,
      //   friction: 0.5,
      //   vehicle: {
      //     wheelRadius: 0.9,
      //     suspensionRestLength: 0.6,
      //     wheelConnectionY: -0.5,
      //     suspensionStiffness: 30,
      //     frictionSlip: 5,
      //     rollInfluence: 0.01
      //   }
      // });

      const camera = raceGame.cameras.WASD;
      // Simple position-only chase: follow the chassis position directly.
      // Keep a fixed world-space offset and fixed view orientation; do not
      // derive camera movement or yaw from asynchronously updated wheel data.
      const CAMERA_OFFSET_X = 0;
      const CAMERA_OFFSET_Y = 5.5;
      const CAMERA_OFFSET_Z = -6;
      camera.setPitch(-0.22);
      camera.setYaw(Math.PI);
      camera.setFollow(null);

      let lastEngine = 0, lastSteering = 0, lastBrake = 0,
        CAMERA_DISTANCE = 7, CAMERA_HEIGHT = 5;
      raceGame.autoUpdate.push({
        update: () => {
          // Front and rear axle centers from live physics wheel positions.
          const w0 = wheelMeshes[0].position;
          const w1 = wheelMeshes[1].position;
          const w2 = wheelMeshes[2].position;
          const w3 = wheelMeshes[3].position;

          const forwardX = (w0.x + w1.x - w2.x - w3.x) * 0.5;
          const forwardZ = (w0.z + w1.z - w2.z - w3.z) * 0.5;

          const lengthSq = forwardX * forwardX + forwardZ * forwardZ;

          if(lengthSq > 0.0001) {
            const invLength = 1 / Math.sqrt(lengthSq);

            const dirX = forwardX * invLength;
            const dirZ = forwardZ * invLength;

            // Camera position behind the car.
            const desiredX = chassis.position.x - dirX * CAMERA_DISTANCE;
            const desiredY = chassis.position.y + CAMERA_HEIGHT;
            const desiredZ = chassis.position.z - dirZ * CAMERA_DISTANCE;

            camera.setPosition(
              desiredX,
              desiredY,
              desiredZ
            );

            // Face the car's heading.
            camera.setYaw(Math.atan2(-dirX, -dirZ));
          }

          const digital = camera._digital;


          // ammo and cannonjs vehicle control
          // const engine = digital & 2 ? 1500 : digital & 1 ? -800 : 0;
          const engine = digital & 2 ? -800 : digital & 1 ? 1500 : 0;

          const steering = digital & 4 ? 0.4 : digital & 8 ? -0.4 : 0;
          const brake = digital & 16 ? 60 : 0;

          if(engine === lastEngine && steering === lastSteering && brake === lastBrake) return;

          lastEngine = engine;
          lastSteering = steering;
          lastBrake = brake;

          raceGame.matrixPhysics.vehicleControl(vehicleId, engine, steering, brake);
        }
      });

      // Spotlight 0 follows the car; keep the six animated road lights separate.
      const carFollowLight = raceGame.lightContainer[0];
      carFollowLight.setIntensity(100);
      carFollowLight.setRange(100);
      carFollowLight.innerCutoff = 0.88;
      carFollowLight.outerCutoff = 0.72;
      carFollowLight.updater.push(() => {
        const p = chassis.position;
        carFollowLight.setPosition(p.x, p.y + 142, p.z);
        carFollowLight.setTarget(p.x, p.y, p.z);
      });

      // Multiplayer is opt-in: the network panel exposes room selection and
      // join/leave controls. Simulation remains local; peers exchange car poses.
      const remoteCars = new Map();
      const remoteCarPool = [];
      const MAX_REMOTE_CARS = 8;
      const POSE_INTERVAL_MS = 80;
      let poseTimer = null;
      let posePublishInFlight = false;
      let poseSequence = 0;
      let remoteCarSerial = 0;
      let multiplayerButton;
      let lastRemoteUpdate = raceGame.now || 0;
      const localCarParts = [chassis, ...wheelMeshes];
      const localBodyIndices = localCarParts.map(part => raceGame.matrixPhysics.getBodyByName(part.name));

      const setMultiplayerLabel = (text) => {
        if(multiplayerButton) multiplayerButton.textContent = text;
      };

      const makeRemoteCar = () => {
        console.log('makeRemoteCar makeRemoteCar makeRemoteCar')
        const remoteChassis = raceGame.addMeshObj({
          position: {x: 0, y: -10000, z: 0},
          scale: [2, 2, 2],
          texturesPaths: ['./res/textures/rust.jpg'],
          name: `brm-remote-car-${++remoteCarSerial}`,
          mesh: meshes.vehicle,
          physics: {enabled: false}
        });
        const remoteWheels = [0, 1, 2, 3].map(i => raceGame.addMeshObj({
          position: {x: 0, y: -10000, z: 0},
          scale: [0.2, 0.2, 0.2],
          texturesPaths: ['./res/textures/gold-1.webp'],
          name: `brm-remote-wheel-${remoteCarSerial}-${i}`,
          mesh: meshes.wheel,
          physics: {enabled: false}
        }));
        return {parts: [remoteChassis, ...remoteWheels], targets: null};
      };

      const acquireRemoteCar = (peerId) => {
        let remote = remoteCars.get(peerId);
        if(remote) return remote;
        if(remoteCarPool.length) remote = remoteCarPool.pop();
        else if(remoteCarCount() < MAX_REMOTE_CARS) remote = makeRemoteCar();
        else return null;
        remote.targets = null;
        remote.initialized = false;
        remoteCars.set(peerId, remote);
        return remote;
      };

      const remoteCarCount = () => remoteCars.size + remoteCarPool.length;

      const parkRemoteCar = (peerId) => {
        const remote = remoteCars.get(peerId);
        if(!remote) return;
        remote.parts.forEach(part => part.position.setPosition(0, -10000, 0));
        remote.targets = null;
        remote.initialized = false;
        remoteCars.delete(peerId);
        remoteCarPool.push(remote);
      };

      const receiveCarPose = (event) => {
        const message = event.detail?.data;
        const peerId = String(event.detail?.peerId || '');
        if(!raceGame.net || !peerId || peerId === String(raceGame.net.id || '') ||
          message?.type !== 'brm-car-pose' || message.version !== 1 ||
          message.room !== raceGame.net.sessionName || !Array.isArray(message.parts) || message.parts.length !== 5) return;

        const validParts = message.parts.every(part =>
          part?.position && [part.position.x, part.position.y, part.position.z].every(Number.isFinite) &&
          part?.rotation && [part.rotation.x, part.rotation.y, part.rotation.z].every(Number.isFinite));
        if(!validParts) return;

        const remote = acquireRemoteCar(peerId);
        if(remote) {
          remote.targets = message.parts;
          if(!remote.initialized) {
            remote.parts.forEach((part, index) => {
              const target = message.parts[index];
              part.position.setPosition(target.position.x, target.position.y, target.position.z);
              part.rotation.setRotation(target.rotation.x, target.rotation.y, target.rotation.z);
            });
            remote.initialized = true;
          }
        }
      };

      const publishCarPose = async () => {
        const net = raceGame.net;
        if(posePublishInFlight || !net?.id || !net.send || !raceGame.matrixPhysics || localBodyIndices.some(index => index < 0)) return;
        posePublishInFlight = true;
        try {
          const rotations = await Promise.all(localBodyIndices.map(index => raceGame.matrixPhysics.getQuaternion(index)));
          if(raceGame.net !== net || !net.id) return;
          const parts = localCarParts.map((part, index) => ({
            position: {x: part.position.x, y: part.position.y, z: part.position.z},
            rotation: quaternionToEulerDegrees(rotations[index])
          }));
          net.send({type: 'brm-car-pose', version: 1, room: net.sessionName, seq: ++poseSequence, parts});
        } catch(error) {
          console.warn('[BRM multiplayer] Could not publish car pose:', error);
        } finally {
          posePublishInFlight = false;
        }
      };

      const startPosePublishing = () => {
        if(poseTimer) clearInterval(poseTimer);
        poseTimer = setInterval(publishCarPose, POSE_INTERVAL_MS);
        publishCarPose();
      };

      const handleNetworkReady = (event) => {
        if(event.detail?.room && raceGame.net && event.detail.room !== raceGame.net.sessionName) return;
        startPosePublishing();
        setMultiplayerLabel('RACE MULTIPLAYER: JOINED');
      };
      const handlePeerReady = () => {
        setMultiplayerLabel(`RACE MULTIPLAYER: ${raceGame.net?.getPeers?.().length || 0} PEERS`);
        publishCarPose();
      };
      const handlePeerLeft = (event) => {
        parkRemoteCar(String(event.detail?.connectionId || ''));
        setMultiplayerLabel(`RACE MULTIPLAYER: ${raceGame.net?.getPeers?.().length || 0} PEERS`);
      };

      addEventListener('webrtc-message', receiveCarPose);
      addEventListener('net-ready', handleNetworkReady);
      addEventListener('webrtc-peer-ready', handlePeerReady);
      addEventListener('connectionDestroyed', handlePeerLeft);
      const handleNetworkLeft = () => {
        if(poseTimer) clearInterval(poseTimer);
        poseTimer = null;
        remoteCars.forEach((_, peerId) => parkRemoteCar(peerId));
        setMultiplayerLabel('RACE MULTIPLAYER: CONNECT');
      };
      addEventListener('net-left', handleNetworkLeft);

      const remoteCarUpdater = {
        update: now => {
          const delta = Math.max(0, Math.min(0.1, now - lastRemoteUpdate));
          lastRemoteUpdate = now;
          const blend = Math.min(1, delta * 12);
          for(const remote of remoteCars.values()) {
            if(!remote.targets) continue;
            remote.parts.forEach((part, index) => {
              const target = remote.targets[index];
              const p = part.position;
              p.setPosition(
                p.x + (target.position.x - p.x) * blend,
                p.y + (target.position.y - p.y) * blend,
                p.z + (target.position.z - p.z) * blend
              );
              const r = part.rotation;
              r.setRotation(
                r.x + angleDelta(r.x, target.rotation.x) * blend,
                r.y + angleDelta(r.y, target.rotation.y) * blend,
                r.z + angleDelta(r.z, target.rotation.z) * blend
              );
            });
          }
        }
      };
      raceGame.autoUpdate.push(remoteCarUpdater);

      multiplayerButton = document.createElement('button');
      multiplayerButton.type = 'button';
      multiplayerButton.textContent = 'RACE MULTIPLAYER: CONNECT';
      Object.assign(multiplayerButton.style, {
        position: 'fixed', right: '16px', top: '16px', zIndex: '10000',
        padding: '10px 14px', color: '#fff', background: '#9b3d11',
        border: '1px solid #ff9a4d', borderRadius: '8px', cursor: 'pointer',
        font: '600 13px system-ui, sans-serif'
      });
      multiplayerButton.addEventListener('click', () => {
        const panel = document.getElementById('matrix-net');
        if(!raceGame.net) {
          raceGame.net = activateNet2({
            backend: 'webrtc',
            sessionName: multiplayerDefaults.room,
            domain: "https://localhost",
            signalingUrl: 'ws://localhost:2020',
            media: {audio: true, video: true}
          });


          setMultiplayerLabel('RACE MULTIPLAYER: OPEN PANEL');
          return;
        }
        if(panel) panel.style.display = panel.style.display === 'none' ? 'block' : 'none';
      });
      document.body.appendChild(multiplayerButton);
      raceGame.multiplayer = {
        options: {...multiplayerDefaults},
        getPeers: () => raceGame.net?.getPeers?.() || [],
        leave: () => raceGame.net?.leaveSession?.(),
        dispose: () => {
          if(poseTimer) clearInterval(poseTimer);
          poseTimer = null;
          removeEventListener('webrtc-message', receiveCarPose);
          removeEventListener('net-ready', handleNetworkReady);
          removeEventListener('webrtc-peer-ready', handlePeerReady);
          removeEventListener('connectionDestroyed', handlePeerLeft);
          removeEventListener('net-left', handleNetworkLeft);
          remoteCars.forEach((_, peerId) => parkRemoteCar(peerId));
          const updaterIndex = raceGame.autoUpdate.indexOf(remoteCarUpdater);
          if(updaterIndex !== -1) raceGame.autoUpdate.splice(updaterIndex, 1);
          raceGame.net?.leaveSession?.();
          multiplayerButton?.remove();
        }
      };

      raceGame.canvas.addEventListener("ray.hit.event", (e) => {
        console.log('ray.hit.event detected', e.detail.hitObject.name);
        let b = app.matrixPhysics.getBodyByName(e.detail.hitObject.name);
        console.log({
          name: e.detail.hitObject.name,
          bodyIndex: b,
          softBody: app.matrixPhysics._clothMap
            .get(b)
        });
        // app.matrixPhysics.applyImpulse(b, new PVector(
        //   e.detail.rayDirection[0] * strength,
        //   e.detail.rayDirection[1] * strength,
        //   e.detail.rayDirection[2] * strength))
      });

      raceGame.activateBloomEffect();
      raceGame.bloomPass.setBlurRadius(2.2);
      app.activateHZB()

      // app.activateHZB()

      const NUM_LIGHTS = 6;
      const SNAKE_SPEED = 0.8;
      const SNAKE_SPACING = 10.35;
      const LIGHT_HEIGHT = 100;
      const CENTER = {x: 0, z: -10};

      const LIGHT_COLORS = [
        [111.0, 0.1, 0.05], [1.0, 110.3, 0.05], [1.0, 0.55, 0.05], [1.0, 0.8, 110.05],
        [0.8, 1.0, 0.05], [0.4, 1.0, 0.05], [0.05, 1.0, 0.2], [0.05, 1.0, 0.7],
        [0.05, 0.8, 1.0], [0.05, 0.5, 1.0], [0.05, 0.2, 1.0], [0.2, 0.05, 1.0],
        [0.5, 0.05, 1.0], [0.8, 0.05, 1.0], [1.0, 0.05, 0.8], [1.0, 0.05, 0.5],
        [1.0, 0.05, 0.3], [0.9, 0.1, 0.1], [0.7, 0.1, 0.1], [0.5, 0.05, 0.05],
      ];

      const pathNames = Object.keys(PATHS);
      let currentPathKey = 'snake';
      let nextPathKey = null;
      let morphT = 1.0;
      const MORPH_SPEED = 1.2;

      // Call this to switch path with smooth morph
      app.switchPath = (name) => {
        if(!PATHS[name]) {console.warn('Unknown path:', name); return;}
        if(name === currentPathKey) return;
        nextPathKey = name;
        morphT = 0.0;
      };

      // Auto-cycle every 6 seconds
      let autoCycleIndex = 0;
      setInterval(() => {
        autoCycleIndex = (autoCycleIndex + 1) % pathNames.length;
        app.switchPath(pathNames[autoCycleIndex]);
      }, 6000);

      // // ─── LIGHTS ─────────────────────────────────────────────────────────────

      // for(let i = 0;i < NUM_LIGHTS;i++) app.addLight();

      // for(let i = 0;i < NUM_LIGHTS;i++) {
      //   const light = app.lightContainer[i + 1];
      //   const phaseOffset = i * SNAKE_SPACING;
      //   const fade = 1.0 - (i / NUM_LIGHTS) * 0.4;
      //   // const fade = 1.0 - (i / NUM_LIGHTS) * 0.6;
      //   light.color = LIGHT_COLORS[i];
      //   light.innerCutoff = 0.97 - (i / NUM_LIGHTS) * 0.05; // 0.97 → 0.92
      //   light.outerCutoff = 0.92 - (i / NUM_LIGHTS) * 0.05; // 0.92 → 0.87
      //   light.setIntensity(20 * fade);
      //   light.setRange(200);
      //   light._phase = phaseOffset;
      //   const initialPos = PATHS[currentPathKey](0, CENTER);
      //   light.setPosition(initialPos.x, LIGHT_HEIGHT, initialPos.z);
      //   light.setTarget(initialPos.x, 0, initialPos.z);

      //   light.updater.push((light) => {
      //     const t = app.now * SNAKE_SPEED - light._phase;
      //     const cur = PATHS[currentPathKey](t, CENTER);

      //     let x, z;
      //     if(nextPathKey && morphT < 1.0) {
      //       const nxt = PATHS[nextPathKey](t, CENTER);
      //       // Smooth ease in-out
      //       const ease = morphT * morphT * (3 - 2 * morphT);
      //       x = cur.x + (nxt.x - cur.x) * ease;
      //       z = cur.z + (nxt.z - cur.z) * ease;
      //     } else {
      //       if(nextPathKey && morphT >= 1.0) {
      //         currentPathKey = nextPathKey;
      //         nextPathKey = null;
      //       }
      //       x = cur.x;
      //       z = cur.z;
      //     }

      //     light.setPosition(x, LIGHT_HEIGHT, z);
      //     light.setTarget(x, 0, z);
      //   });
      // }

      // // Advance morph timer in a single updater on the first light
      // app.lightContainer[1].updater.push(() => {
      //   if(nextPathKey && morphT < 1.0) {
      //     morphT = Math.min(1.0, morphT + (1 / 60) / MORPH_SPEED);
      //   }
      // });

      // // ─── LIGHTS ─────────────────────────────────────────────────────────────

    }
  });
  window.app = raceGame;
};

racegame()