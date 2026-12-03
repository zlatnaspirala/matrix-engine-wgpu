import React, { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { TransformControls } from 'three/addons/controls/TransformControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  BlockingVolume,
  CameraPreset,
  DrawMode,
  GizmoMode,
  PlacementConfig,
  SnapStep,
  TerrainBrushConfig,
  TerrainMesh,
  Vec3,
  VolumeTransform,
} from '../types/volume';
import {
  CATEGORY_META,
  clamp01,
  computeFacePlacementPosition,
  computeGroundPlacementPosition,
  DEFAULT_AMBIENT_COLOR,
  DEFAULT_BLEND_ALPHA,
  DEFAULT_PHYSICS,
  getPlacementCellKey,
  resolveAssetPathsOnCategoryChange,
  roundVec3,
} from '../utils/snap';
import { applyTerrainBrushStroke } from '../utils/terrainGenerators';
import {
  evaluateTerrainVertexColorLinear,
  getTerrainAmbientMultiplier,
  TERRAIN_MATERIAL_SPEC,
} from '../utils/terrainColor';

interface Viewport3DProps {
  volumes: BlockingVolume[];
  terrains: TerrainMesh[];
  selectedId: string | null;
  selectedTerrainId: string | null;
  placementConfig: PlacementConfig;
  terrainBrush: TerrainBrushConfig;
  drawMode: DrawMode;
  gizmoMode: GizmoMode;
  snapStep: SnapStep;
  showGrid: boolean;
  cameraPresetRequest: { preset: CameraPreset; seq: number } | null;
  hoverDrawPaused: boolean;
  onSelectVolume: (id: string | null) => void;
  onSelectTerrain: (id: string | null) => void;
  onPlaceBatch: (newVolumes: Omit<BlockingVolume, 'id' | 'name'>[], label?: string) => void;
  onDeleteVolume: (id: string) => void;
  onLiveTransform: (id: string, transform: VolumeTransform) => void;
  onCommitTransform: (id: string, before: VolumeTransform, after: VolumeTransform) => void;
  onLiveTerrainTransform: (id: string, position: Vec3, rotation: Vec3) => void;
  onCommitTerrainTransform: (
    id: string,
    beforePos: Vec3,
    beforeRot: Vec3,
    afterPos: Vec3,
    afterRot: Vec3
  ) => void;
  onCommitTerrainSculpt: (
    id: string,
    beforeHeights: number[],
    afterHeights: number[],
    label: string
  ) => void;
}

const _vec3 = new THREE.Vector3();
const _normal = new THREE.Vector3();
const _normalMat = new THREE.Matrix3();
const _targetCamPos = new THREE.Vector3();
const _targetCtrlPos = new THREE.Vector3();
const _baseColor = new THREE.Color();
const _cVert = new THREE.Color();

function applyVolumeMaterialColor(
  target: THREE.Color,
  baseHex: string,
  ambientColor?: Vec3
) {
  _baseColor.set(baseHex);
  if (!ambientColor) {
    target.copy(_baseColor);
    return;
  }
  const mr = THREE.MathUtils.clamp(ambientColor[0] * 2, 0.08, 2);
  const mg = THREE.MathUtils.clamp(ambientColor[1] * 2, 0.08, 2);
  const mb = THREE.MathUtils.clamp(ambientColor[2] * 2, 0.08, 2);
  target.setRGB(
    Math.min(1, _baseColor.r * mr),
    Math.min(1, _baseColor.g * mg),
    Math.min(1, _baseColor.b * mb)
  );
}

