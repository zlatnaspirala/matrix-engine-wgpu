import React, { useEffect, useState } from 'react';
import { Maximize2, X } from 'lucide-react';
import { TerrainMesh } from '../types/volume';
import { roundNum } from '../utils/snap';

export interface ScaleWholeMapOptions {
  factor: number;
  scaleHeights: boolean;
  scaleVolumes: boolean;
}

interface ScaleMapModalProps {
  open: boolean;
  terrains: TerrainMesh[];
  volumeCount: number;
  onClose: () => void;
  onApplyScale: (options: ScaleWholeMapOptions) => void;
}

const QUICK_FACTORS = [0.5, 1.5, 2, 4, 8];

export const ScaleMapModal: React.FC<ScaleMapModalProps> = ({
  open,
  terrains,
  volumeCount,
  onClose,
  onApplyScale,
}) => {
  const [factorText, setFactorText] = useState('2');
  const [scaleHeights, setScaleHeights] = useState(true);
  const [scaleVolumes, setScaleVolumes] = useState(true);

  useEffect(() => {
    if (!open) return;
    setFactorText('2');
    setScaleHeights(true);
    setScaleVolumes(volumeCount > 0);
  }, [open, volumeCount]);

  if (!open) return null;

  const rawFactor = parseFloat(factorText);
  const factor = roundNum(
    Math.min(100, Math.max(0.05, Number.isFinite(rawFactor) ? rawFactor : 1)),
    4
  );
  const primary = terrains[0];
  const canApply = Math.abs(factor - 1) > 1e-4 && (terrains.length > 0 || (scaleVolumes && volumeCount > 0));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canApply) return;
    onApplyScale({ factor, scaleHeights, scaleVolumes });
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
            <Maximize2 className="h-4 w-4 text-[#00ff00]" />
            <h2 className="text-xs font-bold text-[#00ff00]">Scale Size of Whole Map</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Scale Map dialog"
            className="rounded p-1 text-[#00ff00]/75 hover:bg-[#00ff00]/15 hover:text-[#00ff00] cursor-pointer"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-2.5 p-3">
          <div className="space-y-1.5">
            <label className="flex items-center gap-2 rounded border border-[#00ff00]/25 bg-[#0e1015] px-2.5 py-1.5 focus-within:border-[#00ff00]">
              <span className="text-[11px] font-medium text-[#00ff00]">Scale Multiplier</span>
              <input
                type="number"
                inputMode="decimal"
                min={0.05}
                max={100}
                step="any"
                value={factorText}
                onChange={(e) => setFactorText(e.target.value)}
                className="w-full min-w-0 bg-transparent text-right text-xs font-mono-tabular text-[#00ff00] outline-none"
              />
              <span className="text-[11px] font-bold text-[#00ff00]/70">×</span>
            </label>

            <div className="flex flex-wrap gap-1">
              {QUICK_FACTORS.map((f) => (
                <button
                  key={f}
                  type="button"
                  onClick={() => setFactorText(String(f))}
                  className={`rounded border px-2 py-0.5 text-[10px] font-mono-tabular cursor-pointer ${
                    Math.abs(factor - f) < 1e-4
                      ? 'border-[#00ff00] bg-[#00ff00] text-black font-bold'
                      : 'border-[#00ff00]/20 bg-[#0e1015] text-[#00ff00]/85 hover:border-[#00ff00]/60'
                  }`}
                >
                  {f}×
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5 rounded border border-[#00ff00]/20 bg-[#0e1015] p-2">
            <label className="flex items-center justify-between gap-2 text-[11px] text-[#00ff00] cursor-pointer">
              <span>Scale elevation / height (Y)</span>
              <input
                type="checkbox"
                checked={scaleHeights}
                onChange={(e) => setScaleHeights(e.target.checked)}
                className="accent-[#00ff00] cursor-pointer"
              />
            </label>
            <label className="flex items-center justify-between gap-2 text-[11px] text-[#00ff00] cursor-pointer">
              <span>Scale placed volumes & positions ({volumeCount})</span>
              <input
                type="checkbox"
                checked={scaleVolumes}
                disabled={volumeCount === 0}
                onChange={(e) => setScaleVolumes(e.target.checked)}
                className="accent-[#00ff00] cursor-pointer disabled:opacity-40"
              />
            </label>
          </div>

          <div className="rounded border border-[#00ff00]/20 bg-[#0e1015] px-2.5 py-1.5 text-[10px] font-mono-tabular text-[#00ff00]/80 space-y-0.5">
            <div>
              Scope: {terrains.length} terrain{terrains.length === 1 ? '' : 's'}
              {scaleVolumes && volumeCount > 0 ? ` + ${volumeCount} volumes` : ''}
            </div>
            {primary && (
              <div>
                Primary terrain: {primary.width}×{primary.depth} →{' '}
                {roundNum(Math.min(50000, Math.max(4, primary.width * factor)), 2)}×
                {roundNum(Math.min(50000, Math.max(4, primary.depth * factor)), 2)}
              </div>
            )}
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
              disabled={!canApply}
              className="rounded bg-[#00ff00] px-3.5 py-1.5 text-[11px] font-bold text-black hover:bg-[#00ff00]/85 disabled:opacity-40 cursor-pointer"
            >
              Apply Scale
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
