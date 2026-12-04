import MatrixEngineWGPU from "../../../src/world.js";
import {downloadMeshes} from '../../../src/engine/loader-obj.js';
import {GeometryFactory} from "../../../src/engine/geometry-factory.js";
import {addRaycastsListener} from "../../../src/engine/raycast.js";
import {isMobile, PATHS, sleep} from "../../../src/engine/utils.js";
import {loadMapTrace} from "./map-trace.js";
import {MobileDOM} from "../../../src/engine/cameras.js";

// https://heyheythere.itch.io/vehicle-sfx

let ground1;

export var racegame = function() {

  console.log('RACE ');
  const raceGame = new MatrixEngineWGPU({
    canvasSize: 'fullscreen',
    useCannon: true,
    fastRender: 0.9,
    MAX_SPOTLIGHTS: 14,
    render: 'GPUIndirectDraw',
    MAX_BONES: 0,
    mainCameraParams: {type: 'WASD', responseCoef: 1000, usePointerEvents: false, },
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

    let prevent = false;
    addEventListener('PhysicsReady', () => {
      if(prevent == true) return;
      prevent = true;
      downloadMeshes({
        cube: "./res/meshes/blender/cube.obj",
        ball: "./res/meshes/shapes/sphere.obj",
        wheel: "./res/meshes/obj/4wdtire.obj",
        vehicle: './res/meshes/obj/vehicle.obj',
        // reel: "./res/meshes/obj/reel.obj"
      }, onMeshesLoaded, {scale: [1, 1, 1]});
    });

    async function onMeshesLoaded(meshes) {

      const mapInfo = await loadMapTrace(raceGame, meshes);
      // Spawn the car above the imported heightfield at its starting X/Z.
      const vehicleSpawnY = mapInfo.spawnHeight + 5.2;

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

      const vehicleId = await raceGame.matrixPhysics.addVehicle(chassis, wheelMeshes, {
        name: 'cannon-heightfield-car',
        position: {x: 0, y: vehicleSpawnY, z: -10},
        rotation: {x: 0, y: 180, z: 0},
        scale: [2, 1, 3],
        mass: 180,
        friction: 0.5,
        vehicle: {
          wheelRadius: 0.9,
          suspensionRestLength: 0.6,
          wheelConnectionY: -0.5,
          suspensionStiffness: 30,
          frictionSlip: 5,
          rollInfluence: 0.01
        }
      });

      const camera = raceGame.cameras.WASD;
      // BRM uses uneven heightfield terrain, so keep the chase camera
      // close to the car with a low chase angle.
      const CAMERA_DISTANCE = 6;
      const CAMERA_HEIGHT = 3;
      const CAMERA_LOOK_HEIGHT = 2.5;
      const CAMERA_SMOOTH = 0.14;
      camera.setPitch(-0.22);
      camera.setFollow(null);

      let lastEngine = 0, lastSteering = 0, lastBrake = 0;
      raceGame.autoUpdate.push({
        update: () => {
          // Use the live physics wheel positions to find the car's actual
          // forward direction. chassis.rotation may be stale because the
          // vehicle is simulated in the physics worker.
          const frontX = (wheelMeshes[0].position.x + wheelMeshes[1].position.x) * 0.5;
          const frontZ = (wheelMeshes[0].position.z + wheelMeshes[1].position.z) * 0.5;
          const rearX = (wheelMeshes[2].position.x + wheelMeshes[3].position.x) * 0.5;
          const rearZ = (wheelMeshes[2].position.z + wheelMeshes[3].position.z) * 0.5;
          let forwardX = frontX - rearX;
          let forwardZ = frontZ - rearZ;
          const forwardLength = Math.hypot(forwardX, forwardZ);
          if(forwardLength > 0.01) {
            forwardX /= forwardLength;
            forwardZ /= forwardLength;
            // Camera sits behind the car and looks in its current travel
            // direction. This is a world-space chase transform, not a
            // position-only follow.
            const targetX = chassis.position.x;
            const targetY = chassis.position.y + CAMERA_LOOK_HEIGHT;
            const targetZ = chassis.position.z;
            const desiredX = targetX - forwardX * CAMERA_DISTANCE;
            const desiredY = targetY + CAMERA_HEIGHT;
            const desiredZ = targetZ - forwardZ * CAMERA_DISTANCE;
            const p = camera.position;
            camera.setPosition(
              p[0] + (desiredX - p[0]) * CAMERA_SMOOTH,
              p[1] + (desiredY - p[1]) * CAMERA_SMOOTH,
              p[2] + (desiredZ - p[2]) * CAMERA_SMOOTH
            );
            // Camera's back vector points from the look direction toward
            // the eye, so use the opposite of the car's forward heading.
            // camera.setYaw(Math.atan2(-forwardX, -forwardZ));

            let yaw = Math.atan2(-forwardX, -forwardZ);
            let d = yaw - app.getCamera().yaw;
            d = Math.atan2(Math.sin(d), Math.cos(d)); // shortest path
            app.getCamera().yaw += d * 0.12;
            camera.setYaw(app.getCamera().yaw);
          }

          const digital = camera._digital;
          const engine = digital & 2 ? 1500 : digital & 1 ? -800 : 0;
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
      carFollowLight.setRange(200);
      carFollowLight.innerCutoff = 0.88;
      carFollowLight.outerCutoff = 0.72;
      carFollowLight.updater.push(() => {
        const p = chassis.position;
        carFollowLight.setPosition(p.x, p.y + 142, p.z);
        carFollowLight.setTarget(p.x, p.y, p.z);
      });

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
      raceGame.bloomPass.setBlurRadius(1.2);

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