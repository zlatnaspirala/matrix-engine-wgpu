import MatrixEngineWGPU from "../src/world.js";
import {downloadMeshes} from '../src/engine/loader-obj.js';
import {addRaycastsAABBListener} from "../src/engine/raycast.js";
import {isMobile, OSCILLATOR, randomIntFromTo, SWITCHER} from "../src/engine/utils.js";
import {GenGeoTexture2} from "../src/engine/effects/gen-tex2.js";
import {loadAtlasFONT, MSDFTextEffect} from "../src/engine/effects/msdfText.js";
import {ParticleActionEmitter} from "../src/engine/effects/particles.js";

export var loadMSDFText = function() {

  let msdfText = new MatrixEngineWGPU({
    canvasSize: 'fullscreen',
    fastRender: 0.9,
    dontUsePhysics: true,
    MAX_SPOTLIGHTS: 1,
    MAX_BONES: 0,
    mainCameraParams: {
      type: 'WASD',
      responseCoef: 1000
    },
    clearColor: {r: 0, b: 0.122, g: 0.122, a: 1}
  }, () => {

    let floor;
    msdfText.addLight();
    // if you double call downloadMeshes for same path engine use cached values no double fetch...
    downloadMeshes({ball: "./res/meshes/blender/sphere.obj", cube: "./res/meshes/blender/cube.obj", },
      onLoadObj, {scale: [1, 1, 1]})
    downloadMeshes({cube: "./res/meshes/blender/cube.obj"}, onGround, {scale: [30, 0.5, 30]})

    addRaycastsAABBListener('canvas1', 'click');

    function onGround(m) {
      floor = msdfText.addMeshObj({
        material: {type: 'hell', share: true},
        position: {x: 0, y: -5, z: -10},
        rotation: {x: 0, y: 0, z: 0},
        rotationSpeed: {x: 0, y: 0, z: 0},
        texturesPaths: ['./res/textures/floor1.webp'], //, './res/textures/env-maps/sky1_lod_mid.webp'],
        name: 'floor',
        mesh: m.cube,
        physics: {
          enabled: false,
          mass: 0,
          geometry: "Cube"
        }
      })



    }

    async function onLoadObj(m) {
      msdfText.addMeshObj({
        material: {type: 'hell', share: true},
        position: {x: 0, y: -1, z: -20},
        rotation: {x: 0, y: 0, z: 0},
        scale: [100, 100, 100],
        rotationSpeed: {x: 0, y: 0.01, z: 0},
        texturesPaths: ['./res/textures/env-maps/sky1_lod_mid.webp'],
        name: 'sky',
        mesh: m.ball,
        physics: {
          enabled: false,
          geometry: "Sphere"
        }
      });

      // material: {type: 'mirror', share: true }, share: true if not defined it is false.
      let MYCUBE = msdfText.addMeshObj({
        material: {type: 'hell'},
        position: {x: -1, y: 7, z: -10},
        rotation: {x: 0, y: 0, z: 0},
        rotationSpeed: {x: 0, y: 0, z: 0},
        scale: [3, 5, 3],
        texturesPaths: ['./res/textures/floor1.webp', './res/textures/env-maps/sky1_lod_mid.webp'],
        name: 'cube',
        mesh: m.cube,
        envMapParams: {
          baseColorMix: 0.1,                // CLEAR SKY
          mirrorTint: [0.9, 0.95, 1.0],     // Slight cool tint
          reflectivity: 0.75,               // 25% reflection blend
          illuminateColor: [0.3, 0.7, 1.0], // Soft cyan
          illuminateStrength: 1.5,          // Gentle rim
          illuminatePulse: 0.1,             // No pulse (static)
          fresnelPower: 5,                  // Medium-sharp edge
          envLodBias: 1.5,
          usePlanarReflection: false,       // Must be false - WIP
        },
        raycast: {enabled: true, radius: 1},
        physics: {
          enabled: false,
          mass: 0,
          geometry: "Cube"
        },
        pointerEffect: {
          enabled: true,
          flameEmitter: true,
          bloodBurst: true
        }
      })




      msdfText.lightContainer[0].setIntensity(15);
      msdfText.activateBloomEffect();
      msdfText.lightContainer[0].behavior.setOsc0(-2, 2, 0.01)
      msdfText.lightContainer[0].behavior.value_ = -1;
      msdfText.lightContainer[0].updater.push((light) => {
        light.setTargetX(light.behavior.setPath0());
        light.setPosX(light.behavior.setPath0());
      })
      msdfText.lightContainer[0].setPosition(0, 15, -10);
      msdfText.lightContainer[0].setTarget(0, 0, -10);

      await Promise.all([MYCUBE.ready, msdfText.getSceneObjectByName('sky').ready]);
      {
        MYCUBE.effects.circle = new GenGeoTexture2(msdfText.device, 'rgba16float', 'circle2', './res/textures/star1.png', 1, app.cameraBuffer);
        app.getSceneObjectByName('sky').setAmbient(2, 0.5, 1);

        app.activateVolumetricEffect({
          density: 0.01,
          steps: 28,
          scatterStrength: 0.1,
          heightFalloff: 0.9,
          lightColor: [2, 1, 0]
        })

        MYCUBE.effects.circle.instanceCount = 3

        MYCUBE.effects.particles = new ParticleActionEmitter(msdfText.device, 'rgba16float', isMobile() ? 50 : 200, msdfText.cameraBuffer);

        MYCUBE.effects.particles.setAction('orbitMagic', {separationRadius: 1.2, angularVelRange: [0, 0]});

        MYCUBE.effects.flameEmitter.rotSpeed = 1;

        // Nice fire tourch effect.
        MYCUBE.effects.flameEmitter.recreateVertexDataFromData([
          -0.7992107559760324, 0.7105025479535736, 5.030921295940277,
          0.9881520671598031, 2.1490530913763597, 0.7869976690056915, -4.852952644663379, -3.0362252537426024]);

        const sampler = msdfText.device.createSampler({
          magFilter: 'linear',
          minFilter: 'linear',
          mipmapFilter: 'nearest',
          addressModeU: 'clamp-to-edge',
          addressModeV: 'clamp-to-edge'
        });


        // debug
        app.MYCUBE = MYCUBE;

        loadAtlasFONT(msdfText.device).then((OUTPUT) => {
          MYCUBE.effects.gpuText = new MSDFTextEffect(
            msdfText.device,
            'rgba16float',
            OUTPUT.msdfTexture,
            sampler,
            msdfText.cameraBuffer,
            OUTPUT.font, {scale: 0.01}
          );
          MYCUBE.effects.gpuText.typeText("The Beast Render", 200, () => {
            console.log('Typing complete!');
          });
        });

        let S = new SWITCHER()
        MYCUBE.setBlend(0)
        app.buildRenderBuckets()
        MYCUBE.position.translateByX(6 * S.GET())
        MYCUBE.position.thrust = 0.1;
        app.MYCUBE.effects.circle.rotateEffectSpeed = 122;
        MYCUBE.position.onPositionReach = () => {
          MYCUBE.position.translateByX(6 * S.GET())
          MYCUBE.effects.circle.instanceTargets.forEach((ins, index) => {
            ins.scale[0] = (index + 1) * 3;
            ins.scale[1] = (index + 1) * 3;
            ins.scale[2] = (index + 1) * 3;
            app.MYCUBE.effects.circle.instanceTargets[index].color = [100 * (index + 1), randomIntFromTo(0, 1), randomIntFromTo(0, 1), 0.5]
          })

        }


        MYCUBE.setAmbient(2, 3, 0.5);
        let cam = app.getCamera();
        cam.setYaw(-0.03);
        cam.setPitch(-0.49);
        cam.setZ(0);
        cam.setY(10);
        app.buildRenderBuckets();

        cam._dirtyAngle = true;
      }, 700);
    }

    msdfText.canvas.addEventListener("ray.hit.event", (e) => {
      console.log('ray.hit.event detected');
      if(e.detail.hitObject.name.startsWith('cube')) {
        e.detail.hitObject.effects.flameEmitter.recreateVertexDataCrazzy(5);
        e.detail.hitObject.effects.flameEmitter.setIntensity(randomIntFromTo(1, 200));
        e.detail.hitObject.setAmbient(randomIntFromTo(1, 7), randomIntFromTo(1, 2), randomIntFromTo(1, 5));
        app.bloomPass.setBlurRadius(randomIntFromTo(1, 5))
      }
    });

  })
  window.app = msdfText;
}