import {GPU_FEATURES, gpuSettings, MEConfig} from "./me-config.js";
import {mat4, vec3} from "wgpu-matrix";
import {CinematicCamera, FirstPersonCamera, PlaneCamera, RPGCamera, WASDCamera} from "./engine/cameras.js";
import MEMeshObj from "./engine/mesh-obj.js";
import {LOG_FUNNY_ARCADE, LOG_FUNNY_BIG_NEON, LOG_WARN, genName, mb, urlQuery, LOG_FUNNY, LOG_FUNNY_EXTRABIG, randomIntFromTo, isMobile, MeshType, byId, meLoader, checkLock, mobileLock, preventZoom, getOrientation} from "./engine/utils.js";
import {MultiLang} from "./multilang/lang.js";
import {MatrixSounds} from "./sounds/sounds.js";
import {downloadMeshes, play} from "./engine/loader-obj.js";
import {SpotLight} from "./engine/lights.js";
import {BVHPlayer} from "./engine/loaders/bvh.js";
import {BVHPlayerInstances} from "./engine/loaders/bvh-instaced.js";
import {Editor} from "./tools/editor/editor.js";
import MEMeshObjInstances from "./engine/instanced/mesh-obj-instances.js";
import {BloomPass, fullscreenQuadWGSL} from "./engine/postprocessing/bloom.js";
import {addRaycastsListener} from "./engine/raycast.js";
import {addOBJ, addProceduralOBJ, generatorWallNONPHYSICS, physicsBodiesChain, physicsBodiesGenerator, physicsBodiesGeneratorDeepPyramid, physicsBodiesGeneratorPyramid, physicsBodiesGeneratorTower, physicsBodiesGeneratorWall} from "./engine/generators/generator.js";
import {TextureCache} from "./engine/core-cache.js";
import {AudioAssetManager} from "./sounds/audioAsset.js";
import {graphAdapter} from "./tools/editor/flexCodexShaderAdapter.js";
import {VolumetricPass} from "./engine/postprocessing/volumetric.js";
import {FlameEmitter} from "./engine/effects/flame-emmiter.js";
import {HPBarEffect} from "./engine/effects/energy-bar.js";
import {MANABarEffect} from "./engine/effects/mana-bar.js";
import {PointerEffect} from "./engine/effects/pointerEffect.js";
import {FlameEffect} from "./engine/effects/flame.js";
import ProceduralMeshObj from "./engine/procedural-mesh.js";
import {GeometryFactory} from "./engine/geometry-factory.js";
import {zeroPass} from "./engine/overrides/min-render.js";
import {cullingPass, noShadowPass} from "./engine/overrides/culling.js";
import {MaterialBindGroupCache, PipelineManager} from './engine/pipelineManager.js';
import {nanoPass} from "./engine/overrides/nano-render.js";
import {PhysicsBridge} from "./engine/physics/bridge.js";
import {mobile1} from "./engine/overrides/mobile-1.js";
import {SSRPass} from "./engine/postprocessing/hzb.js";
import {KaleidoscopeEffect} from "./engine/effects/KaleidoscopeEffect.js";
import {CulledRenderPass} from "./engine/culling/culling.js";
import {GPUCapabilities} from "./engine/GPUCapabilities.js";
import {ComputeCullingSystem, IndirectRenderingManager} from "./engine/indirect-core.js";
import {GPUIndirectDraws} from "./engine/overrides/GPUCulling.js";
import {AdvancedVolumetricPass} from "./engine/postprocessing/volumetric-advanced.js";
import {CloudsVolumetric} from "./engine/postprocessing/clouds-volumetric.js";
import {CloudsVolumetric2} from "./engine/postprocessing/cloudes-volumetric-2.js";
import {FXAAPass} from "./engine/postprocessing/fxaa.js";
import {GradePass} from "./engine/postprocessing/grade.js";
import {MotionBlurPass} from "./engine/postprocessing/motion-blur.js";
import {projectSunToScreen, SunFlarePass} from "./engine/postprocessing/lens.js";

/**
 * The world of Beast.
 * Main engine root class.
 * @author Nikola Lukic 2026
 * @email zlatnaspirala@gmail.com
 * @web https://maximumroulette.com
 * @github zlatnaspirala
 */
let APP_READY = false;

if(MEConfig.CACHE !== true && location.hostname != 'localhost') {
  APP_READY = true;
}

if('serviceWorker' in navigator) {
  if(MEConfig.CACHE === true && location.hostname.indexOf('localhost') == -1) {
    navigator.serviceWorker.register('cache.js').then(registration => {
      if(!navigator.serviceWorker.controller) {
        // console.log('Installing & caching for the first time...');
        meLoader.create('LOADING');
        setTimeout(() => {location.reload()}, 3000);
        APP_READY = false;
      } else {
        APP_READY = true;
      }
    }).catch((cacheErr) => {
      console.warn('cacheErr[APP_READY forced public access]:', cacheErr);
      let RES = 'https://unpkg.com/matrix-engine-wgpu@latest/public';
      navigator.serviceWorker.register(RES + '/cache.js').then(registration => {
        if(!navigator.serviceWorker.controller) {
          // console.log('Installing & caching for the first time...');
          meLoader.create('LOADING');
          setTimeout(() => {location.reload()}, 3000);
          APP_READY = false;
        } else {
          APP_READY = true;
        }
      }).catch((cacheErr) => {
        APP_READY = true;
        console.info('cacheErr[APP_READY forced]:', cacheErr);
      });
    });
  }
} else {
  APP_READY = true;
}

export default class MatrixEngineWGPU {
  // Class reference for visual scripting.
  reference = {
    MEMeshObj,
    MEMeshObjInstances,
    BVHPlayerInstances,
    BVHPlayer,
    downloadMeshes,
    addRaycastsListener,
    graphAdapter,
    effectsClassRef: {
      FlameEffect,
      FlameEmitter,
      PointerEffect,
      HPBarEffect,
      MANABarEffect,
      KaleidoscopeEffect
    }
  }

  mainRenderBundle = [];
  lightContainer = [];
  frame = () => {};
  entityHolder = [];
  lastTime = 0;
  entityArgPass = {
    loadOp: 'clear',
    storeOp: 'store',
    depthLoadOp: 'clear',
    depthStoreOp: 'store'
  }
  autoUpdate = [];
  matrixSounds = new MatrixSounds();
  audioManager = new AudioAssetManager();
  flagPreventRebuildMap = false;
  opaqueBuckets = new Map();
  transparentBuckets = new Map();
  shadowBuckets = {default: [], instanced: [], procedural: []};

