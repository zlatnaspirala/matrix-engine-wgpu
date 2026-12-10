/**
 *
 * SOG (Spatially Ordered Gaussians) loader for the MEWGPU splat effect.
 * Part of MEWGPU Effect system - used by GaussianSplatLayer (splat.js)
 *
 * filename
 * splat-sog.js
 *
 * Supports:
 *  - bundled  .sog  (ZIP: meta.json + webp textures, stored or deflate)
 *  - unbundled meta.json + sibling .webp files (pass URL to meta.json)
 *  - SOG v2 (codebooks). v1 (min/max quantisation) is best-effort.
 *
 * Output is identical in shape to GaussianSplatLayer._parsePLY() so the
 * existing initPipeline() / render path works unchanged.
 *
 * Licence
 * This Source Code Form is subject to the terms of the
 * Mozilla Public License, v. 2.0.
 * If a copy of the MPL was not distributed with this file,
 * You can obtain one at https://mozilla.org/MPL/2.0/.
 *
 * Copyright (c) 2026 Nikola Lukić zlatnaspirala@gmail.com
 */

const SH_C0 = 0.28209479177387814;
const SQRT2 = Math.SQRT2;

/** True when the source looks like a SOG asset (by name). */
export function isSOGSource(source) {
  if(typeof source === 'string') {
    const clean = source.split('?')[0].split('#')[0].toLowerCase();
    return clean.endsWith('.sog') || clean.endsWith('meta.json');
  }
  if(typeof File !== 'undefined' && source instanceof File) {
    return source.name.toLowerCase().endsWith('.sog');
  }
  return false;
}

/** True when the buffer starts with a ZIP local header ("PK\x03\x04"). */
export function isZipBuffer(buffer) {
  if(!buffer || buffer.byteLength < 4) return false;
  const u8 = new Uint8Array(buffer, 0, 4);
  return u8[0] === 0x50 && u8[1] === 0x4B && u8[2] === 0x03 && u8[3] === 0x04;
}

async function inflateRaw(bytes) {
  const ds = new DecompressionStream('deflate-raw');
  const stream = new Blob([bytes]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Minimal ZIP reader (central directory, methods 0 and 8, no zip64).
 * @returns {Map<string, () => Promise<Uint8Array>>}
 */
export function readZip(buffer) {
  const u8 = new Uint8Array(buffer);
  const dv = new DataView(buffer);
  let eocd = -1;
  for(let i = u8.length - 22;i >= Math.max(0, u8.length - 22 - 65535);i--) {
    if(dv.getUint32(i, true) === 0x06054b50) {eocd = i; break;}
  }
  if(eocd < 0) throw new Error('SOG: not a valid ZIP (no end-of-central-directory)');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  const files = new Map();
  for(let n = 0;n < count;n++) {
    if(dv.getUint32(p, true) !== 0x02014b50) throw new Error('SOG: corrupt ZIP central directory');
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true);
    const elen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const lho = dv.getUint32(p + 42, true);
    const name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + elen + clen;
    const lnlen = dv.getUint16(lho + 26, true);
    const lelen = dv.getUint16(lho + 28, true);
    const start = lho + 30 + lnlen + lelen;
    const data = u8.subarray(start, start + csize);
    files.set(name, async () => {
      if(method === 0) return data;
      if(method === 8) return inflateRaw(data);
      throw new Error(`SOG: unsupported ZIP compression method ${method}`);
    });
  }
  return files;
}

/**
 * Decode an image (webp) to raw RGBA8 WITHOUT alpha premultiplication.
 * Alpha carries data in SOG (opacity / quat mode) so a 2D canvas readback
 * would destroy RGB wherever alpha is low. WebGL2 readback keeps it intact.
 */
export async function decodeImageRGBA(bytes) {
  const bmp = await createImageBitmap(new Blob([bytes], {type: 'image/webp'}), {
    premultiplyAlpha: 'none',
    colorSpaceConversion: 'none',
  });
  const w = bmp.width, h = bmp.height;
  const canvas = typeof OffscreenCanvas !== 'undefined'
    ? new OffscreenCanvas(w, h)
    : Object.assign(document.createElement('canvas'), {width: w, height: h});
  const gl = canvas.getContext('webgl2', {
    alpha: true, premultipliedAlpha: false, antialias: false, preserveDrawingBuffer: true
  });
  if(!gl) {
    bmp.close();
    throw new Error('SOG: WebGL2 is required to decode SOG textures losslessly');
  }
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bmp);
  const fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const data = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, data);
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  bmp.close();
  return {width: w, height: h, data};
}

async function fetchBytes(url) {
  const r = await fetch(url);
  if(!r.ok) throw new Error(`SOG: HTTP ${r.status} for ${url}`);
  return new Uint8Array(await r.arrayBuffer());
}

/**
 * Parse a SOG asset.
 * @param {string|File|ArrayBuffer|Uint8Array} source  .sog URL/File/buffer, or URL of meta.json
 * @param {{decodeImage?: Function}} [opts]  decodeImage override (tests / custom decoders)
 */