function createTerrainBufferGeometry(terrain: TerrainMesh): THREE.BufferGeometry {
  const { width, depth, segmentsX, segmentsZ } = terrain;
  const cols = segmentsX + 1;
  const rows = segmentsZ + 1;
  const vertCount = cols * rows;

  const positions = new Float32Array(vertCount * 3);
  const normals = new Float32Array(vertCount * 3);
  const uvs = new Float32Array(vertCount * 2);
  const colors = new Float32Array(vertCount * 3);

  const halfW = width * 0.5;
  const halfD = depth * 0.5;
  const cellW = width / segmentsX;
  const cellD = depth / segmentsZ;

  for (let r = 0; r < rows; r++) {
    const z = -halfD + r * cellD;
    const v = 1 - r / segmentsZ;
    for (let c = 0; c < cols; c++) {
      const idx = r * cols + c;
      const x = -halfW + c * cellW;
      const u = c / segmentsX;
      positions[idx * 3] = x;
      positions[idx * 3 + 1] = 0;
      positions[idx * 3 + 2] = z;
      normals[idx * 3 + 1] = 1;
      uvs[idx * 2] = u;
      uvs[idx * 2 + 1] = v;
    }
  }

  const indices = new Uint32Array(segmentsX * segmentsZ * 6);
  let ptr = 0;
  for (let r = 0; r < segmentsZ; r++) {
    for (let c = 0; c < segmentsX; c++) {
      const a = r * cols + c;
      const b = a + 1;
      const cIdx = (r + 1) * cols + c;
      const d = cIdx + 1;
      indices[ptr++] = a;
      indices[ptr++] = cIdx;
      indices[ptr++] = b;
      indices[ptr++] = b;
      indices[ptr++] = cIdx;
      indices[ptr++] = d;
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

function updateTerrainGeometryVertices(
  geo: THREE.BufferGeometry,
  terrain: TerrainMesh,
  heightsOverride?: number[]
) {
  const posAttr = geo.attributes.position as THREE.BufferAttribute;
  const colAttr = geo.attributes.color as THREE.BufferAttribute;
  const heights = heightsOverride ?? terrain.heights;
  const hScale = terrain.heightScale || 1;
  const [mr, mg, mb] = getTerrainAmbientMultiplier(terrain.ambientColor);

  const count = posAttr.count;
  for (let i = 0; i < count; i++) {
    const worldY = (heights[i] ?? 0) * hScale;
    posAttr.setY(i, worldY);

    evaluateTerrainVertexColorLinear(worldY, mr, mg, mb, _cVert);
    colAttr.setXYZ(i, _cVert.r, _cVert.g, _cVert.b);
  }

  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  geo.computeVertexNormals();
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
}

function buildVolumeItemFromConfig(
  cfg: PlacementConfig,
  position: Vec3
): Omit<BlockingVolume, 'id' | 'name'> {
  const resolved = resolveAssetPathsOnCategoryChange(
    cfg.category,
    cfg.filePath ?? '',
    cfg.texPath ?? ''
  );
  return {
    category: cfg.category,
    position,
    rotation: [...cfg.rotation],
    scale: [...cfg.scale],
    ambientColor: [...(cfg.ambientColor ?? DEFAULT_AMBIENT_COLOR)],
    isBlend: Boolean(cfg.isBlend),
    blendAlpha: clamp01(cfg.blendAlpha ?? DEFAULT_BLEND_ALPHA),
    filePath: resolved.filePath,
    texPath: resolved.texPath,
    physics: { ...(cfg.physics ?? DEFAULT_PHYSICS) },
  };
}

function detectSoftwareGl(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const Viewport3D: React.FC<Viewport3DProps> = ({
  volumes,
  terrains,
  selectedId,
  selectedTerrainId,
  placementConfig,
  terrainBrush,
  drawMode,
  gizmoMode,
  snapStep,
  showGrid,
  cameraPresetRequest,
  hoverDrawPaused,
  onSelectVolume,
  onSelectTerrain,
  onPlaceBatch,
  onDeleteVolume,
  onLiveTransform,
  onCommitTransform,
  onLiveTerrainTransform,
  onCommitTerrainTransform,
  onCommitTerrainSculpt,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const volumesRef = useRef(volumes);
  volumesRef.current = volumes;

  const terrainsRef = useRef(terrains);
  terrainsRef.current = terrains;

  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;

  const selectedTerrainIdRef = useRef(selectedTerrainId);
  selectedTerrainIdRef.current = selectedTerrainId;

  const configRef = useRef(placementConfig);
  configRef.current = placementConfig;

  const terrainBrushRef = useRef(terrainBrush);
  terrainBrushRef.current = terrainBrush;

  const drawModeRef = useRef(drawMode);
  drawModeRef.current = drawMode;

  const gizmoModeRef = useRef(gizmoMode);
  gizmoModeRef.current = gizmoMode;

  const snapStepRef = useRef(snapStep);
  snapStepRef.current = snapStep;

  const showGridRef = useRef(showGrid);
  showGridRef.current = showGrid;

  const hoverPausedRef = useRef(hoverDrawPaused);
  hoverPausedRef.current = hoverDrawPaused;

  const callbacksRef = useRef({
    onSelectVolume,
    onSelectTerrain,
    onPlaceBatch,
    onDeleteVolume,
    onLiveTransform,
    onCommitTransform,
    onLiveTerrainTransform,
    onCommitTerrainTransform,
    onCommitTerrainSculpt,
  });
  callbacksRef.current = {
    onSelectVolume,
    onSelectTerrain,
    onPlaceBatch,
    onDeleteVolume,
    onLiveTransform,
    onCommitTransform,
    onLiveTerrainTransform,
    onCommitTerrainTransform,
    onCommitTerrainSculpt,
  };

  const sceneSyncRef = useRef<{
    syncVolumes: () => void;
    syncTerrains: () => void;
    updateGrid: () => void;
    updateModeControls: () => void;
    updateGhost: () => void;
    animateToPreset: (preset: CameraPreset) => void;
  } | null>(null);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();

    const scene = new THREE.Scene();
    scene.background = new THREE.Color('#0e1015');
    scene.fog = new THREE.FogExp2('#0e1015', 0.0022);

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    const camera = new THREE.PerspectiveCamera(48, width / height, 0.25, 1000);
    camera.position.set(74, 58, 86);

    const renderer = new THREE.WebGLRenderer({
      antialias: !isSoftwareGl,
      powerPreference: 'high-performance',
    });
    renderer.setSize(width, height);
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.domElement.style.touchAction = 'none';
    container.appendChild(renderer.domElement);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const handleContextRestored = () => {
      setContextLost(false);
      requestRender();
    };
    renderer.domElement.addEventListener('webglcontextlost', handleContextLost);
    renderer.domElement.addEventListener('webglcontextrestored', handleContextRestored);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmremGenerator.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmremGenerator.dispose();

    const hemiLight = new THREE.HemisphereLight('#9dbce0', '#181c24', 0.85);
    hemiLight.position.set(0, 40, 0);
    scene.add(hemiLight);

    const keyLight = new THREE.DirectionalLight('#fff3e2', 1.85);
    keyLight.position.set(60, 95, 55);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.width = 2048;
    keyLight.shadow.mapSize.height = 2048;
    keyLight.shadow.camera.near = 4;
    keyLight.shadow.camera.far = 260;
    const d = 92;
    keyLight.shadow.camera.left = -d;
    keyLight.shadow.camera.right = d;
    keyLight.shadow.camera.top = d;
    keyLight.shadow.camera.bottom = -d;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight('#7db3ff', 0.65);
    rimLight.position.set(-55, 42, -55);
    scene.add(rimLight);

    const orbitControls = new OrbitControls(camera, renderer.domElement);
    orbitControls.enableDamping = !isSoftwareGl;
    orbitControls.dampingFactor = 0.08;
    orbitControls.maxPolarAngle = Math.PI * 0.495;
    orbitControls.minDistance = 4;
    orbitControls.maxDistance = 360;
    orbitControls.target.set(0, 2, 0);

    const transformControls = new TransformControls(camera, renderer.domElement);
    transformControls.setSize(0.85);
    const gizmoHelper = transformControls.getHelper();
    scene.add(gizmoHelper);

    const groundGeo = new THREE.PlaneGeometry(520, 520);
    const groundMat = new THREE.MeshStandardMaterial({
      color: '#131720',
      roughness: 0.92,
      metalness: 0.05,
    });
    const groundMesh = new THREE.Mesh(groundGeo, groundMat);
    groundMesh.rotation.x = -Math.PI / 2;
    groundMesh.position.y = -0.25;
    groundMesh.receiveShadow = true;
    groundMesh.name = 'ground-plane';
    scene.add(groundMesh);

    const gridGroup = new THREE.Group();
    gridGroup.position.y = 0;
    scene.add(gridGroup);

    const axisGroup = new THREE.Group();
    const createAxisLine = (a: THREE.Vector3, b: THREE.Vector3, color: string) => {
      const g = new THREE.BufferGeometry().setFromPoints([a, b]);
      const m = new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.72 });
      return new THREE.Line(g, m);
    };
    axisGroup.add(createAxisLine(new THREE.Vector3(-120, 0.01, 0), new THREE.Vector3(120, 0.01, 0), '#ef4444'));
    axisGroup.add(createAxisLine(new THREE.Vector3(0, 0.01, -120), new THREE.Vector3(0, 0.01, 120), '#3b82f6'));
    axisGroup.add(createAxisLine(new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 10, 0), '#22c55e'));
    scene.add(axisGroup);

    const unitCubeGeo = new THREE.BoxGeometry(2, 2, 2);
    const unitEdgesGeo = new THREE.EdgesGeometry(unitCubeGeo);

    const ghostGroup = new THREE.Group();
    const ghostMat = new THREE.MeshStandardMaterial({
      color: '#00ff00',
      roughness: 0.4,
      metalness: 0.1,
      transparent: true,
      opacity: 0.34,
      depthWrite: false,
    });
    const ghostMesh = new THREE.Mesh(unitCubeGeo, ghostMat);
    const ghostEdgeMat = new THREE.LineBasicMaterial({
      color: '#00ff00',
      transparent: true,
      opacity: 0.92,
    });
    const ghostEdges = new THREE.LineSegments(unitEdgesGeo, ghostEdgeMat);
    ghostGroup.add(ghostMesh, ghostEdges);
    ghostGroup.visible = false;
    scene.add(ghostGroup);

    // 3D circular brush ring for Terrain Sculpt mode
    const sculptBrushGroup = new THREE.Group();
    const brushRingGeo = new THREE.RingGeometry(0.92, 1, 48);
    brushRingGeo.rotateX(-Math.PI / 2);
    const brushRingMat = new THREE.MeshBasicMaterial({
      color: '#00ff00',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.9,
      depthTest: false,
    });
    const brushRingMesh = new THREE.Mesh(brushRingGeo, brushRingMat);
    brushRingMesh.renderOrder = 6;
    const brushCenterGeo = new THREE.RingGeometry(0.08, 0.16, 20);
    brushCenterGeo.rotateX(-Math.PI / 2);
    const brushCenterMesh = new THREE.Mesh(brushCenterGeo, brushRingMat);
    brushCenterMesh.renderOrder = 6;
    sculptBrushGroup.add(brushRingMesh, brushCenterMesh);
    sculptBrushGroup.visible = false;
    scene.add(sculptBrushGroup);

    const volumesGroup = new THREE.Group();
    scene.add(volumesGroup);
    const volumeMeshes = new Map<
      string,
      {
        mesh: THREE.Mesh;
        edges: THREE.LineSegments;
        mat: THREE.MeshStandardMaterial;
        edgeMat: THREE.LineBasicMaterial;
      }
    >();

    const terrainsGroup = new THREE.Group();
    scene.add(terrainsGroup);
    const terrainMeshes = new Map<
      string,
      {
        mesh: THREE.Mesh;
        wireMesh: THREE.Mesh;
        geo: THREE.BufferGeometry;
        mat: THREE.MeshStandardMaterial;
        wireMat: THREE.MeshBasicMaterial;
        width: number;
        depth: number;
        segmentsX: number;
        segmentsZ: number;
      }
    >();

    let frameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let disposed = false;

    let camTransitionActive = false;
    let lastTime = performance.now();

    function afterDraw(cb: () => void) {
      if (disposed) return;
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    }

    function requestRender() {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        if (disposed) return;
        renderDirty = false;
        const dt = Math.min((now - lastTime) / 1000, 0.05);
        lastTime = now;

        if (camTransitionActive) {
          const lambda = 10;
          camera.position.x = THREE.MathUtils.damp(camera.position.x, _targetCamPos.x, lambda, dt);
          camera.position.y = THREE.MathUtils.damp(camera.position.y, _targetCamPos.y, lambda, dt);
          camera.position.z = THREE.MathUtils.damp(camera.position.z, _targetCamPos.z, lambda, dt);

          orbitControls.target.x = THREE.MathUtils.damp(orbitControls.target.x, _targetCtrlPos.x, lambda, dt);
          orbitControls.target.y = THREE.MathUtils.damp(orbitControls.target.y, _targetCtrlPos.y, lambda, dt);
          orbitControls.target.z = THREE.MathUtils.damp(orbitControls.target.z, _targetCtrlPos.z, lambda, dt);

          const distPos = camera.position.distanceTo(_targetCamPos);
          const distTgt = orbitControls.target.distanceTo(_targetCtrlPos);
          if (distPos < 0.02 && distTgt < 0.02) {
            camera.position.copy(_targetCamPos);
            orbitControls.target.copy(_targetCtrlPos);
            camTransitionActive = false;
          } else {
            renderDirty = true;
          }
        }

        const needsMoreDamping = orbitControls.update();
        if (needsMoreDamping && orbitControls.enableDamping) {
          // OrbitControls emits 'change'
        }

        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (renderDirty && !disposed) requestRender();
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    }

    orbitControls.addEventListener('change', requestRender);
    orbitControls.addEventListener('start', () => {
      camTransitionActive = false;
    });

    let currentSceneHalfExtent = 110;

    function updateSceneBounds() {
      let halfExtent = 110;
      let minTerrainWorldY = 0;
      const hasTerrains = terrainsRef.current.length > 0;
      if (hasTerrains) {
        minTerrainWorldY = Infinity;
      }

      for (const t of terrainsRef.current) {
        const ex = Math.abs(t.position[0]) + t.width * 0.5;
        const ez = Math.abs(t.position[2]) + t.depth * 0.5;
        if (ex > halfExtent) halfExtent = ex;
        if (ez > halfExtent) halfExtent = ez;

        const hScale = t.heightScale || 1;
        let localMin = 0;
        if (t.heights.length > 0) {
          localMin = Infinity;
          for (let i = 0; i < t.heights.length; i++) {
            const h = (t.heights[i] ?? 0) * hScale;
            if (h < localMin) localMin = h;
          }
        }
        const worldMinY = t.position[1] + localMin;
        if (worldMinY < minTerrainWorldY) minTerrainWorldY = worldMinY;
      }

      for (const v of volumesRef.current) {
        const ex = Math.abs(v.position[0]) + Math.max(1, v.scale[0]);
        const ez = Math.abs(v.position[2]) + Math.max(1, v.scale[2]);
        if (ex > halfExtent) halfExtent = ex;
        if (ez > halfExtent) halfExtent = ez;
      }

      const prevExtent = currentSceneHalfExtent;
      currentSceneHalfExtent = halfExtent;

      const gridY = hasTerrains ? Math.min(-2, minTerrainWorldY - 2) : 0;
      gridGroup.position.y = gridY;
      axisGroup.position.y = gridY;
      groundMesh.position.y = gridY - 0.25;

      const targetNear = Math.max(0.25, Math.min(4, halfExtent / 250));
      const targetFar = Math.max(1000, halfExtent * 16);
      if (
        Math.abs(camera.far - targetFar) > 10 ||
        Math.abs(camera.near - targetNear) > 0.05
      ) {
        camera.near = targetNear;
        camera.far = targetFar;
        camera.updateProjectionMatrix();
      }
      orbitControls.maxDistance = Math.max(360, halfExtent * 4.5);

      const groundScale = Math.max(1, (halfExtent * 2.6) / 520);
      groundMesh.scale.set(groundScale, groundScale, 1);

      if (scene.fog instanceof THREE.FogExp2) {
        scene.fog.density =
          halfExtent > 130 ? Math.max(0.00003, 0.0022 * (130 / halfExtent)) : 0.0022;
      }

      if (!isSoftwareGl) {
        const shadowExtent = Math.min(420, Math.max(92, halfExtent * 1.1));
        if (Math.abs(keyLight.shadow.camera.right - shadowExtent) > 5) {
          keyLight.shadow.camera.left = -shadowExtent;
          keyLight.shadow.camera.right = shadowExtent;
          keyLight.shadow.camera.top = shadowExtent;
          keyLight.shadow.camera.bottom = -shadowExtent;
          keyLight.shadow.camera.far = Math.max(260, shadowExtent * 3.2);
          keyLight.shadow.camera.updateProjectionMatrix();
        }
      }

      if (Math.abs(prevExtent - halfExtent) > 20) {
        updateGrid();
      }
    }

    function updateGrid() {
      while (gridGroup.children.length > 0) {
        const child = gridGroup.children[0] as THREE.GridHelper;
        gridGroup.remove(child);
        child.geometry.dispose();
        if (Array.isArray(child.material)) {
          child.material.forEach((m) => m.dispose());
        } else {
          child.material.dispose();
        }
      }

      const visible = showGridRef.current;
      gridGroup.visible = visible;
      axisGroup.visible = visible;
      if (!visible) {
        requestRender();
        return;
      }

      const step = snapStepRef.current;
      const gridSize = Math.max(220, Math.ceil((currentSceneHalfExtent * 2.2) / 40) * 40);
      const majorStep = Math.max(4, Math.ceil(gridSize / 80 / 4) * 4);
      const majorDivs = Math.max(10, Math.round(gridSize / majorStep));
      const majorGrid = new THREE.GridHelper(gridSize, majorDivs, '#3c485e', '#2a3344');
      majorGrid.position.y = 0.004;
      gridGroup.add(majorGrid);

      if (step > 0 && step < 4 && gridSize <= 600) {
        const fineSpan = step <= 0.5 ? 64 : 160;
        const minorDivs = Math.min(Math.round(fineSpan / step), 160);
        const minorGrid = new THREE.GridHelper(fineSpan, minorDivs, '#202736', '#191f2b');
        minorGrid.position.y = 0.002;
        const minorMat = minorGrid.material as THREE.Material;
        minorMat.transparent = true;
        minorMat.opacity = 0.65;
        gridGroup.add(minorGrid);
      }

      requestRender();
    }

    function attachGizmoIfSelected() {
      const activeMode = drawModeRef.current;
      const volId = selectedIdRef.current;
      const terrId = selectedTerrainIdRef.current;

      if (activeMode !== 'select') {
        transformControls.detach();
        return;
      }

      if (volId) {
        const selEntry = volumeMeshes.get(volId);
        if (selEntry) {
          transformControls.setMode(gizmoModeRef.current);
          if (transformControls.object !== selEntry.mesh) {
            transformControls.attach(selEntry.mesh);
          }
          return;
        }
      }

      if (terrId) {
        const terrEntry = terrainMeshes.get(terrId);
        if (terrEntry) {
          transformControls.setMode(
            gizmoModeRef.current === 'scale' ? 'translate' : gizmoModeRef.current
          );
          if (transformControls.object !== terrEntry.mesh) {
            transformControls.attach(terrEntry.mesh);
          }
          return;
        }
      }

      transformControls.detach();
    }

    function syncVolumes() {
      const list = volumesRef.current;
      const nextIds = new Set(list.map((v) => v.id));
      const activeSelectedId = selectedIdRef.current;

      for (const [id, entry] of volumeMeshes.entries()) {
        if (!nextIds.has(id)) {
          if (transformControls.object === entry.mesh) {
            transformControls.detach();
          }
          volumesGroup.remove(entry.mesh);
          entry.mat.dispose();
          entry.edgeMat.dispose();
          volumeMeshes.delete(id);
        }
      }

      for (const vol of list) {
        const meta = CATEGORY_META[vol.category] ?? CATEGORY_META.solid;
        const isSelected = vol.id === activeSelectedId;
        const opacity = vol.isBlend ? clamp01(vol.blendAlpha ?? DEFAULT_BLEND_ALPHA) : meta.opacity;
        const isTransparent = Boolean(vol.isBlend) || opacity < 0.999;

        let entry = volumeMeshes.get(vol.id);
        if (!entry) {
          const mat = new THREE.MeshStandardMaterial({
            color: meta.colorHex,
            roughness: 0.42,
            metalness: 0.14,
            transparent: isTransparent,
            opacity,
            depthWrite: !isTransparent,
          });
          const mesh = new THREE.Mesh(unitCubeGeo, mat);
          mesh.castShadow = !isSoftwareGl;
          mesh.receiveShadow = true;
          mesh.userData.volumeId = vol.id;

          const edgeMat = new THREE.LineBasicMaterial({
            color: meta.edgeHex,
            transparent: true,
            opacity: 0.7,
          });
          const edges = new THREE.LineSegments(unitEdgesGeo, edgeMat);
          mesh.add(edges);
          volumesGroup.add(mesh);

          entry = { mesh, edges, mat, edgeMat };
          volumeMeshes.set(vol.id, entry);
        }

        const { mesh, mat, edgeMat } = entry;
        mesh.position.set(vol.position[0], vol.position[1], vol.position[2]);
        mesh.rotation.set(
          THREE.MathUtils.degToRad(vol.rotation[0]),
          THREE.MathUtils.degToRad(vol.rotation[1]),
          THREE.MathUtils.degToRad(vol.rotation[2]),
          'XYZ'
        );
        mesh.scale.set(vol.scale[0], vol.scale[1], vol.scale[2]);

        applyVolumeMaterialColor(mat.color, meta.colorHex, vol.ambientColor);
        mat.transparent = isTransparent;
        mat.opacity = opacity;
        mat.depthWrite = !isTransparent;
        mat.emissive.set(isSelected ? '#00ff00' : '#000000');
        mat.emissiveIntensity = isSelected ? 0.3 : 0;

        edgeMat.color.set(isSelected ? '#00ff00' : meta.edgeHex);
        edgeMat.opacity = isSelected ? 1 : 0.7;
      }

      attachGizmoIfSelected();
      updateSceneBounds();
      requestRender();
    }

    function syncTerrains() {
      const list = terrainsRef.current;
      const nextIds = new Set(list.map((t) => t.id));
      const activeTerrId = selectedTerrainIdRef.current;
      const mode = drawModeRef.current;

      for (const [id, entry] of terrainMeshes.entries()) {
        if (!nextIds.has(id)) {
          if (transformControls.object === entry.mesh) {
            transformControls.detach();
          }
          terrainsGroup.remove(entry.mesh);
          entry.geo.dispose();
          entry.mat.dispose();
          entry.wireMat.dispose();
          terrainMeshes.delete(id);
        }
      }

      for (const t of list) {
        const isSelected = t.id === activeTerrId;
        const opacity = t.isBlend ? clamp01(t.blendAlpha ?? DEFAULT_BLEND_ALPHA) : 1;
        const isTransparent = Boolean(t.isBlend) && opacity < 0.999;

        let entry = terrainMeshes.get(t.id);
        const topologyChanged =
          !entry ||
          entry.width !== t.width ||
          entry.depth !== t.depth ||
          entry.segmentsX !== t.segmentsX ||
          entry.segmentsZ !== t.segmentsZ;

        if (!entry) {
          const geo = createTerrainBufferGeometry(t);
          const mat = new THREE.MeshStandardMaterial({
            vertexColors: true,
            roughness: TERRAIN_MATERIAL_SPEC.roughness,
            metalness: TERRAIN_MATERIAL_SPEC.metalness,
            side: THREE.DoubleSide,
            transparent: isTransparent,
            opacity,
            depthWrite: !isTransparent,
          });
          const mesh = new THREE.Mesh(geo, mat);
          mesh.castShadow = !isSoftwareGl;
          mesh.receiveShadow = true;
          mesh.userData.terrainId = t.id;

          const wireMat = new THREE.MeshBasicMaterial({
            color: TERRAIN_MATERIAL_SPEC.wireframeOverlayColor,
            wireframe: true,
            transparent: true,
            opacity: 0.25,
            polygonOffset: true,
            polygonOffsetFactor: -1,
            polygonOffsetUnits: -1,
          });
          const wireMesh = new THREE.Mesh(geo, wireMat);
          wireMesh.userData.ignoreRaycast = true;
          mesh.add(wireMesh);
          terrainsGroup.add(mesh);

          entry = {
            mesh,
            wireMesh,
            geo,
            mat,
            wireMat,
            width: t.width,
            depth: t.depth,
            segmentsX: t.segmentsX,
            segmentsZ: t.segmentsZ,
          };
          terrainMeshes.set(t.id, entry);
        } else if (topologyChanged) {
          const nextGeo = createTerrainBufferGeometry(t);
          entry.mesh.geometry = nextGeo;
          entry.wireMesh.geometry = nextGeo;
          entry.geo.dispose();
          entry.geo = nextGeo;
          entry.width = t.width;
          entry.depth = t.depth;
          entry.segmentsX = t.segmentsX;
          entry.segmentsZ = t.segmentsZ;
        }

        entry.mesh.position.set(t.position[0], t.position[1], t.position[2]);
        entry.mesh.rotation.set(
          THREE.MathUtils.degToRad(t.rotation[0]),
          THREE.MathUtils.degToRad(t.rotation[1]),
          THREE.MathUtils.degToRad(t.rotation[2]),
          'XYZ'
        );
        entry.mesh.scale.set(1, 1, 1);

        entry.mat.transparent = isTransparent;
        entry.mat.opacity = opacity;
        entry.mat.depthWrite = !isTransparent;
        entry.mat.emissive.set(isSelected && mode === 'select' ? '#00ff00' : '#000000');
        entry.mat.emissiveIntensity = isSelected && mode === 'select' ? 0.1 : 0;

        const showWire = t.wireframe || (mode === 'sculpt' && (isSelected || list.length === 1));
        entry.wireMesh.visible = showWire;
        entry.wireMat.opacity = t.wireframe ? 0.42 : 0.16;

        updateTerrainGeometryVertices(entry.geo, t);
      }

      attachGizmoIfSelected();
      updateSceneBounds();
      requestRender();
    }

    // TransformControls undo/redo integration for both Volumes and Terrains
    let dragBeforeTransform: VolumeTransform | null = null;
    let dragBeforeTerrain: { position: Vec3; rotation: Vec3 } | null = null;
    let isGizmoDragging = false;
    let lastGizmoDragEndTime = 0;

    const readMeshTransform = (mesh: THREE.Object3D): VolumeTransform => ({
      position: roundVec3([mesh.position.x, mesh.position.y, mesh.position.z], 3),
      rotation: roundVec3(
        [
          THREE.MathUtils.radToDeg(mesh.rotation.x),
          THREE.MathUtils.radToDeg(mesh.rotation.y),
          THREE.MathUtils.radToDeg(mesh.rotation.z),
        ],
        2
      ),
      scale: roundVec3(
        [
          Math.max(0.05, mesh.scale.x),
          Math.max(0.05, mesh.scale.y),
          Math.max(0.05, mesh.scale.z),
        ],
        3
      ),
    });

    transformControls.addEventListener('dragging-changed', (event) => {
      const dragging = Boolean(event.value);
      isGizmoDragging = dragging;
      if (!dragging) {
        lastGizmoDragEndTime = performance.now();
      }
      orbitControls.enabled = !dragging;
      const obj = transformControls.object;
      const volId = obj?.userData?.volumeId as string | undefined;
      const terrId = obj?.userData?.terrainId as string | undefined;

      if (dragging && obj && volId) {
        const current = volumesRef.current.find((v) => v.id === volId);
        dragBeforeTransform = current
          ? {
              position: [...current.position],
              rotation: [...current.rotation],
              scale: [...current.scale],
            }
          : readMeshTransform(obj);
      } else if (!dragging && obj && volId && dragBeforeTransform) {
        const after = readMeshTransform(obj);
        obj.scale.set(after.scale[0], after.scale[1], after.scale[2]);
        const changed =
          dragBeforeTransform.position.some((v, i) => v !== after.position[i]) ||
          dragBeforeTransform.rotation.some((v, i) => v !== after.rotation[i]) ||
          dragBeforeTransform.scale.some((v, i) => v !== after.scale[i]);
        if (changed) {
          callbacksRef.current.onCommitTransform(volId, dragBeforeTransform, after);
        }
        dragBeforeTransform = null;
      } else if (dragging && obj && terrId) {
        const current = terrainsRef.current.find((t) => t.id === terrId);
        const live = readMeshTransform(obj);
        dragBeforeTerrain = current
          ? { position: [...current.position], rotation: [...current.rotation] }
          : { position: live.position, rotation: live.rotation };
      } else if (!dragging && obj && terrId && dragBeforeTerrain) {
        const after = readMeshTransform(obj);
        const changed =
          dragBeforeTerrain.position.some((v, i) => v !== after.position[i]) ||
          dragBeforeTerrain.rotation.some((v, i) => v !== after.rotation[i]);
        if (changed) {
          callbacksRef.current.onCommitTerrainTransform(
            terrId,
            dragBeforeTerrain.position,
            dragBeforeTerrain.rotation,
            after.position,
            after.rotation
          );
        }
        dragBeforeTerrain = null;
      }
      requestRender();
    });

    transformControls.addEventListener('objectChange', () => {
      const obj = transformControls.object;
      const volId = obj?.userData?.volumeId as string | undefined;
      const terrId = obj?.userData?.terrainId as string | undefined;
      if (isGizmoDragging && obj && volId) {
        const live = readMeshTransform(obj);
        callbacksRef.current.onLiveTransform(volId, live);
      } else if (isGizmoDragging && obj && terrId) {
        const live = readMeshTransform(obj);
        callbacksRef.current.onLiveTerrainTransform(terrId, live.position, live.rotation);
      }
      requestRender();
    });

    function updateModeControls() {
      const mode = drawModeRef.current;
      const gizmo = gizmoModeRef.current;
      const step = snapStepRef.current;

      transformControls.setMode(
        selectedTerrainIdRef.current && !selectedIdRef.current && gizmo === 'scale'
          ? 'translate'
          : gizmo
      );
      if (step > 0) {
        transformControls.setTranslationSnap(step);
        transformControls.setRotationSnap(THREE.MathUtils.degToRad(15));
        transformControls.setScaleSnap(Math.min(step, 0.5));
      } else {
        transformControls.setTranslationSnap(null);
        transformControls.setRotationSnap(null);
        transformControls.setScaleSnap(null);
      }

      if (mode === 'drag' || mode === 'sculpt') {
        orbitControls.mouseButtons = {
          LEFT: null as unknown as THREE.MOUSE,
          MIDDLE: THREE.MOUSE.PAN,
          RIGHT: THREE.MOUSE.ROTATE,
        };
        orbitControls.touches = {
          ONE: null as unknown as THREE.TOUCH,
          TWO: THREE.TOUCH.DOLLY_PAN,
        };
      } else {
        orbitControls.mouseButtons = {
          LEFT: THREE.MOUSE.ROTATE,
          MIDDLE: THREE.MOUSE.DOLLY,
          RIGHT: THREE.MOUSE.PAN,
        };
        orbitControls.touches = {
          ONE: THREE.TOUCH.ROTATE,
          TWO: THREE.TOUCH.DOLLY_PAN,
        };
      }

      attachGizmoIfSelected();
      updateGhost();
      syncTerrains();
      requestRender();
    }

    const raycaster = new THREE.Raycaster();
    const pointerNdc = new THREE.Vector2();
    let pointerInside = false;
    let lastHoverTargetPos: Vec3 | null = null;
    let lastHoverTargetVolId: string | null = null;
    let lastBrushHit: { terrainId: string; point: THREE.Vector3 } | null = null;

    let isDrawingDrag = false;
    let strokePlane: THREE.Plane | null = null;
    let strokePendingVolumes: Omit<BlockingVolume, 'id' | 'name'>[] = [];
    const strokeCellKeys = new Set<string>();

    // Sculpt stroke session state
    let isSculpting = false;
    let sculptTerrainId: string | null = null;
    let sculptBeforeHeights: number[] = [];
    let sculptLiveHeights: number[] = [];
    let sculptModified = false;
    let sculptFlattenHeight: number | undefined = undefined;

    let pointerDownScreen = { x: 0, y: 0 };
    let lastMoveStamp = 0;

    function updateGhostAppearance() {
      const cfg = configRef.current;
      const meta = CATEGORY_META[cfg.category] ?? CATEGORY_META.solid;
      applyVolumeMaterialColor(ghostMat.color, meta.colorHex, cfg.ambientColor);
      ghostMat.opacity = cfg.isBlend
        ? Math.max(0.16, Math.min(0.65, clamp01(cfg.blendAlpha) * 0.75))
        : 0.34;
      ghostEdgeMat.color.set(meta.edgeHex);
      ghostMesh.rotation.set(
        THREE.MathUtils.degToRad(cfg.rotation[0]),
        THREE.MathUtils.degToRad(cfg.rotation[1]),
        THREE.MathUtils.degToRad(cfg.rotation[2]),
        'XYZ'
      );
      ghostMesh.scale.set(cfg.scale[0], cfg.scale[1], cfg.scale[2]);
      ghostEdges.rotation.copy(ghostMesh.rotation);
      ghostEdges.scale.copy(ghostMesh.scale);
    }

    function updateGhost() {
      const mode = drawModeRef.current;
      updateGhostAppearance();
      const canShowPlaceGhost =
        pointerInside &&
        !isGizmoDragging &&
        (mode === 'click' || mode === 'drag' || (mode === 'hover' && !hoverPausedRef.current));

      if (!canShowPlaceGhost || !lastHoverTargetPos) {
        ghostGroup.visible = false;
      } else {
        ghostGroup.visible = true;
        ghostGroup.position.set(
          lastHoverTargetPos[0],
          lastHoverTargetPos[1],
          lastHoverTargetPos[2]
        );
      }

      if (mode === 'sculpt' && pointerInside && lastBrushHit) {
        const radius = Math.max(0.5, terrainBrushRef.current.radius);
        sculptBrushGroup.visible = true;
        sculptBrushGroup.position.set(
          lastBrushHit.point.x,
          lastBrushHit.point.y + 0.08,
          lastBrushHit.point.z
        );
        brushRingMesh.scale.set(radius, 1, radius);
        brushCenterMesh.scale.setScalar(Math.max(1, radius * 0.08));
      } else {
        sculptBrushGroup.visible = false;
      }

      for (const [id, entry] of volumeMeshes.entries()) {
        if (mode === 'erase' && id === lastHoverTargetVolId) {
          entry.mat.emissive.set('#ef4444');
          entry.mat.emissiveIntensity = 0.45;
          entry.edgeMat.color.set('#fca5a5');
        } else if (id !== selectedIdRef.current) {
          const vol = volumesRef.current.find((v) => v.id === id);
          if (vol) {
            const meta = CATEGORY_META[vol.category];
            entry.mat.emissive.set('#000000');
            entry.mat.emissiveIntensity = 0;
            entry.edgeMat.color.set(meta.edgeHex);
          }
        }
      }
      requestRender();
    }

    function raycastTerrainSurface(
      clientX: number,
      clientY: number,
      preferredTerrainId?: string | null
    ): { terrainId: string; point: THREE.Vector3 } | null {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNdc, camera);

      const targets: THREE.Object3D[] = [];
      if (preferredTerrainId && terrainMeshes.has(preferredTerrainId)) {
        targets.push(terrainMeshes.get(preferredTerrainId)!.mesh);
      } else {
        for (const entry of terrainMeshes.values()) {
          targets.push(entry.mesh);
        }
      }

      if (targets.length === 0) return null;
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length === 0) return null;
      const tid = hits[0].object.userData.terrainId as string;
      return { terrainId: tid, point: hits[0].point.clone() };
    }

    function computeRaycastTarget(
      clientX: number,
      clientY: number,
      planeOverride: THREE.Plane | null = null
    ): {
      placementPos: Vec3 | null;
      hitVolumeId: string | null;
      hitTerrainId: string | null;
      hitYPlane: number | null;
    } {
      const rect = renderer.domElement.getBoundingClientRect();
      pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
      pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;

      raycaster.setFromCamera(pointerNdc, camera);
      const mode = drawModeRef.current;
      const cfg = configRef.current;
      const step = snapStepRef.current;

      if (planeOverride) {
        const hitPt = new THREE.Vector3();
        if (raycaster.ray.intersectPlane(planeOverride, hitPt)) {
          const sx = step > 0 ? Math.round(hitPt.x / step) * step : hitPt.x;
          const sz = step > 0 ? Math.round(hitPt.z / step) * step : hitPt.z;
          const pos = computeGroundPlacementPosition(_vec3.set(sx, 0, sz), cfg, step);
          const planeY = -planeOverride.constant;
          pos[1] = Number((pos[1] + planeY).toFixed(3));
          return { placementPos: pos, hitVolumeId: null, hitTerrainId: null, hitYPlane: planeY };
        }
        return { placementPos: null, hitVolumeId: null, hitTerrainId: null, hitYPlane: null };
      }

      const meshTargets: THREE.Object3D[] = [];
      for (const entry of volumeMeshes.values()) {
        meshTargets.push(entry.mesh);
      }
      const terrTargets: THREE.Object3D[] = [];
      for (const entry of terrainMeshes.values()) {
        terrTargets.push(entry.mesh);
      }

      if (mode === 'erase') {
        const hits = raycaster.intersectObjects(meshTargets, false);
        if (hits.length > 0) {
          const volId = hits[0].object.userData.volumeId as string;
          return { placementPos: null, hitVolumeId: volId, hitTerrainId: null, hitYPlane: null };
        }
        return { placementPos: null, hitVolumeId: null, hitTerrainId: null, hitYPlane: null };
      }

      if (mode === 'select') {
        const hits = raycaster.intersectObjects([...meshTargets, ...terrTargets], false);
        if (hits.length > 0) {
          const obj = hits[0].object;
          if (obj.userData.volumeId) {
            return {
              placementPos: null,
              hitVolumeId: obj.userData.volumeId as string,
              hitTerrainId: null,
              hitYPlane: null,
            };
          }
          if (obj.userData.terrainId) {
            return {
              placementPos: null,
              hitVolumeId: null,
              hitTerrainId: obj.userData.terrainId as string,
              hitYPlane: null,
            };
          }
        }
        return { placementPos: null, hitVolumeId: null, hitTerrainId: null, hitYPlane: null };
      }

      // Placement modes: raycast cubes + terrains + ground plane
      const targets = [...meshTargets, ...terrTargets, groundMesh];
      const hits = raycaster.intersectObjects(targets, false);
      if (hits.length === 0) {
        return { placementPos: null, hitVolumeId: null, hitTerrainId: null, hitYPlane: null };
      }

      const first = hits[0];
      if (first.object === groundMesh || first.object.userData.terrainId) {
        const hitPt =
          first.object === groundMesh
            ? _vec3.set(first.point.x, 0, first.point.z)
            : first.point;
        const pos = computeGroundPlacementPosition(hitPt, cfg, step);
        return {
          placementPos: pos,
          hitVolumeId: null,
          hitTerrainId: (first.object.userData.terrainId as string) || null,
          hitYPlane: hitPt.y,
        };
      }

      const hitVolId = first.object.userData.volumeId as string;
      const hitVol = volumesRef.current.find((v) => v.id === hitVolId);
      if (!hitVol || !first.face) {
        return { placementPos: null, hitVolumeId: hitVolId, hitTerrainId: null, hitYPlane: null };
      }

      _normalMat.getNormalMatrix(first.object.matrixWorld);
      _normal.copy(first.face.normal).applyMatrix3(_normalMat).normalize();

      const pos = computeFacePlacementPosition(hitVol, _normal, cfg, step);
      return { placementPos: pos, hitVolumeId: hitVolId, hitTerrainId: null, hitYPlane: null };
    }

    function tryAddToStroke(pos: Vec3) {
      const cfg = configRef.current;
      const key = getPlacementCellKey(pos, cfg.scale, cfg.rotation);
      if (strokeCellKeys.has(key)) return;

      const alreadyExists = volumesRef.current.some(
        (v) => getPlacementCellKey(v.position, v.scale, v.rotation) === key
      );
      if (alreadyExists) {
        strokeCellKeys.add(key);
        return;
      }

      strokeCellKeys.add(key);
      const item = buildVolumeItemFromConfig(cfg, pos);

      if (drawModeRef.current === 'drag') {
        strokePendingVolumes.push(item);
        callbacksRef.current.onPlaceBatch([item], '__LIVE_STROKE_CHUNK__');
      } else {
        callbacksRef.current.onPlaceBatch([item], 'Move Draw Block');
      }
    }

    const dragStrokePreviewGroup = new THREE.Group();
    scene.add(dragStrokePreviewGroup);

    function clearDragStrokePreviews() {
      while (dragStrokePreviewGroup.children.length > 0) {
        const child = dragStrokePreviewGroup.children[0] as THREE.Mesh;
        dragStrokePreviewGroup.remove(child);
        if (child.material) {
          (child.material as THREE.Material).dispose();
        }
      }
    }

    function addDragStrokePreviewMesh(item: Omit<BlockingVolume, 'id' | 'name'>) {
      const meta = CATEGORY_META[item.category] ?? CATEGORY_META.solid;
      const mat = new THREE.MeshStandardMaterial({
        color: meta.colorHex,
        roughness: 0.42,
        metalness: 0.14,
        transparent: true,
        opacity: item.isBlend ? Math.max(0.16, clamp01(item.blendAlpha)) : 0.85,
      });
      applyVolumeMaterialColor(mat.color, meta.colorHex, item.ambientColor);
      const mesh = new THREE.Mesh(unitCubeGeo, mat);
      mesh.position.set(item.position[0], item.position[1], item.position[2]);
      mesh.rotation.set(
        THREE.MathUtils.degToRad(item.rotation[0]),
        THREE.MathUtils.degToRad(item.rotation[1]),
        THREE.MathUtils.degToRad(item.rotation[2]),
        'XYZ'
      );
      mesh.scale.set(item.scale[0], item.scale[1], item.scale[2]);
      const edgeMat = new THREE.LineBasicMaterial({ color: '#00ff00' });
      const edges = new THREE.LineSegments(unitEdgesGeo, edgeMat);
      mesh.add(edges);
      dragStrokePreviewGroup.add(mesh);
      requestRender();
    }

    function applyLiveSculptDab(terrainId: string, hitPoint: THREE.Vector3) {
      const terrain = terrainsRef.current.find((t) => t.id === terrainId);
      const entry = terrainMeshes.get(terrainId);
      if (!terrain || !entry) return;
      const { modified } = applyTerrainBrushStroke(
        terrain,
        sculptLiveHeights,
        hitPoint,
        terrainBrushRef.current,
        sculptFlattenHeight
      );
      if (modified) {
        sculptModified = true;
        updateTerrainGeometryVertices(entry.geo, terrain, sculptLiveHeights);
        requestRender();
      }
    }

    const onPointerEnter = () => {
      pointerInside = true;
    };

    const onPointerLeave = () => {
      pointerInside = false;
      lastHoverTargetPos = null;
      lastHoverTargetVolId = null;
      lastBrushHit = null;
      updateGhost();
    };

    const onPointerDown = (e: PointerEvent) => {
      if (isGizmoDragging) return;
      pointerDownScreen = { x: e.clientX, y: e.clientY };

      if (e.button === 0 && drawModeRef.current === 'sculpt') {
        const hit = raycastTerrainSurface(e.clientX, e.clientY, selectedTerrainIdRef.current);
        const fallbackHit = hit ?? raycastTerrainSurface(e.clientX, e.clientY, null);
        if (fallbackHit) {
          const targetTerrain = terrainsRef.current.find((t) => t.id === fallbackHit.terrainId);
          if (targetTerrain) {
            if (selectedTerrainIdRef.current !== targetTerrain.id) {
              callbacksRef.current.onSelectTerrain(targetTerrain.id);
            }
            isSculpting = true;
            sculptTerrainId = targetTerrain.id;
            sculptBeforeHeights = [...targetTerrain.heights];
            sculptLiveHeights = [...targetTerrain.heights];
            sculptModified = false;
            sculptFlattenHeight =
              terrainBrushRef.current.tool === 'flatten' ? fallbackHit.point.y : undefined;
            lastBrushHit = fallbackHit;
            applyLiveSculptDab(targetTerrain.id, fallbackHit.point);
            updateGhost();
          }
        }
        return;
      }

      if (e.button === 0 && drawModeRef.current === 'drag') {
        isDrawingDrag = true;
        strokePendingVolumes = [];
        strokeCellKeys.clear();
        clearDragStrokePreviews();

        const res = computeRaycastTarget(e.clientX, e.clientY, null);
        const hitY = res.hitYPlane !== null ? res.hitYPlane : 0;
        strokePlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -hitY);

        if (res.placementPos) {
          const cfg = configRef.current;
          const key = getPlacementCellKey(res.placementPos, cfg.scale, cfg.rotation);
          const alreadyExists = volumesRef.current.some(
            (v) => getPlacementCellKey(v.position, v.scale, v.rotation) === key
          );
          if (!alreadyExists) {
            strokeCellKeys.add(key);
            const item = buildVolumeItemFromConfig(cfg, res.placementPos);
            strokePendingVolumes.push(item);
            addDragStrokePreviewMesh(item);
          }
        }
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      const now = performance.now();
      if (now - lastMoveStamp < 18) return;
      lastMoveStamp = now;

      pointerInside = true;
      if (isGizmoDragging) return;

      const mode = drawModeRef.current;

      if (mode === 'sculpt') {
        const hit = raycastTerrainSurface(
          e.clientX,
          e.clientY,
          isSculpting ? sculptTerrainId : null
        );
        lastBrushHit = hit;
        if (isSculpting && sculptTerrainId && hit) {
          applyLiveSculptDab(sculptTerrainId, hit.point);
        }
        updateGhost();
        return;
      }

      const activePlane = isDrawingDrag && mode === 'drag' ? strokePlane : null;
      const res = computeRaycastTarget(e.clientX, e.clientY, activePlane);
      lastHoverTargetPos = res.placementPos;
      lastHoverTargetVolId = res.hitVolumeId;
      updateGhost();

      if (isDrawingDrag && mode === 'drag' && res.placementPos) {
        const cfg = configRef.current;
        const key = getPlacementCellKey(res.placementPos, cfg.scale, cfg.rotation);
        if (!strokeCellKeys.has(key)) {
          const alreadyExists = volumesRef.current.some(
            (v) => getPlacementCellKey(v.position, v.scale, v.rotation) === key
          );
          strokeCellKeys.add(key);
          if (!alreadyExists) {
            const item = buildVolumeItemFromConfig(cfg, res.placementPos);
            strokePendingVolumes.push(item);
            addDragStrokePreviewMesh(item);
          }
        }
      }

      if (mode === 'hover' && !hoverPausedRef.current && e.buttons === 0) {
        const groundPlaneOnly = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
        const groundRes = computeRaycastTarget(e.clientX, e.clientY, groundPlaneOnly);
        if (groundRes.placementPos) {
          lastHoverTargetPos = groundRes.placementPos;
          updateGhost();
          tryAddToStroke(groundRes.placementPos);
        }
      }
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button !== 0) return;

      if (isSculpting) {
        isSculpting = false;
        const tid = sculptTerrainId;
        const modified = sculptModified;
        const beforeH = sculptBeforeHeights;
        const afterH = sculptLiveHeights;
        sculptTerrainId = null;
        sculptFlattenHeight = undefined;
        if (tid && modified) {
          const tName = terrainsRef.current.find((t) => t.id === tid)?.name ?? 'Terrain';
          const toolName = terrainBrushRef.current.tool;
          callbacksRef.current.onCommitTerrainSculpt(
            tid,
            beforeH,
            afterH,
            `Sculpt ${toolName} (${tName})`
          );
        }
        return;
      }

      if (isDrawingDrag) {
        isDrawingDrag = false;
        strokePlane = null;
        clearDragStrokePreviews();
        if (strokePendingVolumes.length > 0) {
          const count = strokePendingVolumes.length;
          callbacksRef.current.onPlaceBatch(
            strokePendingVolumes,
            count === 1 ? 'Place Block' : `Draw ${count} Blocks`
          );
          strokePendingVolumes = [];
        }
        strokeCellKeys.clear();
        return;
      }

      if (
        isGizmoDragging ||
        transformControls.axis !== null ||
        performance.now() - lastGizmoDragEndTime < 80
      ) {
        return;
      }

      const dx = e.clientX - pointerDownScreen.x;
      const dy = e.clientY - pointerDownScreen.y;
      const movedPx = Math.hypot(dx, dy);
      const tapThreshold = e.pointerType === 'touch' ? 12 : 5;
      if (movedPx > tapThreshold) return;

      const mode = drawModeRef.current;
      const res = computeRaycastTarget(e.clientX, e.clientY, null);

      if (mode === 'click') {
        if (e.shiftKey && res.hitVolumeId) {
          callbacksRef.current.onDeleteVolume(res.hitVolumeId);
          return;
        }
        if (res.placementPos) {
          const cfg = configRef.current;
          callbacksRef.current.onPlaceBatch(
            [buildVolumeItemFromConfig(cfg, res.placementPos)],
            'Place Block'
          );
        }
      } else if (mode === 'select') {
        if (res.hitVolumeId) {
          callbacksRef.current.onSelectVolume(res.hitVolumeId);
        } else if (res.hitTerrainId) {
          callbacksRef.current.onSelectTerrain(res.hitTerrainId);
        } else {
          callbacksRef.current.onSelectVolume(null);
        }
      } else if (mode === 'erase') {
        if (res.hitVolumeId) {
          callbacksRef.current.onDeleteVolume(res.hitVolumeId);
        }
      }
    };

    const el = renderer.domElement;
    el.addEventListener('pointerenter', onPointerEnter);
    el.addEventListener('pointerleave', onPointerLeave);
    el.addEventListener('pointerdown', onPointerDown);
    el.addEventListener('pointermove', onPointerMove);
    el.addEventListener('pointerup', onPointerUp);

    const onResize = () => {
      if (!container || disposed) return;
      const w = container.clientWidth || window.innerWidth;
      const h = container.clientHeight || window.innerHeight;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };
    window.addEventListener('resize', onResize);

    function animateToPreset(preset: CameraPreset) {
      const camScale = Math.max(1, currentSceneHalfExtent / 110);
      _targetCtrlPos.set(0, 2, 0);
      if (preset === 'perspective') {
        _targetCamPos.set(74 * camScale, 58 * camScale, 86 * camScale);
      } else if (preset === 'top') {
        _targetCamPos.set(0, 155 * camScale, 0.01 * camScale);
        _targetCtrlPos.set(0, 0, 0);
      } else if (preset === 'front') {
        _targetCamPos.set(0, 32 * camScale, 118 * camScale);
      } else if (preset === 'iso') {
        _targetCamPos.set(-86 * camScale, 68 * camScale, 86 * camScale);
      }
      camTransitionActive = true;
      lastTime = performance.now();
      requestRender();
    }

    sceneSyncRef.current = {
      syncVolumes,
      syncTerrains,
      updateGrid,
      updateModeControls,
      updateGhost,
      animateToPreset,
    };

    updateGrid();
    syncVolumes();
    syncTerrains();
    updateModeControls();

    if (!isSoftwareGl) {
      renderer.compile(scene, camera);
    }
    requestRender();

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      window.removeEventListener('resize', onResize);
      el.removeEventListener('pointerenter', onPointerEnter);
      el.removeEventListener('pointerleave', onPointerLeave);
      el.removeEventListener('pointerdown', onPointerDown);
      el.removeEventListener('pointermove', onPointerMove);
      el.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('webglcontextlost', handleContextLost);
      el.removeEventListener('webglcontextrestored', handleContextRestored);

      transformControls.dispose();
      orbitControls.dispose();
      unitCubeGeo.dispose();
      unitEdgesGeo.dispose();
      groundGeo.dispose();
      groundMat.dispose();
      ghostMat.dispose();
      ghostEdgeMat.dispose();
      brushRingGeo.dispose();
      brushCenterGeo.dispose();
      brushRingMat.dispose();
      envTarget.dispose();

      for (const entry of volumeMeshes.values()) {
        entry.mat.dispose();
        entry.edgeMat.dispose();
      }
      volumeMeshes.clear();

      for (const entry of terrainMeshes.values()) {
        entry.geo.dispose();
        entry.mat.dispose();
        entry.wireMat.dispose();
      }
      terrainMeshes.clear();

      renderer.dispose();
      if (el.parentNode === container) {
        container.removeChild(el);
      }
    };
  }, []);

  useEffect(() => {
    sceneSyncRef.current?.syncVolumes();
  }, [volumes, selectedId]);

  useEffect(() => {
    sceneSyncRef.current?.syncTerrains();
  }, [terrains, selectedTerrainId]);

  useEffect(() => {
    sceneSyncRef.current?.updateGrid();
    sceneSyncRef.current?.updateModeControls();
  }, [snapStep, showGrid]);

  useEffect(() => {
    sceneSyncRef.current?.updateModeControls();
  }, [drawMode, gizmoMode, hoverDrawPaused, selectedId, selectedTerrainId]);

  useEffect(() => {
    sceneSyncRef.current?.updateGhost();
  }, [placementConfig, terrainBrush]);

  useEffect(() => {
    if (cameraPresetRequest) {
      sceneSyncRef.current?.animateToPreset(cameraPresetRequest.preset);
    }
  }, [cameraPresetRequest]);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#0e1015]">
      <div
        ref={mountRef}
        className="w-full h-full cursor-crosshair"
        aria-label="3D Blocking Volume & Terrain Viewport"
      />
      {contextLost && (
        <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#0e1015]/95 text-center p-6">
          <p className="text-base font-semibold text-slate-100">
            WebGL rendering context was interrupted
          </p>
          <p className="mt-1 text-sm text-slate-400 max-w-md">
            Your browser temporarily suspended GPU resources. Restore or reload the page to resume editing.
          </p>
        </div>
      )}
    </div>
  );
};
