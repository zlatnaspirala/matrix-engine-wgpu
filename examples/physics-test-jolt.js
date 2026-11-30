import MatrixEngineWGPU from "../src/world.js";
import {downloadMeshes} from '../src/engine/loader-obj.js';
import {addRaycastsListener} from "../src/engine/raycast.js";
import {MeshMorpher} from "../src/engine/procedural-mesh.js";
// import {uploadGLBModel} from "../src/engine/loaders/webgpu-gltf.js";
import {PVector} from "../src/engine/matrix-class.js";
import {isMobile} from "../src/engine/utils.js";

export var testJolt = function() {
  let physicsPlayground = new MatrixEngineWGPU({
    canvasSize: 'fullscreen',
    useJolt: true,
    fastRender: 0.8,
    MAX_SPOTLIGHTS: 1,
    MAX_BONES: 0,
    mainCameraParams: {
      type: 'WASD',
      responseCoef: 1000
    },
    clearColor: {r: 0, b: 0.122, g: 0.122, a: 1}
  }, () => {
    physicsPlayground.addLight();
    addRaycastsListener();
    addEventListener('PhysicsReady', () => {
      downloadMeshes({
        cube: "./res/meshes/blender/cube.obj",
        ball: "./res/meshes/shapes/sphere-uv-cilinder-proj.obj",
        reel: "./res/meshes/obj/reel.obj"
      }, onGround, {scale: [1, 1, 1]})

      app.matrixPhysics.speedUpSimulation(10);

      physicsPlayground.physicsBodiesGeneratorDeepPyramid(
        "standard", {x: 0, y: 1, z: -20}, {x: 0, y: 0, z: 0},
        "./res/textures/gold-1.webp", "pyr", 3, true, [1, 1, 1], 2, 400
      );

      // Buildin options
      // app.physicsBodiesGeneratorWall("standard",
      //   {x: -4.5, y: 0, z: -10}, {x: 0, y: 0, z: 0},
      //   ["./res/textures/rust.jpg",],
      //   'my_set_walls', "2x2", true, [1, 1, 1], 2, 70);
      let strength = 10;
      physicsPlayground.canvas.addEventListener("ray.hit.event", (e) => {
        console.log('ray.hit.event detected', e.detail.hitObject.name);
        let b = app.matrixPhysics.getBodyByName(e.detail.hitObject.name);

        console.log({
          name: e.detail.hitObject.name,
          bodyIndex: b,
          softBody: app.matrixPhysics._clothMap
            .get(b)
        });

        app.matrixPhysics.applyImpulse(b, new PVector(
          e.detail.rayDirection[0] * strength,
          e.detail.rayDirection[1] * strength,
          e.detail.rayDirection[2] * strength))
      });
    })

    async function onGround(m) {

      // console.log( m.reel.vertices)
      const myComplexGeometry = physicsPlayground.addMeshObj({
        material: {type: 'standard'},
        position: {x: 8, y: 17, z: -16},
        rotation: {x: 0, y: 0, z: 0},
        scale: [3, 3, 3],
        texturesPaths: ['./res/textures/slot/reel1-lod0.webp'],
        name: 'MyHull',
        mesh: m.reel,
        physics: {
          enabled: true,
          mass: 2,
          geometry: "ConvexHull",
          vertices: m.reel.vertices
        },
        raycast: {enabled: true, radius: 1}
      });


      const jelly = physicsPlayground.addMeshObj({
        material: {type: 'standard'},
        position: {x: 0, y: 8, z: -10},
        scale: [1.5, 1.5, 1.5],
        texturesPaths: ['./res/textures/floor1.webp'],
        name: 'jelly', mesh: m.ball,
        physics: {
          enabled: true, geometry: 'SoftBody', mass: 2,
          nodeSpacing: 0, group: 2, mask: -1,
          vertices: m.ball.vertices, indices: m.ball.indices, radius: 0.01
        }
      });

      // setTimeout(() => {
        await jelly.ready;
        const startIndex = physicsPlayground.matrixPhysics.getSoftBodyIndex(jelly.name);
        if(startIndex >= 0) jelly.vertexAnim.enableCloth(startIndex);
        else console.warn('[Jolt SoftBody] body registration is not available yet');
      // }, 500);

      app.cameras.WASD.setYaw(-0.03);
      app.cameras.WASD.setPitch(-0.49);
      app.cameras.WASD.setZ(0);
      app.cameras.WASD.setY(3.76);
      app.cameras.WASD._dirtyAngle = true;

      physicsPlayground.addMeshObj({
        material: {type: 'standard'},
        position: {x: 0, y: 1255, z: -20},
        rotation: {x: 0, y: 0, z: 0},
        rotationSpeed: {x: 0, y: 111, z: 0},
        scale: [5, 5, 5],
        texturesPaths: ['./res/textures/floor1.webp'],
        name: 'ball1',
        mesh: m.ball,
        physics: {
          enabled: true,
          geometry: "Sphere"
        },
        raycast: {enabled: true, radius: 1}
      })

      physicsPlayground.addMeshObj({
        position: {x: 0, y: 0, z: -10},
        rotation: {x: 0, y: 0, z: 0},
        rotationSpeed: {x: 0, y: 0, z: 0},
        scale: [25, 0.01, 25],
        texturesPaths: ['res/icons/editor/chatgpt-gen-bg-inv.webp'],
        name: 'ground',
        mesh: m.cube,
        physics: {
          enabled: false,
          mass: 0,
          geometry: "Cube"
        }
      });

      physicsPlayground.addProceduralMeshObj({
        material: {type: 'standard'},
        position: {x: 10, y: 15, z: -7},
        rotation: {x: 0, y: 0, z: 0},
        scale: [1, 1, 1],
        rotationSpeed: {x: 0, y: 0, z: 0},
        texturesPaths: ['./res/textures/cube-g1_low.webp'],
        meshA: MeshMorpher.capsule(1, 2, false),
        meshB: MeshMorpher.cube(1),
        name: `morph_1`,
        physics: {
          enabled: true,
          geometry: "Capsule",
          mass: 1,
          radius: 1.0,
          height: 2.0
        },
        raycast: {enabled: true, radius: 1}
      });

      physicsPlayground.addProceduralMeshObj({
        material: {type: 'standard'},
        position: {x: 6, y: 15, z: -7},
        rotation: {x: 0, y: 0, z: 0},
        scale: [1, 1, 1],
        rotationSpeed: {x: 0, y: 0, z: 0},
        texturesPaths: ['./res/textures/cube-g1_low.webp'],
        meshA: MeshMorpher.cylinder(1, 2),
        meshB: MeshMorpher.cube(1),
        name: `morph_cylinder`,
        physics: {
          enabled: true,
          geometry: "Cylinder",
          mass: 1,
          radius: 1.0,
          height: 2.0
        },
        raycast: {enabled: true, radius: 1}
      });

      physicsPlayground.addProceduralMeshObj({
        material: {type: 'standard'},
        position: {x: 1, y: 3, z: -7},
        rotation: {x: 0, y: 0, z: 0},
        scale: [1, 1, 1],
        rotationSpeed: {x: 0, y: 0, z: 0},
        texturesPaths: ['./res/textures/cube-g1_low.webp'],
        meshA: MeshMorpher.cone(1, 3, false),
        meshB: MeshMorpher.cube(1),
        name: `morph_cone`,
        physics: {
          enabled: true,
          geometry: "Cone",
          mass: 1,
          radius: 1,
          height: 3
        },
        raycast: {enabled: true, radius: 1}
      });

      physicsPlayground.activateBloomEffect();
      physicsPlayground.activateVolumetricEffect({density: 1.5, steps: 30, scatterStrength: 1, heightFalloff: 1.6, lightColor: [10, 1.8, 0]})

      physicsPlayground.lightContainer[0].setPosY(14);
      physicsPlayground.lightContainer[0].setIntensity(24);
    }
  })
  window.app = physicsPlayground;
}