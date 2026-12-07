import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  Download,
  FileText,
  Grid,
  Loader2,
  MoveHorizontal,
  Play,
  SlidersHorizontal,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { openPdfJsDocument, renderPageToCanvas } from '../engine/pdfWorker';
import { PdfQueueItem } from '../types/pdf';
import { formatBytes, formatDeltaPercent } from '../utils/format';

interface CompareViewProps {
  items: PdfQueueItem[];
  selectedItem: PdfQueueItem | null;
  initialPageNumber: number;
  onSelectFile: (id: string) => void;
  onCompressOne: (id: string) => void;
  onDownloadOne: (id: string) => void;
}

const ZOOM_LEVELS: Array<'fit' | number> = ['fit', 0.75, 1, 1.5, 2];

export const CompareView: React.FC<CompareViewProps> = ({
  items,
  selectedItem,
  initialPageNumber,
  onSelectFile,
  onCompressOne,
  onDownloadOne,
}) => {
  const [viewMode, setViewMode] = useState<'split' | 'dual'>('split');
  const [splitPct, setSplitPct] = useState(50);
  const [zoom, setZoom] = useState<'fit' | number>('fit');
  const [showGrid, setShowGrid] = useState(true);
  const [pageIdx, setPageIdx] = useState(0); // index inside included page pairs
  const [rendering, setRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [origImg, setOrigImg] = useState<{ url: string; w: number; h: number } | null>(null);
  const [compImg, setCompImg] = useState<{ url: string; w: number; h: number } | null>(null);

  const stageRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  // Build aligned pairs of (originalPageNum, compressedPageNum, addedRotation)
  const pagePairs = useMemo(() => {
    if (!selectedItem) return [];
    const totalCompPages = selectedItem.compressedAnalysis?.pageCount ?? 0;
    const included = selectedItem.pages.filter((p) => p.included);
    if (included.length === totalCompPages && totalCompPages > 0) {
      return included.map((p, idx) => ({
        origPage: p.pageNumber,
        compPage: idx + 1,
        addedRotation: p.addedRotation,
      }));
    }
    const count = Math.max(0, Math.min(selectedItem.pages.length || 1, totalCompPages));
    return Array.from({ length: count }, (_, idx) => ({
      origPage: idx + 1,
      compPage: idx + 1,
      addedRotation: 0,
    }));
  }, [selectedItem?.id, selectedItem?.compressedAnalysis?.pageCount, selectedItem?.pages]);

  useEffect(() => {
    if (pagePairs.length === 0) {
      setPageIdx(0);
      return;
    }
    const match = pagePairs.findIndex((p) => p.origPage === initialPageNumber);
    setPageIdx(match >= 0 ? match : 0);
  }, [selectedItem?.id, initialPageNumber, pagePairs.length]);

  const activePair = pagePairs[Math.min(pageIdx, Math.max(0, pagePairs.length - 1))];

  // Render high-res original & compressed page images when document/page/compressedBytes changes
  useEffect(() => {
    let cancelled = false;
    if (!selectedItem || !selectedItem.compressedBytes || !activePair) {
      setOrigImg(null);
      setCompImg(null);
      return;
    }

    const run = async () => {
      setRendering(true);
      setRenderError(null);
      try {
        const [origDoc, compDoc] = await Promise.all([
          openPdfJsDocument(selectedItem.originalBytes),
          openPdfJsDocument(selectedItem.compressedBytes!),
        ]);

        try {
          const targetRenderScale = 2.0; // crisp 144 DPI+ preview for inspecting compression artifacts at 200% zoom
          const [oRes, cRes] = await Promise.all([
            renderPageToCanvas(origDoc, activePair.origPage, {
              scale: targetRenderScale,
              maxWidth: 1650,
              maxHeight: 2200,
              addedRotation: activePair.addedRotation,
              background: '#ffffff',
            }),
            renderPageToCanvas(compDoc, activePair.compPage, {
              scale: targetRenderScale,
              maxWidth: 1650,
              maxHeight: 2200,
              background: '#ffffff',
            }),
          ]);

          if (cancelled) return;
          // Use lossless PNG data URLs for the viewer so the viewer itself introduces ZERO extra artifacts!
          setOrigImg({
            url: oRes.canvas.toDataURL('image/png'),
            w: oRes.width,
            h: oRes.height,
          });
          setCompImg({
            url: cRes.canvas.toDataURL('image/png'),
            w: cRes.width,
            h: cRes.height,
          });
        } finally {
          await Promise.all([
            origDoc.destroy().catch(() => {}),
            compDoc.destroy().catch(() => {}),
          ]);
        }
      } catch (err) {
        if (!cancelled) {
          setRenderError(err instanceof Error ? err.message : 'Unable to render page preview.');
        }
      } finally {
        if (!cancelled) setRendering(false);
      }
    };

    run();
    return () => {
      cancelled = true;
    };
  }, [
    selectedItem?.id,
    selectedItem?.compressedBytes,
    activePair?.origPage,
    activePair?.compPage,
    activePair?.addedRotation,
  ]);

  const updateSplitFromClientX = useCallback((clientX: number) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.max(2, Math.min(98, pct)));
  }, []);

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      if (!draggingRef.current) return;
      updateSplitFromClientX(e.clientX);
    };
    const onUp = () => {
      draggingRef.current = false;
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onUp);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
    };
  }, [updateSplitFromClientX]);

  if (!selectedItem) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-dot-grid">
        <Columns2 className="w-8 h-8 text-slate-600 mb-3" />
        <p className="text-[14px] font-medium text-slate-300">No document selected</p>
        <p className="text-[12px] text-slate-500 mt-1 max-w-sm">
          Add and compress a PDF document to compare original and compressed rendering side by side.
        </p>
      </div>
    );
  }

  const isDone = selectedItem.status === 'done' && Boolean(selectedItem.compressedBytes);
  const isProcessing = selectedItem.status === 'processing';
  const delta =
    isDone && selectedItem.compressedSize !== undefined
      ? formatDeltaPercent(selectedItem.originalSize, selectedItem.compressedSize)
      : null;

  const cycleZoom = (dir: 1 | -1) => {
    const idx = ZOOM_LEVELS.indexOf(zoom);
    const next = Math.max(0, Math.min(ZOOM_LEVELS.length - 1, (idx === -1 ? 0 : idx) + dir));
    setZoom(ZOOM_LEVELS[next]);
  };

  // Display width calculations
  const baseWidthPx = origImg ? Math.round(origImg.w / 2) : 612;
  const zoomedWidthPx = zoom === 'fit' ? undefined : Math.round(baseWidthPx * zoom);

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#07090D]">
      {/* Compare Toolbar */}
      <div className="shrink-0 px-3.5 py-2 border-b border-[#1D2636] bg-[#0C1017] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {items.length > 1 ? (
            <select
              value={selectedItem.id}
              onChange={(e) => onSelectFile(e.target.value)}
              className="h-7 max-w-[230px] px-2 rounded-[4px] bg-[#111722] border border-[#253247] text-[11.5px] text-slate-100 focus:border-cyan-400 focus:outline-none cursor-pointer"
            >
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.name} {it.status === 'done' ? '✓' : ''}
                </option>
              ))}
            </select>
          ) : (
            <span className="text-[12px] font-medium text-slate-200 truncate max-w-[220px]">
              {selectedItem.name}
            </span>
          )}

          {isDone && pagePairs.length > 0 && (
            <div className="flex items-center gap-1 bg-[#080B10] border border-[#1F293B] rounded-[4px] p-0.5 font-mono text-[11px] tabular-nums">
              <button
                type="button"
                disabled={pageIdx <= 0}
                onClick={() => setPageIdx((i) => Math.max(0, i - 1))}
                className="w-6 h-6 rounded-[2px] hover:bg-[#172030] text-slate-300 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                aria-label="Previous page"
              >
                <ChevronLeft className="w-3.5 h-3.5" />
              </button>
              <span className="px-1.5 text-slate-300">
                P{activePair?.origPage} <span className="text-slate-600">({pageIdx + 1}/{pagePairs.length})</span>
              </span>
              <button
                type="button"
                disabled={pageIdx >= pagePairs.length - 1}
                onClick={() => setPageIdx((i) => Math.min(pagePairs.length - 1, i + 1))}
                className="w-6 h-6 rounded-[2px] hover:bg-[#172030] text-slate-300 disabled:opacity-30 flex items-center justify-center cursor-pointer"
                aria-label="Next page"
              >
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          {/* Split vs Dual Toggle */}
          <div className="flex items-center p-0.5 rounded-[4px] bg-[#080B10] border border-[#1F293B]">
            <button
              type="button"
              onClick={() => setViewMode('split')}
              className={`px-2 py-1 rounded-[2px] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                viewMode === 'split'
                  ? 'bg-cyan-500/18 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <SlidersHorizontal className="w-3 h-3" />
              <span>Split</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('dual')}
              className={`px-2 py-1 rounded-[2px] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer ${
                viewMode === 'dual'
                  ? 'bg-cyan-500/18 text-cyan-200'
                  : 'text-slate-400 hover:text-slate-200'
              }`}
            >
              <Columns2 className="w-3 h-3" />
              <span>Side-by-Side</span>
            </button>
          </div>

          {/* Zoom Controls */}
          <div className="flex items-center gap-0.5 p-0.5 rounded-[4px] bg-[#080B10] border border-[#1F293B] font-mono text-[10.5px] tabular-nums">
            <button
              type="button"
              onClick={() => cycleZoom(-1)}
              disabled={zoom === ZOOM_LEVELS[0]}
              className="w-6 h-6 rounded-[2px] hover:bg-[#172030] text-slate-400 hover:text-slate-100 disabled:opacity-30 flex items-center justify-center cursor-pointer"
              title="Zoom out"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setZoom('fit')}
              className="px-1.5 h-6 text-slate-200 hover:text-cyan-300 cursor-pointer"
              title="Reset zoom to fit"
            >
              {zoom === 'fit' ? 'FIT' : `${Math.round(zoom * 100)}%`}
            </button>
            <button
              type="button"
              onClick={() => cycleZoom(1)}
              disabled={zoom === ZOOM_LEVELS[ZOOM_LEVELS.length - 1]}
              className="w-6 h-6 rounded-[2px] hover:bg-[#172030] text-slate-400 hover:text-slate-100 disabled:opacity-30 flex items-center justify-center cursor-pointer"
              title="Zoom in"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowGrid((v) => !v)}
            className={`w-7 h-7 rounded-[4px] border flex items-center justify-center transition-colors cursor-pointer ${
              showGrid
                ? 'bg-[#141D2B] border-[#2C3C55] text-cyan-300'
                : 'bg-[#080B10] border-[#1F293B] text-slate-500 hover:text-slate-300'
            }`}
            title="Toggle background grid"
          >
            <Grid className="w-3.5 h-3.5" />
          </button>

          {isDone && (
            <button
              type="button"
              onClick={() => onDownloadOne(selectedItem.id)}
              className="h-7 px-2.5 rounded-[4px] bg-emerald-500 hover:bg-emerald-400 text-[#04150E] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Download</span>
            </button>
          )}
        </div>
      </div>

      {/* Main Comparison Viewport */}
      {!isDone ? (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-dot-grid">
          <div className="w-11 h-11 rounded-lg bg-[#111722] border border-[#243146] flex items-center justify-center mb-3 text-slate-400">
            {isProcessing ? (
              <Loader2 className="w-5 h-5 text-cyan-400 animate-spin" />
            ) : (
              <FileText className="w-5 h-5" />
            )}
          </div>
          <p className="text-[14px] font-semibold text-slate-200">
            {isProcessing ? 'Compressing document...' : 'Document not yet compressed'}
          </p>
          <p className="text-[12px] text-slate-400 mt-1 max-w-sm">
            {isProcessing
              ? selectedItem.statusDetail
              : 'Run compression on this PDF to inspect an interactive lossless comparison between original and compressed pages.'}
          </p>
          {!isProcessing && (
            <button
              type="button"
              onClick={() => onCompressOne(selectedItem.id)}
              disabled={selectedItem.analysis?.metadata.isEncrypted}
              className="mt-4 h-9 px-4 rounded-[5px] bg-cyan-500 hover:bg-cyan-400 text-[#041016] text-[12.5px] font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-40"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Compress Now to Compare</span>
            </button>
          )}
        </div>
      ) : (
        <div
          className={`flex-1 overflow-auto p-4 sm:p-6 flex flex-col items-center ${
            showGrid ? 'bg-dot-grid-dense' : 'bg-[#07090D]'
          }`}
        >
          {/* Floating comparison telemetry header */}
          <div className="mb-3 flex flex-wrap items-center justify-center gap-2 font-mono text-[11px] tabular-nums">
            <span className="px-2.5 py-1 rounded bg-[#0E131D] border border-[#263348] text-slate-300">
              ORIGINAL: <strong className="text-slate-100">{formatBytes(selectedItem.originalSize)}</strong>
            </span>
            <span className="text-slate-600">vs.</span>
            <span className="px-2.5 py-1 rounded bg-[#0E131D] border border-emerald-500/35 text-slate-300">
              COMPRESSED:{' '}
              <strong className="text-emerald-300">
                {formatBytes(selectedItem.compressedSize!)}
              </strong>{' '}
              {delta && (
                <span className={delta.improved ? 'text-emerald-400' : 'text-slate-400'}>
                  ({delta.label})
                </span>
              )}
            </span>
            {selectedItem.stats && selectedItem.usedSettings && selectedItem.usedSettings.mode !== 'lossless' && (
              <span className="px-2 py-1 rounded bg-[#0C1018] border border-[#1E2839] text-slate-400">
                {selectedItem.usedSettings.mode} · {selectedItem.stats.finalDpi} DPI · Q{selectedItem.stats.finalQuality}
              </span>
            )}
          </div>

          {rendering ? (
            <div className="flex-1 min-h-[320px] flex items-center justify-center gap-2.5 text-slate-400 text-[12.5px]">
              <Loader2 className="w-4 h-4 text-cyan-400 animate-spin" />
              <span>Rendering lossless page comparison...</span>
            </div>
          ) : renderError ? (
            <div className="p-6 rounded-md bg-rose-500/10 border border-rose-500/30 text-rose-300 text-[12.5px]">
              {renderError}
            </div>
          ) : origImg && compImg ? (
            viewMode === 'split' ? (
              <div className="flex flex-col items-center gap-2 max-w-full">
                <div
                  ref={stageRef}
                  tabIndex={0}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft') {
                      e.preventDefault();
                      setSplitPct((p) => Math.max(2, p - 4));
                    } else if (e.key === 'ArrowRight') {
                      e.preventDefault();
                      setSplitPct((p) => Math.min(98, p + 4));
                    }
                  }}
                  onPointerDown={(e) => {
                    draggingRef.current = true;
                    updateSplitFromClientX(e.clientX);
                  }}
                  style={{
                    width: zoomedWidthPx ? `${zoomedWidthPx}px` : undefined,
                    maxWidth: zoom === 'fit' ? 'min(100%, 720px)' : 'none',
                  }}
                  className="relative select-none overflow-hidden rounded-[4px] border border-[#2C3A52] shadow-2xl shadow-black/70 bg-white cursor-ew-resize outline-none focus-visible:ring-2 focus-visible:ring-cyan-400 touch-none"
                >
                  {/* Base Layer: Compressed (right side) */}
                  <img
                    src={compImg.url}
                    alt="Compressed page rendering"
                    draggable={false}
                    className="block w-full h-auto pointer-events-none"
                  />

                  {/* Clipped Overlay Layer: Original (left side) */}
                  <img
                    src={origImg.url}
                    alt="Original page rendering"
                    draggable={false}
                    style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
                    className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                  />

                  {/* Corner labels */}
                  <div className="pointer-events-none absolute top-2.5 left-2.5 px-2 py-0.5 rounded bg-[#090C12]/85 border border-slate-600/70 font-mono text-[10px] font-semibold text-slate-100 backdrop-blur-xs">
                    ORIGINAL
                  </div>
                  <div className="pointer-events-none absolute top-2.5 right-2.5 px-2 py-0.5 rounded bg-[#090C12]/85 border border-emerald-400/60 font-mono text-[10px] font-semibold text-emerald-300 backdrop-blur-xs">
                    COMPRESSED
                  </div>

                  {/* Draggable Vertical Hairline + Precision Handle */}
                  <div
                    style={{ left: `${splitPct}%` }}
                    className="pointer-events-none absolute inset-y-0 -translate-x-1/2 flex items-center justify-center"
                  >
                    <div className="w-[2px] h-full bg-cyan-400 shadow-[0_0_10px_rgba(34,211,238,0.85)]" />
                    <div className="absolute w-8 h-8 rounded-full bg-[#0A0F17] border-2 border-cyan-400 shadow-lg flex items-center justify-center text-cyan-300">
                      <MoveHorizontal className="w-4 h-4" />
                    </div>
                  </div>
                </div>
                <span className="font-mono text-[10.5px] text-slate-500">
                  Drag divider or use ← / → arrow keys · Split: {Math.round(splitPct)}%
                </span>
              </div>
            ) : (
              /* Side-by-Side Dual Pane */
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 w-full max-w-6xl items-start">
                <div className="flex flex-col gap-1.5 items-center overflow-auto">
                  <span className="font-mono text-[10.5px] text-slate-300 bg-[#0E131D] border border-[#243146] px-2 py-0.5 rounded">
                    ORIGINAL · {formatBytes(selectedItem.originalSize)}
                  </span>
                  <div
                    style={{ width: zoomedWidthPx ? `${zoomedWidthPx}px` : '100%' }}
                    className="rounded-[4px] border border-[#2A374E] overflow-hidden shadow-xl bg-white"
                  >
                    <img src={origImg.url} alt="Original page" className="block w-full h-auto" />
                  </div>
                </div>
                <div className="flex flex-col gap-1.5 items-center overflow-auto">
                  <span className="font-mono text-[10.5px] text-emerald-300 bg-[#0E131D] border border-emerald-500/40 px-2 py-0.5 rounded">
                    COMPRESSED · {formatBytes(selectedItem.compressedSize!)} {delta ? `(${delta.label})` : ''}
                  </span>
                  <div
                    style={{ width: zoomedWidthPx ? `${zoomedWidthPx}px` : '100%' }}
                    className="rounded-[4px] border border-emerald-500/40 overflow-hidden shadow-xl bg-white"
                  >
                    <img src={compImg.url} alt="Compressed page" className="block w-full h-auto" />
                  </div>
                </div>
              </div>
            )
          ) : null}
        </div>
      )}
    </div>
  );
};
