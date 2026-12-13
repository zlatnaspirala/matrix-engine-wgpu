import {fragmentWGSL} from "../shaders/fragment.wgsl";
import {fragmentWGSLMetal} from "../shaders/fragment.wgsl.metal";
import {fragmentWGSLNormalMap} from "../shaders/fragment.wgsl.normalmap";
import {fragmentWGSLPong} from "../shaders/fragment.wgsl.pong";
import {fragmentWGSLPower} from "../shaders/fragment.wgsl.power";
import {fragmentWGSLMix1} from "../shaders/mixed/fragmentMix1.wgsl";
import {fragmentWaterWGSL} from "../shaders/water/water-c.wgls";
import {mirrorIlluminateFragmentWGSL} from "../shaders/fragment.mirror.wgsl";
import {byId, LOG_FUNNY_ARCADE} from "./utils";
import {fragmentWGSLGPT} from "../shaders/fragment.gpt.wgsl";
import {fragmentWGSLDark} from "../shaders/fragment.wgsl.noCut";
import {miniWGSL} from "../shaders/minimalist/mini.wgsl";
import {miniaWGSL} from "../shaders/minimalist/mini-a.wgsl";
import {midaWGSL} from "../shaders/minimalist/mid-a.wgsl";
import {hybridWGSL} from "../shaders/minimalist/hybrid.wgsl";
import {coloraWGSL} from "../shaders/minimalist/color-a.wgsl";
import {colorbWGSL} from "../shaders/minimalist/color-b.wgsl";
import {fountainBasinFragmentWGSL} from "../shaders/fontana/fontana.wgsl";
import {MaterialBindGroupCache} from "./pipelineManager";
import {fragmentDarkWGSL} from "../shaders/fragment.dark.wgsl";
import {MEConfig} from "../me-config";
import {fragmentHellWGSL} from "../shaders/shadertoy_source/fragment.wgsl";
/**
 *
 * Created for matrix-engine-wgpu project. MeshObj class estends Materials.
 * @variable material is engine meta data variable not real material object.
 * @author Nikola Lukic
 * @email zlatnaspirala@gmail.com
 */
