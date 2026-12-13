import {mirrorIlluminateFragmentWGSL} from "../../shaders/fragment.mirror.wgsl";
import {fragmentWGSL} from "../../shaders/fragment.wgsl";
import {fragmentWGSLMetal} from "../../shaders/fragment.wgsl.metal";
import {fragmentWGSLDark} from "../../shaders/fragment.wgsl.noCut";
import {fragmentWGSLNormalMap} from "../../shaders/fragment.wgsl.normalmap";
import {fragmentWGSLPong} from "../../shaders/fragment.wgsl.pong";
import {fragmentWGSLPower} from "../../shaders/fragment.wgsl.power";
import {fragmentWGSLInstanced} from "../../shaders/instanced/fragment.instanced.wgsl";
import {fragmentMirrorWGSLInstanced} from "../../shaders/instanced/fragment.mirror.instanced.wgsl";
import {coloraWGSL} from "../../shaders/minimalist/color-a.wgsl";
import {colorbWGSL} from "../../shaders/minimalist/color-b.wgsl";
import {hybridWGSL} from "../../shaders/minimalist/hybrid.wgsl";
import {miniWGSL} from "../../shaders/minimalist/mini.wgsl";
import {fragmentHellWGSL} from "../../shaders/shadertoy_source/fragment.wgsl";
import {fragmentWaterWGSL} from "../../shaders/water/water-c.wgls";
import {MaterialBindGroupCache} from "../pipelineManager";

/**
 *
 * Created for matrix-engine-wgpu project.
 * MeshObj class estends Materials.
 * @var material is engine meta data variable not real material object.
 * @author Nikola Lukic
 * @email zlatnaspirala@gmail.com
 */