  constructor(options, callback) {
    if(typeof options == 'undefined' || typeof options == "function") {
      this.options = {
        canvasSize: 'fullscreen',
        canvasId: 'canvas1',
        mainCameraParams: {
          type: 'WASD',
          responseCoef: 200
        },
        clearColor: {r: 0, g: 0, b: 0, a: 1.0}
      }
      callback = options;
    }
    if(typeof options.clearColor === 'undefined') {options.clearColor = {r: 0.584, g: 0, b: 0.239, a: 1.0}}
    if(typeof options.canvasId === 'undefined') {options.canvasId = 'canvas1'}
    if(typeof options.mainCameraParams === 'undefined') {options.mainCameraParams = {type: 'WASD', responseCoef: 200}}
    if(typeof options.dontUsePhysics == 'undefined') {
      this.physicsBodiesGenerator = physicsBodiesGenerator.bind(this);
      this.physicsBodiesGeneratorWall = physicsBodiesGeneratorWall.bind(this);
      this.physicsBodiesGeneratorPyramid = physicsBodiesGeneratorPyramid.bind(this);
      this.physicsBodiesGeneratorTower = physicsBodiesGeneratorTower.bind(this);
      this.physicsBodiesGeneratorDeepPyramid = physicsBodiesGeneratorDeepPyramid.bind(this);
      this.physicsBodiesChain = physicsBodiesChain.bind(this);
    }
    this.generatorWallNONPHYSICS = generatorWallNONPHYSICS.bind(this);

    // Group by constructor identity; constructor.name is not stable under minification.
    this.effectsByType = new Map([[FlameEmitter, []]]);

    addEventListener('update-effects', (e) => {
      for(let meshIndex = 0;meshIndex < this.mainRenderBundle.length;meshIndex++) {
        const mesh = this.mainRenderBundle[meshIndex];
        if(mesh.effects) {
          for(const effectName in mesh.effects) {
            const effect = mesh.effects[effectName];
            if(effect === null) continue;
            const effectType = effect.constructor;
            if(!this.effectsByType.has(effectType)) this.effectsByType.set(effectType, []);
            this.effectsByType.get(effectType).push({effect, mesh});
          }
        }
      }
    })

    this.editorAddOBJ = addOBJ.bind(this);
    this.editorAddProceduralMesh = addProceduralOBJ.bind(this);
    this.MEConfig = MEConfig;
    this.MEConfig.construct(options);
    this.GPUCullingRad = this.MEConfig.GPUCullingRad;
    this.label = new MultiLang();
    this.now = 0;
    this.logLoopError = this.MEConfig.logLoopError;

    if(typeof options.alphaMode === 'undefined') {
      options.alphaMode = "premultiplied";
    } else if(options.alphaMode != 'opaque' && options.alphaMode != 'premultiplied') {
      console.error("[webgpu][alphaMode] Wrong enum Valid:'opaque','premultiplied'!");
      return;
    }
    // Small codepen buildin adaptation.
    if(typeof options.useContex == 'undefined') options.useContex = "webgpu";
    if(typeof options.dontUsePhysics === 'undefined') {
      if(typeof options.useJolt !== 'undefined') {
        if(location.host.indexOf('codepen') !== -1) {
          let RES = 'https://unpkg.com/matrix-engine-wgpu@latest/public';
          this.matrixPhysics = new PhysicsBridge(RES + '/joltjs/matrix-jolt-worker.js');
        } else {
          this.matrixPhysics = new PhysicsBridge('./joltjs/matrix-jolt-worker.js');
        }
        this.matrixPhysics.init({gravity: 10, groundY: -1});
        this.matrixPhysics.bodyIndexMap = new Map();
        this.matrixPhysics._PHYSICS_DRIVE = 'JOLT';
      } else if(typeof options.useAmmo !== 'undefined') {
        if(location.host.indexOf('codepen') !== -1) {
          let RES = 'https://unpkg.com/matrix-engine-wgpu@latest/public';
          this.matrixPhysics = new PhysicsBridge(RES + '/ammojs/matrix-ammo-worker.js');
        } else {
          this.matrixPhysics = new PhysicsBridge('./ammojs/matrix-ammo-worker.js');
        }
        const G = options.GRAVITY_Y_AXIS ? options.GRAVITY_Y_AXIS : MEConfig.GRAVITY_Y_AXIS;
        this.matrixPhysics.init({
          gravity: G, groundY: -1,
          roundDimensionX: options.PHYSICS_GROUND_BYX ? options.PHYSICS_GROUND_BYX : MEConfig.PHYSICS_GROUND_BYX,
          roundDimensionY: options.PHYSICS_GROUND_BYZ ? options.PHYSICS_GROUND_BYZ : MEConfig.PHYSICS_GROUND_BYX
        });
        this.matrixPhysics.bodyIndexMap = new Map();
        this.matrixPhysics._PHYSICS_DRIVE = 'AMMO';
      } else if(typeof options.useCannon !== 'undefined') {
        if(location.host.indexOf('codepen') !== -1) {
          let RES = 'https://unpkg.com/matrix-engine-wgpu@latest/public';
          this.matrixPhysics = new PhysicsBridge(RES + '/ammojs/cannon-es-worker.js');
        } else {
          this.matrixPhysics = new PhysicsBridge('./ammojs/cannon-es-worker.js');
        }
        this.matrixPhysics.init({gravity: 10, groundY: -1});
        this.matrixPhysics.bodyIndexMap = new Map();
        this.matrixPhysics._PHYSICS_DRIVE = 'CANNON';
      } else if(typeof options.useMatter !== 'undefined') {
        if(location.host.indexOf('codepen') !== -1) {
          let RES = 'https://unpkg.com/matrix-engine-wgpu@latest/public';
          this.matrixPhysics = new PhysicsBridge(RES + '/matterjs/matterjs.js');
        } else {
          this.matrixPhysics = new PhysicsBridge('./matterjs/matterjs.js');
        }
        this.matrixPhysics.init({gravity: 10, groundY: 0});
        this.matrixPhysics.bodyIndexMap = new Map();
        this.matrixPhysics._PHYSICS_DRIVE = 'MATTERJS';
      }
    }
    this.options = options;

    // Can be used for other
    this.sunWorldPos = [0,1000,-100];
    // cache
    this._sceneData = new Float32Array(48);
    this._viewScratch = new Float32Array(16);
    this.blendQueue = [];
    this._cameraUpdateFrame = 0;
    this._viewProjMatrix = mat4.create();
    this._invViewProj = mat4.create();
    this._tempViewProj = mat4.create();
    this._identity = mat4.identity();
    this.finalPS = {
      colorAttachments: [{
        view: null,
        loadOp: 'clear',
        storeOp: 'store',
        clearValue: {r: 0, g: 0, b: 0, a: 1}
      }]
    };
    this._volumetricUniforms = {invViewProjectionMatrix: null};
    this._volumetricLightUniforms = {viewProjectionMatrix: null, direction: null};
    this.usEvent = new CustomEvent('updateSceneContainer', {detail: {}});

    this.editor = undefined;
    if(typeof options.useEditor !== "undefined") {
      if(typeof options.projectType !== "undefined" && options.projectType == "created from editor") {
        this.editor = new Editor(this, "created from editor", options.projectName);
      } else if(typeof options.projectType !== "undefined" && options.projectType == "pre editor") {
        this.editor = new Editor(this, options.projectType);
      } else {
        this.editor = new Editor(this, "infly");
      }
    }
    this.overrideRender = null;
    if(typeof options.render !== 'undefined') {
      if(options.render == 'zero') {
        this.overrideRender = zeroPass.bind(this);
      } else if(options.render == 'nano') {
        this.overrideRender = nanoPass.bind(this);
      } else if(options.render == 'no-shadows') {
        this.overrideRender = noShadowPass.bind(this);
      } else if(options.render == 'mobile1') {
        this.overrideRender = mobile1.bind(this);
      } else if(options.render == 'culling') {
        const arg = {range: options.cullingRange ? options.cullingRange : 500};
        this.culledRenderPass = new CulledRenderPass(arg.range);
        this.overrideRender = cullingPass.bind(this);
      } else if(options.render == 'GPUInstancedDraw') {
        this.overrideRender = GPUIndirectDraws.bind(this);
      }
    }
    // window.addEventListener('keydown', e => {
    //   if(e.code == "F4") {
    //     e.preventDefault();
    //     mb.error(`Activated WebEditor view.`);
    //     app.activateEditor();
    //     return false;
    //   }
    // }, {passive: true});

    if(isMobile() == true) preventZoom();

    this.activateEditor = () => {
      if(this.editor == null || typeof this.editor === 'undefined') {
        if(typeof options.projectType !== "undefined" && options.projectType == "created from editor") {
          this.editor = new Editor(this, "created from editor");
        } else if(typeof options.projectType !== "undefined" && options.projectType == "pre editor") {
          this.editor = new Editor(this, options.projectType);
        } else {
          this.editor = new Editor(this, "infly");
        }
        this.editor.editorHud.updateSceneContainer();
      } else {
        this.editor.editorHud.editorMenu.style.display = 'flex';
        this.editor.editorHud.assetsBox.style.display = 'flex';
        this.editor.editorHud.sceneProperty.style.display = 'flex';
        this.editor.editorHud.sceneContainer.style.display = 'flex';
      }
    };

    this.mainCameraParams = options.mainCameraParams;
    const target = this.options.appendTo || document.body;
    var canvas = document.createElement('canvas');
    canvas.id = this.options.canvasId;
    this.canvas = canvas;
    if(this.options.canvasSize == 'fullscreen') {
      if(this.options.fastRender && !isNaN(this.options.fastRender)) {
        // console.log('FastRender : ', this.options.fastRender)
        this.applyCanvasSize(this.options.fastRender)
      } else if(isMobile() == true) {
        canvas.width = Math.max(1, Math.floor((isMobile() == false ? window.innerWidth : screen.availWidth) || 1280));
        canvas.height = Math.max(1, Math.floor((isMobile() == false ? window.innerHeight : screen.availHeight * 0.98) || 720));
      } else if(this.options.fastRenderAlternative) {
        canvas.width = Math.max(1, Math.floor((isMobile() == false ? window.innerWidth : window.innerWidth * 0.5) || 1280));
        canvas.height = Math.max(1, Math.floor((isMobile() == false ? window.innerHeight : window.innerHeight * 0.5) || 720));
        if(isMobile() == true) canvas.style.zoom = '200%';
      } else {
        canvas.width = Math.max(1, Math.floor((isMobile() == false ? window.innerWidth : window.innerWidth) || 1280));
        canvas.height = Math.max(1, Math.floor((isMobile() == false ? window.innerHeight : window.innerHeight) || 720));
      }
    } else {
      canvas.width = Math.max(1, Math.floor((this.options.canvasSize.w) || 1280));
      canvas.height = Math.max(1, Math.floor((this.options.canvasSize.h) || 720));
    }
    target.append(canvas);

    this.submitQueue = [null];
    const initialCameraPosition = vec3.create(0, 0, 0);
    this.mainCameraParams = {
      type: this.options.mainCameraParams.type,
      responseCoef: this.options.mainCameraParams.responseCoef
    };

    if(MEConfig.SINGLE_CAMERA == true) {
      if('firstPersonCamera' == this.options.mainCameraParams.type) {
        this.cameras = {
          firstPersonCamera: new FirstPersonCamera({usePointerEvents: this.options.mainCameraParams.usePointerEvents, position: initialCameraPosition, canvas: canvas, pitch: 0.18, yaw: -0.1, isActive: 'firstPersonCamera' == this.options.mainCameraParams.type ? 'init active cam' : null}),
        };
      } else if('WASD' == this.options.mainCameraParams.type) {
        this.cameras = {
          WASD: new WASDCamera(
            {
              position: initialCameraPosition,
              canvas: canvas, pitch: 0.18, yaw: -0.1,
              isActive: 'WASD' == this.options.mainCameraParams.type ? 'init active cam' : null,
              noEvents: this.options.mainCameraParams.noEvents ? "noEvents" : undefined
            }),
        };
      } else if('RPG' == this.options.mainCameraParams.type) {
        this.cameras = {
          RPG: new RPGCamera({position: initialCameraPosition, canvas: canvas, isActive: 'RPG' == this.options.mainCameraParams.type ? 'init active cam' : null}),
        };
      } else if('cinematicCamera' == this.options.mainCameraParams.type) {
        this.cameras = {
          cinematicCamera: new CinematicCamera({position: initialCameraPosition, canvas: canvas, pitch: 0.18, yaw: -0.1, isActive: 'cinematicCamera' == this.options.mainCameraParams.type ? 'init active cam' : null})
        };
      } else if('planeCamera' == this.options.mainCameraParams.type) {
        this.cameras = {
          planeCamera: new PlaneCamera({position: initialCameraPosition, canvas: canvas, pitch: 0.18, yaw: -0.1, isActive: 'planeCamera' == this.options.mainCameraParams.type ? 'init active cam' : null})
        };
      }
      // Camera2D
    } else {
      this.cameras = {
        // firstPersonCamera: new FirstPersonCamera({position: initialCameraPosition, canvas: canvas, pitch: 0.18, yaw: -0.1, isActive: 'firstPersonCamera' == this.options.mainCameraParams.type ? 'init active cam' : null}),
        WASD: new WASDCamera({position: initialCameraPosition, canvas: canvas, pitch: 0.18, yaw: -0.1, isActive: 'WASD' == this.options.mainCameraParams.type ? 'init active cam' : null}),
        // RPG: new RPGCamera({position: initialCameraPosition, canvas: canvas, isActive: 'RPG' == this.options.mainCameraParams.type ? 'init active cam' : null}),
        cinematicCamera: new CinematicCamera({position: initialCameraPosition, canvas: canvas, pitch: 0.18, yaw: -0.1, isActive: 'cinematicCamera' == this.options.mainCameraParams.type ? 'init active cam' : null})
      };
    }

    if(urlQuery.lang != null) {
      this.label.loadMultilang(urlQuery.lang).then((r) => {
        this.label.get = r;
      }).catch((r) => {
        this.label.get = r;
      });
    } else {
      this.label.loadMultilang().then((r) => {
        this.label.get = r;
      }).catch((r) => {
        this.label.get = r;
      });
    }

    if(this.options.fastRender && !isNaN(this.options.fastRender) && isMobile()) {
      if(byId('msgBox')) byId('msgBox').style.left = '30%';
      if(MEConfig.LOAD_AFTER_CLICK_MOBILE == false && MEConfig.CACHE === false) {
        // console.log('GOT DIRECT WHAT EVER')
        this.applyCanvasSize(this.options.fastRender)
        this.init({canvas, callback});
        this.MEConfig.fsManager.onChange((isFS, target) => {
          if(isFS == false && !this.sceneTexture) {
            setTimeout(() => this.applyCanvasSize(this.options.fastRender), 100);
          }
        })
        addEventListener("run_mobile_fs", () => {
          if(this.options.fastRender && !isNaN(this.options.fastRender) && !this.sceneTexture) {
            this.applyCanvasSizeMobile(this.options.fastRender)
          }
        })
        return;
      }

      setTimeout(() => {
        if(APP_READY === false && isMobile() === true &&
          location.hostname.indexOf('192.168.') === -1
        ) {
          // RELOAD
          setTimeout(() => {location.reload();}, 4000)
        } else {
          if(MEConfig.LOAD_AFTER_CLICK_MOBILE == false) {
            this.applyCanvasSize(this.options.fastRender)
            this.init({canvas, callback});
            this.MEConfig.fsManager.onChange((isFS, target) => {
              if(isFS == false && !this.sceneTexture) {
                setTimeout(() => this.applyCanvasSize(this.options.fastRender), 100);
              }
            })
            addEventListener("run_mobile_fs", () => {
              if(this.options.fastRender && !isNaN(this.options.fastRender)) {
                this.applyCanvasSizeMobile(this.options.fastRender)
              }
            })
            return;
          }

          meLoader.create('RUN IN FULL SCREEN');
          this.MEConfig.fsManager.onChange((isFS, target) => {
            // console.log('BACK FROM FS', isFS)
            setTimeout(() => this.applyCanvasSize(this.options.fastRender), 200);
          });

          addEventListener("run_mobile_fs", () => {
            meLoader.destroy();
            // Only for mobile - BUG
            if(typeof this.options.lock !== 'undefined') {
              if(this.options.lock != 'landscape' && this.options.lock != 'portrait') {
                this.options.lock = 'portrait';
              }
              if(checkLock() && isMobile() == true) {
                if(screen.orientation && screen.orientation.lock) screen.orientation.lock(this.options.lock).then(() => {
                  console.log(`%cOrientation locked to ${this.options.lock}`, LOG_FUNNY_ARCADE);
                  setTimeout(() => {
                    this.applyCanvasSizeMobile(this.options.fastRender, this.options.fastRender);
                    this.init({canvas, callback});
                  }, 1000)
                }).catch(function(error) {
                  console.error("Orientation lock failed: ", error);
                });
              }
            } else {
              if(screen.orientation && screen.orientation.lock) screen.orientation.lock(getOrientation()).then((e) => {
                console.log(`%cOrientation locked to ${e}`, LOG_FUNNY_ARCADE);
                setTimeout(() => {
                  this.applyCanvasSizeMobile(this.options.fastRender, this.options.fastRender);
                  this.init({canvas, callback});
                }, 1000);
              }).catch(function(error) {
                console.error("Orientation lock failed: ", error);
              });
            }
            if(this.mainRenderBundle.length == 0) {
              dispatchEvent(new CustomEvent('PhysicsReady', {}));
            }
          });
        }
      }, 400);
    } else {
      this.init({canvas, callback});
    }
  }

