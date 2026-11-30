import MatrixEngineWGPU from "../../../src/world.js";
import {downloadMeshes} from '../../../src/engine/loader-obj.js';
import {GeometryFactory} from "../../../src/engine/geometry-factory.js";
import {addRaycastsListener} from "../../../src/engine/raycast.js";
import {sleep} from "../../../src/engine/utils.js";
import {loadMapTrace} from "./map-trace.js";

let ground1;

export var racegame = function() {
  const raceGame = new MatrixEngineWGPU({
    canvasSize: 'fullscreen',
    useCannon: true,
    fastRender: 0.9,
    MAX_SPOTLIGHTS: 1,
    MAX_BONES: 0,
    mainCameraParams: {type: 'WASD', responseCoef: 1000},
    clearColor: {r: 0, g: 0.122, b: 0.122, a: 1}
  }, () => {

    addRaycastsListener();
    raceGame.addLight();
    addEventListener('PhysicsReady', () => {
      downloadMeshes({
        cube: "./res/meshes/blender/cube.obj",
        ball: "./res/meshes/shapes/sphere.obj",
        wheel: "./res/meshes/obj/4wdtire.obj",
        vehicle: './res/meshes/obj/vehicle.obj',
        reel: "./res/meshes/obj/reel.obj"
      }, onMeshesLoaded, {scale: [1, 1, 1]});
    });

    async function onMeshesLoaded(meshes) {

      loadMapTrace(raceGame);

      const chassis = raceGame.addMeshObj({
        position: {x: 0, y: 5.2, z: -10},
        scale: [2, 2, 2],
        texturesPaths: ['./res/textures/rust.jpg'],
        name: 'cannon-car-chassis',
        mesh: meshes.vehicle,
        physics: {enabled: false}
      });

      const wheelMeshes = [0, 1, 2, 3].map(i => raceGame.addMeshObj({
        position: {x: 0, y: 4.5, z: -10},
        scale: [0.22, 0.22, 0.22],
        texturesPaths: ['./res/textures/gold-1.webp'],
        name: 'cannon-car-wheel-' + i,
        mesh: meshes.wheel,
        physics: {enabled: false}
      }));

      const vehicleId = await raceGame.matrixPhysics.addVehicle(chassis, wheelMeshes, {
        name: 'cannon-heightfield-car',
        position: {x: 0, y: 5.2, z: -10},
        rotation: {x: 0, y: 180, z: 0},
        scale: [2, 1, 3],
        mass: 250,
        friction: 0.5,
        vehicle: {
          wheelRadius: 0.5,
          suspensionRestLength: 0.6,
          wheelConnectionY: -1,
          suspensionStiffness: 30,
          frictionSlip: 5,
          rollInfluence: 0.01
        }
      });

      const camera = raceGame.cameras.WASD;
      camera.setYaw(0);
      camera.setPitch(-0.35);
      camera.setFollow(chassis.position, [0, 6, 14], 0.08);

      let lastEngine = 0, lastSteering = 0, lastBrake = 0;
      raceGame.autoUpdate.push({
        update: () => {
          camera.updateFollow();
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

      raceGame.lightContainer[0].setPosY(50);
      raceGame.lightContainer[0].setIntensity(70);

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

    }
  });
  window.app = raceGame;
};

racegame()