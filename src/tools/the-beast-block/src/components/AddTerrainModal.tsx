import React, { useEffect, useState } from 'react';
import { Mountain, X } from 'lucide-react';
import {
  TERRAIN_MAX_SEGMENTS,
  TERRAIN_MAX_SIZE,
  TERRAIN_MIN_SIZE,
} from '../utils/terrainGenerators';
import { roundNum } from '../utils/snap';

interface AddTerrainModalProps {
  open: boolean;
  defaultIndex: number;
  onClose: () => void;
  onCreateTerrain: (params: {
    name: string;
    width: number;
    depth: number;
    segmentsX: number;
    segmentsZ: number;
    baseHeight: number;
  }) => void;
}

const SIZE_QUICK_PRESETS: Array<{ label: string; width: number; depth: number }> = [
  { label: '120×120', width: 120, depth: 120 },
  { label: '256×256', width: 256, depth: 256 },
  { label: '512×512', width: 512, depth: 512 },
  { label: '1024×1024', width: 1024, depth: 1024 },
  { label: '2048×2048', width: 2048, depth: 2048 },
];

export const AddTerrainModal: React.FC<AddTerrainModalProps> = ({
  open,
  defaultIndex,
  onClose,
  onCreateTerrain,
}) => {
  const [name, setName] = useState(`Flat Terrain ${defaultIndex}`);
  const [widthText, setWidthText] = useState('256');
  const [depthText, setDepthText] = useState('256');
  const [segXText, setSegXText] = useState('48');
  const [segZText, setSegZText] = useState('48');
  const [baseHeightText, setBaseHeightText] = useState('0');

  useEffect(() => {
    if (!open) return;
    setName(`Flat Terrain ${defaultIndex}`);
    setWidthText('256');
    setDepthText('256');
    setSegXText('48');
    setSegZText('48');
    setBaseHeightText('0');
  }, [open, defaultIndex]);

  if (!open) return null;

  const parsedWidth = roundNum(
    Math.min(TERRAIN_MAX_SIZE, Math.max(TERRAIN_MIN_SIZE, parseFloat(widthText) || 120)),
    2
  );
  const parsedDepth = roundNum(
    Math.min(TERRAIN_MAX_SIZE, Math.max(TERRAIN_MIN_SIZE, parseFloat(depthText) || 120)),
    2
  );
  const parsedSegX = Math.min(
    TERRAIN_MAX_SEGMENTS,
    Math.max(4, Math.round(parseInt(segXText, 10) || 48))
  );
  const parsedSegZ = Math.min(
    TERRAIN_MAX_SEGMENTS,
    Math.max(4, Math.round(parseInt(segZText, 10) || 48))
  );
  const parsedBaseHeight = roundNum(
    Number.isFinite(parseFloat(baseHeightText)) ? parseFloat(baseHeightText) : 0,
    3
  );
  const vertCount = (parsedSegX + 1) * (parsedSegZ + 1);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onCreateTerrain({
      name: name.trim() || `Flat Terrain ${defaultIndex}`,
      width: parsedWidth,
      depth: parsedDepth,
      segmentsX: parsedSegX,
      segmentsZ: parsedSegZ,
      baseHeight: parsedBaseHeight,
    });
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-2.5"
      onClick={onClose}
    >
      <div
        className="flex w-full max-w-md flex-col rounded-md border border-[#00ff00]/30 bg-[#151922] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-[#00ff00]/20 px-3 py-2">
          <div className="flex items-center gap-1.5">
            <Mountain className="h-4 w-4 text-[#00ff00]" />
            <h2 className="text-xs font-bold text-[#00ff00]">Add New Flat Terrain</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Add Terrain dialog"
            className="rounded p-1 text-[#00ff00]/75 hover:bg-[#00ff00]/15 hover:text-[#00ff00] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-2.5 p-3">
          <label className="block space-y-1">
            <span className="text-[11px] font-medium text-[#00ff00]">Terrain Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={`Flat Terrain ${defaultIndex}`}
              className="w-full rounded border border-[#00ff00]/25 bg-[#0e1015] px-2 py-1 text-xs text-[#00ff00] outline-none focus:border-[#00ff00]"
            />
          </label>

          <div className="space-y-1">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#00ff00]">
                Terrain Size (World Units)
              </span>
              <span className="text-[10px] text-[#00ff00]/65 font-mono-tabular">
                {TERRAIN_MIN_SIZE}..{TERRAIN_MAX_SIZE}
              </span>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center gap-1.5 rounded border border-[#00ff00]/25 bg-[#0e1015] px-2 py-1 focus-within:border-[#00ff00]">
                <span className="text-[11px] font-bold text-[#00ff00]/80">Width</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={TERRAIN_MIN_SIZE}
                  max={TERRAIN_MAX_SIZE}
                  step="any"
                  value={widthText}
                  onChange={(e) => setWidthText(e.target.value)}
                  className="w-full min-w-0 bg-transparent text-right text-xs font-mono-tabular text-[#00ff00] outline-none"
                />
              </label>

              <label className="flex items-center gap-1.5 rounded border border-[#00ff00]/25 bg-[#0e1015] px-2 py-1 focus-within:border-[#00ff00]">
                <span className="text-[11px] font-bold text-[#00ff00]/80">Depth</span>
                <input
                  type="number"
                  inputMode="decimal"
                  min={TERRAIN_MIN_SIZE}
                  max={TERRAIN_MAX_SIZE}
                  step="any"
                  value={depthText}
                  onChange={(e) => setDepthText(e.target.value)}
                  className="w-full min-w-0 bg-transparent text-right text-xs font-mono-tabular text-[#00ff00] outline-none"
                />
              </label>
            </div>

            <div className="flex flex-wrap gap-1 pt-0.5">
              {SIZE_QUICK_PRESETS.map((preset) => {
                const active =
                  parsedWidth === preset.width && parsedDepth === preset.depth;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() => {
                      setWidthText(String(preset.width));
                      setDepthText(String(preset.depth));
                    }}
                    className={`rounded border px-1.5 py-0.5 text-[10px] font-mono-tabular transition-colors cursor-pointer ${
                      active
                        ? 'border-[#00ff00] bg-[#00ff00] text-black font-bold'
                        : 'border-[#00ff00]/20 bg-[#0e1015] text-[#00ff00]/85 hover:border-[#00ff00]/60'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <label className="flex items-center gap-1 rounded border border-[#00ff00]/25 bg-[#0e1015] px-2 py-1 focus-within:border-[#00ff00]">
              <span className="text-[10px] text-[#00ff00]/80">SegX</span>
              <input
                type="number"
                inputMode="numeric"
                min={4}
                max={TERRAIN_MAX_SEGMENTS}
                step={4}
                value={segXText}
                onChange={(e) => setSegXText(e.target.value)}
                className="w-full min-w-0 bg-transparent text-right text-[11px] font-mono-tabular text-[#00ff00] outline-none"
              />
            </label>

            <label className="flex items-center gap-1 rounded border border-[#00ff00]/25 bg-[#0e1015] px-2 py-1 focus-within:border-[#00ff00]">
              <span className="text-[10px] text-[#00ff00]/80">SegZ</span>
              <input
                type="number"
                inputMode="numeric"
                min={4}
                max={TERRAIN_MAX_SEGMENTS}
                step={4}
                value={segZText}
                onChange={(e) => setSegZText(e.target.value)}
                className="w-full min-w-0 bg-transparent text-right text-[11px] font-mono-tabular text-[#00ff00] outline-none"
              />
            </label>

            <label className="flex items-center gap-1 rounded border border-[#00ff00]/25 bg-[#0e1015] px-2 py-1 focus-within:border-[#00ff00]">
              <span className="text-[10px] text-[#00ff00]/80">Elev Y</span>
              <input
                type="number"
                inputMode="decimal"
                step={1}
                value={baseHeightText}
                onChange={(e) => setBaseHeightText(e.target.value)}
                className="w-full min-w-0 bg-transparent text-right text-[11px] font-mono-tabular text-[#00ff00] outline-none"
              />
            </label>
          </div>

          <div className="rounded border border-[#00ff00]/20 bg-[#0e1015] px-2.5 py-1.5 text-[10px] font-mono-tabular text-[#00ff00]/80">
            Flat plane: {parsedWidth} × {parsedDepth} units · Y = {parsedBaseHeight} ·{' '}
            {vertCount.toLocaleString()} verts ({parsedSegX}×{parsedSegZ})
          </div>

          <div className="flex items-center justify-end gap-1.5 pt-1 border-t border-[#00ff00]/20">
            <button
              type="button"
              onClick={onClose}
              className="rounded border border-[#00ff00]/25 bg-[#0e1015] px-3 py-1.5 text-[11px] font-medium text-[#00ff00] hover:bg-[#00ff00]/15 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="rounded bg-[#00ff00] px-3.5 py-1.5 text-[11px] font-bold text-black hover:bg-[#00ff00]/85 cursor-pointer"
            >
              Add
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