export default class MaterialsInstanced {
  constructor(device, material, glb, textureCache) {
    this.device = device;
    this.glb = glb;
    this.material = material;
    this.textureCache = textureCache;
    this.isVideo = false;
    this.videoIsReady = 'NONE';

    this.materialBindGroupCache = MaterialBindGroupCache.get();

    this.compareSampler = this.device.createSampler({
      compare: 'less-equal',           // safer for shadow comparison
      addressModeU: 'clamp-to-edge',   // prevents UV leaking outside
      addressModeV: 'clamp-to-edge',
      magFilter: 'linear',             // smooth PCF
      minFilter: 'linear',
    });
    // For image textures (standard sampler)
    this.imageSampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
    });
    // For external video textures (needs to be filtering sampler too!)
    this.videoSampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
    });
    // FX effect
    this.postFXModeBuffer = this.device.createBuffer({
      size: 4, // u32 = 4 bytes
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    // Dymmy buffer
    this.dummySpotlightUniformBuffer = this.device.createBuffer({
      size: 80, // Must match size in shader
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
    const pixel = new Uint8Array([255, 255, 255, 255]); // white RGBA
    this.device.queue.writeTexture(
      {texture: mrDummyTex},
      pixel,
      {bytesPerRow: 4},
      [1, 1, 1]
    );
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
    // Dummy values
    const baseColorFactor = [1.0, 1.0, 1.0, 1.0];
    const metallicFactor = 0.5;
    const roughnessFactor = 0.5;
    const effectMix = 0.0;            // NEW: 0.0 = normal PBR, 1.0 = full effect
    const lightingEnabled = 1.0;      // NEW: 1.0 = lighting on, 0.0 = effect only
    const ambientColor = [0.5, 0.5, 0.5];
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
    if(this.material.type == 'water') {
      this.createBufferForWater();
    }
  }

  createBufferForWater = () => {
    // new water test
    this.waterBindGroupLayout = this.device.createBindGroupLayout({
      label: 'Water BindGroupLayout',
      entries: [{
        binding: 0,
        visibility: GPUShaderStage.FRAGMENT,
        buffer: {
          type: 'uniform'
        }
      }]
    });
    this.waterParamsBuffer = this.device.createBuffer({
      size: 48,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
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
    this.waterBindGroup = this.device.createBindGroup({
      layout: this.waterBindGroupLayout,
      entries: [{
        binding: 0,
        resource: {buffer: this.waterParamsBuffer}
      }]
    });
    // To update values at runtime:
    this.updateWaterParams = (deepColor, shallowColor, waveSpeed, waveScale, waveHeight, fresnelPower, specularPower) => {
      const data = new Float32Array([
        deepColor[0], deepColor[1], deepColor[2],
        waveSpeed,
        shallowColor[0], shallowColor[1], shallowColor[2],
        waveScale,
        waveHeight,
        fresnelPower,
        specularPower,
        0.0  // padding
      ]);
      device.queue.writeBuffer(waterParamsBuffer, 0, data);
    }
  }

  createMirrorIlluminateBindGroup(mirrorBindGroupLayout, opts) {
    const defaults = {
      mirrorTint: [0.9, 0.95, 1.0],     // Slight cool tint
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
      data[13] = 0;
      data[14] = 0;
      data[15] = 0;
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
      updateParams: (o) => this.writeParamsMirror(o),
    };
  }

  changeTexture(newTexture) {
    // Accept GPUTexture OR GPUTextureView
    if(newTexture instanceof GPUTexture) {
      this.texture0 = newTexture;
    } else {
      this.texture0 = {createView: () => newTexture};
    }
    this.isVideo = false;
    // Recreate bind group only
    // this.createBindGroupForRender();
  }

  changeMaterial(newType = 'graph', graphShader) {
    this.material.fromGraph = graphShader;
    this.material.type = newType;
    this.setupPipeline();
  }

  setBlend = (alpha, r = 1, g = 1, b = 1) => {
    this.material.useBlend = true;
    this.setupMaterialPBR([r, g, b, alpha]);
    if(app) app.buildLightShadowBuckets();
  }

  getMaterial() {
    if(this.material.type == 'standard') {
      return fragmentWGSLInstanced();
    } else if(this.material.type == 'hell') {
      return fragmentHellWGSL();
    } else if(this.material.type == 'pong') {
      return fragmentWGSLPong();
    } else if(this.material.type == 'power') {
      return fragmentWGSLPower();
    } else if(this.material.type == 'metal') {
      return fragmentWGSLMetal();
    } else if(this.material.type == 'normalmap') {
      return fragmentWGSLNormalMap();
    } else if(this.material.type == 'water') {
      return fragmentWaterWGSL();
    } else if(this.material.type == 'graph') {
      return this.material.fromGraph;
    } else if(this.material.type === "mirror") {
      return fragmentMirrorWGSLInstanced();
    } else if(this.material.type === "dark" || this.material.type === "free") {
      return fragmentWGSLDark();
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

    console.warn('Unknown material type use standard:', this.material?.type);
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

  updatePostFXMode(mode) {
    const arrayBuffer = new Uint32Array([mode]);
    this.device.queue.writeBuffer(this.postFXModeBuffer, 0, arrayBuffer);
  }

  async loadTex0(texturesPaths) {
    this.sampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
    });
    return new Promise(async (resolve) => {
      const response = await fetch(texturesPaths[0]);
      const imageBitmap = await createImageBitmap(await response.blob());
      this.texture0 = this.device.createTexture({
        size: [imageBitmap.width, imageBitmap.height, 1], // REMOVED 1
        format: this.getFormat(),
        usage:
          GPUTextureUsage.TEXTURE_BINDING |
          GPUTextureUsage.COPY_DST |
          GPUTextureUsage.RENDER_ATTACHMENT,
      });
      this.device.queue.copyExternalImageToTexture(
        {source: imageBitmap},
        {texture: this.texture0},
        [imageBitmap.width, imageBitmap.height]
      );
      resolve()
    })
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
      this.video.style.top = '-20px';
      this.video.style.left = '50%';
      this.video.play();
      // chatgpt SUGGESTION START
      // External textures are imported only in the render-frame update below.
      // chatgpt SUGGESTION end
    } else if(arg.type === 'videoElement') {
      this.video = arg.videoElement;
      await this.video.play();
    } else if(arg.type === 'camera') {
      this.video = document.createElement('video');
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
      } catch(err) {
        console.error("❌ Failed to access camera:", err);
        return;
      }
    } else if(arg.type === 'canvas2d') {
      // Existing canvas (arg.el) — assume it's actively drawing
      this.video = document.createElement('video');
      this.video.autoplay = true;
      this.video.muted = true;
      this.video.playsInline = true;
      this.video.style.display = 'none';
      document.body.append(this.video);
      const stream = arg.el.captureStream?.() || arg.el.mozCaptureStream?.();
      if(!stream) {console.error('❌ Cannot capture stream from canvas2d'); return;}
      this.video.srcObject = stream;
      await this.video.play();
      this.isVideo = true;
    } else if(arg.type === 'canvas2d-inline') {
      // Miniature inline-drawn canvas created dynamically
      const canvas = document.createElement('canvas');
      canvas.width = arg.width || 256;
      canvas.height = arg.height || 256;
      const ctx = canvas.getContext('2d');
      if(typeof arg.canvaInlineProgram === 'function') {
        // Start drawing loop
        const drawLoop = () => {
          arg.canvaInlineProgram(ctx, canvas);
          requestAnimationFrame(drawLoop);
        };
        drawLoop();
      }
      this.video = document.createElement('video');
      this.video.autoplay = true;
      this.video.muted = true;
      this.video.playsInline = true;
      this.video.style.display = 'none';
      document.body.append(this.video);
      this.isVideo = true;
      const stream = canvas.captureStream?.() || canvas.mozCaptureStream?.();
      if(!stream) {
        console.error('❌ Cannot capture stream from inline canvas');
        return;
      }
      this.video.srcObject = stream;
      await this.video.play();
    }
    this.sampler = this.device.createSampler({
      magFilter: 'linear',
      minFilter: 'linear',
    });
    this.createMaterialBindGroupVideo();
    this.setupPipeline();
  }

  // chatgpt SUGGESTION START
  // Refresh the imported frame and its bind group before encoding the draw.
  updateVideoTexture() {
    this.videoFrameReady = false;
    if(
      !this.video ||
      this.video.readyState < 2 ||
      !this.video.videoWidth ||
      !this.video.videoHeight
    ) {
      return false;
    }

    try {
      const externalTexture = this.device.importExternalTexture({source: this.video});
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
      console.warn('[VideoTexture][instanced] Frame import failed:', err);
      return false;
    }
  }
  // chatgpt SUGGESTION end

  getMaterialTexture(glb, materialIndex) {
    const matDef = glb.glbJsonData.materials[materialIndex];
    if(!matDef) {console.warn('[engine][ins] no material in glb...'); return null;}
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

  createBindGroupForRender(key) {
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

    key = JSON.stringify(key);
    // if(typeof this.material.share === 'undefined' || this.material.share == true) {
    if(this.material.useTextureFromGlb !== true &&
      typeof this.material.share !== 'undefined' && this.material.share == true) {
      if(!this.materialBindGroupCache._cache.has(key)) {
        // console.log('[CREATE NEW] materialBindGroup [key] = ', key);
        this.materialBindGroupCache._cache.set(key,
          this.device.createBindGroup({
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
          }));

        this.materialBindGroup = this.materialBindGroupCache.get(key);

      } else {
        console.log('[no share] materialBindGroup [key] = ', key);
        // console.log('[CREATE NEW] materialBindGroup = ', key);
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
    } else {
      // console.log('[CREATE NEW] materialBindGroup = ', key);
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
    if(!this.externalTexture) return;
    this.materialBindGroup = this.device.createBindGroup({
      layout: this.materialVideoBGL,
      entries: [
        {binding: 0, resource: this.externalTexture},
        {binding: 1, resource: this.videoSampler},
        {binding: 2, resource: {buffer: this.postFXModeBuffer}}
      ]
    });
  }
}