## CHANGES [Started from feb 2026]

[2.3.0]

- world.js: after init, leaving fullscreen or run_mobile_fs no longer resizes the canvas in most paths.
  Test this on your other examples, especially on mobile.
  bridge.js and the Ammo worker: removeRigidBody now leaves a null slot instead of using splice,
  so other bodies keep their indices.

- Sync TRS for race game template - not resolved collision between players objs.

- Sync real physics networking system done. Example in chat app demo.

- Test SunFlarePass - app.activateSunFlare() passed.

- Removed Limitation: glb loader not handled for non animation case. Use obj loader for static mesh.

- fixxed mult material in glb loader and passed pipeline nice.

- Added support for loading SOG splat files.
- Fixed codepen links (npm for now use 1.8.6)

New postproccessing

- Added Google AI Studio projects as external tools:
  - https://github.com/zlatnaspirala/the-beast-animator

  Browser-based Natural User Interface (NUI) motion capture studio that converts live webcam video, uploaded video tracks, and 478-point MediaPipe Face Mesh streams into **Mixamo-compatible `.bvh`** and **multi-animation `.glb`** files ready for **The Beast Engine (`matrix-engine-wgpu`)**, **Blender**, and **Mixamo (`mixamo.com`)** pipelines.
  - https://github.com/zlatnaspirala/the-beast-block
    like a tools - totally indipendent but distributed in engine repo.

  A compact 3D blocking volume, level layout, and physics/asset metadata creator built for game engines.
  - **Upstream Updates:** [https://github.com/zlatnaspirala/the-beast-block](https://github.com/zlatnaspirala/the-beast-block)
  - **Distributed Into:** The Beast Engine — [https://github.com/zlatnaspirala/matrix-engine-wgpu](https://github.com/zlatnaspirala/matrix-engine-wgpu)
  - **License:** [MIT](./LICENSE)

- FXAA
- GRADE
- MotionBlurPass
- CloudsVolumetric
- CloudsVolumetric2
- Networking is now modular/driven:
  - Kurento/Openvidu support
  - Native nodejs singnaling server (npm run dedicated)
    NETWORK API Level same : NET DRIVE (kurento,node signaling)

- addHeightfield for AMMO ,cannonjs + example
- addVehicle for AMMO, cannonjs + example

- Test claude vs chatgpt race gaem with the beast

NET:

```js
// Easy way
freekyChat.net = activateNet2({
  backend: "webrtc",
  sessionName: "beast-room-01",
  domain: "https://localhost",
  signalingUrl: "ws://localhost:2020",
  media: {audio: true, video: true},
});

// or core access:
net = new NativeWebRTC({
  domain: sessionOption.domain,
  port: sessionOption.port || 2020,
  signalingUrl: sessionOption.signalingUrl,
  sessionName: sessionOption.sessionName,
  customData: sessionOption.customData,
  media: sessionOption.media || false,
  rtcConfig: sessionOption.rtcConfig,
});
```

## BRM multiplayer rollback report (2026-12-25)

All BRM and generated bundle changes from the multiplayer test session were reverted on branch `dev`. The worktree is back to `HEAD`; no commit was created and `main` was not modified.

Core changes attempted during investigation, and why they were not retained:

- `PhysicsBridge.setKinematicTransform()` gained an optional render-update flag. It was intended to prevent the network pose from overwriting a remote visual mesh while the kinematic body still moved in Ammo. This is a broad bridge behavior change and was reverted because it needs a named, reviewed visual/physics API rather than an implicit example-specific flag.
- `_syncToObjects()` gained a `netVisualOnly` mesh exclusion. It was intended to keep the remote visual mesh independent from the physics snapshot. This could affect every physics-backed scene object if generalized incorrectly, so it was reverted.
- `getPosition()` and `getQuaternion()` in `PhysicsBridge` were considered for SharedArrayBuffer snapshot reads, including vehicle wheel slots. No implementation was retained. Wheel slots are snapshot-only vehicle data, and changing the bridge contract requires explicit review.
- The Ammo worker was not modified and no worker edits remain.
- `physics-replication.js` was restored to its baseline behavior. Euler conversion, visual-only wheel handling, full wheel pose replication, and collision-kinematic coupling are not retained.
- BRM was restored to its pre-session source and generated bundle. The networking UI and remote vehicle implementation must be retested from the clean baseline.

Existing engine-native paths are preferred for a future implementation:

- `Position.netObject` for position emission.
- `Rotation.emitY` / `Rotation.emitX` / `Rotation.emitZ` for axis rotation emission.
- `webrtc-message` for custom physics-pose messages.
- `_bodyIndexMap`, `addVehicle()`, wheel snapshot slots, and `_syncToObjects()` for physics registration.

Before any future core edit, document the exact API contract, affected render overrides, and a focused regression test for public-chat, Moba, and BRM.

```js
carDemo.addProceduralMeshObj({
  name: "car-terrain",
  position: {x: 0, y: 0, z: -10},
  scale: [1, 1, 1],
  geometryA: {
    type: "heightfield",
    size: 1,
    segments: terrainColumns - 1,
    options: {
      heightData: terrainHeights,
      columns: terrainColumns,
      rows: terrainRows,
      elementSize: terrainElementSize,
    },
  },
  texturesPaths: ["res/icons/editor/chatgpt-gen-bg-inv.webp"],
  material: {type: "standard"},
  physics: {enabled: false},
});

await carDemo.matrixPhysics.addHeightfield({
  heightData: terrainHeights,
  columns: terrainColumns,
  rows: terrainRows,
  elementSize: terrainElementSize,
  position: {x: 0, y: 0, z: -10},
  friction: 1,
  name: "car-terrain",
});
```

Render warn log , this is price for better micro optimisation in render loop fn's.

```js
No bind group set at group index 3.
 - While encoding [RenderPassEncoder "mainRenderPassDesc"].DrawIndexed(36, 1, 0, 0, 0).
 - While finishing [CommandEncoder (unlabeled)].
```

[2.0.0]

- Removed esmify with esbuild. (fixed critical sec alerts).
- Optimised "POST PROCESSING" allocation in repeating fns. Zero allocation.
- Removed setInterval from camera class, better performance!
- Added face mask NUI with mediapipe.
- Control Body of GLB mesh with NUI mediapipe.
- Added body NUI skeletal control custom procedural mesh.
- New main arg also config property `GPUCullingRad` GPU culling radius.
- New dep: npm install @mediapipe/face_mesh
  for face pipe.

- Effects system render part use from now cache pipelinf per effect type.
  `Effects system` is full standalone bonus render principe thats why better per effect caching.

- MSDF text preview effect
- added dev tool `npm install --save-dev msdf-bmfont-xml` ]
  but to fix env paths quick solution
  `npm install msdf-bmfont-xml -g`

  Elegant creating of font atlas
  test :

```js
msdf-bmfont --reuse -o public/res/3d-fonts/atlas.png -m 512,256 -s 42 -r 3 -p 1 -t msdf public/res/fonts/stormfaze.ttf
```

- Splat effect improved (can be interactive with others components like `morph`)
- ProceduralMesh( GEO: MeshMorpher.clothPlane(5, 5) ) get support for physics cloth ONLY FOR CANNON.

- GPU indirect draws options.
  Activation with main program arg `render: 'GPUIndirectDraw'`
  It is implemented in core with main render override solution.

- BC TEX COMPRESSION option (not default)
  call

  ```js
  "webp-to-dds": "npm run webp-to-dds0 && npm run webp-to-dds1",
  "webp-to-dds0": "cd public/res/textures/ && for %f in (*.webp) do magick \"%f\" \"%~nf.dds\"",
  "webp-to-dds1": "cd public/res/textures/env-maps/ && for %f in (*.webp) do magick \"%f\" \"%~nf.dds\""
  ```

- GPUCapabilities test.

```js
export var mazeGame = function() {
  let maze = new MatrixEngineWGPU({
    canvasSize: 'fullscreen',
    fastRender: 0.9,
    // render: 'culling', <<<--- CPU CULLING
    render: 'GPUInstancedDraw',  <<<--- GPU CULLING
    dontUsePhysics: true,
    MAX_SPOTLIGHTS: 1,
    MAX_BONES: 0,
    mainCameraParams: {
      type: 'firstPersonCamera',
      // type: 'WASD',
      responseCoef: 1000
    },
    clearColor: {r: 0, b: 0.122, g: 0.122, a: 1}
  }, () => {
...
```

```
const gpuSettings = {
   features: {
       'shader-f16': true,
       'float32-filterable': true,
       'float32-blendable': false,
       'texture-compression-astc': true,
       'texture-compression-etc2': true,
       'bgra8unorm-storage': false,
       'subgroups': true,
       'clip-distances': false,
       'dual-source-blending': false,
   }
};
```

[1.18.xx - 1.19.00]

- ExternalDataHandler (SeismicPortalAdapter 'www.seismicportal.eu' , CoinGeckoAdapter)
- AudioSplatFieldEffect (Effect class)
- EarthquakeEffect
- New effect class AudioSplatFieldEffect.
- seismicportal.eu services used for seismic real time data. New effect class().
- Added DragRotateController (corespond with WASD camera - rotate object on dragging),
- Added code-creator AI driven by not for graphs
  it is for code direct.
  Backend:
  `npm run creator-backend`
  Frontend:
  `npm run creator`
  Fixed worker cross origin problem with running.
- Fix engine internal defaul dummy links to be public links from
  https://unpkg.com/matrix-engine-wgpu@latest/public/ if needed (cross origin).

[1.16.xx - 1.17.xx]

- Particle effect class added.
- updated nui-commander project to have width/height for NUI area div.
- Water simulation effect (part of effects sub system)
- Add navigationMesh and followPath class/func to npm export/import
- Add support for raw bvh (skeletal) implementation.
- Added video chat/stream plane follow local player and remote player
  for MOBA template - Used streamPlaying to get video elements for networking.
- Added nui-commander (from npm) and used in demo=31
- Added physics enabled for glb and glb instanced class.
- Adding to the matterjs switch kinematic dinamic obj type - improve platforme template.
- Adding new feature for app graph editor part - remove links on double click or right click, also hover effect.
- Added plugin 'player object' now only fot FPShooter prototypes
- Added zombie area (Hang3d series)
- removeKeyboard for FirstPerson Camera
- Splat class + animator for colors also vertex positions.
- Visual scripting improvments in general + ai tool part.
- MediaPipe implemented (hand model)
- Test webRTC canvas capture to android TV main instance for recceiver android-tv-cast.js/html
- Added First person shooter example (hang3d series - the-beast-hang3d)
- Base Position class changes, added `translateByXYZ`
- Micro optimisation : define CulledRenderPass only if culling activated from begin.
- Adding MatrixTTS to export/import npm services
- Make npm services sync with 1.16.2
- FORCE_FULL_SCREEN Only if (urlQ['fs']) - no more || isMobile()

[1.15.xx]

- Added `npm install @google/generative-ai` like new ai tool provider.
- Added `npm install @anthropic-ai/sdk` like new ai tool provider.
- Graph part synced - improvment for ai tool - gen graphs
- Jamb (yacht) game synced with last ver of core + mobile supported.
- JOLT worker improved for OnContactRemoved and OnContactPersisted (detect) override fn's.
- geo effects fixed for moba prepare
- added Sprite2DPAck class
- no default physics any more must be
  useAmmo, useJolt, useCannon or useMatter
- Improved volumetric and light - range param
- PlaneCamera added - with zoom , support for mobile

[1.14.0]

- Added HZB postproccesing effect
- Light micro optimisations
- canvas.requestPointerLock for FPS camera
- Culling scene system not active by default - activate with arg `render: 'culling'`

[1.12.0]

- CinematicCamera

[1.11.3]

- Choose physics lib from editor (Create new project procedure)
- Gizmo fixed for z axis

[1.11.2]
Added support for Volumetric Effects post-processing on all light types.

MAX_SPOTLIGHTS is now controlled via URL parameters or MECONFIG (arguments will override both if provided).

Optimized performance by removing the dedicated effect pipeline pass; it now utilizes the existing pass for transparent objects.

Improved visual aesthetics for all example scenes.

[1.11.0]
[Mobile Optimization]

Added Jolt Physics support.

Implemented a bridge for the Physics-to-Physics Worker communication.

Physics engine now runs in a Web Worker by default as of version 1.11.0.

Added multi-select node graph support for the App Graph (FluxCodexVertex).

Added Pinball demo to showcase Jolt physics integration.

Portable performance: All examples are now fully optimized for mobile devices.

[1.10.0]
New main loop logic
Not any more per mesh operation.

```js
this.mainRenderPassDesc.colorAttachments[0].view = this.sceneTextureView;
let pass = commandEncoder.beginRenderPass(this.mainRenderPassDesc);
for (const [pipeline, meshes] of this.opaqueBuckets) {
  pass.setPipeline(pipeline);
  for (const mesh of meshes) {
    mesh.drawElements(pass, this.lightContainer);
  }
}
for (const [pipeline, meshes] of this.transparentBuckets) {
  meshes.sort((a, b) => {
    const cam = this.getCamera();
    const da = vec3.distance(cam.position, a.position);
    const db = vec3.distance(cam.position, b.position);
    return db - da;
  });
  pass.setPipeline(pipeline);
  for (const mesh of meshes) {
    mesh.drawElements(pass, this.lightContainer);
  }
}
pass.end();
```

[1.9.12]
Ambient per mesh uniform added:
app.mainRenderBundle[1].setAmbient(0,10,10)

[1.9.11]

- Added full capacibility of ammojs shapes combined with matrix-engine proceduralMesh class.

```js
      case "Sphere": return this.addPhysicsSphere(MEObject, pOptions);
      case "Cube": return this.addPhysicsBox(MEObject, pOptions);
      case "Capsule": return this.addPhysicsCapsule(MEObject, pOptions);
      case "CapsuleX": return this.addPhysicsCapsuleX(MEObject, pOptions);
      case "CapsuleZ": return this.addPhysicsCapsuleZ(MEObject, pOptions);
      case "Cylinder": return this.addPhysicsCylinder(MEObject, pOptions);
      case "CylinderX": return this.addPhysicsCylinderX(MEObject, pOptions);
      case "CylinderZ": return this.addPhysicsCylinderZ(MEObject, pOptions);
      case "Cone": return this.addPhysicsCone(MEObject, pOptions);
      case "ConeX": return this.addPhysicsConeX(MEObject, pOptions);
      case "ConeZ": return this.addPhysicsConeZ(MEObject, pOptions);
      case "StaticPlane": return this.addPhysicsStaticPlane(MEObject, pOptions);
      case "ConvexHull": return this.addPhysicsConvexHull(MEObject, pOptions);
      case "BvhMesh": return this.addPhysicsBvhMesh(MEObject, pOptions);
      case "Compound": return this.addPhysicsCompound(MEObject, pOptions);
      case "Heightfield": return this.addPhysicsHeightfield(MEObject, pOptions);
```

- setUVScale (new in vertex shaders)

- New func:
  createCheckerboardTexture(device, size = 256, tileSize = 32, colorA = [255, 0, 0, 255], colorB = [255, 255, 255, 255])

- added MEConfig with default values and checking url params.
  Engine in future will be fully scaled from url params.
  For now working params:
  - PHYSICS_GROUND_Y
  - fs (force fullscreen only on first click/touch)
  - shadowSize

- BIG win for performance, from now all examples will be worked also on mobile devices.
  scene uniform buffer is global now.
  adding new input arg for main instance:

- Added overiride render variants

```js
this.overrideRender = null;
if (typeof options.render !== "undefined") {
  if (options.render == "zero") {
    this.overrideRender = zeroPass.bind(this);
  }
}
```

[1.9.10] More optimisation in main loop!

- Added options for sending arg to the volumetric activation func.

````js
{
  density: 0.03,
  steps: 32,
  scatterStrength: 1.2,
  heightFalloff: 0.08,
  lightColor: [1.0, 0.88, 0.65],
}
```

[1.9.9]  More optimises main loop
Multi light casting shadows on each other hot fix.


[1.9.6] Mobile render back HOT FIX
       Clear allocations from loop

[1.9.5]
### ProceduralMesh

```js
export const geoTypesForMorph = {
 cube: "cube",
 sphere: "sphere",
 mobius: "mobius",
 plane: "plane",
 capsule: "capsule",
 cone: "cone",
 torus: "torus",
 cylinder: "cylinder",
 wavePlane: "wavePlane",
 supershape: "supershape",
 pyramid: "pyramid",
 diamond: "diamond",
 icosahedron: "icosahedron",
 circlePlane: "circlePlane",
 rock: "rock",
 star: "star",
 star3d: "star3d",
 littleStar: "littleStar",
 flatStar: "flatStar",
 klein: "klein",
 shell: "shell",
 rippleSphere: "rippleSphere",
 twistedTorus: "twistedTorus",
 tornado: "tornado",
 galaxySpiral: "galaxySpiral",
};
````

Draw all buildin proceduralMesh shapes:

```js
const spacing = 3;
const keys = Object.keys(geoTypesForMorph);
let col = 0;
let row = 0;
for (let i = 0; i < keys.length - 1; i++) {
  const typeA = keys[i];
  const typeB = keys[i + 1];
  loadObjFile.addProceduralMeshObj({
    material: {type: "power"},
    position: {x: col * spacing - 5, y: 1, z: -15 + row * spacing},
    rotation: {x: 0, y: 0, z: 0},
    scale: [1, 1, 1],
    rotationSpeed: {x: 0, y: 0, z: 0},
    texturesPaths: ["./res/textures/cube-g1_low.webp"],
    meshA: MeshMorpher[typeA](1),
    meshB: MeshMorpher[typeB](1),
    name: `morph_${typeA}_to_${typeB}`,
    physics: {
      enabled: false,
      geometry: "Sphere",
    },
  });
  col++;
  if (col % 4 === 0) {
    row++;
    col = 0;
  }
}

// Also works - but tested just two cube.
// need to improve and est more
// let test = MeshMorpher.compose(
//   {shape: MeshMorpher.cube(1), offset: [-2, 0, 0]},
//   {shape: MeshMorpher.cube(1), offset: [2, 0, 0]},
// );

// loadObjFile.addProceduralMeshObj({
//     material: {type: 'power'},
//     position: {x: 0 , y: 5, z: -15},
//     rotation: {x: 0, y: 0, z: 0},
//     scale: [1, 1, 1],
//     rotationSpeed: {x: 0, y: 0, z: 0},
//     texturesPaths: ['./res/textures/cube-g1_low.webp'],
//     meshA: test,
//     meshB: test,
//     name: `morph_1`,
//     physics: {
//       enabled: false,
//       geometry: "Sphere"
//     }
//   });
```

Morph between two shapes

```js
sceneObject.morphTo(1.0, 2000, () => {
  /*callback*/
});

sceneObject.morphTo(0.0, 2000, () => {
  /*callback*/
});
```

[1.9.3]
No memory leaks

GC is basically dead in the last trace:
0.04% — 1 sample vs 0.8% (30 samples) in the first trace
All GC events are ENSURE_SWEEPING_COMPLETED and TIME_TO_SAFEPOINT — those are tiny background cleanup tasks, not real collection pauses, all under 0.06ms

Compare to first trace where you had full V8.GC_MC_BACKGROUND_MARKING (67.9ms) and V8.GCScavenger (7.7ms).
The scratch buffers (\_negQ1, \_emptyChannels) and the composeTRS zero-alloc rewrite killed it. GC is no longer a factor. ✅

[1.9.2]

- Add activateVolumetricEffect
  Note volumetric works only if bloom is activated. Bloom can work alone.
  To avoid createing bind group in loop

From claude suggestion:
`You are 100% right, I contradicted myself! Creating bind groups in the render loop is bad — it allocates GPU objects every frame.
  And your instinct is correct — just always enable bloom when volumetric is on. They naturally belong together anyway (god rays + bloom = 🔥).`

[1.9.1]

- Prevent double call media device for video tex in context of "run/stop graph".
- On "clearRuntime" :
  let getCurrentGIzmoObj = app.mainRenderBundle.filter((o) => o.effects.gizmoEffect && o.effects.gizmoEffect.enabled == false)
  getCurrentGIzmoObj[0].effects.gizmoEffect.enabled = true;
  On "runGraph"
  let getCurrentGIzmoObj = app.mainRenderBundle.filter((o) => o.effects.gizmoEffect && o.effects.gizmoEffect.enabled)
  getCurrentGIzmoObj[0].effects.gizmoEffect.enabled = false;

[1.9.0]

- Improved AI GEN graph tool:
  ✔️ Basic flow for AI Graph Generator - Simple tasks passed for now. [Open account/open source/free service quota](https://ollama.com/)
- Gimzo implementation.
- Added typedoc for auto gen api-docs.
- Added some default shader graph
- Optimised render loop GPU.

```js
// New ++++
this.mainRenderBundle.forEach((mesh, index) => {
  mesh.position.update();
  mesh.updateModelUniformBuffer();
  this.lightContainer.forEach(light => {
    light.update();
    mesh.getTransformationMatrix(this.mainRenderBundle, light, index);
  });
});
// Old ----
// for(const light of this.lightContainer) {
//   light.update()
//   this.mainRenderBundle.forEach((meItem, index) => {
//     meItem.position.update()
//     meItem.updateModelUniformBuffer()
//     meItem.getTransformationMatrix(this.mainRenderBundle, light, index)
//   })
// }

// Aboid creating bind group in loop
// +++
pass.setBindGroup(
  0,
  this.bloomPass.enabled === true ? this.bloomBindGroup : this.noBloomBindGroup,
);
```

- Added typedoc dev tool for documetation generation.

```js
{
  "$schema": "https://typedoc.org/schema.json",
  "entryPoints": ["index.js"],
  "out": "api-docs",
  "name": "Matrix Engine Api Documentation",
  "includeVersion": true,
  "searchInComments": true,

  "compilerOptions": {
    "allowJs": true,
    "checkJs": false,
    "module": "ESNext",
    "target": "ESNext",
    "lib": ["DOM", "ESNext"],
    "moduleResolution": "node"
  }
}

```

## BRM multiplayer restoration (2026-12-25)

Restored implementation work on branch `dev` without committing.

- BRM starts the existing networking panel directly and no longer uses a custom multiplayer button.
- Remote BRM chassis meshes use a mass-zero kinematic collision proxy with the local chassis footprint (`[2, 1, 3]`).
- Physics replication publishes local chassis and wheel snapshot poses for remote visual replicas.
- Remote wheel meshes are replicated as separate visual NET OBJECTS instead of synthetic fixed-offset gears.
- `physics-replication.js` visual mode now interpolates full Euler rotation and marks visual position updates for matrix refresh.

Core impact:

- [physics-replication.js](src/engine/networking/physics-replication.js) visual mode is modified for full Euler interpolation and `position.inMove` refresh.
- BRM owns peer creation, remote-name mapping, and kinematic proxy setup.

## Public-chat BRM architecture alignment (2026-12-25)

- Replaced the BRM custom pose protocol with the existing `activatePhysicsReplication` public-chat pattern.
- Remote chassis meshes are now paired kinematic physics proxies with the local chassis body.
- Removed `remoteChassis.position.netObject` to prevent legacy networking from emitting a second remote pose path.
- Chassis replication now uses the generic `brm-car-pose` physics message and receiver.

## Remote visual/kinematic ownership (2026-12-25)

- Added `netVisualOnly` ownership to `PhysicsBridge`:
  - kinematic transforms no longer write the render `Position` for visual-only proxies;
  - physics snapshot sync skips visual-only proxies.
- Visual physics replication now applies received pose to both the remote scene mesh and its kinematic collision body.
- BRM marks only the remote chassis as `netVisualOnly` and keeps it in Ammo for collision.
- Remote wheels set `Position.inMove` explicitly so their matrices refresh on every replicated frame.

## Semi-stable rollback (2026-12-25)

BRM, physics replication, bridge, and generated bundle implementation changes were restored to `HEAD` on branch `dev`.

- No implementation commit was created.
- `main` was not modified.
- Further wheel-axis and remote-car work is deferred until the next session.

## Public-chat degree emitter correction (2026-12-25)

- BRM now uses the existing `Position.netObject` and `Rotation.emitY` networking fields.
- The remote chassis receives one peer-specific position and Y-rotation stream.
- Only front wheel objects emit Y steering degrees.
- Removed quaternion, snapshot-wheel, fixed-offset, and custom pose replication paths from BRM.

## Remote wheel quaternion tuning (2026-12-25)

- Visual replication now stores and interpolates full Euler components from the published wheel quaternion.
- Yaw-only remote gear rotation was removed.
- Front and rear wheels retain separate Ammo vehicle snapshot transforms:
  - front wheels receive steering plus rolling snapshots;
  - rear wheels receive rolling snapshots only.
- Remote gears no longer use fixed offsets or fixed axle angles.

## BRM legacy naming diagnosis (2026-12-25)

The `mmo-err` was not a missing-object guard problem.

- Root cause: a remote BRM chassis was assigned `position.netObject = remoteChassis.name`.
- That enabled the engine legacy emitter for a visual proxy whose name exists only on the receiving peer setup, creating legacy `netPos` traffic for remote names.
- The fix is top-level ownership separation: remote proxies no longer emit legacy `netPos`; the local chassis keeps legacy emission disabled; custom `brm-car-pose` remains the only BRM pose envelope.
- No networking receiver guards or core networking behavior changes are retained.
