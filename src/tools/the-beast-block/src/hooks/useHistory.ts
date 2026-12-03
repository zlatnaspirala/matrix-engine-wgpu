import { useCallback, useState } from 'react';
import { BlockingVolume, HistoryAction, TerrainMesh } from '../types/volume';
import { cloneTerrain } from '../utils/snap';

const MAX_HISTORY = 100;

function cloneVolumes(list: BlockingVolume[]): BlockingVolume[] {
  return list.map((v) => ({
    ...v,
    position: [...v.position] as [number, number, number],
    rotation: [...v.rotation] as [number, number, number],
    scale: [...v.scale] as [number, number, number],
    ambientColor: [...v.ambientColor] as [number, number, number],
    physics: { ...v.physics },
  }));
}

function applyAction(
  volumes: BlockingVolume[],
  terrains: TerrainMesh[],
  action: HistoryAction,
  direction: 'undo' | 'redo'
): { volumes: BlockingVolume[]; terrains: TerrainMesh[] } {
  switch (action.type) {
    case 'place': {
      if (direction === 'undo') {
        const removeIds = new Set(action.volumes.map((v) => v.id));
        return { volumes: volumes.filter((v) => !removeIds.has(v.id)), terrains };
      }
      const existingIds = new Set(volumes.map((v) => v.id));
      const toAdd = action.volumes.filter((v) => !existingIds.has(v.id));
      return { volumes: [...volumes, ...toAdd], terrains };
    }

    case 'delete': {
      if (direction === 'undo') {
        const existingIds = new Set(volumes.map((v) => v.id));
        const restored = action.volumes.filter((v) => !existingIds.has(v.id));
        return { volumes: [...volumes, ...restored], terrains };
      }
      const removeIds = new Set(action.volumes.map((v) => v.id));
      return { volumes: volumes.filter((v) => !removeIds.has(v.id)), terrains };
    }

    case 'transform': {
      const target = direction === 'undo' ? action.before : action.after;
      return {
        volumes: volumes.map((v) =>
          v.id === action.volumeId
            ? {
                ...v,
                position: [...target.position],
                rotation: [...target.rotation],
                scale: [...target.scale],
              }
            : v
        ),
        terrains,
      };
    }

    case 'category': {
      const nextCat = direction === 'undo' ? action.before : action.after;
      return {
        volumes: volumes.map((v) =>
          v.id === action.volumeId ? { ...v, category: nextCat } : v
        ),
        terrains,
      };
    }

    case 'properties': {
      const patch = direction === 'undo' ? action.before : action.after;
      return {
        volumes: volumes.map((v) =>
          v.id === action.volumeId
            ? {
                ...v,
                ...patch,
                ambientColor: patch.ambientColor
                  ? ([...patch.ambientColor] as [number, number, number])
                  : v.ambientColor,
                physics: patch.physics ? { ...patch.physics } : v.physics,
              }
            : v
        ),
        terrains,
      };
    }

    case 'replaceAll': {
      const list = direction === 'undo' ? action.before : action.after;
      return { volumes: cloneVolumes(list), terrains };
    }

    case 'terrainAdd': {
      if (direction === 'undo') {
        return {
          volumes,
          terrains: terrains.filter((t) => t.id !== action.terrain.id),
        };
      }
      if (terrains.some((t) => t.id === action.terrain.id)) {
        return { volumes, terrains };
      }
      return {
        volumes,
        terrains: [...terrains, cloneTerrain(action.terrain)],
      };
    }

    case 'terrainDelete': {
      if (direction === 'undo') {
        if (terrains.some((t) => t.id === action.terrain.id)) {
          return { volumes, terrains };
        }
        return {
          volumes,
          terrains: [...terrains, cloneTerrain(action.terrain)],
        };
      }
      return {
        volumes,
        terrains: terrains.filter((t) => t.id !== action.terrain.id),
      };
    }

    case 'terrainSculpt': {
      const targetHeights = direction === 'undo' ? action.beforeHeights : action.afterHeights;
      return {
        volumes,
        terrains: terrains.map((t) =>
          t.id === action.terrainId ? { ...t, heights: [...targetHeights] } : t
        ),
      };
    }

    case 'terrainUpdate': {
      const target = direction === 'undo' ? action.before : action.after;
      return {
        volumes,
        terrains: terrains.map((t) =>
          t.id === action.terrainId ? cloneTerrain(target) : t
        ),
      };
    }

    case 'replaceScene': {
      const nextVolumes = direction === 'undo' ? action.beforeVolumes : action.afterVolumes;
      const nextTerrains = direction === 'undo' ? action.beforeTerrains : action.afterTerrains;
      return {
        volumes: cloneVolumes(nextVolumes),
        terrains: nextTerrains.map(cloneTerrain),
      };
    }
  }
}

export function useHistory() {
  const [undoStack, setUndoStack] = useState<HistoryAction[]>([]);
  const [redoStack, setRedoStack] = useState<HistoryAction[]>([]);

  const pushAction = useCallback((action: HistoryAction) => {
    setUndoStack((prev) => {
      const next = [...prev, action];
      return next.length > MAX_HISTORY ? next.slice(next.length - MAX_HISTORY) : next;
    });
    setRedoStack([]);
  }, []);

  const undo = useCallback(
    (
      currentVolumes: BlockingVolume[],
      currentTerrains: TerrainMesh[]
    ): { volumes: BlockingVolume[]; terrains: TerrainMesh[]; action: HistoryAction } | null => {
      if (undoStack.length === 0) return null;
      const action = undoStack[undoStack.length - 1];
      const next = applyAction(currentVolumes, currentTerrains, action, 'undo');
      setUndoStack((prev) => prev.slice(0, -1));
      setRedoStack((prev) => [...prev, action]);
      return { volumes: next.volumes, terrains: next.terrains, action };
    },
    [undoStack]
  );

  const redo = useCallback(
    (
      currentVolumes: BlockingVolume[],
      currentTerrains: TerrainMesh[]
    ): { volumes: BlockingVolume[]; terrains: TerrainMesh[]; action: HistoryAction } | null => {
      if (redoStack.length === 0) return null;
      const action = redoStack[redoStack.length - 1];
      const next = applyAction(currentVolumes, currentTerrains, action, 'redo');
      setRedoStack((prev) => prev.slice(0, -1));
      setUndoStack((prev) => [...prev, action]);
      return { volumes: next.volumes, terrains: next.terrains, action };
    },
    [redoStack]
  );

  const clearHistory = useCallback(() => {
    setUndoStack([]);
    setRedoStack([]);
  }, []);

  return {
    undoStack,
    redoStack,
    canUndo: undoStack.length > 0,
    canRedo: redoStack.length > 0,
    pushAction,
    undo,
    redo,
    clearHistory,
  };
}