export default class Materials {
  constructor(device, material, glb, textureCache, isVideo) {
    this.device = device;
    this.textureCache = textureCache;
    this.materialBindGroupCache = MaterialBindGroupCache.get();
    this.glb = glb;
    this.material = material;
    if(typeof isVideo !== 'undefined') {
      this.isVideo = true;
    } else {this.isVideo = false}
    this.videoIsReady = 'NONE';
    this.imageSampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: "repeat",
      addressModeV: "repeat",
      addressModeW: "repeat",
    });
    this.videoSampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
    });
    // FX effect
    this.postFXModeBuffer = this.device.createBuffer({
      size: 4,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    // Dymmy
    this.dummySpotlightUniformBuffer = this.device.createBuffer({
      size: 80,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.device.queue.writeBuffer(this.dummySpotlightUniformBuffer, 0, new Float32Array(20));
    // Create a 1x1 RGBA texture filled with white
    const mrDummyTex = this.device.createTexture({
      size: [1, 1, 1],
      format: this.getFormat(),
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    // Upload a single pixel
    const pixel = new Uint8Array([255, 255, 255, 255]);
    this.device.queue.writeTexture(
      {texture: mrDummyTex},
      pixel,
      {bytesPerRow: 4},
      [1, 1, 1]
    );
    // Keep a valid fallback base-color texture available during pipeline rebuilds.
    // Mesh textures can still be loading when post-processing (HZB/SSR) invalidates pipelines.
    this.defaultBaseTexture = mrDummyTex;
    this.metallicRoughnessTextureView = mrDummyTex.createView();
    this.metallicRoughnessSampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
    });
    // 4 floats for baseColorFactor + 1 metallic + 1 roughness + 2 pad floats = 8 floats
    const materialPBRSize = 52; // 32 bytes
    this.materialPBRBuffer = this.device.createBuffer({
      size: materialPBRSize,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    const baseColorFactor = Array.isArray(material?.baseColorFactor)
      ? material.baseColorFactor.slice(0, 4)
      : [1.0, 1.0, 1.0, 1.0];
    const metallicValue = Number(material?.metallicFactor ?? material?.metalness);
    const roughnessValue = Number(material?.roughnessFactor ?? material?.roughness);
    const metallicFactor = Number.isFinite(metallicValue) ? metallicValue : 0.5;
    const roughnessFactor = Number.isFinite(roughnessValue) ? roughnessValue : 0.5;
    const effectMix = 0.0;            // 0.0 = normal PBR, 1.0 = full effect
    const lightingEnabled = 1.0;      // 1.0 = lighting on, 0.0 = effect only
    const ambientSource = material?.ambientColor;
    const ambientColor = Array.isArray(ambientSource)
      ? ambientSource.slice(0, 3)
      : ambientSource && typeof ambientSource === 'object'
        ? [Number(ambientSource.r ?? 0.5), Number(ambientSource.g ?? 0.5), Number(ambientSource.b ?? 0.5)]
        : [0.5, 0.5, 0.5];
    const materialArray = new Float32Array([
      ...baseColorFactor,
      metallicFactor,
      roughnessFactor,
      effectMix,
      lightingEnabled,
      ...ambientColor,
      0.0
    ]);
    this.device.queue.writeBuffer(this.materialPBRBuffer, 0, materialArray.buffer);
    this._materialParams = {baseColorFactor, metallicFactor, roughnessFactor, effectMix, lightingEnabled, ambientColor};

    // Per-primitive GLB normal maps are selected when the material bind group is built.
    this.normalDummyTex = device.createTexture({
      size: [1, 1, 1],
      format: 'rgba8unorm',
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    const neutralNormal = new Uint8Array([128, 128, 255, 255]);
    this.device.queue.writeTexture(
      {texture: this.normalDummyTex},
      neutralNormal,
      {bytesPerRow: 4},
      [1, 1, 1]
    );
    this.normalTextureView = this.normalDummyTex.createView();
    this.normalSampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
    });
    this.materialVideoBGL = this.device.createBindGroupLayout({
      label: 'MaterialVideoBGL[mesh]',
      entries: [
        {binding: 0, visibility: GPUShaderStage.FRAGMENT, externalTexture: {}},
        {binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: {type: 'filtering'}},
        {binding: 2, visibility: GPUShaderStage.FRAGMENT, buffer: {type: 'uniform'}}
      ]
    });
    if(this.material.type == 'water') {
      this.createBufferForWater();
    }
  }

  createBufferForWater = () => {
    this.waterBindGroupLayout = this.device.createBindGroupLayout({
      label: '[Water]BindGroupLayout',
      entries: [{binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: {type: 'uniform'}}]
    });
    this.waterParamsBuffer = this.device.createBuffer({
      label: '[WaterParams]Buffer',
      size: 48, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
    });
    this.waterParamsData = new Float32Array([
      0.0, 0.2, 0.4,       // deepColor (vec3f)
      0.5,                 // waveSpeed
      0.0, 0.5, 0.7,       // shallowColor (vec3f)
      4.0,                 // waveScale
      0.15,                // waveHeight
      3.0,                 // fresnelPower
      128.0,               // specularPower
      0.0                  // padding
    ]);
    this.device.queue.writeBuffer(this.waterParamsBuffer, 0, this.waterParamsData);
    // console.log('>>>>>>>>>>>>>>CREATION>>>>>>>>>>>>>>>')
    this.waterBindGroup = this.device.createBindGroup({
      label: 'waterBG',
      layout: this.waterBindGroupLayout,
      entries: [{
        binding: 0,
        resource: {buffer: this.waterParamsBuffer}
      }]
    });

    this.updateWaterParams = (deepColor, shallowColor, waveSpeed, waveScale, waveHeight, fresnelPower, specularPower) => {
      const data = new Float32Array([
        deepColor[0], deepColor[1], deepColor[2],
        waveSpeed,
        shallowColor[0], shallowColor[1], shallowColor[2],
        waveScale,
        waveHeight,
        fresnelPower,
        specularPower,
        0.0
      ]);
      this.device.queue.writeBuffer(this.waterParamsBuffer, 0, data);
    }
    // this.drawElements = this.drawElementsOrigin;
  }

  createDummyTexture(device, size = 256) {
    const data = new Uint8Array(size * size * 4);

    for(let i = 0;i < data.length;i += 4) {
      data[i + 0] = 0;
      data[i + 1] = 255;
      data[i + 2] = 255;
      data[i + 3] = 255;
    }

    const texture = device.createTexture({
      size: [size, size],
      format: "rgba8unorm",
      usage:
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_DST,
    });

    device.queue.writeTexture(
      {texture},
      data,
      {bytesPerRow: size * 4},
      {width: size, height: size}
    );

    return texture;
  }

  /**
   *
   * Change ONLY base color texture (binding = 3)
   * Does NOT rebuild pipeline or layout
   **/
  changeTexture(newTexture, sampler) {
    // Accept GPUTexture OR GPUTextureView
    if(newTexture instanceof GPUTexture) {
      this.texture0 = newTexture;
    } else {
      this.texture0 = {createView: () => newTexture};
    }
    this.isVideo = false;
    if(sampler) this.imageSampler = sampler;
    // A runtime texture replacement must not reuse a cached bind group:
    // the cache key is material-based, while the texture resource has changed.
    // Build a private bind group so other meshes sharing this material stay untouched.
    this.createBindGroupForRender(this.material?.matKey ?? this.material?.pipelineKey, true);
  }

  changeMaterial(newType = 'graph', graphShader) {
    this.material.fromGraph = graphShader;
    this.material.type = newType;
    this.setupPipeline();
    // app.buildRenderBuckets();
  }

  createCheckerboardTexture(size = 256, tileSize = 32, colorA = [255, 0, 0, 255], colorB = [255, 255, 255, 255]) {
    const mipLevelCount = Math.floor(Math.log2(size)) + 1;
    const texture = this.device.createTexture({
      size: [size, size, 1],
      format: 'rgba8unorm',
      // mipLevelCount,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT
    });
    const data = new Uint8Array(size * size * 4);
    for(let y = 0;y < size;y++) {
      for(let x = 0;x < size;x++) {
        const tileX = Math.floor(x / tileSize);
        const tileY = Math.floor(y / tileSize);
        const color = (tileX + tileY) % 2 === 0 ? colorA : colorB;
        const i = (y * size + x) * 4;
        data[i] = color[0];
        data[i + 1] = color[1];
        data[i + 2] = color[2];
        data[i + 3] = color[3];
      }
    }

    this.device.queue.writeTexture(
      {texture},
      data,
      {bytesPerRow: size * 4},
      [size, size, 1]
    );

    return texture;
  }

  setBlend = (alpha, r = 1, g = 1, b = 1) => {
    this.material.useBlend = true;
    this.setupMaterialPBR([r, g, b, alpha]);
    if(app) app.buildLightShadowBuckets();
  }

  createMirrorIlluminateBindGroup(mirrorBindGroupLayout, opts) {
    const defaults = {
      mirrorTint: [0.9, 0.95, 1.0],    // Slight cool tint
      reflectivity: 0.25,               // 25% reflection blend
      illuminateColor: [0.3, 0.7, 1.0], // Soft cyan
      illuminateStrength: 0.4,          // Gentle rim
      illuminatePulse: 0.0,             // No pulse (static)
      fresnelPower: 4.0,                // Medium-sharp edge
      envLodBias: 1.5,                  // Slightly blurred env
    };
    const cfg = {...defaults, ...opts};
    const PARAMS_SIZE = 80;
    const paramsBuffer = this.device.createBuffer({
      label: 'MirrorIlluminateParams',
      size: PARAMS_SIZE,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this.writeParamsMirror = (o) => {
      const data = new Float32Array(16); // Was 12, now 16
      const t = o.mirrorTint ?? cfg.mirrorTint;
      data[0] = t[0];
      data[1] = t[1];
      data[2] = t[2];
      data[3] = o.reflectivity ?? cfg.reflectivity;
      const ic = o.illuminateColor ?? cfg.illuminateColor;
      data[4] = ic[0];
      data[5] = ic[1];
      data[6] = ic[2];
      data[7] = o.illuminateStrength ?? cfg.illuminateStrength;
      data[8] = o.illuminatePulse ?? cfg.illuminatePulse;
      data[9] = o.fresnelPower ?? cfg.fresnelPower;
      data[10] = o.envLodBias ?? cfg.envLodBias;
      data[11] = o.usePlanarReflection ? 1.0 : 0.0;
      data[12] = o.baseColorMix ?? cfg.baseColorMix;
      data[13] = 0; // padding
      data[14] = 0; // padding
      data[15] = 0; // padding
      this.device.queue.writeBuffer(paramsBuffer, 0, data);
    }
    this.writeParamsMirror(cfg);
    const samplerDummy = this.device.createSampler({
      label: 'EnvMap Sampler',
      magFilter: 'linear',
      minFilter: 'linear',
      addressModeU: 'repeat',
      addressModeV: 'clamp-to-edge',
    });
    // ── Dummy 1×1 white env texture (used when no real env map is supplied) ──
    const envTexture = cfg.envTexture instanceof GPUTexture ? cfg.envTexture :
      cfg.envTexture.texture ?? (() => {
        console.warn('⚠️ No envTexture provided, using white dummy!');
        const tex = this.device.createTexture({
          label: 'MirrorEnvDummy',
          size: [1, 1],
          format: 'rgba8unorm',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
        });
        this.device.queue.writeTexture(
          {texture: tex},
          new Uint8Array([255, 0, 0, 255]),
          {bytesPerRow: 4},
          [1, 1],
        );
        return tex;
      })();
    const bindGroup = this.device.createBindGroup({
      label: 'MirrorIlluminate BindGroup',
      layout: mirrorBindGroupLayout,
      entries: [
        {binding: 0, resource: {buffer: paramsBuffer}},
        {binding: 1, resource: envTexture.createView()},
        {binding: 2, resource: cfg.envTexture.sampler ?? samplerDummy},
      ],
    });
    return {
      bindGroup,
      paramsBuffer,
      /** Call this at runtime to hot-update mirror params without rebuilding. */
      updateParams: (o) => this.writeParamsMirror(o),
    };
  }

  getMaterial() {
    // console.log('Material TYPE:', this.material.type);
    if(this.material.type == 'standard') {
      return fragmentWGSL();
    } else if(this.material.type == 'hell') {
      return fragmentHellWGSL();
    } else if(this.material.type == 'dark') {
      return fragmentDarkWGSL();
    } else if(this.material.type == 'pong') {
      return fragmentWGSLPong();
    } else if(this.material.type == 'power') {
      return fragmentWGSLPower();
    } else if(this.material.type == 'metal') {
      return fragmentWGSLMetal();
    } else if(this.material.type == 'normalmap') {
      return fragmentWGSLNormalMap();
    } else if(this.material.type == 'gpt') {
      return fragmentWGSLGPT();
    } else if(this.material.type == 'water') {
      return fragmentWaterWGSL();
    } else if(this.material.type == 'graph') {
      console.info('Material from graph :', this.material?.type);
      return this.material.fromGraph;
    } else if(this.material.type == 'mix1') {
      return fragmentWGSLMix1; // ?
    } else if(this.material.type === "mirror") {
      return mirrorIlluminateFragmentWGSL();
    } else if(this.material.type === "dark" || this.material.type === "free") {
      return fragmentWGSLDark();
    } else if(this.material.type === "fontana") {
      return fountainBasinFragmentWGSL();
    } else if(this.material.type === "mini") {
      return miniWGSL();
    } else if(this.material.type === "minia") {
      return miniaWGSL();
    } else if(this.material.type === "mida") {
      return midaWGSL();
    } else if(this.material.type === "hybrid") {
      return hybridWGSL();
    } else if(this.material.type === "colora") {
      return coloraWGSL();
    } else if(this.material.type === "colorb") {
      return colorbWGSL();
    }
    console.warn('Unknown material type:', this.material?.type);
    return fragmentWGSL();
  }

  getFormat() {
    if(this.material?.format == 'darker') {
      return 'rgba8unorm-srgb';
    } else if(this.material?.format == 'normal') {
      return 'rgba8unorm';
    } else {
      return 'rgba8unorm';
    }
  }

  setupMaterialPBR(baseColorFactor, metallicFactor, roughnessFactor, effectMix = 0.0, lightingEnabled = 1.0, ambientColor = [1.0, 1.0, 1.0]) {
    if(metallicFactor === undefined || metallicFactor === null) metallicFactor = 0.5;
    if(!baseColorFactor) baseColorFactor = [0.5, 0.5, 0.5, 1.0];
    if(roughnessFactor === undefined || roughnessFactor === null) roughnessFactor = 0.5;
    const materialArray = new Float32Array([
      ...baseColorFactor,       // 4 floats
      metallicFactor,           // 1
      roughnessFactor,          // 1
      effectMix,                // 1
      lightingEnabled,          // 1
      ...ambientColor,          // 3 floats
      0.0,                      // padding
    ]);
    this.device.queue.writeBuffer(this.materialPBRBuffer, 0, materialArray.buffer);
    this._materialParams = {baseColorFactor, metallicFactor, roughnessFactor, effectMix, lightingEnabled, ambientColor};
  }

  setAmbient(r, g, b) {
    if(!this._materialParams) return;
    this._materialParams.ambientColor = [r, g, b];
    this.device.queue.writeBuffer(this.materialPBRBuffer, 32, new Float32Array([r, g, b, 0.0]));
  }

  setMixEffectMode(mode = 'normal') {
    let effectMix = 0.0;
    let lightingEnabled = 1.0;
    switch(mode) {
      case 'normal':
        effectMix = 0.0;
        lightingEnabled = 1.0;
        break;
      case 'subtle':
        effectMix = 0.3;
        lightingEnabled = 1.0;
        break;
      case 'blend':
        effectMix = 0.5;
        lightingEnabled = 1.0;
        break;
      case 'full':
        effectMix = 1.0;
        lightingEnabled = 1.0;
        break;
      case 'pure':
        effectMix = 1.0;
        lightingEnabled = 0.0;
        break;
    }
    const baseColorFactor = this.currentBaseColor || [1.0, 1.0, 1.0, 1.0];
    const metallicFactor = this.currentMetallic || 0.1;
    const roughnessFactor = this.currentRoughness || 0.5;
    this.setupMaterialPBR(baseColorFactor, metallicFactor, roughnessFactor, effectMix, lightingEnabled);
  }

  updatePostFXMode(mode) {
    const arrayBuffer = new Uint32Array([mode]);
    this.device.queue.writeBuffer(this.postFXModeBuffer, 0, arrayBuffer);
  }

  async loadTex0(texturesPaths) {
    const path = texturesPaths[0];
    const {texture, sampler} = await this.textureCache.get(path, this.getFormat(), false, MEConfig.gpuCapabilities.isEnabled('texture-compression-bc'));
    this.texture0 = texture;
    this.sampler = sampler;
    return this;
  }

  async loadEnvMap(texturesPaths, isEnvMap = false) {
    const path = texturesPaths[1] || texturesPaths[0];
    const {texture, sampler} = await this.textureCache.get(path, this.getFormat(), isEnvMap);
    return {
      texture, sampler
    }
  }

  async loadVideoTexture(arg) {
    this.videoIsReady = 'MAYBE';
    this.isVideo = true;

    this.sampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
    });

    if(arg.type === 'video') {
      this.video = document.createElement('video');
      this.video.src = arg.src || 'res/videos/tunel.mp4';
      this.video.crossOrigin = 'anonymous';
      this.video.autoplay = true;
      this.video.loop = true;
      document.body.append(this.video);
      // this.video.style.display = 'none';
      this.video.style.position = 'absolute';
      this.video.style.width = '640px';
      this.video.style.height = '480px';
      this.video.style.top = '-465px';
      this.video.style.left = '50%';
      this.video.play();
      // chatgpt SUGGESTION START
      // External textures are imported only in the render-frame update below.
      // chatgpt SUGGESTION end

    } else if(arg.type === 'videoElement') {
      this.video = arg.videoElement;
      await this.video.play();
    } else if(arg.type === 'camera') {
      if(!byId(`core-${this.name}`)) {
        this.video = document.createElement('video');
        this.video.style.position = 'absolute';
        this.video.style.width = '640px';
        this.video.style.height = '480px';
        this.video.style.top = '-465px';
        this.video.style.left = '50%';
        this.video.id = `core-${this.name}`;
        this.video.autoplay = true;
        this.video.muted = true;
        this.video.playsInline = true;
        this.video.style.display = 'none';
        document.body.append(this.video);
        try {
          const stream = await (navigator.mediaDevices?.getUserMedia?.({
            video: {
              width: {ideal: 1280},
              height: {ideal: 720},
            },
            audio: false
          }));
          this.video.srcObject = stream;
          await this.video.play();
          this.isVideo = true;
          await new Promise(resolve => {
            this.video.requestVideoFrameCallback(() => {
              // setTimeout(() => {
              // this.createMaterialBindGroupVideo();
              // this.setupPipeline();
              // }, 10)
              resolve();
            });
          });
          setTimeout(() => {
            this.createMaterialBindGroupVideo();
            this.setupPipeline();
          }, 100)
          return;
        } catch(err) {
          console.info("❌ Failed to access camera:", err);
          // return;
        }
      }
    } else if(arg.type === 'canvas2d') {
      // Existing canvas (arg.el) — assume it's actively drawing
      this.video = document.createElement('video');
      this.video.autoplay = true;
      this.video.muted = true;
      this.video.crossOrigin = 'anonymous';
      this.video.style.display = 'none';
      document.body.append(this.video);
      const stream = arg.el.captureStream?.() || arg.el.mozCaptureStream?.();
      if(!stream) {console.error('❌ Cannot capture stream from canvas2d'); return;}
      this.video.srcObject = stream;
      this.video.play();
      this.isVideo = true;
    } else if(arg.type === 'canvas2d-inline') {
      // console.log('what is arg VIDEO', arg);
      const canvas = document.createElement('canvas');
      canvas.width = arg.width || 256;
      canvas.height = arg.height || 256;

      canvas.style.width = (arg.width || 256) + 'px';
      canvas.style.height = (arg.height || 256) + 'px';

      canvas.style.position = 'absolute';
      canvas.style.left = '0px';
      canvas.style.top = '-325px';
      canvas.id = arg.id ? arg.id : this.name + 'ci1';
      // canvas.style.zIndex = '10000';
      document.body.appendChild(canvas);
      const ctx = canvas.getContext('2d');
      if(typeof arg.canvaInlineProgram === 'function') {
        let drawLoop;
        if(arg.specialCanvas2dArg && arg.specialCanvas2dArg.middle) {
          drawLoop = () => {
            ctx.save();
            ctx.translate(canvas.width, 0);
            ctx.scale(-1, 1);
            arg.canvaInlineProgram(ctx, canvas, arg.specialCanvas2dArg);
            ctx.restore();
            requestAnimationFrame(drawLoop);
          };
        } else {
          drawLoop = () => {
            arg.canvaInlineProgram(ctx, canvas, arg.specialCanvas2dArg);
            requestAnimationFrame(drawLoop);
          };
        }
        drawLoop();
      } else {
        ctx.fillStyle = '#0ce325ff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }

      this.sourceCanvas = canvas; // store ref

      this.gpuTexture = this.device.createTexture({
        size: [this.sourceCanvas.width, this.sourceCanvas.height, 1],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING |
          GPUTextureUsage.COPY_DST |
          GPUTextureUsage.RENDER_ATTACHMENT,
      });
      // this.video = null;

      this.updateVideoTexture();
      this.createMaterialBindGroupVideo();
      setTimeout(() => this.setupPipeline(), 200)
      // little strange
      // this.isVideo = false;
      // this.video = document.createElement('video');
      // this.video.style.position = 'absolute';
      // // this.video.style.zIndex = '1';
      // this.video.style.left = '-600px';
      // this.video.style.top = '0';
      // this.video.autoplay = true;
      // this.video.muted = true;
      // this.video.playsInline = true;
      // this.video.srcObject = canvas.captureStream(24);
      // document.body.append(this.video);
      // this.video.play();
    }

    if(this.video) await new Promise(resolve => {
      this.video.requestVideoFrameCallback(() => {
        setTimeout(() => {

          try {
            this.updateVideoTexture();
            this.setupPipeline();
            resolve();
          } catch(err) {
            console.warn('[VideoTexture] Initial frame setup failed:', err);
            resolve(false);
          }

          // Very interest
          const ci1 = document.getElementById('ci1')
          if(ci1) {
            document.body.removeChild(ci1);
          } else {
            const ci2 = document.getElementById(this.name + 'ci1');
            if(ci2) document.body.removeChild(ci2);
          }
        }, 400)
      });
    });

  }

  // chatgpt SUGGESTION START
  // Import and bind the current video frame together, immediately before draw submission.
  updateVideoTexture() {
    this.videoFrameReady = false;

    if(
      !this.video ||
      this.video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA ||
      !this.video.videoWidth ||
      !this.video.videoHeight
    ) {
      return false;
    }

    try {
      const externalTexture = this.device.importExternalTexture({
        source: this.video
      });

      if(!externalTexture) return false;

      const bindGroup = this.device.createBindGroup({
        layout: this.materialVideoBGL,
        entries: [
          {binding: 0, resource: externalTexture},
          {binding: 1, resource: this.videoSampler},
          {binding: 2, resource: {buffer: this.postFXModeBuffer}}
        ]
      });

      this.externalTexture = externalTexture;
      this.materialBindGroup = bindGroup;
      this.videoFrameReady = true;

      return true;

    } catch(err) {
      console.warn('[VideoTexture] Frame import failed:', err);
      return false;
    }
  }
  // chatgpt SUGGESTION end

  updateCanvasInlineTexture() {
    this.externalTexture = this.device.queue.copyExternalImageToTexture(
      {source: this.sourceCanvas},
      {texture: this.gpuTexture, premultipliedAlpha: false},
      [this.sourceCanvas.width, this.sourceCanvas.height]
    );
    this.createMaterialBindGroupVideo();
  }

  getMaterialTexture(glb, materialIndex) {
    const matDef = glb.glbJsonData.materials[materialIndex];

    if(!matDef) {
      console.warn('[engine] no material in glb...');
      return null;
    }

    if(matDef.pbrMetallicRoughness?.baseColorTexture) {
      const texIndex = matDef.pbrMetallicRoughness.baseColorTexture.index;
      return glb.glbJsonData.glbTextures[texIndex].createView();
    }

    return null;
  }

  getMaterialTextureFromMaterial(material) {
    if(!material || !material.pbrMetallicRoughness) return this.fallbackTextureView;

    const texInfo = material.pbrMetallicRoughness.baseColorTexture;
    if(!texInfo) return this.fallbackTextureView;

    const texIndex = texInfo.index;
    return this.glb.glbTextures[texIndex].createView();
  }

  createBindGroupForRender(key, forceNew = false) {
    const baseTexture = this.texture0 || this.defaultBaseTexture;
    let textureResource = baseTexture.createView();
    let metallicRoughnessTextureView = this.metallicRoughnessTextureView;
    let normalTextureView = this.normalTextureView;
    let imageSampler = this.imageSampler;
    let metallicRoughnessSampler = this.metallicRoughnessSampler;
    let normalSampler = this.normalSampler;
    const glbMaterial = this.skinnedNode?.mesh?.primitives?.[this.primitiveIndex]?.material;
    if(this.material.useTextureFromGlb === true) {
      if(glbMaterial) {
        textureResource = glbMaterial.baseColorTexture?.imageView ?? this.defaultBaseTexture.createView();
        metallicRoughnessTextureView = glbMaterial.metallicRoughnessTexture?.linearImageView ?? this.metallicRoughnessTextureView;
        normalTextureView = glbMaterial.normalTexture?.linearImageView ?? this.normalTextureView;
        imageSampler = glbMaterial.baseColorTexture?.sampler ?? imageSampler;
        metallicRoughnessSampler = glbMaterial.metallicRoughnessTexture?.sampler ?? metallicRoughnessSampler;
        normalSampler = glbMaterial.normalTexture?.sampler ?? normalSampler;
        const params = this._materialParams;
        this.setupMaterialPBR(
          glbMaterial.baseColorFactor,
          glbMaterial.metallicFactor,
          glbMaterial.roughnessFactor,
          params.effectMix,
          params.lightingEnabled,
          params.ambientColor
        );
      }
    }
    if(this.isVideo == true) return;
    key = JSON.stringify(key);
    // GLB material bindings also reference per-primitive uniforms and textures.
    if(this.material.useTextureFromGlb !== true &&
      !forceNew && typeof this.material.share !== 'undefined' && this.material.share == true) {
      if(!this.materialBindGroupCache._cache.has(key)) {
        // console.log('[CREATE NEW] materialBindGroup [key] = ', key);
        this.materialBindGroupCache._cache.set(key,
          this.device.createBindGroup({
            label: 'materialBindGroup normal',
            layout: this.materialBGL,
            entries: [
              {binding: 0, resource: textureResource},
              {binding: 1, resource: imageSampler},
              {binding: 2, resource: metallicRoughnessTextureView},
              {binding: 3, resource: metallicRoughnessSampler},
              {binding: 4, resource: {buffer: this.materialPBRBuffer}},
              {binding: 5, resource: normalTextureView},
              {binding: 6, resource: normalSampler},
            ]
          })
        );
        this.materialBindGroup = this.materialBindGroupCache.get(key);
      } else {
        // console.log('[share] materialBindGroup [key] = ', key);
        this.materialBindGroup = this.materialBindGroupCache.get(key);
      }
    } else {
      this.materialBindGroup = this.device.createBindGroup({
        label: 'materialBindGroup normal',
        layout: this.materialBGL,
        entries: [
          {binding: 0, resource: textureResource},
          {binding: 1, resource: imageSampler},
          {binding: 2, resource: metallicRoughnessTextureView},
          {binding: 3, resource: metallicRoughnessSampler},
          {binding: 4, resource: {buffer: this.materialPBRBuffer}},
          {binding: 5, resource: normalTextureView},
          {binding: 6, resource: normalSampler},
        ]
      });
    }
  }

  createMaterialBindGroupVideo() {
    // if(!this.externalTexture) return;
    // console.log('SET VIDEO BIND GROUP')
    if(this.video == null) {
      this.materialBindGroup = this.device.createBindGroup({
        label: 'materialVideoBGL',
        layout: this.materialVideoBGL,
        entries: [
          {binding: 0, resource: this.gpuTexture.createView()},
          {binding: 1, resource: this.videoSampler},
          {binding: 2, resource: {buffer: this.postFXModeBuffer}}
        ]
      });
    } else {
      this.materialBindGroup = this.device.createBindGroup({
        label: 'materialVideoBGL',
        layout: this.materialVideoBGL,
        entries: [
          {binding: 0, resource: this.externalTexture},
          {binding: 1, resource: this.videoSampler},
          {binding: 2, resource: {buffer: this.postFXModeBuffer}}
        ]
      });
    }
  }
}