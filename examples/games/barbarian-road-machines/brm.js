import MatrixEngineWGPU from "../../../src/world.js";
import {downloadMeshes} from '../../../src/engine/loader-obj.js';
import {GeometryFactory} from "../../../src/engine/geometry-factory.js";
import {addRaycastsListener} from "../../../src/engine/raycast.js";
import {isMobile, PATHS, sleep} from "../../../src/engine/utils.js";
import {loadMapTrace} from "./map-trace.js";
import {MobileDOM} from "../../../src/engine/cameras.js";
import {activateNet2} from "../../../src/engine/networking/net.js";
import {activatePhysicsReplication} from "../../../src/engine/networking/physics-replication.js";

// https://heyheythere.itch.io/vehicle-sfx

let ground1;

const multiplayerQuery = new URLSearchParams(window.location.search);
const multiplayerDefaults = {
  room: multiplayerQuery.get('room') || 'barbarian-road-machines',
  // signalingUrl: multiplayerQuery.get('signal') || `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.hostname}:2020`
  signalingUrl: multiplayerQuery.get('signal') || `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//127.0.0.1:2020`
};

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
          if(!w0 || !w1 || !w2 || !w3 ||
             !Number.isFinite(w0.x) || !Number.isFinite(w0.z) ||
             !Number.isFinite(w1.x) || !Number.isFinite(w1.z) ||
             !Number.isFinite(w2.x) || !Number.isFinite(w2.z) ||
             !Number.isFinite(w3.x) || !Number.isFinite(w3.z)) return;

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
      // join/leave controls. Simulation remains local; peers exchange replicated poses.
      const remoteCars = new Map();
      const MAX_REMOTE_CARS = 8;
      let multiplayerButton;

      const setMultiplayerLabel = (text) => {
        if(multiplayerButton) multiplayerButton.textContent = text;
      };

      const localCarNames = new Set([chassis.name]);
      const safePeerId = peerId => String(peerId || 'local').replace(/[^a-zA-Z0-9_-]/g, '_');
      const remoteSlotName = (peerId, slot) =>
        slot === 0
          ? `brm-remote-${safePeerId(peerId)}-chassis`
          : `brm-remote-${safePeerId(peerId)}-wheel-${slot - 1}`;

      const makeRemoteCar = (peerId) => {
        if(remoteCars.size >= MAX_REMOTE_CARS) return null;
        const remoteChassis = raceGame.addMeshObj({
          position: {x: 0, y: -10000, z: 0},
          scale: [2, 2, 2],
          texturesPaths: ['./res/textures/rust.jpg'],
          name: remoteSlotName(peerId, 0),
          mesh: meshes.vehicle,
          physics: {enabled: false}
        });
        remoteChassis.position.ownerPeerId = String(peerId);
        remoteChassis.position.netObject = remoteChassis.name;
        remoteChassis.position.netRole = 'brm-car-root';

        const remoteWheels = [0, 1, 2, 3].map(i => {
          const part = raceGame.addMeshObj({
            position: {x: 0, y: -10000, z: 0},
            scale: [0.2, 0.2, 0.2],
            texturesPaths: ['./res/textures/gold-1.webp'],
            name: remoteSlotName(peerId, i + 1),
            mesh: meshes.wheel,
            physics: {enabled: false}
          });
          return part;
        });

        const remote = {parts: [remoteChassis, ...remoteWheels]};
        remoteCars.set(String(peerId), remote);
        return remote;
      };

      const acquireRemoteCar = peerId =>
        remoteCars.get(String(peerId)) || makeRemoteCar(peerId);

      const parkRemoteCar = (peerId) => {
        const remote = remoteCars.get(String(peerId));
        if(!remote) return;
        remote.parts.forEach(part => part.position.setPosition(0, -10000, 0));
        raceGame.physicsReplication?.clearRemoteObject?.(remoteSlotName(peerId, 0));
      };

      const handleNetworkReady = (event) => {
        if(event.detail?.room && raceGame.net && event.detail.room !== raceGame.net.sessionName) return;
        chassis.position.netObject = null;
        setMultiplayerLabel('RACE MULTIPLAYER: JOINED');
      };
      const handlePeerReady = (event) => {
        const peerId = String(event.detail?.peerId || '');
        if(peerId) acquireRemoteCar(peerId);
        setMultiplayerLabel(`RACE MULTIPLAYER: ${raceGame.net?.getPeers?.().length || 0} PEERS`);
      };
      const handlePeerLeft = (event) => {
        parkRemoteCar(String(event.detail?.connectionId || ''));
        setMultiplayerLabel(`RACE MULTIPLAYER: ${raceGame.net?.getPeers?.().length || 0} PEERS`);
      };
      const handleNetworkLeft = () => {
        remoteCars.forEach((_, peerId) => parkRemoteCar(peerId));
        chassis.position.netObject = null;
        setMultiplayerLabel('RACE MULTIPLAYER: CONNECT');
      };

      addEventListener('net-ready', handleNetworkReady);
      addEventListener('webrtc-peer-ready', handlePeerReady);
      addEventListener('connectionDestroyed', handlePeerLeft);
      addEventListener('net-left', handleNetworkLeft);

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
            domain: multiplayerDefaults.signalingUrl.includes('127.0.0.1') ? 'https://localhost' : 'https://maximumroulette.com:2020',
            signalingUrl: multiplayerDefaults.signalingUrl,
            media: {audio: true, video: true}
          });

          raceGame.physicsReplication = activatePhysicsReplication(raceGame, raceGame.net, {
            interval: 80,
            replicationMode: 'visual',
            messageType: 'brm-car-pose',
            getPose: async (object, idx) => {
              const quaternion = await raceGame.matrixPhysics.getQuaternion(idx);
              return {
                position: {
                  x: object.position.x,
                  y: object.position.y,
                  z: object.position.z
                },
                quaternion
              };
            },
            isReplicated: object =>
              object?.name === chassis.name ||
              object?.position?.netRole === 'brm-car-root',
            ownerFor: (object, me) => {
              if(object?.name === chassis.name) return me;
              return String(object?.position?.ownerPeerId || '');
            },
            remoteNameFor: (object, me) => {
              if(object?.name === chassis.name) return remoteSlotName(me, 0);
              return String(object?.position?.remoteName || '');
            }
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
          raceGame.physicsReplication?.dispose?.();
          raceGame.physicsReplication = null;
          removeEventListener('net-ready', handleNetworkReady);
          removeEventListener('webrtc-peer-ready', handlePeerReady);
          removeEventListener('connectionDestroyed', handlePeerLeft);
          removeEventListener('net-left', handleNetworkLeft);
          remoteCars.forEach((_, peerId) => parkRemoteCar(peerId));
          const updaterIndex = raceGame.autoUpdate.indexOf(remoteWheelUpdater);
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

      // The local vehicle is the only object whose physics is player-controlled.
      // BRM uses physics-replication exclusively. Legacy position.netObject
      // emission is intentionally not enabled for this vehicle.

      const remoteWheelUpdater = {
        update: () => {
          const radiansPerDegree = Math.PI / 180;
          for(const remote of remoteCars.values()) {
            const root = remote.parts[0];
            const yaw = (root.rotation?.y || 0) * radiansPerDegree;
            const sinYaw = Math.sin(yaw);
            const cosYaw = Math.cos(yaw);
            const wheelOffsets = [
              {x: -1.8, z: 2.2}, {x: 1.8, z: 2.2},
              {x: -1.8, z: -2.2}, {x: 1.8, z: -2.2}
            ];
            remote.parts.slice(1).forEach((wheel, index) => {
              const offset = wheelOffsets[index];
              wheel.position.setPosition(
                root.position.x + offset.x * cosYaw + offset.z * sinYaw,
                root.position.y - 0.7,
                root.position.z - offset.x * sinYaw + offset.z * cosYaw
              );
            });
          }
        }
      };
      raceGame.autoUpdate.push(remoteWheelUpdater);
    }
  });
  window.app = raceGame;
};

racegame()