export async function parseSOG(source, opts = {}) {
  const decodeImage = opts.decodeImage || decodeImageRGBA;
  let getFile; // (name) => Promise<Uint8Array>
  let meta;

  const dec = new TextDecoder();
  if(typeof source === 'string' && source.split('?')[0].toLowerCase().endsWith('meta.json')) {
    const [path, query] = source.split('?');
    const base = path.slice(0, path.lastIndexOf('/') + 1);
    const suffix = query ? '?' + query : '';
    meta = JSON.parse(dec.decode(await fetchBytes(source)));
    getFile = (name) => fetchBytes(base + name + suffix);
  } else {
    let buffer;
    if(typeof source === 'string') buffer = (await fetchBytes(source)).buffer;
    else if(typeof File !== 'undefined' && source instanceof File) buffer = await source.arrayBuffer();
    else if(source instanceof Uint8Array) buffer = source.buffer.slice(source.byteOffset, source.byteOffset + source.byteLength);
    else if(source instanceof ArrayBuffer) buffer = source;
    else throw new Error('SOG: source must be URL, File, ArrayBuffer or Uint8Array');
    const zip = readZip(buffer);
    const get = (name) => {
      const f = zip.get(name);
      if(!f) throw new Error(`SOG: "${name}" missing in bundle`);
      return f();
    };
    meta = JSON.parse(dec.decode(await get('meta.json')));
    getFile = get;
  }

  const count = meta.count;
  if(!count) throw new Error('SOG: meta.json has no "count"');
  const version = meta.version || 1;

  const loadImg = async (name) => {
    const img = await decodeImage(await getFile(name));
    if(img.width * img.height < count) throw new Error(`SOG: image ${name} too small for ${count} splats`);
    return img.data;
  };

  const [ml, mu, qd, sd, cd] = await Promise.all([
    loadImg(meta.means.files[0]),
    loadImg(meta.means.files[1]),
    loadImg(meta.quats.files[0]),
    loadImg(meta.scales.files[0]),
    loadImg(meta.sh0.files[0]),
  ]);

  const positions = new Float32Array(count * 3);
  const splatColors = new Float32Array(count * 4);
  const scales = new Float32Array(count * 3);
  const rotations = new Float32Array(count * 4); // PLY order: w, x, y, z
  const opacities = new Uint8Array(count);
  const aabbMin = [Infinity, Infinity, Infinity];
  const aabbMax = [-Infinity, -Infinity, -Infinity];

  const {mins, maxs} = meta.means;
  const scaleBook = meta.scales.codebook;
  const colorBook = meta.sh0.codebook;
  const sMin = meta.scales.mins, sMax = meta.scales.maxs;     // v1
  const cMin = meta.sh0.mins, cMax = meta.sh0.maxs;           // v1
  const q = [0, 0, 0, 0];
  const clamp01 = (v) => v < 0 ? 0 : v > 1 ? 1 : v;

  for(let i = 0;i < count;i++) {
    const o = i * 4;

    // positions: 16bit per axis (low + high byte), log-space remap
    for(let c = 0;c < 3;c++) {
      const v = ((mu[o + c] << 8) | ml[o + c]) / 65535;
      const n = mins[c] + v * (maxs[c] - mins[c]);
      const p = (n < 0 ? -1 : 1) * (Math.exp(Math.abs(n)) - 1);
      positions[i * 3 + c] = p;
      if(p < aabbMin[c]) aabbMin[c] = p;
      if(p > aabbMax[c]) aabbMax[c] = p;
    }

    // quaternion: smallest-three, alpha = 252 + index of largest component
    const mode = qd[o + 3] - 252;
    if(mode >= 0 && mode <= 3) {
      const a = (qd[o] / 255 - 0.5) * SQRT2;
      const b = (qd[o + 1] / 255 - 0.5) * SQRT2;
      const c = (qd[o + 2] / 255 - 0.5) * SQRT2;
      let k = 0;
      const comps = [a, b, c];
      for(let j = 0;j < 4;j++) q[j] = j === mode ? 0 : comps[k++];
      q[mode] = Math.sqrt(Math.max(0, 1 - (a * a + b * b + c * c)));
    } else {
      q[0] = 0; q[1] = 0; q[2] = 0; q[3] = 1;
    }
    // q is (x, y, z, w) -> store (w, x, y, z)
    rotations[i * 4] = q[3];
    rotations[i * 4 + 1] = q[0];
    rotations[i * 4 + 2] = q[1];
    rotations[i * 4 + 3] = q[2];

    // scales (log-space -> linear, same as PLY path)
    for(let c = 0;c < 3;c++) {
      const idx = sd[o + c];
      const ls = scaleBook ? scaleBook[idx] : sMin[c] + (idx / 255) * (sMax[c] - sMin[c]);
      scales[i * 3 + c] = Math.exp(ls);
    }

    // color (SH band 0) + opacity
    for(let c = 0;c < 3;c++) {
      const idx = cd[o + c];
      const f = colorBook ? colorBook[idx] : cMin[c] + (idx / 255) * (cMax[c] - cMin[c]);
      splatColors[i * 4 + c] = clamp01(0.5 + SH_C0 * f);
    }
    splatColors[i * 4 + 3] = 1.0;
    if(version >= 2 || colorBook) {
      opacities[i] = cd[o + 3]; // already sigmoid'd, 0..255
    } else {
      const logit = cMin[3] + (cd[o + 3] / 255) * (cMax[3] - cMin[3]);
      opacities[i] = Math.round(255 / (1 + Math.exp(-logit)));
    }
  }

  return {
    vertexCount: count, positions, splatColors, scales, rotations, opacities,
    properties: [], aabbMin, aabbMax, source: 'sog', sogVersion: version,
  };
}
