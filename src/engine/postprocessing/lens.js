/**
 * @description
 * SunFlarePass class for matrix-engine-wgpu
 * @public
 *
 * @setSunScreenPos
 * @setIntensity
 * @setThreshold
 */
export class SunFlarePass {
  constructor(width, height, device, mainDepthView, intensity = 1.0) {
    this.enabled = false;
    this.device = device;
    this.width = width;
    this.height = height;
    this.mainDepthView = mainDepthView;
    this.sampler = device.createSampler({magFilter: 'linear', minFilter: 'linear'});
    this.params = {
      sunScreenX: 0.5,
      sunScreenY: 0.5,
      sunClipDepth: 1.0, // sun's own clip-space depth (0..1), NOT linear
      aspect: width / height,
      intensity: intensity,
      threshold: 0.02,   // occlusion ring radius, UV space
      edgeFade: 0.0,     // starts at 0 → pass is a no-op until updateSun() runs
      _pad: 0.0
    };
    this.paramBuffer = this.device.createBuffer({
      size: 32,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    });
    this._paramScratch = new Float32Array(8);
    this._updateParams();

    this.flarePipeline = this._createPipeline(sunFlareWGSL(),
      [
        {binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: {sampleType: 'depth'}},
        {binding: 1, visibility: GPUShaderStage.FRAGMENT, buffer: {type: 'uniform'}},
      ]
    );

    // input scene view is stable most frames (only changes when volumetric/bloom
    // chain topology changes) → cache and skip rebuilding unless it actually changes
    this._lastInputView = null;
    this._flareBG = null;
  }

  _createPipeline(fragmentWGSL, bindGroupLayoutEntries) {
    const bindGroupLayout = this.device.createBindGroupLayout({entries: bindGroupLayoutEntries});
    return this.device.createRenderPipeline({
      label: 'sun flare pipeline',
      layout: this.device.createPipelineLayout({bindGroupLayouts: [bindGroupLayout]}),
      vertex: {
        module: this.device.createShaderModule({code: fullscreenQuadWGSL()}),
        entryPoint: 'vert'
      },
      fragment: {
        module: this.device.createShaderModule({code: fragmentWGSL}),
        entryPoint: 'main',
        targets: [{
          format: 'rgba16float',
          blend: {
            color: {srcFactor: 'one', dstFactor: 'one', operation: 'add'},
            alpha: {srcFactor: 'one', dstFactor: 'zero', operation: 'add'},
          }
        }]
      },
      primitive: {topology: 'triangle-list'}
    });
  }

  _updateParams() {
    const p = this.params;
    this._paramScratch.set([
      p.sunScreenX, p.sunScreenY, p.sunClipDepth, p.aspect,
      p.intensity, p.threshold, p.edgeFade, p._pad
    ]);
    this.device.queue.writeBuffer(this.paramBuffer, 0, this._paramScratch);
  }

  // note: no scene color texture bound at all — this pass only needs depth
  // (for occlusion) and additively blends straight into whatever target it's given,
  // so there's no scene-view bind group to invalidate on chain changes. One less
  // dependency than bloom/volumetric.
  _ensureBindGroup() {
    if(this._flareBG) return;
    this._flareBG = this.device.createBindGroup({
      layout: this.flarePipeline.getBindGroupLayout(0),
      entries: [
        {binding: 0, resource: this.mainDepthView},
        {binding: 1, resource: {buffer: this.paramBuffer}},
      ]
    });
  }

  // Call once per frame. ndcX/ndcY in [-1,1] from viewProjMatrix * sunWorldPos.
  // clipDepth = clip.z / clip.w (perspective depth, same space as the depth buffer).
  // edgeFade: precompute as dot(camForward, normalize(sunWorldPos - camPos)) smoothstepped,
  // pass 0 to fully disable for this frame (sun behind camera) without touching `enabled`.
  updateSun(ndcX, ndcY, clipDepth, edgeFade) {
    this.params.sunScreenX = ndcX * 0.5 + 0.5;
    this.params.sunScreenY = 1.0 - (ndcY * 0.5 + 0.5);
    this.params.sunClipDepth = clipDepth;
    this.params.edgeFade = edgeFade;
    this._updateParams();
  }

