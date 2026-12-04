import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Viewport3D } from './components/Viewport3D';
import { TopBar } from './components/TopBar';
import { ToolDock } from './components/ToolDock';
import { InspectorPanel } from './components/InspectorPanel';
import { JsonModal } from './components/JsonModal';
import { AddTerrainModal } from './components/AddTerrainModal';
import { ScaleMapModal, ScaleWholeMapOptions } from './components/ScaleMapModal';
import { useHistory } from './hooks/useHistory';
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
  VolumeCategory,
  VolumeTransform,
} from './types/volume';
import {
  clamp01,
  cloneTerrain,
  DEFAULT_AMBIENT_COLOR,
  DEFAULT_BLEND_ALPHA,
  DEFAULT_IS_BLEND,
  DEFAULT_PHYSICS,
  isAssetCategory,
  normalizePhysics,
  normalizeTerrain,
  normalizeVolume,
  resolveAssetPathsOnCategoryChange,
  roundNum,
  roundVec3,
} from './utils/snap';
import {
  ArenaPresetMeta,
  createQuakeIronCitadel,
} from './utils/mapGenerators';
import {
  createCustomFlatTerrain,
  TERRAIN_MAX_HEIGHT_SCALE,
  TERRAIN_MAX_SIZE,
  TERRAIN_MIN_SIZE,
  TerrainPresetMeta,
} from './utils/terrainGenerators';

const STORAGE_KEY = 'volumeforge_map_v2';
const TERRAINS_STORAGE_KEY = 'thebeastblock_terrains_v1';

function loadInitialVolumes(): BlockingVolume[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((v, i) => normalizeVolume(v, i));
      }
    }
  } catch {
    // Fallback to Quake Iron Citadel
  }
  return createQuakeIronCitadel();
}

function loadInitialTerrains(): TerrainMesh[] {
  try {
    const raw = localStorage.getItem(TERRAINS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        return parsed.map((t, i) => normalizeTerrain(t, i));
      }
    }
  } catch {
    // Ignore parse error
  }
  return [];
}

function snapshotVolumes(list: BlockingVolume[]): BlockingVolume[] {
  return list.map((v) => ({
    ...v,
    position: [...v.position] as Vec3,
    rotation: [...v.rotation] as Vec3,
    scale: [...v.scale] as Vec3,
    ambientColor: [...v.ambientColor] as Vec3,
    physics: { ...v.physics },
  }));
}

