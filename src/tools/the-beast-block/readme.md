# The Beast Block

A compact 3D blocking volume, level layout, and physics/asset metadata creator built for game engines.

- **Author:** Nikola Lukic (`zlatnaspirala@gmail.com`)
- **Built with:** Google AI Studio
- **Upstream Updates:** [https://github.com/zlatnaspirala/the-beast-block](https://github.com/zlatnaspirala/the-beast-block)
- **Distributed Into:** The Beast Engine — [https://github.com/zlatnaspirala/matrix-engine-wgpu](https://github.com/zlatnaspirala/matrix-engine-wgpu)
- **License:** [MIT](./LICENSE)

---

## Screenshots

### Quake-Style Arena Blockout (`volume-block-map.png`)
![The Beast Block - Volume Block Map](./screenshots/volume-block-map.png)

### Heightfield Terrain Sculpting & Volume Placement (`terrain.png`)
![The Beast Block - Terrain Editor](./screenshots/terrain.png)

---

## Project Architecture & Distribution

**The Beast Block** is maintained as a standalone web application at [`zlatnaspirala/the-beast-block`](https://github.com/zlatnaspirala/the-beast-block) and distributed into **The Beast** WebGPU engine ([`zlatnaspirala/matrix-engine-wgpu`](https://github.com/zlatnaspirala/matrix-engine-wgpu)) as its map/collision blockout and scene volume authoring tool. All upstream tool updates originate in `the-beast-block`.

---

## Correlation with Mixamo.com Standards & The Beast Project

When authoring levels for **The Beast** (`matrix-engine-wgpu`) alongside **Mixamo.com** character rigs and animations, consistent coordinate space and scale alignment are critical:

1. **Coordinate System & Orientation (`Right-Handed Y-Up`, `XYZ` Euler)**
   - **The Beast Block** operates in a right-handed **Y-up** world (`+Y` up, `+X` right, `+Z` forward toward the viewer), matching WebGPU/glTF (`GLB`) and **Mixamo.com** upright character orientation (`Y-up` export standard).
   - Rotations are authored in degrees (`rotationDeg`) and exported alongside radians (`rotationRad`) in `XYZ` Euler order so `matrix-engine-wgpu` can consume transforms directly without axis swizzling.

2. **Natural `[-1, +1]` Unit Cube Space & Mixamo Scale Alignment**
   - Every base cube in **The Beast Block** spans `[-1, +1]` on each local axis (`2 × 2 × 2` world units at `scale: [1, 1, 1]`), meaning the volume `scale` equals its world **half-extents**.
   - **Mixamo.com** humanoid characters exported to glTF/GLB (`1 unit = 1 meter` in WebGPU/glTF pipelines, ~`1.7–1.85` units tall; or normalized from Mixamo FBX centimeter scale `0.01` inside `matrix-engine-wgpu`) align cleanly with blockout clearances:
     - `scale.y = 1.0` (`2.0` units tall): Standard doorway / character-height reference wall or trigger volume.
     - `scale.y = 0.5` (`1.0` unit tall): Waist-high FPS cover block for Mixamo rifle/pistol crouch & strafe poses.
     - `scale.y = 0.25` (`0.5` unit tall): Jumpable step, ramp ledge, or platform slab.
   - Keeping **The Beast Block** volumes, **Mixamo** character colliders (`Capsule` / `Cube` `meshType`), and `matrix-engine-wgpu` scene units aligned prevents floating characters, mismatched step heights, and scaled-root collision bugs.

3. **Asset & Physics Bridge to `matrix-engine-wgpu`**
   - **`obj` & `glb` Proxy Cubes:** Place lightweight colored cubes representing `.obj` (`./res/meshes/blender/cube.obj`) or `.glb` (`./res/meshes/glb/ring1.glb`) meshes with `filePath` and `texPath` (`./res/textures/blankgray2.webp`) metadata ready for The Beast asset loader.
   - **Material & Blending:** Every item carries `ambientColor` (`r`, `g`, `b`, default `0.5`), `isBlend`, and `blendAlpha` for engine shader/material setup.
   - **Physics Metadata:** Every item exports a `physics` block (`enabled`, `mass`, `group`, `meshType`) supporting `SoftBody`, `Cloth`, `Heightfield`, `Sphere`, `Cube`, `Capsule`, `Cylinder`, `Cone`, `ConvexHull`, and `BvhMesh`.

---

## Features

- **Volume & Proxy Item Types:**
  - `solid` — Standard solid collision geometry
  - `trigger` — Non-solid trigger / event zone
  - `clip` — Invisible Player Clip barrier (blocks player movement without visual geometry)
  - `hazard` — Damage / lava / kill volume
  - `obj` — Wavefront `.obj` mesh proxy with `filePath` & `texPath`
  - `glb` — glTF `.glb` mesh proxy with `filePath` & `texPath`
- **Drawing, Sculpting & Transform Tools:**
  - **Click**, **Drag**, **Move (Hover Paint)**, **Transform** (`G` Move / `R` Rotate / `S` Scale gizmos), **Erase**, and **Sculpt** (`6`) modes.
  - Pre-placement **Brush** transform (`positionOffset`, `rotation`, `scale`), quick size presets, and ground grid snapping (`Free`, `0.25`, `0.5`, `1`, `2`).
- **Heightfields / Terrains Editor:**
  - Side-by-side **Add terrains** header presets: **Flat Heightfield**, **Rolling Hills**, **Canyon Basin**, **Terraced Plateaus**, and **Mountain Ridge**.
  - Interactive 3D brush sculpting (**Raise**, **Lower**, **Smooth**, **Flatten**, **Noise**) with adjustable world **Radius**, **Strength**, and live brush ring indicator.
  - Editable `width`, `depth`, `segmentsX` / `segmentsZ` (bilinearly resampled), `heightScale`, `position`, `rotation`, `wireframe` overlay, `texPath`, `ambientColor`, `isBlend` / `blendAlpha`, and `Heightfield` physics collider attributes.
- **Full Undo / Redo Stack:** Tracks placement, transforms, terrain strokes/edits, deletions, category switches, material/physics edits, and scene imports (`Ctrl+Z` / `Ctrl+Y`).
- **Quake-Style Arena Presets:** Includes 4 large symmetric Quake-style arenas plus an asymmetric mission level (`Mission: Blackout Stronghold`).
- **JSON Export / Import (`blocking-volumes-v1`):** Copy, download, or import `.json` scenes containing both `volumes` and `terrains` heightfields directly into **The Beast** engine.

---

## Export JSON Format (`blocking-volumes-v1`)

```json
{
  "format": "blocking-volumes-v1",
  "coordinateSpace": {
    "cubeLocalMin": [-1, -1, -1],
    "cubeLocalMax": [1, 1, 1],
    "cubeUnitSize": [2, 2, 2],
    "handedness": "right-handed-y-up",
    "rotationOrder": "XYZ"
  },
  "count": 1,
  "terrainCount": 1,
  "volumes": [
    {
      "id": "vol_1",
      "name": "Block 01",
      "category": "glb",
      "position": [0, 1, 0],
      "rotationDeg": [0, 0, 0],
      "rotationRad": [0, 0, 0],
      "scale": [1, 1, 1],
      "halfExtents": [1, 1, 1],
      "localMin": [-1, -1, -1],
      "localMax": [1, 1, 1],
      "ambientColor": { "r": 0.5, "g": 0.5, "b": 0.5 },
      "isBlend": false,
      "blendAlpha": 0.5,
      "physics": {
        "enabled": false,
        "mass": 0,
        "group": 1,
        "meshType": "Cube"
      },
      "filePath": "./res/meshes/glb/ring1.glb",
      "texPath": "./res/textures/blankgray2.webp"
    }
  ],
  "terrains": [
    {
      "id": "terr_hills_1",
      "name": "Rolling Hills 1",
      "position": [0, 0, 0],
      "rotationDeg": [0, 0, 0],
      "rotationRad": [0, 0, 0],
      "width": 120,
      "depth": 120,
      "segmentsX": 48,
      "segmentsZ": 48,
      "rows": 49,
      "cols": 49,
      "cellSizeX": 2.5,
      "cellSizeZ": 2.5,
      "minHeight": 0,
      "maxHeight": 14.2,
      "heightScale": 1,
      "heights": [0, 0.12, "..."],
      "ambientColor": { "r": 0.5, "g": 0.5, "b": 0.5 },
      "isBlend": false,
      "blendAlpha": 0.5,
      "texPath": "./res/textures/blankgray2.webp",
      "wireframe": false,
      "physics": {
        "enabled": true,
        "mass": 0,
        "group": 1,
        "meshType": "Heightfield"
      },
      "material": {
        "version": "terrain-material-v1",
        "colorMode": "height-gradient-vertex-colors",
        "colorSpace": "linear-srgb",
        "lightingModel": "pbr-standard",
        "vertexColors": {
          "format": "rgba-normalized",
          "colorSpace": "linear-srgb",
          "order": "row-major-z-by-x",
          "alphaChannelSource": "constant-1.0 (use blendSettings.opacity for transparency)",
          "count": 2401,
          "data": [0.0369, 0.0872, 0.0757, 1, "..."]
        },
        "colorMap": null,
        "splatMap": null,
        "heightGradient": {
          "formula": "t = clamp((localY + offsetY) / rangeY, 0, 1)",
          "interpolationSpace": "linear-srgb",
          "offsetY": 4,
          "rangeY": 28,
          "stops": [
            {
              "t": 0,
              "elevationY": -4,
              "colorHex": "#233240",
              "colorSrgb": [0.1373, 0.1961, 0.251],
              "colorLinear": [0.0168, 0.0319, 0.0513]
            },
            {
              "t": 0.45,
              "elevationY": 8.6,
              "colorHex": "#35664e",
              "colorSrgb": [0.2078, 0.4, 0.3059],
              "colorLinear": [0.0356, 0.1329, 0.0762]
            },
            {
              "t": 1,
              "elevationY": 24,
              "colorHex": "#57b864",
              "colorSrgb": [0.3412, 0.7216, 0.3922],
              "colorLinear": [0.0953, 0.4793, 0.1274]
            }
          ]
        },
        "heightThresholds": [
          { "name": "low-basin", "minElevationY": -4, "maxElevationY": 8.6, "normalizedStart": 0, "normalizedEnd": 0.45, "colorHex": "#233240" },
          { "name": "mid-slope", "minElevationY": 8.6, "maxElevationY": 24, "normalizedStart": 0.45, "normalizedEnd": 1, "colorHex": "#35664e" },
          { "name": "high-ridge", "minElevationY": 24, "maxElevationY": 24, "normalizedStart": 1, "normalizedEnd": 1, "colorHex": "#57b864" }
        ],
        "slopeThresholds": null,
        "layers": [
          { "name": "low-basin", "elevationRangeY": [-4, 8.6], "normalizedRange": [0, 0.45], "colorHex": "#233240", "textureRef": null, "weightMode": "height-lerp" },
          { "name": "mid-slope", "elevationRangeY": [8.6, 24], "normalizedRange": [0.45, 1], "colorHex": "#35664e", "textureRef": null, "weightMode": "height-lerp" },
          { "name": "high-ridge", "elevationRangeY": [24, 24], "normalizedRange": [1, 1], "colorHex": "#57b864", "textureRef": null, "weightMode": "height-lerp" }
        ],
        "textures": [
          {
            "role": "albedo-metadata",
            "path": "./res/textures/blankgray2.webp",
            "usedInEditorPreview": false,
            "uvScale": [1, 1],
            "uvOffset": [0, 0],
            "uvFormula": "u = col / segmentsX, v = 1 - row / segmentsZ",
            "wrapS": "repeat",
            "wrapT": "repeat",
            "dimensions": null,
            "format": "webp"
          }
        ],
        "blendSettings": {
          "isBlend": false,
          "blendAlpha": 0.5,
          "opacity": 1,
          "transparent": false,
          "depthWrite": true,
          "blendMode": "normal"
        },
        "materialParameters": {
          "roughness": 0.84,
          "metalness": 0.06,
          "side": "double",
          "vertexColorsEnabled": true,
          "ambientColor": { "r": 0.5, "g": 0.5, "b": 0.5 },
          "ambientMultiplier": { "r": 1, "g": 1, "b": 1 },
          "wireframe": false,
          "wireframeOverlayColor": "#00ff00"
        }
      }
    }
  ]
}
```

### Terrain Material Reconstruction Guide

- **Technique Used:** The editor preview renders terrains with a **PBR standard material** (`roughness: 0.84`, `metalness: 0.06`, `side: double`) driven by **height-based procedural per-vertex colors** (`colorMode: "height-gradient-vertex-colors"`). It does **not** use slope thresholds, splat maps, or layer textures in the WebGL preview (`colorMap`, `splatMap`, and `slopeThresholds` are explicitly `null`).
- **Vertex Colors:** `material.vertexColors.data` contains normalized `[r, g, b, a]` floats (`0..1`, `linear-srgb`, `a = 1.0`) in the exact same row-major `z * cols + x` order as `heights[]`. Each vertex color blends `#233240` → `#35664e` → `#57b864` in linear-sRGB using `t = clamp((heights[i] * heightScale + 4) / 28, 0, 1)`, then multiplies RGB by `clamp(ambientColor * 2, 0.1, 2)` (clamped `<= 1.0`).
- **External Textures:** No external texture files are required to reproduce the editor preview (`material.textures[0].usedInEditorPreview` is `false`). `texPath` (`./res/textures/blankgray2.webp`) is preserved as engine metadata alongside UV formula `u = col / segmentsX`, `v = 1 - row / segmentsZ` if your target engine wants to bind an optional albedo texture.
- **Engine Setup:** Build your grid vertices in `z * cols + x` order, bind `material.vertexColors.data` as the `color` vertex attribute (`Float32`, stride 4), set PBR `roughness = 0.84` / `metalness = 0.06` / double-sided culling, and apply `material.blendSettings` (`opacity`, `transparent`, `depthWrite`).

---

## Development

```bash
npm install
npm run dev      # Start dev server on port 3000
npm run lint     # Type-check with tsc --noEmit
npm run build    # Production build to dist/
```