  setIntensity = (v) => {this.params.intensity = v; this._updateParams();}
  setThreshold = (v) => {this.params.threshold = v; this._updateParams();}

  // targetView: bloomOutputTex view if bloom is enabled, else sceneTextureView —
  // same slot bloom already writes into, so no new full-res texture is allocated for this pass.
  render(commandEncoder, targetView) {
    if(this.enabled === false) return;
    if(this.params.edgeFade < 0.01) return; // skip the whole pass, sun off-screen/behind camera

    this._ensureBindGroup();

    const pass = commandEncoder.beginRenderPass({
      colorAttachments: [{
        view: targetView,
        loadOp: 'load',
        storeOp: 'store',
      }]
    });
    pass.setPipeline(this.flarePipeline);
    pass.setBindGroup(0, this._flareBG);
    pass.draw(6);
    pass.end();
  }
}

function fullscreenQuadWGSL() {
  return `
@vertex
fn vert(@builtin(vertex_index) i : u32) -> @builtin(position) vec4<f32> {
  var pos = array<vec2<f32>, 6>(
    vec2(-1.0, -1.0), vec2(1.0, -1.0), vec2(-1.0, 1.0),
    vec2(-1.0, 1.0), vec2(1.0, -1.0), vec2(1.0, 1.0)
  );
  return vec4(pos[i], 0.0, 1.0);
}
`;
}

function sunFlareWGSL() {
  return `
struct FlareParams {
  sunScreenX: f32,
  sunScreenY: f32,
  sunClipDepth: f32,
  aspect: f32,
  intensity: f32,
  threshold: f32,
  edgeFade: f32,
  _pad: f32,
};

@group(0) @binding(0) var depthTex: texture_depth_2d;
@group(0) @binding(1) var<uniform> flare: FlareParams;

fn ghost(uv: vec2<f32>, sunPos: vec2<f32>, aspect: f32, dist: f32, scale: f32, tint: vec3<f32>) -> vec3<f32> {
  let center = vec2<f32>(0.5, 0.5);
  let toCenter = center - sunPos;
  let ghostPos = sunPos + toCenter * dist;
  let d = length((uv - ghostPos) * vec2<f32>(aspect, 1.0)) / scale;
  return tint * pow(clamp(1.0 - d, 0.0, 1.0), 4.0);
}

fn occlusion(sunUV: vec2<f32>, size: vec2<f32>, aspect: f32) -> f32 {
  var vis: f32 = 0.0;
  let sampleCount = 8;
  for (var i = 0; i < sampleCount; i = i + 1) {
    let angle = (f32(i) / f32(sampleCount)) * 6.28318;
    let offset = vec2<f32>(cos(angle), sin(angle)) * flare.threshold / vec2<f32>(aspect, 1.0);
    let uv = clamp(sunUV + offset, vec2<f32>(0.0), vec2<f32>(1.0));
    let coord = vec2<i32>(uv * size);
    let d = textureLoad(depthTex, coord, 0);
    // clip depth increases with distance in standard (non-reversed-Z) perspective;
    // if the scene sample is nearer than the sun (minus epsilon), it's occluding
    if (d > flare.sunClipDepth - 0.002) {
      vis = vis + 1.0;
    }
  }
  return vis / f32(sampleCount);
}

@fragment
fn main(@builtin(position) p: vec4<f32>) -> @location(0) vec4<f32> {
  let size = vec2<f32>(textureDimensions(depthTex));
  let uv = p.xy / size;
  let sunPos = vec2<f32>(flare.sunScreenX, flare.sunScreenY);

  let vis = occlusion(sunPos, size, flare.aspect) * flare.edgeFade;
  if (vis < 0.01) {
    return vec4<f32>(0.0, 0.0, 0.0, 0.0);
  }

  var flareColor = vec3<f32>(0.0);

  let dSun = length((uv - sunPos) * vec2<f32>(flare.aspect, 1.0));
  flareColor += vec3<f32>(1.0, 0.9, 0.7) * pow(clamp(1.0 - dSun / 0.4, 0.0, 1.0), 3.0) * 0.8;

  flareColor += ghost(uv, sunPos, flare.aspect, 0.4, 0.05, vec3<f32>(0.9, 0.6, 1.0));
  flareColor += ghost(uv, sunPos, flare.aspect, 0.8, 0.08, vec3<f32>(0.6, 1.0, 0.8));
  flareColor += ghost(uv, sunPos, flare.aspect, 1.4, 0.03, vec3<f32>(1.0, 0.8, 0.4));
  flareColor += ghost(uv, sunPos, flare.aspect, -0.3, 0.06, vec3<f32>(0.5, 0.7, 1.0));
  flareColor += ghost(uv, sunPos, flare.aspect, 2.2, 0.10, vec3<f32>(1.0, 1.0, 0.9));

  let streakD = abs(uv.y - sunPos.y);
  let streak = pow(clamp(1.0 - streakD / 0.004, 0.0, 1.0), 2.0)
             * pow(clamp(1.0 - abs(uv.x - sunPos.x), 0.0, 1.0), 1.5);
  flareColor += vec3<f32>(0.6, 0.8, 1.0) * streak * 0.5;

  flareColor *= vis * flare.intensity;
  return vec4<f32>(flareColor, 1.0);
}
`;
}

