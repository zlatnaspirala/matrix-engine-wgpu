import React, { useMemo, useState } from 'react';
import { X, Copy, Check, Download, Upload, AlertCircle, Grid } from 'lucide-react';
import {
  BlockingVolume,
  TerrainChunkExportOptions,
  TerrainChunkSize,
  TerrainMesh,
} from '../types/volume';
import { buildEngineExportPayload, parseImportedScene } from '../utils/snap';
import { TERRAIN_CHUNK_SIZES } from '../utils/terrainChunker';

interface JsonModalProps {
  open: boolean;
  volumes: BlockingVolume[];
  terrains: TerrainMesh[];
  onClose: () => void;
  onImportScene: (imported: {
    volumes: BlockingVolume[];
    terrains: TerrainMesh[];
    hasVolumes: boolean;
    hasTerrains: boolean;
  }) => void;
}

const PREVIEW_CHAR_CAP = 450_000;

export const JsonModal: React.FC<JsonModalProps> = ({
  open,
  volumes,
  terrains,
  onClose,
  onImportScene,
}) => {
  const [tab, setTab] = useState<'export' | 'import'>('export');
  const [copied, setCopied] = useState(false);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);
  const [splitIntoChunks, setSplitIntoChunks] = useState(false);
  const [chunkSizeCells, setChunkSizeCells] = useState<TerrainChunkSize>(32);

  const chunkOptions = useMemo<TerrainChunkExportOptions>(
    () => ({
      enabled: splitIntoChunks && terrains.length > 0,
      chunkSizeCells,
    }),
    [splitIntoChunks, chunkSizeCells, terrains.length]
  );

  const exportPayload = useMemo(
    () => buildEngineExportPayload(volumes, terrains, chunkOptions),
    [volumes, terrains, chunkOptions]
  );

  const exportJson = useMemo(() => JSON.stringify(exportPayload, null, 2), [exportPayload]);

  const totalChunkCount = useMemo(
    () => exportPayload.terrains.reduce((sum, t) => sum + (t.chunks?.length ?? 0), 0),
    [exportPayload]
  );

  if (!open) return null;

  const isPreviewTrimmed = exportJson.length > PREVIEW_CHAR_CAP;
  const previewText = isPreviewTrimmed
    ? `${exportJson.slice(0, PREVIEW_CHAR_CAP)}\n...`
    : exportJson;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(exportJson);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback ignored if clipboard blocked
    }
  };

  const handleDownload = () => {
    const blob = new Blob([exportJson], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `the-beast-block-${volumes.length}v-${terrains.length}t.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleDownloadTerrainOnly = () => {
    if (terrains.length === 0) return;
    const payload = buildEngineExportPayload([], terrains, chunkOptions);
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'terrain.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleImportSubmit = () => {
    try {
      const parsed = parseImportedScene(importText);
      setImportError(null);
      onImportScene(parsed);
      onClose();
    } catch (err) {
      setImportError(err instanceof Error ? err.message : 'Invalid JSON payload');
    }
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result || '');
      setImportText(content);
      setImportError(null);
    };
    reader.readAsText(file);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-1.5 sm:p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Engine JSON Export and Import"
    >
      <div className="flex max-h-[92vh] w-full max-w-2xl flex-col rounded-md border border-[#00ff00]/25 bg-[#151922] shadow-2xl">
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#00ff00]/20 px-3 py-2">
          <div className="flex items-center gap-2">
            <h2 className="text-xs font-semibold text-[#00ff00]">Engine JSON</h2>
            <div className="flex items-center gap-0.5 rounded bg-[#0e1015] p-0.5">
              <button
                type="button"
                onClick={() => setTab('export')}
                className={`min-h-[26px] rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                  tab === 'export'
                    ? 'bg-[#00ff00]/20 text-[#00ff00]'
                    : 'text-[#00ff00]/70 hover:text-[#00ff00]'
                }`}
              >
                Export ({volumes.length}v · {terrains.length}t)
              </button>
              <button
                type="button"
                onClick={() => setTab('import')}
                className={`min-h-[26px] rounded px-2 py-0.5 text-[11px] font-medium cursor-pointer ${
                  tab === 'import'
                    ? 'bg-[#00ff00]/20 text-[#00ff00]'
                    : 'text-[#00ff00]/70 hover:text-[#00ff00]'
                }`}
              >
                Import
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="flex h-7 w-7 items-center justify-center rounded text-[#00ff00] hover:bg-[#00ff00]/15 cursor-pointer"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>

        {/* Modal Body */}
        {tab === 'export' ? (
          <>
            <div className="border-b border-[#00ff00]/20 bg-[#11141c] px-3 py-1.5 text-[11px] text-[#00ff00]/80">
              Volumes (<span className="font-mono-tabular text-[#00ff00]">[-1, 1]</span>) + Heightfields (
              <span className="font-mono-tabular text-[#00ff00]">terrains[].heights</span>,{' '}
              <span className="font-mono-tabular text-[#00ff00]">terrains[].material</span>{' '}
              with <span className="font-mono-tabular text-[#00ff00]">vertexColors</span>,{' '}
              <span className="font-mono-tabular text-[#00ff00]">heightGradient</span>,{' '}
              <span className="font-mono-tabular text-[#00ff00]">blendSettings</span> &amp;{' '}
              <span className="font-mono-tabular text-[#00ff00]">physics</span>)
            </div>

            {/* Optional Terrain Mesh Chunking Export Bar */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#00ff00]/20 bg-[#0e1015] px-3 py-1.5">
              <label
                className={`inline-flex items-center gap-1.5 text-[11px] font-medium ${
                  terrains.length === 0
                    ? 'text-[#00ff00]/40 cursor-not-allowed'
                    : 'text-[#00ff00] cursor-pointer'
                }`}
              >
                <input
                  type="checkbox"
                  checked={splitIntoChunks}
                  disabled={terrains.length === 0}
                  onChange={(e) => setSplitIntoChunks(e.target.checked)}
                  className="accent-[#00ff00] cursor-pointer disabled:cursor-not-allowed"
                />
                <Grid className="h-3.5 w-3.5 shrink-0" />
                <span>Split mesh into chunks</span>
              </label>

              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[10px] text-[#00ff00]/70 mr-0.5">Cells/chunk:</span>
                {TERRAIN_CHUNK_SIZES.map((size) => {
                  const active = chunkSizeCells === size;
                  return (
                    <button
                      key={size}
                      type="button"
                      disabled={terrains.length === 0 || !splitIntoChunks}
                      onClick={() => setChunkSizeCells(size)}
                      className={`rounded border px-1.5 py-0.5 text-[10px] font-mono-tabular transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                        active && splitIntoChunks
                          ? 'border-[#00ff00] bg-[#00ff00] text-black font-bold'
                          : 'border-[#00ff00]/25 bg-[#151922] text-[#00ff00] hover:border-[#00ff00]/60'
                      }`}
                    >
                      {size}×{size}
                    </button>
                  );
                })}

                {chunkOptions.enabled && (
                  <span className="ml-1 rounded border border-[#00ff00]/30 bg-[#00ff00]/10 px-1.5 py-0.5 text-[10px] font-mono-tabular text-[#00ff00]">
                    {totalChunkCount} chunks · uint16
                  </span>
                )}
              </div>
            </div>

            {isPreviewTrimmed && (
              <div className="border-b border-[#00ff00]/20 bg-[#00ff00]/10 px-3 py-1 text-[10px] text-[#00ff00]">
                Preview truncated at {(PREVIEW_CHAR_CAP / 1000).toFixed(0)} KB for viewport speed — Copy JSON &amp; Download export 100% complete JSON ({(exportJson.length / 1024).toFixed(0)} KB).
              </div>
            )}

            <div className="flex-1 overflow-auto p-2 sm:p-3">
              <pre className="rounded border border-[#00ff00]/20 bg-[#0c0e13] p-2.5 text-[11px] font-mono-tabular text-[#00ff00] leading-snug overflow-x-auto">
                {previewText}
              </pre>
            </div>
            <div className="flex flex-wrap items-center justify-end gap-1.5 border-t border-[#00ff00]/20 px-3 py-2">
              <button
                type="button"
                onClick={handleCopy}
                className="inline-flex min-h-[30px] items-center gap-1 rounded border border-[#00ff00]/25 bg-[#0e1015] px-2.5 py-1 text-[11px] font-medium text-[#00ff00] hover:bg-[#00ff00]/15 cursor-pointer"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-[#00ff00]" /> : <Copy className="h-3.5 w-3.5" />}
                <span>{copied ? 'Copied' : 'Copy JSON'}</span>
              </button>
              {terrains.length > 0 && (
                <button
                  type="button"
                  onClick={handleDownloadTerrainOnly}
                  className="inline-flex min-h-[30px] items-center gap-1 rounded border border-[#00ff00]/45 bg-[#0e1015] px-2.5 py-1 text-[11px] font-medium text-[#00ff00] hover:bg-[#00ff00]/15 cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download terrain.json</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleDownload}
                className="inline-flex min-h-[30px] items-center gap-1 rounded bg-[#00ff00] px-3 py-1 text-[11px] font-bold text-black hover:bg-[#00ff00]/85 cursor-pointer"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Download .json</span>
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="flex-1 space-y-2 overflow-auto p-2.5 sm:p-3">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <p className="text-[11px] text-[#00ff00]">
                  Paste exported JSON containing volumes and/or heightfield terrains, or upload a `.json` file.
                </p>
                <label className="inline-flex min-h-[28px] items-center gap-1 rounded border border-[#00ff00]/25 bg-[#0e1015] px-2.5 py-1 text-[11px] font-medium text-[#00ff00] hover:bg-[#00ff00]/15 cursor-pointer">
                  <Upload className="h-3 w-3" />
                  <span>Load File</span>
                  <input
                    type="file"
                    accept=".json,application/json"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>
              </div>
              <textarea
                value={importText}
                onChange={(e) => {
                  setImportText(e.target.value);
                  setImportError(null);
                }}
                placeholder='{"format": "blocking-volumes-v1", "volumes": [...], "terrains": [...]}'
                rows={10}
                className="w-full rounded border border-[#00ff00]/20 bg-[#0c0e13] p-2.5 text-[11px] font-mono-tabular text-[#00ff00] outline-none focus:border-[#00ff00]"
              />
              {importError && (
                <div className="flex items-center gap-1.5 rounded border border-rose-500/40 bg-rose-500/10 px-2.5 py-1.5 text-[11px] text-rose-200">
                  <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                  <span>{importError}</span>
                </div>
              )}
            </div>
            <div className="flex items-center justify-end gap-1.5 border-t border-[#00ff00]/20 px-3 py-2">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[30px] rounded border border-[#00ff00]/25 px-2.5 py-1 text-[11px] font-medium text-[#00ff00] hover:bg-[#00ff00]/15 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleImportSubmit}
                disabled={!importText.trim()}
                className="min-h-[30px] rounded bg-[#00ff00] px-3 py-1 text-[11px] font-bold text-black hover:bg-[#00ff00]/85 disabled:opacity-40 cursor-pointer"
              >
                Import Scene
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
};
