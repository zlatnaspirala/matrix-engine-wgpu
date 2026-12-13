import MatrixEngineWGPU from "../src/world.js";
import {downloadMeshes} from '../src/engine/loader-obj.js';
import {uploadGLBModel} from "../src/engine/loaders/webgpu-gltf.js";
import {CameraPath, loadTextureView} from "../src/engine/utils.js";
/**
 * @Note
 * “Character and animation assets from Mixamo,
 * used under Adobe’s royalty‑free license. 
 * Redistribution of raw assets is not permitted.”
 * 
 * Code is absolute free commercials.
 **/
export function loadGLBLoader() {
  let TEST_ANIM = new MatrixEngineWGPU({
    fastRender: 0.9,
    canvasSize: 'fullscreen',
    dontUsePhysics: true,
    MAX_SPOTLIGHTS: 1,
    mainCameraParams: {
      type: 'cinematicCamera',
      responseCoef: 1000
    },
    clearColor: {r: 0, b: 0.122, g: 0.122, a: 1}
  }, async () => {

    let resolveGroundReady;
    const groundReady = new Promise((resolve) => { resolveGroundReady = resolve; });
    downloadMeshes({cube: "./res/meshes/blender/cube.obj"}, onGround, {scale: [120, 0.5, 120]});
    await groundReady;

    {
      const cam = app.getCamera();
      // cam.setYaw(-0.03);
      // cam.setPitch(-0.49);
      // cam.setZ(0);
      // cam.setY(33);
      cam._dirtyAngle = true;

      const bankTurn = new CameraPath([
        {position: [-40, 33, -15], target: [0, 0, -10], roll: 0},
        {position: [0, 35, -10], target: [0, 0, -10], roll: 0.4}, // bank into turn
        {position: [40, 33, 10], target: [0, 0, -10], roll: -0.2},
        {position: [0, 5, 10], target: [0, 10, -20], roll: 0},
      ], {parameterization: 'arc'});

      cam.setPath(bankTurn).play({speed: 0.25});
    }

    // Monster1
    var glbFile01 = await fetch("res/meshes/glb/monster.glb").then(res => res.arrayBuffer().then(buf => uploadGLBModel(buf, TEST_ANIM.device)));
    TEST_ANIM.addGlbObj({
      material: {type: 'standard', useTextureFromGlb: true},
      useScale: true,
      scale: [20, 20, 20],
      position: {x: 0, y: -4, z: -70},
      name: 'firstGlb',
      texturesPaths: ['./res/meshes/glb/textures/mutant_origin.webp'],
    }, null, glbFile01);

    TEST_ANIM.addGlbObj({
      material: {type: 'power', useTextureFromGlb: true},
      useScale: true,
      scale: [20, 20, 20],
      position: {x: -30, y: -4, z: -70},
      name: 'firstGlb',
      texturesPaths: ['./res/meshes/glb/textures/mutant_origin.webp'],
    }, null, glbFile01);

    TEST_ANIM.addGlbObj({
      material: {type: 'hell', useTextureFromGlb: true},
      useScale: true,
      scale: [20, 20, 20],
      position: {x: 30, y: -4, z: -70},
      name: 'firstGlb',
      texturesPaths: ['./res/meshes/glb/textures/mutant_origin.webp'],
    }, null, glbFile01);

    // // woman
    var glbFile11 = await fetch("./res/meshes/glb/woman1.glb").then(res => res.arrayBuffer().then(buf => uploadGLBModel(buf, TEST_ANIM.device)));
    TEST_ANIM.addGlbObjInctance({
      material: {type: 'mirror', useTextureFromGlb: true},
      envMapParams: {
        baseColorMix: 0.75,
        mirrorTint: [0.9, 0.5, 1.0],      // Slight cool tint
        reflectivity: 0.5,                // 25% reflection blend
        illuminateColor: [0.3, 0.7, 1.0], // Soft cyan
        illuminateStrength: 0.1,          // Gentle rim
        illuminatePulse: 0.001,           // No pulse (static)
        fresnelPower: 5.0,                // Medium-sharp edge
        envLodBias: 2.5,
        usePlanarReflection: false,       // ✅ Env map mode
      },
      useScale: true,
      scale: [20, 20, 20],
      position: {x: 0, y: -4, z: -20},
      name: 'woman1',
      texturesPaths: ['./res/meshes/glb/textures/mutant_origin.webp', './res/textures/env-maps/sky1.webp'],
    }, null, glbFile11);

    TEST_ANIM.addGlbObj({
      material: {type: 'power', useTextureFromGlb: true},
      useScale: true,
      scale: [20, 20, 20],
      position: {x: -30, y: -4, z: -20},
      name: 'woman1',
      texturesPaths: ['./res/meshes/glb/textures/mutant_origin.webp'],
    }, null, glbFile11);

    TEST_ANIM.addGlbObj({
      material: {type: 'pong', useTextureFromGlb: true},
      useScale: true,
      scale: [20, 20, 20],
      position: {x: 30, y: -4, z: -20},
      name: 'woman1',
      texturesPaths: ['./res/meshes/glb/textures/mutant_origin.webp'],
    }, null, glbFile11);

    // Two primitives with separate base-color and PBR textures/factors.
    const multiMaterialGlb = await fetch("res/meshes/glb/player.glb")
      .then(res => res.arrayBuffer().then(buf => uploadGLBModel(buf, TEST_ANIM.device)));
    TEST_ANIM.addGlbObj({
      material: {type: 'standard', useTextureFromGlb: true},
      useScale: true,
      scale: [12, 12, 12],
      position: {x: -15, y: -4, z: -45},
      name: 'multiMaterialPlayer',
      physics: {enabled: false},
    }, null, multiMaterialGlb);
    TEST_ANIM.addGlbObjInctance({
      material: {type: 'standard', useTextureFromGlb: true},
      useScale: true,
      scale: [12, 12, 12],
      position: {x: 15, y: -4, z: -45},
      name: 'multiMaterialPlayerInstance',
    }, null, multiMaterialGlb);

    // this is future load and replace skeletal anim.
    // const path = 'https://raw.githubusercontent.com/zlatnaspirala/Matrix-Engine-BVH-test/main/javascript-bvh/example.bvh';
    // const path = 'res/meshes/glb/glb-test1.bvh';
    // loadBVH(path).then(async (BVHANIM) => {
    //   var glbFile = await fetch(
    //     "res/meshes/glb/test.glb")
    //     .then(res => res.arrayBuffer().then(buf => uploadGLBModel(buf, TEST_ANIM.device)));
    //   TEST_ANIM.addGlbObj({
    //     // scale: [1,1,1],
    //     scale: [10, 10, 10],
    //     name: 'firstGlb',
    //     texturesPaths: ['./res/textures/rust.jpg'],
    //   }, BVHANIM, glbFile);
    // });
    // })

    async function onGround(m) {
      TEST_ANIM.addLight();
      const ground = TEST_ANIM.addMeshObj({
        material: {type: 'standard'},
        envMapParams: {
          baseColorMix: 0.55,
          mirrorTint: [0.9, 0.95, 1.0],     // Slight cool tint
          reflectivity: 0.95,               // 25% reflection blend
          illuminateColor: [0.3, 0.7, 1.0], // Soft cyan
          illuminateStrength: 0.1,          // Gentle rim
          illuminatePulse: 0.001,           // No pulse (static)
          fresnelPower: 5.0,                // Medium-sharp edge
          envLodBias: 2.5,
          usePlanarReflection: false,       // ✅ Env map mode
        },
        position: {x: 0, y: -5, z: -10},
        rotation: {x: 0, y: 0, z: 0},
        rotationSpeed: {x: 0, y: 0, z: 0},
        texturesPaths: ['./res/textures/floor1.webp', './res/textures/env-maps/sky1.webp'],
        name: 'ground',
        mesh: m.cube,
        physics: {
          enabled: false,
          mass: 0,
          geometry: "Cube"
        },
      });
      app.lightContainer[0].setPosY(35);
      app.lightContainer[0].setIntensity(6);
      app.activateBloomEffect();

      app.activateVolumetricTexProj({
        density: 1.3,
        steps: 32,
        scatterStrength: 1.2,
        heightFalloff: 10.8,
        lightColor: [3.0, 1.0, 1.0]
      });
      // app.volumetricPass.setDensity(2);
      app.volumetricPass.setDensity(36);
      await ground.ready;
      resolveGroundReady();
      const view = await loadTextureView(app.device, 'res/textures/shooter/hang3d.png');
      app.volumetricPass.setProjectionTexture(view, app.lightContainer[0].viewProjMatrix);
      app.volumetricPass.setTextureProjectionIntensity(121.0); // 0..2

      // app.activateVolumetricEffect();
      // app.bloomPass.setIntensity(0.25);
    }
  })
  window.app = TEST_ANIM;
}