const _sunOut = {ndcX: 0, ndcY: 0, clipDepth: 1, edgeFade: 0, visible: false};

/**
 * Projects the sun for SunFlarePass. Allocation-free, uses the already combined camera.VP.
 * @param {Float32Array} VP        camera.VP (column-major, wgpu-matrix, depth range 0..1)
 * @param {Float32Array} camPos    camera.position
 * @param {Float32Array} camBack   camera.back (same convention as culling.js, forward = -back)
 * @param {number[]|Float32Array} sunPos  world position of the sun (for a directional sun use camPos + dir * ~1000)
 * @returns shared result object; read it immediately, do not store it
 */
export function projectSunToScreen(VP, camPos, camBack, sunPos) {
  const x = sunPos[0], y = sunPos[1], z = sunPos[2];

  const cw = VP[3] * x + VP[7] * y + VP[11] * z + VP[15];
  if(cw <= 0.0001) {            // behind the camera
    _sunOut.visible = false;
    _sunOut.edgeFade = 0;
    return _sunOut;
  }

  const cx = VP[0] * x + VP[4] * y + VP[8] * z + VP[12];
  const cy = VP[1] * x + VP[5] * y + VP[9] * z + VP[13];
  const cz = VP[2] * x + VP[6] * y + VP[10] * z + VP[14];

  const invW = 1.0 / cw;
  const ndcX = cx * invW;
  const ndcY = cy * invW;

  // fade 1: sun direction vs camera forward
  let dx = x - camPos[0], dy = y - camPos[1], dz = z - camPos[2];
  const len = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1;
  const facing = (dx * -camBack[0] + dy * -camBack[1] + dz * -camBack[2]) / len;
  const t1 = Math.min(1, Math.max(0, (facing + 0.1) / 0.25));
  const fadeFacing = t1 * t1 * (3 - 2 * t1);

  // fade 2: screen edge (flare dies smoothly once the sun leaves the screen)
  const edge = Math.max(Math.abs(ndcX), Math.abs(ndcY));
  const t2 = Math.min(1, Math.max(0, (1.3 - edge) / 0.3));
  const fadeEdge = t2 * t2 * (3 - 2 * t2);

  _sunOut.ndcX = ndcX;
  _sunOut.ndcY = ndcY;
  _sunOut.clipDepth = Math.min(cz * invW, 0.9999); // keep it below the cleared sky depth of 1.0
  _sunOut.edgeFade = fadeFacing * fadeEdge;
  _sunOut.visible = true;
  return _sunOut;
}