export default function App() {
  const [volumes, setVolumes] = useState<BlockingVolume[]>(loadInitialVolumes);
  const [terrains, setTerrains] = useState<TerrainMesh[]>(loadInitialTerrains);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [selectedTerrainId, setSelectedTerrainId] = useState<string | null>(() =>
    loadInitialTerrains()[0]?.id ?? null
  );
  const [drawMode, setDrawMode] = useState<DrawMode>('click');
  const [gizmoMode, setGizmoMode] = useState<GizmoMode>('translate');
  const [snapStep, setSnapStep] = useState<SnapStep>(1);
  const [showGrid, setShowGrid] = useState(true);
  const [hoverDrawPaused, setHoverDrawPaused] = useState(false);

  const [placementConfig, setPlacementConfig] = useState<PlacementConfig>({
    positionOffset: [0, 0, 0],
    rotation: [0, 0, 0],
    scale: [1, 1, 1],
    category: 'solid',
    ambientColor: [...DEFAULT_AMBIENT_COLOR],
    isBlend: DEFAULT_IS_BLEND,
    blendAlpha: DEFAULT_BLEND_ALPHA,
    filePath: '',
    texPath: '',
    physics: { ...DEFAULT_PHYSICS },
  });

  const [terrainBrush, setTerrainBrush] = useState<TerrainBrushConfig>({
    tool: 'raise',
    radius: 12,
    strength: 0.75,
    flattenTarget: 0,
  });

  const [hudCollapsed, setHudCollapsed] = useState(false);
  const [inspectorOpen, setInspectorOpen] = useState(() =>
    typeof window !== 'undefined' ? window.innerWidth >= 768 : true
  );
  const [inspectorTab, setInspectorTab] = useState<'config' | 'selected' | 'terrain' | 'history'>(
    'config'
  );
  const [jsonModalOpen, setJsonModalOpen] = useState(false);
  const [addTerrainModalOpen, setAddTerrainModalOpen] = useState(false);
  const [scaleMapModalOpen, setScaleMapModalOpen] = useState(false);
  const [cameraPresetRequest, setCameraPresetRequest] = useState<{
    preset: CameraPreset;
    seq: number;
  } | null>(null);

  const nextIndexRef = useRef(volumes.length + 1);
  const nextTerrainIndexRef = useRef(terrains.length + 1);
  const { undoStack, redoStack, canUndo, canRedo, pushAction, undo, redo } = useHistory();

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(volumes));
    } catch {
      // Ignore storage quota errors
    }
  }, [volumes]);

  useEffect(() => {
    try {
      localStorage.setItem(TERRAINS_STORAGE_KEY, JSON.stringify(terrains));
    } catch {
      // Ignore storage quota errors
    }
  }, [terrains]);

  const selectedVolume = useMemo(
    () => volumes.find((v) => v.id === selectedId) ?? null,
    [volumes, selectedId]
  );

  const selectedTerrain = useMemo(
    () => terrains.find((t) => t.id === selectedTerrainId) ?? terrains[0] ?? null,
    [terrains, selectedTerrainId]
  );

  const handleSelectVolume = useCallback((id: string | null) => {
    setSelectedId(id);
    if (id) {
      setSelectedTerrainId(null);
      setInspectorTab('selected');
    }
  }, []);

  const handleSelectTerrain = useCallback((id: string | null) => {
    setSelectedTerrainId(id);
    if (id) {
      setSelectedId(null);
      setInspectorTab('terrain');
    }
  }, []);

  const handlePlaceBatch = useCallback(
    (items: Omit<BlockingVolume, 'id' | 'name'>[], label?: string) => {
      if (items.length === 0) return;
      const stamp = Date.now().toString(36);
      const created: BlockingVolume[] = items.map((item, idx) => {
        const num = nextIndexRef.current++;
        const amb = item.ambientColor ?? DEFAULT_AMBIENT_COLOR;
        const resolvedPaths = resolveAssetPathsOnCategoryChange(
          item.category,
          item.filePath ?? '',
          item.texPath ?? ''
        );
        return {
          id: `vol_${stamp}_${num}_${idx}`,
          name: `Block ${String(num).padStart(2, '0')}`,
          category: item.category,
          position: roundVec3(item.position, 3),
          rotation: roundVec3(item.rotation, 2),
          scale: roundVec3(item.scale, 3),
          ambientColor: [
            roundNum(clamp01(amb[0]), 3),
            roundNum(clamp01(amb[1]), 3),
            roundNum(clamp01(amb[2]), 3),
          ],
          isBlend: Boolean(item.isBlend),
          blendAlpha: roundNum(clamp01(item.blendAlpha ?? DEFAULT_BLEND_ALPHA), 3),
          filePath: resolvedPaths.filePath,
          texPath: resolvedPaths.texPath,
          physics: normalizePhysics(item.physics),
        };
      });

      setVolumes((prev) => [...prev, ...created]);
      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'place',
        label:
          label && label !== '__LIVE_STROKE_CHUNK__'
            ? label
            : created.length === 1
              ? `Place ${created[0].name}`
              : `Place ${created.length} Blocks`,
        timestamp: Date.now(),
        volumes: created,
      });
    },
    [pushAction]
  );

  const handleDeleteVolume = useCallback(
    (id: string) => {
      const target = volumes.find((v) => v.id === id);
      if (!target) return;
      setVolumes((prev) => prev.filter((v) => v.id !== id));
      if (selectedId === id) {
        setSelectedId(null);
      }
      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'delete',
        label: `Delete ${target.name}`,
        timestamp: Date.now(),
        volumes: [target],
      });
    },
    [volumes, selectedId, pushAction]
  );

  const handleLiveTransform = useCallback((id: string, transform: VolumeTransform) => {
    setVolumes((prev) =>
      prev.map((v) =>
        v.id === id
          ? {
              ...v,
              position: transform.position,
              rotation: transform.rotation,
              scale: transform.scale,
            }
          : v
      )
    );
  }, []);

  const handleCommitTransform = useCallback(
    (id: string, before: VolumeTransform, after: VolumeTransform) => {
      const target = volumes.find((v) => v.id === id);
      setVolumes((prev) =>
        prev.map((v) =>
          v.id === id
            ? {
                ...v,
                position: after.position,
                rotation: after.rotation,
                scale: after.scale,
              }
            : v
        )
      );
      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'transform',
        label: `Transform ${target?.name ?? id}`,
        timestamp: Date.now(),
        volumeId: id,
        before,
        after,
      });
    },
    [volumes, pushAction]
  );

  const handleUpdateSelectedCategory = useCallback(
    (id: string, before: VolumeCategory, after: VolumeCategory) => {
      const target = volumes.find((v) => v.id === id);
      if (!target) {
        setVolumes((prev) =>
          prev.map((v) => (v.id === id ? { ...v, category: after } : v))
        );
        pushAction({
          id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: 'category',
          label: `Type ${id} (${after})`,
          timestamp: Date.now(),
          volumeId: id,
          before,
          after,
        });
        return;
      }

      if (isAssetCategory(before) || isAssetCategory(after)) {
        const resolved = resolveAssetPathsOnCategoryChange(
          after,
          target.filePath ?? '',
          target.texPath ?? ''
        );
        const beforePatch: Partial<BlockingVolume> = {
          category: before,
          filePath: target.filePath ?? '',
          texPath: target.texPath ?? '',
        };
        const afterPatch: Partial<BlockingVolume> = {
          category: after,
          filePath: resolved.filePath,
          texPath: resolved.texPath,
        };
        setVolumes((prev) =>
          prev.map((v) => (v.id === id ? { ...v, ...afterPatch } : v))
        );
        pushAction({
          id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          type: 'properties',
          label: `Type ${target.name} (${after})`,
          timestamp: Date.now(),
          volumeId: id,
          before: beforePatch,
          after: afterPatch,
        });
        return;
      }

      setVolumes((prev) =>
        prev.map((v) => (v.id === id ? { ...v, category: after } : v))
      );
      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'category',
        label: `Type ${target.name} (${after})`,
        timestamp: Date.now(),
        volumeId: id,
        before,
        after,
      });
    },
    [volumes, pushAction]
  );

  const handleUpdateSelectedProperties = useCallback(
    (
      id: string,
      before: Partial<BlockingVolume>,
      after: Partial<BlockingVolume>,
      label?: string
    ) => {
      const target = volumes.find((v) => v.id === id);
      setVolumes((prev) =>
        prev.map((v) => (v.id === id ? { ...v, ...after } : v))
      );
      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'properties',
        label: label ?? `Update ${target?.name ?? id}`,
        timestamp: Date.now(),
        volumeId: id,
        before,
        after,
      });
    },
    [volumes, pushAction]
  );

  const handleDuplicateSelected = useCallback(
    (vol: BlockingVolume) => {
      const offset = snapStep > 0 ? snapStep : 1;
      handlePlaceBatch(
        [
          {
            category: vol.category,
            position: [vol.position[0] + offset, vol.position[1], vol.position[2]],
            rotation: [...vol.rotation],
            scale: [...vol.scale],
            ambientColor: [...vol.ambientColor],
            isBlend: vol.isBlend,
            blendAlpha: vol.blendAlpha,
            filePath: vol.filePath ?? '',
            texPath: vol.texPath ?? '',
            physics: { ...vol.physics },
          },
        ],
        `Duplicate ${vol.name}`
      );
    },
    [handlePlaceBatch, snapStep]
  );

  // Terrain Actions
  const handleAddTerrainPreset = useCallback(
    (preset: TerrainPresetMeta) => {
      const idx = nextTerrainIndexRef.current++;
      const terrain = preset.build(idx);
      setTerrains((prev) => [...prev, terrain]);
      setSelectedId(null);
      setSelectedTerrainId(terrain.id);
      setInspectorTab('terrain');
      setInspectorOpen(true);
      setDrawMode('sculpt');
      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'terrainAdd',
        label: `Add ${terrain.name}`,
        timestamp: Date.now(),
        terrain: cloneTerrain(terrain),
      });
    },
    [pushAction]
  );

  const handleAddCustomFlatTerrain = useCallback(
    (params: {
      name: string;
      width: number;
      depth: number;
      segmentsX: number;
      segmentsZ: number;
      baseHeight: number;
    }) => {
      const idx = nextTerrainIndexRef.current++;
      const terrain = createCustomFlatTerrain({
        ...params,
        idx,
      });
      setTerrains((prev) => [...prev, terrain]);
      setSelectedId(null);
      setSelectedTerrainId(terrain.id);
      setInspectorTab('terrain');
      setInspectorOpen(true);
      setDrawMode('sculpt');
      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'terrainAdd',
        label: `Add ${terrain.name} (${terrain.width}×${terrain.depth})`,
        timestamp: Date.now(),
        terrain: cloneTerrain(terrain),
      });
      if (Math.max(terrain.width, terrain.depth) >= 180) {
        setCameraPresetRequest((prev) => ({
          preset: 'perspective',
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
    },
    [pushAction]
  );

  const handleScaleWholeMap = useCallback(
    ({ factor, scaleHeights, scaleVolumes }: ScaleWholeMapOptions) => {
      const k = Math.min(100, Math.max(0.05, Number(factor) || 1));
      if (Math.abs(k - 1) < 1e-4) return;
      if (terrains.length === 0 && (!scaleVolumes || volumes.length === 0)) return;

      const beforeVolumes = snapshotVolumes(volumes);
      const beforeTerrains = terrains.map(cloneTerrain);

      const afterTerrains = terrains.map((t) => {
        const next = cloneTerrain(t);
        next.width = roundNum(Math.min(TERRAIN_MAX_SIZE, Math.max(TERRAIN_MIN_SIZE, t.width * k)), 2);
        next.depth = roundNum(Math.min(TERRAIN_MAX_SIZE, Math.max(TERRAIN_MIN_SIZE, t.depth * k)), 2);
        next.position = [
          roundNum(t.position[0] * k, 3),
          scaleHeights ? roundNum(t.position[1] * k, 3) : t.position[1],
          roundNum(t.position[2] * k, 3),
        ];
        if (scaleHeights) {
          next.heightScale = roundNum(
            Math.min(TERRAIN_MAX_HEIGHT_SCALE, Math.max(0.05, t.heightScale * k)),
            3
          );
        }
        return next;
      });

      const afterVolumes = scaleVolumes
        ? volumes.map((v) => ({
            ...v,
            position: [
              roundNum(v.position[0] * k, 3),
              scaleHeights ? roundNum(v.position[1] * k, 3) : v.position[1],
              roundNum(v.position[2] * k, 3),
            ] as Vec3,
            rotation: [...v.rotation] as Vec3,
            scale: [
              roundNum(Math.max(0.05, v.scale[0] * k), 3),
              scaleHeights ? roundNum(Math.max(0.05, v.scale[1] * k), 3) : v.scale[1],
              roundNum(Math.max(0.05, v.scale[2] * k), 3),
            ] as Vec3,
            ambientColor: [...v.ambientColor] as Vec3,
            physics: { ...v.physics },
          }))
        : beforeVolumes;

      setTerrains(afterTerrains);
      if (scaleVolumes) {
        setVolumes(afterVolumes);
      }

      setTerrainBrush((b) => ({
        ...b,
        radius: Math.max(2, Math.min(2500, Math.round(b.radius * k))),
      }));

      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'replaceScene',
        label: `Scale Whole Map ×${roundNum(k, 3)}`,
        timestamp: Date.now(),
        beforeVolumes,
        afterVolumes: snapshotVolumes(afterVolumes),
        beforeTerrains,
        afterTerrains: afterTerrains.map(cloneTerrain),
      });

      if (k > 1.25 || k < 0.75) {
        setCameraPresetRequest((prev) => ({
          preset: 'perspective',
          seq: (prev?.seq ?? 0) + 1,
        }));
      }
    },
    [volumes, terrains, pushAction]
  );

  const handleUpdateTerrain = useCallback(
    (id: string, before: TerrainMesh, after: TerrainMesh, label: string) => {
      const clonedAfter = cloneTerrain(after);
      setTerrains((prev) => prev.map((t) => (t.id === id ? clonedAfter : t)));
      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'terrainUpdate',
        label,
        timestamp: Date.now(),
        terrainId: id,
        before: cloneTerrain(before),
        after: cloneTerrain(clonedAfter),
      });
    },
    [pushAction]
  );

  const handleDuplicateTerrain = useCallback(
    (terrain: TerrainMesh) => {
      const idx = nextTerrainIndexRef.current++;
      const copy = cloneTerrain(terrain);
      copy.id = `terr_copy_${Date.now().toString(36)}_${idx}`;
      copy.name = `${terrain.name} Copy`;
      copy.position = [terrain.position[0] + 20, terrain.position[1], terrain.position[2]];
      setTerrains((prev) => [...prev, copy]);
      setSelectedTerrainId(copy.id);
      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'terrainAdd',
        label: `Duplicate ${terrain.name}`,
        timestamp: Date.now(),
        terrain: cloneTerrain(copy),
      });
    },
    [pushAction]
  );

  const handleDeleteTerrain = useCallback(
    (id: string) => {
      const target = terrains.find((t) => t.id === id);
      if (!target) return;
      const remaining = terrains.filter((t) => t.id !== id);
      setTerrains(remaining);
      if (selectedTerrainId === id) {
        setSelectedTerrainId(remaining[0]?.id ?? null);
      }
      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'terrainDelete',
        label: `Delete ${target.name}`,
        timestamp: Date.now(),
        terrain: cloneTerrain(target),
      });
    },
    [terrains, selectedTerrainId, pushAction]
  );

  const handleLiveTerrainTransform = useCallback((id: string, position: Vec3, rotation: Vec3) => {
    setTerrains((prev) =>
      prev.map((t) => (t.id === id ? { ...t, position, rotation } : t))
    );
  }, []);

  const handleCommitTerrainTransform = useCallback(
    (id: string, beforePos: Vec3, beforeRot: Vec3, afterPos: Vec3, afterRot: Vec3) => {
      const target = terrains.find((t) => t.id === id);
      if (!target) return;
      const before = cloneTerrain(target);
      before.position = [...beforePos];
      before.rotation = [...beforeRot];
      const after = cloneTerrain(target);
      after.position = [...afterPos];
      after.rotation = [...afterRot];

      setTerrains((prev) => prev.map((t) => (t.id === id ? after : t)));
      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'terrainUpdate',
        label: `Transform ${target.name}`,
        timestamp: Date.now(),
        terrainId: id,
        before,
        after: cloneTerrain(after),
      });
    },
    [terrains, pushAction]
  );

  const handleCommitTerrainSculpt = useCallback(
    (id: string, beforeHeights: number[], afterHeights: number[], label: string) => {
      const nextHeights = [...afterHeights];
      setTerrains((prev) =>
        prev.map((t) => (t.id === id ? { ...t, heights: nextHeights } : t))
      );
      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'terrainSculpt',
        label,
        timestamp: Date.now(),
        terrainId: id,
        beforeHeights: [...beforeHeights],
        afterHeights: [...nextHeights],
      });
    },
    [pushAction]
  );

  const handleUndo = useCallback(() => {
    const result = undo(volumes, terrains);
    if (!result) return;
    setVolumes(result.volumes);
    setTerrains(result.terrains);
    if (selectedId && !result.volumes.some((v) => v.id === selectedId)) {
      setSelectedId(null);
    }
    if (selectedTerrainId && !result.terrains.some((t) => t.id === selectedTerrainId)) {
      setSelectedTerrainId(result.terrains[0]?.id ?? null);
    }
  }, [undo, volumes, terrains, selectedId, selectedTerrainId]);

  const handleRedo = useCallback(() => {
    const result = redo(volumes, terrains);
    if (!result) return;
    setVolumes(result.volumes);
    setTerrains(result.terrains);
    if (selectedId && !result.volumes.some((v) => v.id === selectedId)) {
      setSelectedId(null);
    }
    if (selectedTerrainId && !result.terrains.some((t) => t.id === selectedTerrainId)) {
      setSelectedTerrainId(result.terrains[0]?.id ?? null);
    }
  }, [redo, volumes, terrains, selectedId, selectedTerrainId]);

  const handleClearMap = useCallback(() => {
    if (volumes.length === 0 && terrains.length === 0) return;
    const beforeVolumes = snapshotVolumes(volumes);
    const beforeTerrains = terrains.map(cloneTerrain);
    setVolumes([]);
    setTerrains([]);
    setSelectedId(null);
    setSelectedTerrainId(null);
    pushAction({
      id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      type: 'replaceScene',
      label: `Clear Scene (${beforeVolumes.length}v, ${beforeTerrains.length}t)`,
      timestamp: Date.now(),
      beforeVolumes,
      afterVolumes: [],
      beforeTerrains,
      afterTerrains: [],
    });
  }, [volumes, terrains, pushAction]);

  const replaceMapWithHistory = useCallback(
    (nextVolumes: BlockingVolume[], label: string) => {
      const snapshot = snapshotVolumes(volumes);
      setVolumes(nextVolumes);
      setSelectedId(null);
      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'replaceAll',
        label,
        timestamp: Date.now(),
        before: snapshot,
        after: nextVolumes,
      });
    },
    [volumes, pushAction]
  );

  const handleLoadPreset = useCallback(
    (preset: ArenaPresetMeta) => {
      replaceMapWithHistory(preset.build(), `Load ${preset.name}`);
    },
    [replaceMapWithHistory]
  );

  const handleImportScene = useCallback(
    (imported: {
      volumes: BlockingVolume[];
      terrains: TerrainMesh[];
      hasVolumes: boolean;
      hasTerrains: boolean;
    }) => {
      const beforeVolumes = snapshotVolumes(volumes);
      const beforeTerrains = terrains.map(cloneTerrain);
      const nextVolumes = imported.hasVolumes ? imported.volumes : beforeVolumes;
      const nextTerrains = imported.hasTerrains ? imported.terrains : beforeTerrains;

      setVolumes(nextVolumes);
      setTerrains(nextTerrains);
      setSelectedId(null);
      setSelectedTerrainId(nextTerrains[0]?.id ?? null);

      pushAction({
        id: `act_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        type: 'replaceScene',
        label: `Import (${nextVolumes.length}v, ${nextTerrains.length}t)`,
        timestamp: Date.now(),
        beforeVolumes,
        afterVolumes: snapshotVolumes(nextVolumes),
        beforeTerrains,
        afterTerrains: nextTerrains.map(cloneTerrain),
      });
    },
    [volumes, terrains, pushAction]
  );

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (isInput) return;
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }

      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        if (isInput) return;
        e.preventDefault();
        handleRedo();
        return;
      }

      if (isInput) return;

      if (e.key === 'Escape') {
        if (addTerrainModalOpen) setAddTerrainModalOpen(false);
        else if (scaleMapModalOpen) setScaleMapModalOpen(false);
        else if (jsonModalOpen) setJsonModalOpen(false);
        else {
          setSelectedId(null);
          setSelectedTerrainId(null);
        }
        return;
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        handleDeleteVolume(selectedId);
        return;
      }

      if (e.code === 'Space' && drawMode === 'hover') {
        e.preventDefault();
        setHoverDrawPaused((p) => !p);
        return;
      }

      const keyLower = e.key.toLowerCase();
      if (keyLower === 'h') {
        setHudCollapsed((c) => !c);
      } else if (keyLower === 'g') {
        setDrawMode('select');
        setGizmoMode('translate');
      } else if (keyLower === 'r') {
        setDrawMode('select');
        setGizmoMode('rotate');
      } else if (keyLower === 's' && !e.ctrlKey && !e.metaKey) {
        setDrawMode('select');
        setGizmoMode('scale');
      } else if (e.key === '1') {
        setDrawMode('click');
      } else if (e.key === '2') {
        setDrawMode('drag');
      } else if (e.key === '3') {
        setDrawMode('hover');
        setHoverDrawPaused(false);
      } else if (e.key === '4') {
        setDrawMode('select');
      } else if (e.key === '5') {
        setDrawMode('erase');
      } else if (e.key === '6') {
        setDrawMode('sculpt');
        setInspectorTab('terrain');
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    handleUndo,
    handleRedo,
    handleDeleteVolume,
    selectedId,
    drawMode,
    jsonModalOpen,
    addTerrainModalOpen,
    scaleMapModalOpen,
  ]);

  const interactionHint = useMemo(() => {
    if (drawMode === 'click') {
      return 'Left-click: Place cube · Shift+Click: Erase · Drag: Orbit · Right-drag: Pan';
    }
    if (drawMode === 'drag') {
      return 'Left-drag: Paint cubes on move · Right-drag: Orbit · Scroll: Zoom';
    }
    if (drawMode === 'hover') {
      return hoverDrawPaused
        ? 'Move Draw paused · Press Space to resume painting'
        : 'Move cursor: Paint cubes continuously · Space: Pause · Drag: Orbit';
    }
    if (drawMode === 'select') {
      return 'Click cube or terrain: Select · G/R/S: Move/Rotate/Scale · Del: Delete';
    }
    if (drawMode === 'sculpt') {
      return terrains.length === 0
        ? 'Add a terrain from "Add terrains" in the header to begin sculpting'
        : `Sculpt (${terrainBrush.tool}): Left-drag terrain · Right-drag: Orbit · Scroll: Zoom`;
    }
    return 'Click cube: Delete volume · Drag: Orbit · Ctrl+Z: Undo';
  }, [drawMode, hoverDrawPaused, terrains.length, terrainBrush.tool]);

  const lastUndoLabel = undoStack[undoStack.length - 1]?.label;
  const lastRedoLabel = redoStack[redoStack.length - 1]?.label;

  return (
    <div className="relative flex h-dvh w-screen flex-col overflow-hidden bg-[#0e1015] text-[#00ff00]">
      <TopBar
        volumeCount={volumes.length}
        terrainCount={terrains.length}
        canUndo={canUndo}
        canRedo={canRedo}
        lastUndoLabel={lastUndoLabel}
        lastRedoLabel={lastRedoLabel}
        hudCollapsed={hudCollapsed}
        inspectorOpen={inspectorOpen}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onClearMap={handleClearMap}
        onLoadPreset={handleLoadPreset}
        onAddTerrainPreset={handleAddTerrainPreset}
        onOpenAddTerrainModal={() => setAddTerrainModalOpen(true)}
        onOpenScaleMapModal={() => setScaleMapModalOpen(true)}
        onToggleInspector={() => setInspectorOpen((o) => !o)}
        onToggleHud={() => setHudCollapsed((c) => !c)}
        onOpenJsonModal={() => setJsonModalOpen(true)}
      />

      <main className="relative flex-1 w-full overflow-hidden">
        <Viewport3D
          volumes={volumes}
          terrains={terrains}
          selectedId={selectedId}
          selectedTerrainId={selectedTerrain?.id ?? null}
          placementConfig={placementConfig}
          terrainBrush={terrainBrush}
          drawMode={drawMode}
          gizmoMode={gizmoMode}
          snapStep={snapStep}
          showGrid={showGrid}
          cameraPresetRequest={cameraPresetRequest}
          hoverDrawPaused={hoverDrawPaused}
          onSelectVolume={handleSelectVolume}
          onSelectTerrain={handleSelectTerrain}
          onPlaceBatch={handlePlaceBatch}
          onDeleteVolume={handleDeleteVolume}
          onLiveTransform={handleLiveTransform}
          onCommitTransform={handleCommitTransform}
          onLiveTerrainTransform={handleLiveTerrainTransform}
          onCommitTerrainTransform={handleCommitTerrainTransform}
          onCommitTerrainSculpt={handleCommitTerrainSculpt}
        />

        {/* Subtle 1-line control hint */}
        <div className="pointer-events-none fixed left-2 top-11 z-10 hidden sm:block rounded border border-[#00ff00]/20 bg-[#13161e]/85 px-2 py-0.5 text-[10px] text-[#00ff00]">
          {interactionHint}
        </div>

        <InspectorPanel
          open={inspectorOpen}
          activeTab={inspectorTab}
          drawMode={drawMode}
          placementConfig={placementConfig}
          selectedVolume={selectedVolume}
          volumeCount={volumes.length}
          terrains={terrains}
          selectedTerrain={selectedTerrain}
          terrainBrush={terrainBrush}
          undoStack={undoStack}
          redoStack={redoStack}
          onChangeTab={setInspectorTab}
          onChangeDrawMode={(mode) => {
            setDrawMode(mode);
            if (mode === 'sculpt') setSelectedId(null);
          }}
          onChangeConfig={setPlacementConfig}
          onChangeTerrainBrush={setTerrainBrush}
          onSelectTerrain={(id) => handleSelectTerrain(id)}
          onAddTerrainPreset={handleAddTerrainPreset}
          onOpenAddTerrainModal={() => setAddTerrainModalOpen(true)}
          onScaleWholeMap={handleScaleWholeMap}
          onUpdateTerrain={handleUpdateTerrain}
          onDuplicateTerrain={handleDuplicateTerrain}
          onDeleteTerrain={handleDeleteTerrain}
          onUpdateSelectedTransform={handleCommitTransform}
          onUpdateSelectedCategory={handleUpdateSelectedCategory}
          onUpdateSelectedProperties={handleUpdateSelectedProperties}
          onDuplicateSelected={handleDuplicateSelected}
          onDeleteSelected={handleDeleteVolume}
          onUndo={handleUndo}
          onRedo={handleRedo}
          onCloseMobile={() => setInspectorOpen(false)}
        />

        <ToolDock
          drawMode={drawMode}
          gizmoMode={gizmoMode}
          snapStep={snapStep}
          showGrid={showGrid}
          collapsed={hudCollapsed}
          hoverDrawPaused={hoverDrawPaused}
          sculptTool={terrainBrush.tool}
          onChangeDrawMode={(mode) => {
            setDrawMode(mode);
            if (mode === 'hover') setHoverDrawPaused(false);
            if (mode === 'sculpt') {
              setSelectedId(null);
              setInspectorTab('terrain');
            } else if (mode !== 'select') {
              setSelectedId(null);
            }
          }}
          onChangeGizmoMode={setGizmoMode}
          onChangeSculptTool={(tool) => setTerrainBrush((b) => ({ ...b, tool }))}
          onChangeSnapStep={setSnapStep}
          onToggleGrid={() => setShowGrid((g) => !g)}
          onSelectCameraPreset={(preset) =>
            setCameraPresetRequest((prev) => ({ preset, seq: (prev?.seq ?? 0) + 1 }))
          }
          onToggleCollapse={() => setHudCollapsed((c) => !c)}
          onToggleHoverPause={() => setHoverDrawPaused((p) => !p)}
        />
      </main>

      <JsonModal
        open={jsonModalOpen}
        volumes={volumes}
        terrains={terrains}
        onClose={() => setJsonModalOpen(false)}
        onImportScene={handleImportScene}
      />

      <AddTerrainModal
        open={addTerrainModalOpen}
        defaultIndex={terrains.length + 1}
        onClose={() => setAddTerrainModalOpen(false)}
        onCreateTerrain={handleAddCustomFlatTerrain}
      />

      <ScaleMapModal
        open={scaleMapModalOpen}
        terrains={terrains}
        volumeCount={volumes.length}
        onClose={() => setScaleMapModalOpen(false)}
        onApplyScale={handleScaleWholeMap}
      />
    </div>
  );
}
