import MatrixEngineWGPU from "../../../src/world.js";
import {downloadMeshes} from '../../../src/engine/loader-obj.js';
import {GeometryFactory} from "../../../src/engine/geometry-factory.js";
import {addRaycastsListener} from "../../../src/engine/raycast.js";
// import {createRaceTrack} from "../src/engine/terrain/race-terrain.js";
// import {TerrainStreamer} from "../src/engine/terrain/terrain-streamer.js";
// import {PropField, MarkerRing} from "../src/engine/terrain/race-props.js";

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
        ball: "./res/meshes/shapes/sphere.obj"
      }, onMeshesLoaded, {scale: [1, 1, 1]});
    });

    async function onMeshesLoaded(meshes) {

      // const columns = 34, rows = 31, elementSize = 1;

      // const terrain = GeometryFactory.create("halfPipe",  2, 16, {
      //   columns: columns,
      //   rows: rows,
      //   elementSize: elementSize
      // });

      // ground1 = raceGame.addProceduralMeshObj({
      //   name: 'cannon-heightfield-visual',
      //   position: {x: 0, y: 0, z: -10},
      //   scale: [1, 1, 1],
      //   geometryA: {
      //     type: 'heightfield', size: 2, segments: columns - 1,
      //     options: {heightData: terrain.heightData, columns, rows, elementSize}
      //   },
      //   texturesPaths: ['res/icons/editor/chatgpt-gen-bg-inv.webp'],
      //   material: {type: 'standard'},
      //   physics: {enabled: false},
      //   raycast: {enabled: true, radius: 1}
      // });
const columns = 34, rows = 31, elementSize = 1;

const terrain = GeometryFactory.create("halfPipe", 2, 16, {
  columns,
  rows,
  elementSize
});

const yAmplitude = 4.0;
const heightData = new Float32Array(terrain.heightData.length);

for(let i = 0; i < terrain.heightData.length; i++) {
  heightData[i] = terrain.heightData[i] * yAmplitude;
}

// VISUAL
ground1 = raceGame.addProceduralMeshObj({
  name: 'cannon-heightfield-visual',
  position: {x: 0, y: 0, z: -10},
  scale: [1, 1, 1],
  geometryA: {
    type: 'heightfield',
    size: 1,
    segments: columns - 1,
    options: {
      heightData,
      columns,
      rows,
      elementSize
    }
  },
  texturesPaths: ['res/icons/editor/chatgpt-gen-bg-inv.webp'],
  material: {type: 'standard'},
  physics: {enabled: false},
  raycast: {enabled: true, radius: 1}
});

      // const heightData = new Float32Array(terrain.heightData.length);

      for(let i = 0;i < terrain.heightData.length;i++) {
        heightData[i] = terrain.heightData[i] * yAmplitude;
      }

      ground1 = raceGame.addProceduralMeshObj({
        name: 'cannon-heightfield-visual',
        position: {x: 0, y: 0, z: -10},
        scale: [1, 1, 1],

        geometryA: {
          type: 'heightfield',
          size: 2,
          segments: columns - 1,
          options: {
            heightData,
            columns,
            rows,
            elementSize
          }
        },

        texturesPaths: ['res/icons/editor/chatgpt-gen-bg-inv.webp'],
        material: {type: 'standard'},
        physics: {enabled: true, geometry: 'Heightfield', friction: 0.9},
        raycast: {enabled: true, radius: 1}
      });
      // while(!ground1.done) {
      //   await new Promise(resolve => requestAnimationFrame(resolve));
      // }


      console.log('ground1.createCheckerboardTexture', ground1.createCheckerboardTexture)
      const checker2 = ground1.createCheckerboardTexture(256, 128, [0, 50, 50, 255], [20, 200, 200, 255]);
      let samplerTest = raceGame.device.createSampler({
        magFilter: 'nearest',
        minFilter: 'nearest',
        addressModeU: 'repeat',
        addressModeV: 'repeat',
      });
      ground1.changeTexture(checker2, samplerTest);
      ground1.setUVScale(12, 12);




      // Chassis and wheel meshes are registered by the native Cannon RaycastVehicle.
      const chassis = raceGame.addMeshObj({
        position: {x: 0, y: 5.2, z: -10},
        scale: [1, 0.5, 2],
        texturesPaths: ['./res/textures/rust.jpg'],
        name: 'cannon-car-chassis',
        mesh: meshes.cube,
        physics: {enabled: false}
      });
      const wheelMeshes = [0, 1, 2, 3].map(i => raceGame.addMeshObj({
        position: {x: 0, y: 4.5, z: -10},
        scale: [0.25, 0.5, 0.5],
        texturesPaths: ['./res/textures/gold-1.webp'],
        name: 'cannon-car-wheel-' + i,
        mesh: meshes.cube,
        physics: {enabled: false}
      }));

      const vehicleId = await raceGame.matrixPhysics.addVehicle(chassis, wheelMeshes, {
        name: 'cannon-heightfield-car',
        position: {x: 0, y: 5.2, z: -10},
        rotation: {x: 0, y: 180, z: 0},
        scale: [1, 0.5, 2],
        mass: 100,
        friction: 0.5,
        vehicle: {
          wheelRadius: 0.5,
          suspensionRestLength: 0.6,
          wheelConnectionY: -0.45,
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

      raceGame.lightContainer[0].setPosY(40);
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

        console.log('ground1.createCheckerboardTexture', ground1.createCheckerboardTexture)
        const checker2 = ground1.createCheckerboardTexture(256, 128, [0, 50, 50, 255], [20, 200, 200, 255]);
        let samplerTest = raceGame.device.createSampler({
          magFilter: 'nearest',
          minFilter: 'nearest',
          addressModeU: 'repeat',
          addressModeV: 'repeat',
        });
        ground1.changeTexture(checker2, samplerTest);
        ground1.setUVScale(12, 12);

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