  createGlobalsForEntities() {
    // TYPE "MESH"
    this.materialBGL = this.device.createBindGroupLayout({
      label: 'MaterialBGL[mesh]',
      entries: [
        {binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {sampleType: 'float'}},
        {binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {type: 'filtering'}},
        {binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: {sampleType: 'float'}},
        {binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: {type: 'filtering'}},
        {binding: 4, visibility: GPUShaderStage.FRAGMENT, buffer: {type: 'uniform'}},
        {binding: 5, visibility: GPUShaderStage.FRAGMENT, texture: {sampleType: 'float'}},
        {binding: 6, visibility: GPUShaderStage.FRAGMENT, sampler: {type: 'filtering'}},
      ]
    });
    this.materialVideoBGL = this.device.createBindGroupLayout({
      label: 'MaterialVideoBGL[mesh]',
      entries: [
        {binding: 0, visibility: GPUShaderStage.FRAGMENT, externalTexture: {}},
        {binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {type: 'filtering'}},
        {binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: {type: 'uniform'}}
      ]
    });
    this.dummyClothBuffer = this.device.createBuffer({
      label: "Dummy Cloth",
      size: 16,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    this.uniformBufferBindGroupLayout = this.device.createBindGroupLayout({
      label: 'uniformBufferBindGroupLayout[mesh]',
      entries: [
        {binding: 0, visibility: GPUShaderStage.VERTEX, buffer: {type: 'uniform'}},
        {binding: 1, visibility: GPUShaderStage.VERTEX, buffer: {type: 'uniform'}},
        {binding: 2, visibility: GPUShaderStage.VERTEX, buffer: {type: 'uniform'}},
        {binding: 3, visibility: GPUShaderStage.VERTEX, buffer: {type: 'uniform'}},
        {binding: 4, visibility: GPUShaderStage.VERTEX, buffer: {type: 'read-only-storage'}}
      ]
    });
    // GLB INSTANCED
    this.uniformBufferBindGroupLayoutInstanced = this.device.createBindGroupLayout({
      label: 'uniformBufferBindGroupLayout [instanced]',
      entries: [
        {binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {type: "read-only-storage"}},
        {binding: 1, visibility: GPUShaderStage.VERTEX, buffer: {type: "read-only-storage"}},
        {binding: 2, visibility: GPUShaderStage.VERTEX, buffer: {type: 'uniform'}},
        {binding: 3, visibility: GPUShaderStage.VERTEX, buffer: {type: 'uniform'}},
        {binding: 4, visibility: GPUShaderStage.VERTEX, buffer: {type: 'read-only-storage'}}
      ]
    });
  }

  applyCanvasSize(scale) {
    const screenWidth = window.innerWidth;
    const screenHeight = window.innerHeight;
    this.canvas.width = Math.max(1, (screenWidth || 1280) * scale);
    this.canvas.height = Math.max(1, (screenHeight || 720) * scale);
    this.canvas.style.width = screenWidth + "px";
    this.canvas.style.height = screenHeight + "px";
  }

  applyCanvasSizeMobile(scaleX = 1, scaleY = 1) {
    const screenWidth = window.innerWidth;
    const screenHeight = window.innerHeight;
    this.canvas.width = Math.max(1, (screenWidth || 1280) * scaleX);
    this.canvas.height = Math.max(1, (screenHeight || 720) * scaleY);
    this.canvas.style.width = screenWidth + "px";
    this.canvas.style.height = screenHeight + "px";
  }

  getCamera() {return this.cameras[this.mainCameraParams.type]}

  init = async ({canvas, callback}) => {
    this.adapter = await navigator.gpu.requestAdapter();
    this.gpuCapabilities = new GPUCapabilities(this.adapter);
    const requiredFeatures = [];
    for(const feature of GPU_FEATURES.GROUP_1) {
      if(this.adapter.features.has(feature)) {
        console.info(`%cGPU Feature enabled: ${feature}.`, LOG_FUNNY_ARCADE);
        requiredFeatures.push(feature);
      }
    }
    for(const feature of GPU_FEATURES.GROUP_2) {
      if(gpuSettings.features[feature] === true && this.adapter.features.has(feature)) {
        requiredFeatures.push(feature);
      }
    }
    this.device = await this.adapter.requestDevice({requiredFeatures});
    this.gpuCapabilities.enabled = new Set(this.device.features);

    if(this.gpuCapabilities.isEnabled('texture-compression-bc')) {
      console.info(`%cBC texture compression available.`, LOG_FUNNY_ARCADE);
    }
    MEConfig.gpuCapabilities = this.gpuCapabilities;

    this.context = canvas.getContext('webgpu');
    const presentationFormat = navigator.gpu.getPreferredCanvasFormat();
    this.presentationFormat = presentationFormat;
    this.context.configure({
      device: this.device,
      format: presentationFormat,
      alphaMode: this.options.alphaMode,
    });

    this.globalAmbient = vec3.create(1.0, 1.0, 1.0);
    if(this.options.MAX_SPOTLIGHTS) {
      this.MAX_SPOTLIGHTS = this.options.MAX_SPOTLIGHTS;
      MEConfig.MAX_SPOTLIGHTS = this.MAX_SPOTLIGHTS;
    } else {
      this.MAX_SPOTLIGHTS = MEConfig.MAX_SPOTLIGHTS;
    }

    this.inputHandler = null;
    this.createGlobalStuff(callback);
    this.createGlobalsForEntities();
    this.shadersPack = {};
    this.lastFrameMS = 0;
    this._camVP = mat4.create();
    // console.clear();
    console.log("%c ----------------------------------------------------------------------------------------------------------------- ", LOG_FUNNY);
    console.log("%c 🧬 Matrix-Engine-Wgpu 🧬 ", LOG_FUNNY_BIG_NEON);
    console.log("%c ----------------------------------------------------------------------------------------------------------------- ", LOG_FUNNY);
    console.log("%c Version 2.2.2 [The Beast] ", LOG_FUNNY);
    console.log("%c👽", LOG_FUNNY_EXTRABIG);
    console.log(
      "%cMatrix Engine WGPU - Gate is open \n" +
      " - Npm ready, codepen fully supported with physics worker.\n" +
      " - Optimised MediaPipe buildin library implemented (use buildin render or use the beast render).\n" +
      " - Code Creator - standalone (use engine from npm) ai top level code generator.\n" +
      " - Creative power with intuitive visual scripting work flow and ai graph generetor.\n" +
      " - New Features: sunLens, FXAA, gradle, motion blur, NUI-Commander Game runner, Mediapipe Face/Pose/Hand, Culling render mode CPU/GPU, FXAA, Horizontal-Z-Buffer ray/reflection, sprite2DPack (effect pass) .\n" +
      "   2DSprite batch manager, new game template for Jumping Cube game and PlaneCamera (3d projection but follow in 2d plane x/y).\n" +
      "🔥 Mobile support: chrome-android tested. 🔥", LOG_FUNNY);
    console.log(
      "%cMatrix Engine WGPU - Initial configuration :\n" +
      " - SHADOW_RES : " + this.MEConfig.SHADOW_RES + "\n" +
      " - MAX_BONES  : " + this.MEConfig.MAX_BONES + "\n" +
      " - MAX_SPOTLIGHTS  : " + this.MEConfig.MAX_SPOTLIGHTS + "\n" +
      " - TOUCH_SENS  : " + this.MEConfig.TOUCH_SENS + "\n" +
      " - MOUSE_SENS  : " + this.MEConfig.MOUSE_SENS + "\n" +
      " - fs  : " + this.MEConfig.FORCE_FULL_SCREEN + "\n" +
      " - GPUCullingRad  : " + this.MEConfig.GPUCullingRad + "\n" +
      " - CAM_SPEED  : " + this.MEConfig.CAM_SPEED + "\n" +
      " - LOAD_AFTER_CLICK_MOBILE  : " + this.MEConfig.LOAD_AFTER_CLICK_MOBILE + "\n" +
      " - PHYSICS_GROUND_BYX PHYSICS_GROUND_BYZ : " + this.MEConfig.PHYSICS_GROUND_BYX + ", " + this.MEConfig.PHYSICS_GROUND_BYX,
      LOG_FUNNY_ARCADE);
    console.log("%cYou can direct configure Matrix-Engine with url configuration params:\n", LOG_FUNNY_ARCADE);
    console.log("%c fs (fullscreen)              ----  /examples?demo=1&fs=true  \n", LOG_FUNNY_ARCADE);
    console.log("%c shadowSize (size of shadows) ----  /examples?demo=1&SHADOW_RES=128  \n", LOG_FUNNY_ARCADE);
    console.log("%cSource code: 👉 GitHub:\nhttps://github.com/zlatnaspirala/matrix-engine-wgpu", LOG_FUNNY_ARCADE);
  };

  createGlobalStuff(callback) {
    this.startTime = performance.now() / 1000;
    if(this.options.render == 'GPUInstancedDraw') {
      this.indirectManager = new IndirectRenderingManager();
      this.computeCulling = new ComputeCullingSystem(this.device, this.gpuCapabilities, 4096);
    }
    addEventListener('update-pipeine-buckets', () => {
      this.buildRenderBuckets(this.mainRenderBundle);
      this.getCamera()._dirtyAngle = true;
      this.getCamera()._dirty = true;
    })
    PipelineManager.init(this.device);
    MaterialBindGroupCache.init(this.device);
    this.getTransformationMatrix = (camera, dt) => {
      this._sceneData.set(camera.VP, 16);
      this._sceneData[32] = camera.position[0];
      this._sceneData[33] = camera.position[1];
      this._sceneData[34] = camera.position[2];
      this._sceneData[35] = 0.0;
      this._sceneData[39] = 0.0;
      this._sceneData[40] = this.globalAmbient[0];
      this._sceneData[41] = this.globalAmbient[1];
      this._sceneData[42] = this.globalAmbient[2];
      this._sceneData[43] = 0.0;
      // this._sceneData[44] = (performance.now() - this.startTime) / 1000;
      this._sceneData[45] = dt;
      this._sceneData[46] = 0;
      this._sceneData[47] = 0;
      this.device.queue.writeBuffer(this.globalSceneUniformBuffer, 0, this._sceneData.buffer, this._sceneData.byteOffset, this._sceneData.byteLength);
    };

    this.SHADOW_RES = this.MEConfig.SHADOW_RES;
    this._bufferUpdates = [];
    this.textureCache = new TextureCache(this.device);
    this._destroyQueue = new Set();
    this.flushDestroyQueue = () => {
      if(!this._destroyQueue.size) return;
      this._destroyQueue.forEach(name => {
        this.removeSceneObjectByName(name);
      });
      this._destroyQueue.clear();
    };
    this.destroyByPrefix = (prefix) => {
      const toDestroy = [];
      for(const obj of this.mainRenderBundle) {
        if(obj.name.startsWith(prefix)) {
          toDestroy.push(obj.name);
        }
      }
      toDestroy.forEach(name =>
        this._destroyQueue.add(name)
      );
    };
    this.destroyBySufix = (sufix) => {
      const toDestroy = [];
      for(const obj of this.mainRenderBundle) {
        if(obj.name.endsWith(sufix)) {
          toDestroy.push(obj.name);
        }
      }
      toDestroy.forEach(name =>
        this._destroyQueue.add(name)
      );
    }

    // Just syntetic to help visual scripting part
    this.bloomPass = {
      enabled: false,
      setIntensity: (v) => {},
      setKnee: (v) => {},
      setBlurRadius: (v) => {},
      setThreshold: (v) => {},
    };

    this.sunFlarePass = {enabled: false};
    this.ssrPass = {enabled: false};
    this.volumetricPass = {enabled: false};
    this.volumetricPass2 = {enabled: false};
    this.fxaaPass = {enabled: false};
    this.motionBlurPass = {enabled: false};
    this.gradePass = {enabled: false};

    if(this.canvas.width < 1) this.canvas.width = Math.max(1, window.innerWidth || 1280);
    if(this.canvas.height < 1) this.canvas.height = Math.max(1, window.innerHeight || 720);
    this.bloomOutputTex = this.device.createTexture({
      size: [this.canvas.width, this.canvas.height],
      format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });

    this.sceneTexture = this.device.createTexture({
      label: "final pipeline sceneTexture",
      size: [this.canvas.width, this.canvas.height],
      format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST
    });

    this.sceneTextureView = this.sceneTexture.createView();
    this.presentSampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear'
    });

    this.postProcessInputTex = this.device.createTexture({
      size: [this.canvas.width, this.canvas.height],
      format: 'rgba16float',
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT |
        GPUTextureUsage.TEXTURE_BINDING
    });
    this.postProcessInputView = this.postProcessInputTex.createView();

    this.presentPipeline = this.device.createRenderPipeline({
      label: "final pipeline",
      layout: 'auto',
      vertex: {
        module: this.device.createShaderModule({code: fullscreenQuadWGSL()}),
        entryPoint: 'vert',
      },
      fragment: {
        module: this.device.createShaderModule({
          code: `
        @group(0) @binding(0) var hdrTex  : texture_2d<f32>;
        @group(0) @binding(1) var samp    : sampler;
        @group(0) @binding(2) var ssrTex  : texture_2d<f32>;
        @fragment
        fn main(@builtin(position) pos: vec4<f32>) -> @location(0) vec4<f32> {
            let uv  = pos.xy / vec2<f32>(textureDimensions(hdrTex));
            let hdr = textureSample(hdrTex, samp, uv).rgb;
            let ssr = textureSample(ssrTex, samp, uv);
            let composited = mix(hdr, ssr.rgb, ssr.a);
            let ldr = composited / (composited + vec3(1.0));
            return vec4<f32>(ldr, 1.0);
            // return vec4<f32>(ssr.rgb, 1.0);
        }
      `
        }),
        entryPoint: 'main',
        targets: [{format: this.presentationFormat}],
      },
    });

    this.createBloomBindGroup();
    // Global
    this.globalSceneUniformBuffer = this.device.createBuffer({
      label: 'Shared[sceneUniformBuffer]',
      size: 192,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });

    this.sceneBGL = this.device.createBindGroupLayout({
      label: 'SceneBGL',
      entries: [
        {binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: {type: 'uniform'}},
        {binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: {sampleType: "depth", viewDimension: "2d-array"}},
        {binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: {type: 'comparison'}},
        {binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: {type: 'read-only-storage'}}
      ]
    });

    this.compareSampler = this.device.createSampler({
      compare: 'less-equal',           // safer for shadow comparison
      addressModeU: 'clamp-to-edge',   // prevents UV leaking outside
      addressModeV: 'clamp-to-edge',
      magFilter: 'linear',             // smooth PCF
      minFilter: 'linear',
    });

    this.spotlightUniformBuffer = this.device.createBuffer({
      label: 'spotlightUniformBufferGLOBAL',
      size: this.MAX_SPOTLIGHTS * 144,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST
    });

    this._lightsData = new Float32Array(this.MAX_SPOTLIGHTS * 36);
    this._emptyLight = new Float32Array(36);
    this.createTexArrayForShadows(callback)
    this.mainDepthTexture = this.device.createTexture({
      size: [this.canvas.width, this.canvas.height],
      format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });

    this.mainDepthView = this.mainDepthTexture.createView();

    // Dummy for initial attacment[1] This is HZB
    this.normalTexture = this.device.createTexture({
      label: 'GBuffer normals',
      size: [this.canvas.width, this.canvas.height],
      format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.normalTextureView = this.normalTexture.createView();

    this.worldPosTexture = this.device.createTexture({
      label: 'GBuffer worldPos',
      size: [this.canvas.width, this.canvas.height],
      format: 'rgba16float',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    this.worldPosTextureView = this.worldPosTexture.createView();

    this.mainRenderPassDesc = {
      label: 'mainRenderPassDesc',
      colorAttachments: [{
        view: undefined,
        loadOp: 'clear',
        storeOp: 'store',
        clearValue: [0.0, 0.0, 0.0, 1],
      },
      {
        view: this.normalTextureView,
        loadOp: 'clear',
        storeOp: 'store',
        clearValue: [0.0, 0.0, 0.0, 0],
      },
      {view: this.worldPosTextureView, loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0]},],
      depthStencilAttachment: {
        view: this.mainDepthView,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
        depthClearValue: 1.0,
      },
    };
    this._transPassDesc = {
      colorAttachments: [{
        view: this.sceneTextureView,
        loadOp: 'load',
        storeOp: 'store',
        clearValue: {r: 0, g: 0, b: 0, a: 1},
      }],
      depthStencilAttachment: {
        view: this.mainDepthView,
        depthLoadOp: 'load',
        depthStoreOp: 'store',
        depthClearValue: 1.0,
      }
    };

    this._activeBindGroup = this.bloomPass.enabled ? this.bloomBindGroup : this.noBloomBindGroup;

    this.cameraBuffer = this.device.createBuffer({
      size: 64,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });

    this.run(callback);
  }

  createTexArrayForShadows() {
    this.createMe = () => {
      Math.max(1, this.lightContainer.length);
      let numberOfLights = this.MAX_SPOTLIGHTS;
      this.shadowTextureArray = this.device.createTexture({
        label: `shadowTextureArray[GLOBAL] num of light ${numberOfLights}`,
        size: {
          width: this.SHADOW_RES,
          height: this.SHADOW_RES,
          depthOrArrayLayers: numberOfLights,
        },
        dimension: '2d',
        format: 'depth32float',
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });

      this.shadowArrayView = this.shadowTextureArray.createView({
        dimension: '2d-array'
      });

      this.shadowSampler = this.device.createSampler({
        label: 'shadowSampler[GLOBAL]',
        compare: 'less-equal',
        magFilter: 'linear',
        minFilter: 'linear',
      });

      this.shadowPassViews = [];
      for(let i = 0;i < numberOfLights;i++) {
        this.shadowPassViews[i] = this.shadowTextureArray.createView({
          dimension: '2d',
          baseArrayLayer: i,
          arrayLayerCount: 1,
          baseMipLevel: 0,
          mipLevelCount: 1,
        });
      }

      this._shadowPassDescs = [];
      for(var s = 0;s < this.MAX_SPOTLIGHTS;s++) {
        this._shadowPassDescs.push({
          label: "shadowPass_" + s,
          colorAttachments: [],
          depthStencilAttachment: {
            view: this.shadowPassViews[s],
            depthLoadOp: 'clear',
            depthStoreOp: 'store',
            depthClearValue: 1.0,
          }
        });
      }

      this.shadowVideoTexture = this.device.createTexture({
        size: [this.SHADOW_RES, this.SHADOW_RES],
        format: "depth32float",
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });

      this.shadowVideoView = this.shadowTextureArray.createView({
        dimension: '2d',
        baseArrayLayer: 0,
        arrayLayerCount: 1
      });

      this.sceneBindGroup = this.device.createBindGroup({
        layout: this.sceneBGL,
        entries: [
          {binding: 0, resource: {buffer: this.globalSceneUniformBuffer}},
          {binding: 1, resource: this.shadowArrayView},
          {binding: 2, resource: this.compareSampler},
          {binding: 3, resource: {buffer: this.spotlightUniformBuffer}}
        ]
      });
    };
    this.createMe();
  }

  getSceneObjectByName = (name) => {return this.mainRenderBundle.find((sceneObject) => sceneObject.name === name)}
  getSceneObjectIfIncludes = (str) => {return this.mainRenderBundle.filter((o) => o.name.includes(str) === true)}
  getSceneLightByName = (name) => {return this.lightContainer.find((l) => l.name === name)}
  getNameFromPath(p) {return p.split(/[/\\]/).pop().replace(/\.[^/.]+$/, "");}

  removeSceneObjectByName = (name) => {
    const index = this.mainRenderBundle.findIndex(obj => obj.name === name);
    if(index === -1) {
      console.warn("%cScene object not found:" + name, LOG_FUNNY_ARCADE);
      return false;
    }
    const obj = this.mainRenderBundle[index];
    if(app.matrixPhysics) {
      let testPB = app.matrixPhysics.getBodyByName(obj.name);
      if(testPB !== null) {
        try {this.matrixPhysics.removeRigidBody(testPB)} catch(e) {
          console.warn("%cPhysics cleanup error:" + e, LOG_FUNNY_ARCADE);
        }
      }
    }
    try {
      this.mainRenderBundle.splice(index, 1);
      this.buildRenderBuckets(this.mainRenderBundle);
    } catch(err) {}
    // obj.destroy();
    this.buildLightShadowBuckets()
    return true;
  }

  buildRenderBuckets = () => {
    this.opaqueBuckets.clear();
    this.transparentBuckets.clear();
    for(const mesh of this.mainRenderBundle) {
      if(!mesh.pipeline) {
        if(this.flagPreventRebuildMap == false) setTimeout(() => {
          this.buildRenderBuckets(this.mainRenderBundle);
          this.flagPreventRebuildMap = false;
        }, 200)
        this.flagPreventRebuildMap = true;
      }
      const isTransparent = mesh.material.useBlend == true;
      const pipeline = isTransparent ? mesh.pipelineTransparent : mesh.pipeline;

      if(!pipeline) continue;
      const buckets = isTransparent ? this.transparentBuckets : this.opaqueBuckets;
      let bucket = buckets.get(pipeline);
      if(!bucket) {
        bucket = [];
        buckets.set(pipeline, bucket);
      }
      bucket.push(mesh);
    }
    this.buildLightShadowBuckets();
    if(this.indirectManager) {
      this.rebuildIndirectBuffer()
    }
  }

  rebuildIndirectBuffer() {
    const meshes = this.indirectManager.indirectMeshes;
    const signature = meshes.map(mesh => `${mesh.name}:${mesh.indexCount || 36}:${mesh.instanceCount || 1}:${this.indirectManager.meshToIndexMap.get(mesh.name) ?? mesh.indirectDrawIndex}`).join('|');
    if(signature === this._indirectBufferSignature) return;
    this._indirectBufferSignature = signature;
    setTimeout(() => {
      let cumulativeInstanceIndex = 0;
      for(let i = 0;i < meshes.length;i++) {
        const mesh = meshes[i];
        const meshIndex = this.indirectManager.meshToIndexMap.get(mesh.name) ?? mesh.indirectDrawIndex;
        const instanceCount = mesh.instanceCount || 1;
        const indexCount = mesh.indexCount || 36;
        mesh.globalInstanceIndex = cumulativeInstanceIndex;
        this.computeCulling.setMeshDrawCommand(meshIndex, indexCount, instanceCount, cumulativeInstanceIndex);
        cumulativeInstanceIndex += instanceCount;
      }
      this.computeCulling.flushIndirectBuffer();
    }, 150);
  }

  buildLightShadowBuckets() {
    this.shadowBuckets.default.length = 0;
    this.shadowBuckets.instanced.length = 0;
    this.shadowBuckets.procedural.length = 0;
    for(let i = 0;i < this.mainRenderBundle.length;i++) {
      const m = this.mainRenderBundle[i];
      if(!m.shadowsCast) continue;
      if(m.mType == MeshType.BVHANIM || m.mType == MeshType.INSTANCED) {
        this.shadowBuckets.instanced.push(m);
      } else if(m.mType == MeshType.PROCEDURAL) {
        this.shadowBuckets.procedural.push(m);
      } else {
        this.shadowBuckets.default.push(m);
      }
    }
  }

  addLight(o) {
    const camera = this.cameras[this.mainCameraParams.type];
    let newLight = new SpotLight(camera,
      this.inputHandler, this.device, this.lightContainer.length,
      this.shadowPassViews[this.lightContainer.length], this.shadowSampler
    );
    this.lightContainer.push(newLight);
    console.log(`%cAdd light: ${newLight}`, LOG_FUNNY_ARCADE);
  }

  addMeshObj = (o, clearColor = this.options.clearColor) => {
    if(typeof o.name === 'undefined') {o.name = genName(9)}
    if(typeof o.position === 'undefined') {o.position = {x: 0, y: 0, z: -4}}
    if(typeof o.rotation === 'undefined') {o.rotation = {x: 0, y: 0, z: 0}}
    if(typeof o.rotationSpeed === 'undefined') {o.rotationSpeed = {x: 0, y: 0, z: 0}}
    if(typeof o.texturesPaths === 'undefined') {o.texturesPaths = ['https://unpkg.com/matrix-engine-wgpu@latest/public/res/textures/default.png']}
    if(typeof o.material === 'undefined') {o.material = {type: 'standard'}}
    if(typeof o.mainCameraParams === 'undefined') {o.mainCameraParams = this.mainCameraParams}
    if(typeof o.scale === 'undefined') {o.scale = [1, 1, 1];}
    if(typeof o.raycast === 'undefined') {o.raycast = {enabled: false, radius: 2}}
    if(typeof o.useScale === 'undefined') {o.useScale = true;}
    if(typeof o.envMapParams === 'undefined') {o.envMapParams = null;}
    o.entityArgPass = this.entityArgPass;
    o.cameras = this.cameras;
    if(typeof o.physics === 'undefined') {
      o.physics = {
        scale: [1, 1, 1],
        enabled: true,
        geometry: "Sphere",
        radius: (typeof o.scale == Number ? o.scale : o.scale[0]),
        name: o.name,
        rotation: o.rotation
      }
    }
    if(typeof o.physics.enabled === 'undefined') o.physics.enabled = true;
    if(typeof o.physics.geometry === 'undefined') o.physics.geometry = "Cube";
    if(typeof o.physics.radius === 'undefined') o.physics.radius = (typeof o.scale == Number ? o.scale : o.scale[0]);
    if(typeof o.physics.mass === 'undefined') o.physics.mass = 1;
    if(typeof o.physics.name === 'undefined') o.physics.name = o.name;
    if(typeof o.physics.scale === 'undefined') o.physics.scale = o.scale;
    if(typeof o.physics.rotation === 'undefined') o.physics.rotation = o.rotation;
    o.physics.position = o.position;
    if(typeof o.objAnim == 'undefined' || typeof o.objAnim == null) {
      o.objAnim = null;
    } else {
      if(typeof o.objAnim.animations !== 'undefined') o.objAnim.play = play;
      o.objAnim.meshList = o.objAnim.meshList;
      if(typeof o.mesh === 'undefined') o.mesh = o.objAnim.meshList[0];
      o.objAnim.scaleAll = function(s) {
        for(var k in this.meshList) {
          this.meshList[k].setScale(s);
        }
      }
    }
    o.textureCache = this.textureCache;
    let AM = this.globalAmbient.slice();
    o.sceneBGL = this.sceneBGL;
    o.materialBGL = this.materialBGL;
    o.uniformBufferBindGroupLayout = this.uniformBufferBindGroupLayout;

    if(o.physics.enabled !== true || (o.physics.geometry !== 'Cloth' && o.physics.geometry !== 'SoftBody')) {
      o.dummyClothBuffer = this.dummyClothBuffer;
    }

    let myMesh1 = new MEMeshObj(
      this.canvas, this.device, this.context, o, this.inputHandler, AM,
      null, null, null,
      this.cameraBuffer);
    myMesh1.clearColor = clearColor;

    if(o.physics.enabled == true) {
      myMesh1.itIsPhysicsBody = true;
      this.matrixPhysics.addPhysics(myMesh1, o.physics);
    } else {
      myMesh1.itIsPhysicsBody = false;
    }
    this.mainRenderBundle.push(myMesh1);
    if(this.indirectManager) this.indirectManager.registerIndirectDraw(myMesh1);
    this.sortRenderBundle();
    if(typeof this.editor !== 'undefined') this.editor.editorHud.updateSceneContainer();
    return myMesh1;
  }

  addProceduralMeshObj = (o, clearColor = this.options.clearColor) => {
    if(typeof o.name === 'undefined') {o.name = genName(9);}
    if(typeof o.position === 'undefined') {o.position = {x: 0, y: 0, z: -4};}
    if(typeof o.rotation === 'undefined') {o.rotation = {x: 0, y: 0, z: 0};}
    if(typeof o.rotationSpeed === 'undefined') {o.rotationSpeed = {x: 0, y: 0, z: 0};}
    if(typeof o.geometryA === 'undefined') {o.geometryA = {type: 'cube', size: 1}}
    const geometryBWasDefault = typeof o.geometryB === 'undefined';
    if(geometryBWasDefault) {o.geometryB = o.geometryA}
    if(typeof o.texturesPaths === 'undefined') o.texturesPaths = ['https://unpkg.com/matrix-engine-wgpu@latest/public/res/textures/default.png'];
    if(typeof o.material === 'undefined') o.material = {type: 'standard'};
    if(typeof o.envMapParams === 'undefined') o.envMapParams = null;
    if(typeof o.mainCameraParams === 'undefined') o.mainCameraParams = this.mainCameraParams;
    if(typeof o.scale === 'undefined') o.scale = [1, 1, 1];
    if(typeof o.useScale === 'undefined') o.useScale = true;
    if(typeof o.raycast === 'undefined') o.raycast = {enabled: false, radius: 2};
    if(typeof o.pointerEffect === 'undefined') o.pointerEffect = {enabled: false};
    o.entityArgPass = this.entityArgPass;
    o.cameras = this.cameras;
    o.textureCache = this.textureCache;
    // PHYSICS DEFAULTS
    if(typeof o.physics === 'undefined') {
      o.physics = {
        scale: [1, 1, 1],
        enabled: true,
        geometry: "Sphere",
        radius: (typeof o.scale === 'number' ? o.scale : o.scale[0]),
        name: o.name,
        rotation: o.rotation
      };
    }
    if(typeof o.physics.enabled === 'undefined') o.physics.enabled = true;
    if(typeof o.physics.geometry === 'undefined') o.physics.geometry = "Cube";
    // Procedural terrain presets can be authored directly in geometryA.
    // Convert them to the shared heightfield representation before building the
    // visual mesh or registering physics, so render and collision use identical data.
    const terrainTypes = new Set(['terrain', 'rollingHills', 'halfPipe', 'bigHill', 'valley', 'ridge', 'crater']);
    const normalizeTerrainGeometry = (spec) => {
      if(!spec || !terrainTypes.has(spec.type)) return spec;
      const options = spec.options || {};
      const generated = GeometryFactory.create(spec.type, spec.size ?? 1, spec.segments ?? 16, options);
      if(!(generated.heightData instanceof Float32Array)) {
        throw new TypeError(`GeometryFactory ${spec.type} must return Float32Array heightData for terrain physics`);
      }
      return {
        type: 'heightfield',
        size: spec.size ?? 1,
        segments: generated.columns - 1,
        options: {
          heightData: generated.heightData,
          columns: generated.columns,
          rows: generated.rows,
          elementSize: generated.elementSize
        }
      };
    };
    o.geometryA = normalizeTerrainGeometry(o.geometryA);
    if(geometryBWasDefault) {
      o.geometryB = o.geometryA;
    } else {
      o.geometryB = normalizeTerrainGeometry(o.geometryB);
    }

    // Heightfield render geometry and native collision data are one procedural mesh.
    // Infer the physics shape from geometryA and reuse its options to keep visual and
    // collision terrain synchronized (including edited/amplified heightData).
    const heightfieldOptions = o.geometryA?.type === 'heightfield'
      ? (o.geometryA.options || {})
      : null;
    if(o.physics.enabled !== false && (heightfieldOptions || o.physics.geometry === 'Heightfield')) {
      const hf = heightfieldOptions || {};
      o.physics.geometry = 'Heightfield';
      o.physics.heightData ??= hf.heightData;
      o.physics.columns ??= hf.columns;
      o.physics.rows ??= hf.rows;
      o.physics.elementSize ??= hf.elementSize ?? 1;
      if(typeof o.physics.mass === 'undefined') o.physics.mass = 0;
      if(typeof o.physics.friction === 'undefined') o.physics.friction = 1;
      if(!(o.physics.heightData instanceof Float32Array)) {
        throw new TypeError('Procedural heightfield physics requires Float32Array heightData in geometryA.options');
      }
      if(!Number.isInteger(o.physics.columns) || !Number.isInteger(o.physics.rows) ||
        o.physics.columns < 2 || o.physics.rows < 2 ||
        o.physics.heightData.length !== o.physics.columns * o.physics.rows) {
        throw new RangeError('Procedural heightfield physics requires a valid rows * columns heightData grid');
      }
      if(!Number.isFinite(o.physics.elementSize) || o.physics.elementSize <= 0) {
        throw new RangeError('Procedural heightfield elementSize must be > 0');
      }
    }
    if(typeof o.physics.radius === 'undefined') {
      if(o.physics.geometry === 'SoftBody') {
        o.physics.radius = 0.05;
      } else {
        o.physics.radius = typeof o.scale === 'number'
          ? o.scale
          : o.scale[0];
      }
    }
    if(typeof o.physics.mass === 'undefined') o.physics.mass = 1;
    if(typeof o.physics.name === 'undefined') o.physics.name = o.name;
    if(typeof o.physics.scale === 'undefined') o.physics.scale = o.scale;
    if(typeof o.physics.rotation === 'undefined') o.physics.rotation = o.rotation;
    o.physics.position = o.position;
    if(typeof o.morphAnimation === 'undefined') {
      o.morphAnimation = null;
    } else {
      if(typeof o.morphAnimation.autoPlay !== 'undefined' && o.morphAnimation.autoPlay === true) {
        o.morphAnimation.enabled = true;
      }
    }
    let AM = this.globalAmbient.slice();
    o.sceneBGL = this.sceneBGL;
    o.materialBGL = this.materialBGL;
    o.uniformBufferBindGroupLayout = this.uniformBufferBindGroupLayout;

    if(o.physics.enabled !== true || (o.physics.geometry !== 'Cloth' && o.physics.geometry !== 'SoftBody')) {
      o.dummyClothBuffer = this.dummyClothBuffer;
    }

    let myMesh = new ProceduralMeshObj(this.canvas, this.device, this.context, o, this.inputHandler, AM, this.cameraBuffer);
    myMesh.clearColor = clearColor;
    if(o.physics.enabled === true) {
      myMesh.itIsPhysicsBody = true;
      this.matrixPhysics.addPhysics(myMesh, o.physics);
    } else {
      myMesh.itIsPhysicsBody = false;
    }
    this.mainRenderBundle.push(myMesh);
    if(this.indirectManager) this.indirectManager.registerIndirectDraw(myMesh);
    this.sortRenderBundle();
    if(typeof this.editor !== 'undefined') this.editor.editorHud.updateSceneContainer();
    return myMesh;
  }

  createBloomBindGroup() {
    this.dummySSRTexture = this.device.createTexture({
      size: [1, 1],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.RENDER_ATTACHMENT,
    });

    this.bloomBindGroup = this.device.createBindGroup({
      layout: this.presentPipeline.getBindGroupLayout(0),
      entries: [
        {binding: 0, resource: this.bloomOutputTex},
        {binding: 1, resource: this.presentSampler},
        {binding: 2, resource: this.dummySSRTexture.createView()},
      ]
    });

    this.noBloomBindGroup = this.device.createBindGroup({
      layout: this.presentPipeline.getBindGroupLayout(0),
      entries: [
        {binding: 0, resource: this.sceneTexture.createView()},
        {binding: 1, resource: this.presentSampler},
        {binding: 2, resource: this.dummySSRTexture.createView()},
      ]
    });

    this._dummySSRView = this.dummySSRTexture.createView();
    this._bloomOutputView = this.bloomOutputTex.createView();
  }

  async run(callback) {
    this._lastPipeline = null;
    if(this.overrideRender !== null) {
      console.log(`%cOverride render. Use zero configuraion.`, LOG_FUNNY_ARCADE);
      this.frame = this.overrideRender;
    } else {
      this.frame = this.frameSinglePass;
    }
    setTimeout(() => {this.frame()}, 200);
    setTimeout(() => {callback(this)}, 1);
  }

  // Still not perfect
  destroyProgram = () => {
    console.warn('%c[MatrixEngineWGPU] Destroy program', 'color: orange');
    this.frame = () => {};
    if(this._rafId) {
      cancelAnimationFrame(this._rafId);
      this._rafId = null;
    }
    for(const obj of this.mainRenderBundle) {
      try {
        obj?.destroy?.();
      } catch(e) {
        console.warn('Object destroy error:', obj?.name, e);
      }
    }
    this.mainRenderBundle.length = 0;
    this.matrixPhysics?.destroy?.();
    this.matrixPhysics = null;
    this.editor?.destroy?.();
    this.editor = null;
    this.inputHandler?.destroy?.();
    this.inputHandler = null;
    this.mainDepthTexture?.destroy();
    this.shadowTextureArray?.destroy();
    this.shadowVideoTexture?.destroy();
    this.mainDepthTexture = null;
    this.shadowTextureArray = null;
    this.shadowVideoTexture = null;
    try {
      this.context?.unconfigure?.();
    } catch {}
    this.canvas?.remove();
    this.canvas = null;
    this.device = null;
    this.context = null;
    this.adapter = null;
    console.warn('%c[MatrixEngineWGPU] Destroy complete ✔', 'color: lightgreen');
  };

  updateLights() {
    for(let i = 0;i < this.MAX_SPOTLIGHTS;i++) {
      const light = this.lightContainer[i];
      if(light?.update) {
        const vpDirty = light.update();
        if(vpDirty) this.device.queue.writeBuffer(light.lightVPBuffer, 0, light.viewProjMatrix);
      }
      this._lightsData.set(i < this.lightContainer.length ? light.getLightDataBuffer() : this._emptyLight, i * 36);
    }
    this.device.queue.writeBuffer(this.spotlightUniformBuffer, 0, this._lightsData.buffer, this._lightsData.byteOffset, this._lightsData.byteLength);
  }

  frameSinglePass = () => {
    const now2 = performance.now();
    this.now = now2 * 0.001;
    const camera = this.getCamera();
    this.autoUpdate.forEach((_) => _.update(this.now));
    requestAnimationFrame(this.frame);
    try {
      let commandEncoder = this.device.createCommandEncoder();
      if(this.matrixPhysics) this.matrixPhysics.updatePhysics();
      this.updateLights();

      this._sceneData[44] = (performance.now() - this.startTime) / 1000;
      this.device.queue.writeBuffer(this.globalSceneUniformBuffer, 0, this._sceneData.buffer, this._sceneData.byteOffset, this._sceneData.byteLength);

      if(camera._digital) {camera._applyDigitalMovement(this.now);}
      if(camera._dirtyAngle) {camera.update(); this.getTransformationMatrix(camera, now2);}

      for(let i = 0;i < this.lightContainer.length;i++) {
        const light = this.lightContainer[i];
        const p = commandEncoder.beginRenderPass(this._shadowPassDescs[i]);
        if(this.shadowBuckets.default.length) {
          p.setPipeline(light.shadowPipeline);
          for(let m of this.shadowBuckets.default) {
            p.setBindGroup(0, light.getShadowBindGroup(m));
            p.setBindGroup(1, m.modelBindGroup);
            m.drawShadows(p, light);
          }
        }
        if(this.shadowBuckets.instanced.length) {
          p.setPipeline(light.shadowPipelineInstanced);
          for(let m of this.shadowBuckets.instanced) {
            p.setBindGroup(0, light.getShadowBindGroup(m));
            p.setBindGroup(1, m.modelBindGroup);
            m.drawShadows(p, light);
          }
        }
        if(this.shadowBuckets.procedural.length) {
          p.setPipeline(light.shadowPipelineMorph);
          for(let m of this.shadowBuckets.procedural) {
            p.setBindGroup(0, light.getShadowBindGroup(m));
            p.setBindGroup(1, m.modelBindGroup);
            m.drawShadows(p, light);
          }
        }
        p.end();
      }
      const len = this.mainRenderBundle.length;
      for(let i = 0;i < len;i++) {
        const mesh = this.mainRenderBundle[i];
        mesh.updateInstanceData?.(mesh.modelMatrix);
        if(mesh.vertexAnim?.active) mesh.updateTime(this.now);
        if(!mesh.itIsPhysicsBody) mesh.position.update();
        mesh.updateModelUniformBuffer(i);
        if(mesh.updateMorphAnimation) mesh.updateMorphAnimation(this.now);
        if(mesh.update) mesh.update(now2);
        if(mesh.isVideo) mesh.updateVideoTexture();
        if(mesh.sourceCanvas) mesh.updateCanvasInlineTexture();
        if(mesh.effects) {
          for(const effectName in mesh.effects) {
            const effect = mesh.effects[effectName];
            if(effect) effect.simulate?.(commandEncoder);
          }
        }
      }

      this.mainRenderPassDesc.colorAttachments[0].view = this.sceneTextureView;
      let pass = commandEncoder.beginRenderPass(this.mainRenderPassDesc);
      pass.setBindGroup(0, this.sceneBindGroup);
      for(const [pipeline, meshes] of this.opaqueBuckets) {
        pass.setPipeline(pipeline);
        let l = null;
        for(const mesh of meshes) {
          if(mesh.isVideo && !mesh.videoFrameReady) continue;
          if(mesh.materialBindGroup !== l) {
            pass.setBindGroup(1, mesh.materialBindGroup);
            l = mesh.materialBindGroup;
          }
          pass.setBindGroup(2, mesh.modelBindGroup);
          if(mesh.mirrorBindGroup) pass.setBindGroup(3, mesh.mirrorBindGroup);
          if(mesh.waterBindGroup) pass.setBindGroup(3, mesh.waterBindGroup);
          mesh.drawElements(pass, this.lightContainer);
        }
      }
      for(const [pipeline, meshes] of this.transparentBuckets) {
        // meshes.sort((a, b) => {
        //   const dx1 = camera.position[0] - a.position[0];
        //   const dz1 = camera.position[2] - a.position[2];
        //   const da = dx1 * dx1 + dz1 * dz1;
        //   const dx2 = camera.position[0] - b.position[0];
        //   const dz2 = camera.position[2] - b.position[2];
        //   const db = dx2 * dx2 + dz2 * dz2;
        //   return db - da;
        // });
        pass.setPipeline(pipeline);
        for(const mesh of meshes) {
          if(mesh.isVideo && !mesh.videoFrameReady) continue;
          pass.setBindGroup(1, mesh.materialBindGroup);
          pass.setBindGroup(2, mesh.modelBindGroup);
          if(mesh.mirrorBindGroup) pass.setBindGroup(3, mesh.mirrorBindGroup);
          if(mesh.waterBindGroup) pass.setBindGroup(3, mesh.waterBindGroup);
          mesh.drawElements(pass, this.lightContainer);
        }
      }

      for(const pile of this.effectsByType.values()) {
        if(pile.length === 0) continue;
        if(pile[0].effect.constructor.managesRenderPipeline === true) {
          for(const {effect, mesh} of pile) {
            if(effect.enabled === false) continue;
            if(effect.updateInstanceData) effect.updateInstanceData(mesh.modelMatrix);
            effect.render(pass, mesh, camera.VP);
          }
          continue;
        }
        pass.setPipeline(pile[0].effect.pipeline);
        for(const {effect, mesh} of pile) {
          if(effect.enabled === false) continue;
          if(effect.updateInstanceData) effect.updateInstanceData(mesh.modelMatrix);
          effect.render(pass, mesh, camera.VP, 0.016);
        }
      }
      pass.end();

      if(this.motionBlurPass.enabled === true) {
        mat4.invert(camera.VP, this._invViewProj);
        this.motionBlurPass.render(commandEncoder, this.sceneTexture, this.sceneTextureView,
          this.mainDepthView, this._invViewProj, camera.VP);
      }

      if(this.ssrPass.enabled === true) {
        mat4.invert(camera.VP, this._invViewProj);
        this.ssrPass.updateConfig(this._invViewProj, camera.projectionMatrix);
        this.ssrPass.render(commandEncoder, {
          sceneTextureView: this.sceneTextureView,
          normalTextureView: this.normalTextureView,
          mainDepthView: this.mainDepthView,
          mainDepthTexture: this.mainDepthTexture,
          worldPosTextureView: this.worldPosTextureView
        });
      }

      if(this.volumetricPass.enabled === true) {
        if(this.ssrPass.enabled === false) mat4.invert(camera.VP, this._invViewProj);
        this._volumetricUniforms.invViewProjectionMatrix = this._invViewProj;
        for(let i = 0;i < this.lightContainer.length;i++) {
          const light = this.lightContainer[i];
          this._volumetricLightUniforms.viewProjectionMatrix = light.viewProjMatrix;
          this._volumetricLightUniforms.direction = light.direction;
          this.volumetricPass.render(commandEncoder,
            this.sceneTextureView,
            this.mainDepthView,
            this.shadowArrayView,
            this._volumetricUniforms,
            this._volumetricLightUniforms
          );
        }
      }

      const canvasTexture = this.context.getCurrentTexture();
      if(this._lastCanvasTex !== canvasTexture) {
        this._lastCanvasTex = canvasTexture;
        this._canvasView = canvasTexture.createView();
      }

      if(this.bloomPass.enabled === true) this.bloomPass.render(commandEncoder, this._bloomOutputView);

      if(this.sunFlarePass.enabled === true) {
        const s = projectSunToScreen(camera.VP, camera.position, camera.back, this.sunWorldPos);
        this.sunFlarePass.updateSun(s.ndcX, s.ndcY, s.clipDepth, s.visible ? s.edgeFade : 0.0);
        const flareTarget = this.bloomPass.enabled ? this._bloomOutputView : this.sceneTextureView;
        this.sunFlarePass.render(commandEncoder, flareTarget);
      }

      this.finalPS.colorAttachments[0].view = this._canvasView;
      const hdrView = this.bloomPass.enabled ? this._bloomOutputView : this.sceneTextureView;
      const ssrView = this.ssrPass.enabled ? this.ssrPass.ssrOutputView : this._dummySSRView;
      if(this.gradePass.enabled === true) {
        if(this.fxaaPass.enabled === true) {
          this.gradePass.render(commandEncoder, hdrView, ssrView, this._ldrView);
          this.fxaaPass.render(commandEncoder, this._ldrView, ssrView, this._canvasView, true);
        } else {
          this.gradePass.render(commandEncoder, hdrView, ssrView, this._canvasView);
        }
      } else if(this.fxaaPass.enabled === true) {
        this.fxaaPass.render(commandEncoder, hdrView, ssrView, this._canvasView);
      } else {
        pass = commandEncoder.beginRenderPass(this.finalPS);
        pass.setPipeline(this.presentPipeline);
        pass.setBindGroup(0, this._activeBindGroup);
        pass.draw(6);
        pass.end();
      }
      this.submitQueue[0] = commandEncoder.finish();
      this.device.queue.submit(this.submitQueue);
      // this.submitQueue[0] = null;
      if(this.collisionSystem) this.collisionSystem.update();
      this.graphUpdate(this.now);
      this.blendQueue.length = 0;
    } catch(err) {
      if(this.logLoopError) console.log(`%cLoop(warn): ${err} Info: ${err.stack}`, LOG_WARN);
    }

    // requestAnimationFrame(this.frame);
  }

  graphUpdate = (delta) => {}

  addGlbObj = (o, BVHANIM, glbFile, clearColor = this.options.clearColor) => {
    if(typeof o.name === 'undefined') {o.name = genName(9)}
    if(typeof o.position === 'undefined') {o.position = {x: 0, y: 0, z: -4}}
    if(typeof o.rotation === 'undefined') {o.rotation = {x: 0, y: 0, z: 0}}
    if(typeof o.rotationSpeed === 'undefined') {o.rotationSpeed = {x: 0, y: 0, z: 0}}
    if(typeof o.texturesPaths === 'undefined') {o.texturesPaths = ['https://unpkg.com/matrix-engine-wgpu@latest/public/res/textures/default.png']}
    if(typeof o.material === 'undefined') {o.material = {type: 'standard'}}
    if(typeof o.mainCameraParams === 'undefined') {o.mainCameraParams = this.mainCameraParams}
    if(typeof o.scale === 'undefined') {o.scale = [1, 1, 1];}
    if(typeof o.raycast === 'undefined') {o.raycast = {enabled: false, radius: 2}}
    if(typeof o.pointerEffect === 'undefined') {o.pointerEffect = {enabled: false};}
    if(typeof o.useScale === 'undefined') {o.useScale = true;}

    o.entityArgPass = this.entityArgPass;
    o.cameras = this.cameras;
    if(typeof o.physics === 'undefined') {
      o.physics = {
        scale: [1, 1, 1],
        enabled: true,
        geometry: "Sphere",
        radius: (typeof o.scale == Number ? o.scale : o.scale[0]),
        name: o.name,
        rotation: o.rotation
      }
    }
    if(typeof o.physics.enabled === 'undefined') {o.physics.enabled = true}
    if(typeof o.physics.geometry === 'undefined') {o.physics.geometry = "Cube"}
    if(typeof o.physics.radius === 'undefined') {o.physics.radius = o.scale}
    if(typeof o.physics.mass === 'undefined') {o.physics.mass = 1;}
    if(typeof o.physics.name === 'undefined') {o.physics.name = o.name;}
    if(typeof o.physics.scale === 'undefined') {o.physics.scale = o.scale;}
    if(typeof o.physics.rotation === 'undefined') {o.physics.rotation = o.rotation;}
    o.physics.position = o.position;
    if(typeof o.objAnim == 'undefined' || typeof o.objAnim == null) {
      o.objAnim = null;
    } else {
      alert('GLB not use objAnim (it is only for obj sequence). GLB use BVH skeletal for animation');
    }

    o.sceneBGL = this.sceneBGL;
    let r = [];
    o.textureCache = this.textureCache;

    if(o.physics.enabled !== true || (o.physics.geometry !== 'Cloth' && o.physics.geometry !== 'SoftBody')) {
      o.dummyClothBuffer = this.dummyClothBuffer;
    }

    let skinnedNodeIndex = 0;
    for(const skinnedNode of glbFile.skinnedMeshNodes) {
      let c = 0;
      for(const primitive of skinnedNode.mesh.primitives) {
        // console.log(`count: ${c} primitive-glb: ${primitive}`);
        // primitive is mesh - probably with own material . material/texture per primitive
        // create scene object for each skinnedNode
        o.name = o.name + "-" + skinnedNode.name + '-' + c;
        o.materialBGL = this.materialBGL;
        o.uniformBufferBindGroupLayout = this.uniformBufferBindGroupLayout;
        const bvhPlayer = new BVHPlayer(
          o, BVHANIM, glbFile, c, skinnedNodeIndex,
          this.canvas,
          this.device,
          this.context,
          this.inputHandler,
          this.globalAmbient.slice());

        bvhPlayer.clearColor = clearColor;

        if(o.physics.enabled == true && this.matrixPhysics) {
          this.matrixPhysics.addPhysics(bvhPlayer, o.physics);
          bvhPlayer.itIsPhysicsBody = true;
        } else {
          bvhPlayer.itIsPhysicsBody = false;
        }
        // Soft
        this.mainRenderBundle.push(bvhPlayer);
        r.push(bvhPlayer)
        this.sortRenderBundle();
        if(this.indirectManager) this.indirectManager.registerIndirectDraw(bvhPlayer);
        setTimeout(() => {document.dispatchEvent(this.usEvent)}, 50);
        c++;
      }
      skinnedNodeIndex++;
    }
    if(typeof this.editor !== 'undefined') {
      this.editor.editorHud.updateSceneContainer();
    }
    return r;
  }

  addGlbObjInctance = (o, BVHANIM, glbFile, clearColor = this.options.clearColor) => {
    if(typeof o.name === 'undefined') {o.name = genName(9)}
    if(typeof o.position === 'undefined') {o.position = {x: 0, y: 0, z: -4}}
    if(typeof o.rotation === 'undefined') {o.rotation = {x: 0, y: 0, z: 0}}
    if(typeof o.rotationSpeed === 'undefined') {o.rotationSpeed = {x: 0, y: 0, z: 0}}

    if(typeof o.texturesPaths === 'undefined') {
      o.texturesPaths =
        ['https://unpkg.com/matrix-engine-wgpu@latest/public/res/textures/default.png']
    }

    if(typeof o.material === 'undefined') {o.material = {type: 'standard'}}
    if(typeof o.mainCameraParams === 'undefined') {o.mainCameraParams = this.mainCameraParams}
    if(typeof o.scale === 'undefined') {o.scale = [1, 1, 1];}
    if(typeof o.raycast === 'undefined') {o.raycast = {enabled: false, radius: 2}}
    if(typeof o.pointerEffect === 'undefined') {
      o.pointerEffect = {
        enabled: false,
        pointer: false,
        ballEffect: false
      };
    }
    if(typeof o.useScale === 'undefined') {o.useScale = true;}
    if(typeof o.envMapParams === 'undefined') {o.envMapParams = null;}
    o.textureCache = this.textureCache;
    o.entityArgPass = this.entityArgPass;
    o.cameras = this.cameras;
    if(typeof o.physics === 'undefined') {
      o.physics = {
        scale: o.scale,
        enabled: false,
        geometry: "Sphere",
        radius: (typeof o.scale == Number ? o.scale : o.scale[0]),
        name: o.name,
        rotation: o.rotation
      }
    }
    if(typeof o.physics.enabled === 'undefined') {o.physics.enabled = false}
    if(typeof o.physics.geometry === 'undefined') {o.physics.geometry = "Cube"}
    if(typeof o.physics.radius === 'undefined') {o.physics.radius = o.scale}
    if(typeof o.physics.mass === 'undefined') {o.physics.mass = 1;}
    if(typeof o.physics.name === 'undefined') {o.physics.name = o.name;}
    if(typeof o.physics.scale === 'undefined') {o.physics.scale = o.scale;}
    if(typeof o.physics.rotation === 'undefined') {o.physics.rotation = o.rotation;}
    o.physics.position = o.position;
    if(typeof o.objAnim == 'undefined' || typeof o.objAnim == null) {
      o.objAnim = null;
    } else {
      console.warn('GLB not use objAnim (it is only for obj sequence). GLB use own skinned skeletal animation!');
    }
    o.sceneBGL = this.sceneBGL;
    let results = [];
    let skinnedNodeIndex = 0;

    if(o.physics.enabled !== true || (o.physics.geometry !== 'Cloth' && o.physics.geometry !== 'SoftBody')) {
      o.dummyClothBuffer = this.dummyClothBuffer;
    }

    for(const skinnedNode of glbFile.skinnedMeshNodes) {
      let c = 0;
      for(const primitive of skinnedNode.mesh.primitives) {
        // console.log(`count: ${c} primitive-glb: ${primitive}`);
        // primitive is mesh - probably with own material . material/texture per primitive
        // create scene object for each skinnedNode
        o.name = o.name + "_" + skinnedNode.name;
        // maybe later add logic from constructor
        // always fisrt sub mesh(skinnedmeg-vert group how comes from loaders)
        if(skinnedNodeIndex == 0) {} else {
          o.pointerEffect = {enabled: false};
        }
        o.materialBGL = this.materialBGL;
        o.uniformBufferBindGroupLayoutInstanced = this.uniformBufferBindGroupLayoutInstanced;
        const bvhPlayer = new BVHPlayerInstances(
          o,
          BVHANIM,
          glbFile,
          c,
          skinnedNodeIndex,
          this.canvas,
          this.device,
          this.context,
          this.inputHandler,
          this.globalAmbient.slice(), this.cameraBuffer);
        bvhPlayer.clearColor = clearColor;
        results.push(bvhPlayer);
        if(o.physics.enabled == true) {
          if(this.matrixPhysics) {
            this.matrixPhysics.addPhysics(bvhPlayer, o.physics);
            bvhPlayer.itIsPhysicsBody = true;
          }
        } else {
          bvhPlayer.itIsPhysicsBody = false;
        }
        // Soft
        setTimeout(() => {
          this.mainRenderBundle.push(bvhPlayer);
          if(this.indirectManager) this.indirectManager.registerIndirectDraw(bvhPlayer);
          this.sortRenderBundle();
          document.dispatchEvent(this.usEvent);
        }, 32);
        c++;
      }
      skinnedNodeIndex++;
    }
    if(typeof this.editor !== 'undefined') {
      this.editor.editorHud.updateSceneContainer();
    }
    return results[0];
  }

  sortRenderBundle() {
    setTimeout(() => this.buildRenderBuckets(this.mainRenderBundle), 50);
  }

  activateBloomEffect = () => {
    if(this.bloomPass.enabled != true) {
      this.bloomPass = new BloomPass(this.canvas.width, this.canvas.height, this.device, this.sceneTextureView, 1.5);
      this.bloomPass.enabled = true;
      this._activeBindGroup = this.bloomPass.enabled ? this.bloomBindGroup : this.noBloomBindGroup;
    }
  }

  activateHZB = () => {
    if(this.ssrPass.enabled != true) {
      this.ssrPass = new SSRPass(this.device, this.canvas.width, this.canvas.height, this.globalSceneUniformBuffer, this.mainDepthView);
      this.ssrPass.enabled = true;
      this.bloomBindGroup = this.device.createBindGroup({
        layout: this.presentPipeline.getBindGroupLayout(0),
        entries: [
          {binding: 0, resource: this.bloomOutputTex},
          {binding: 1, resource: this.presentSampler},
          {binding: 2, resource: this.ssrPass.ssrOutputView},
        ]
      });
      this.noBloomBindGroup = this.device.createBindGroup({
        layout: this.presentPipeline.getBindGroupLayout(0),
        entries: [
          {binding: 0, resource: this.sceneTexture.createView()},
          {binding: 1, resource: this.presentSampler},
          {binding: 2, resource: this.ssrPass.ssrOutputView},
        ]
      });
      this._activeBindGroup = this.bloomPass.enabled ? this.bloomBindGroup : this.noBloomBindGroup
    }
  }

  activateVolumetricEffect = (arg) => {
    if(this.bloomPass.enabled != true) {console.warn(`%cTheBeast: You must enable bloom before volumetric.`); return;}
    let p;
    if(typeof arg === 'undefined') {
      p = {
        density: 0.03,
        steps: 32,
        scatterStrength: 1.2,
        heightFalloff: 0.08,
        lightColor: [1.0, 0.88, 0.65],
      }
    } else {p = arg}
    if(this.volumetricPass.enabled != true) {
      this.volumetricPass = new VolumetricPass(this.canvas.width, this.canvas.height, this.device, p, this.sceneTextureView).init();
      this.volumetricPass.enabled = true;
      this.bloomPass._invalidateSceneBindGroups(this.volumetricPass.compositeOutputTexView);
    }
  }

  activateVolumetricTexProj = (arg) => {
    if(this.bloomPass.enabled != true) {console.warn(`%cTheBeast: You must enable bloom before volumetric.`); return;}
    let p;
    if(typeof arg === 'undefined') {
      p = {
        density: 0.03,
        steps: 32,
        scatterStrength: 1.2,
        heightFalloff: 0.08,
        lightColor: [1.0, 1.0, 1.0],
      }
    } else {p = arg}
    if(this.volumetricPass.enabled != true) {
      this.volumetricPass = new AdvancedVolumetricPass(this.canvas.width, this.canvas.height, this.device, p, this.sceneTextureView).init();
      this.volumetricPass.enabled = true;
      this.bloomPass._invalidateSceneBindGroups(this.volumetricPass.compositeOutputTexView);
    }
  }

  activateVolumetricClouds = (arg) => {
    if(this.bloomPass.enabled !== true) {
      console.warn('%cTheBeast: You must enable bloom before volumetric clouds.'); return;
    }
    const p = {
      qualityScale: 0.35,
      steps: 24,
      coverage: 0.58,
      cloudBase: 24,
      cloudTop: 58,
      noiseScale: 0.035,
      windSpeed: 0.8,
      scatterStrength: 1.2,
      // User overrides
      ...(arg || {})
    };
    if(this.volumetricPass?.enabled === true) {return;}
    this.volumetricPass = new CloudsVolumetric(this.canvas.width, this.canvas.height, this.device, p);
    this.volumetricPass.enabled = true;
    this.bloomPass._invalidateSceneBindGroups(this.volumetricPass.getOutputView());
  };

  activateVolumetricClouds2 = (arg) => {
    if(this.bloomPass.enabled !== true) {
      console.warn('%cTheBeast: You must enable bloom before volumetric clouds.'); return;
    }
    const p = {
      coverage: 0.55, cloudBase: 120, cloudThickness: 60,
      // User overrides
      ...(arg || {})
    };
    if(this.volumetricPass?.enabled === true) {return;}
    this.volumetricPass = new CloudsVolumetric2(this.canvas.width, this.canvas.height, this.device, p, this.sceneTextureView);
    this.volumetricPass.enabled = true;
    this.bloomPass._invalidateSceneBindGroups(this.volumetricPass.getOutputView());
  };

  activateFXAA = () => {
    if(this.fxaaPass.enabled != true) {
      this.fxaaPass = new FXAAPass(this.device, this.presentationFormat || (isMobile() == true ? 'rgba8unorm' : 'bgra8unorm'));
      this.fxaaPass.enabled = true;
    }
  }

  activateMotionBlur = (opts) => {
    if(this.motionBlurPass.enabled != true) {
      this.motionBlurPass = new MotionBlurPass(this.canvas.width, this.canvas.height, this.device, opts);
      this.motionBlurPass.enabled = true;
    }
  }

  activateGrade = (opts) => {
    if(this.gradePass.enabled != true) {
      this.gradePass = new GradePass(this.device, this.presentationFormat, opts);
      this.gradePass.enabled = true;
      this._ldrTex = this.device.createTexture({
        label: 'grade LDR',
        size: [this.canvas.width, this.canvas.height],
        format: this.presentationFormat,
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
      });
      this._ldrView = this._ldrTex.createView();
    }
  }

  activateSunFlare = (arg) => {
    let p;
    if(typeof arg === 'undefined') {
      p = {intensity: 1.0};
    } else {p = arg;}
    if(this.sunFlarePass.enabled != true) {
      this.sunFlarePass = new SunFlarePass(this.canvas.width, this.canvas.height, this.device, this.mainDepthView, p.intensity);
      this.sunFlarePass.enabled = true;
    }
  }
}