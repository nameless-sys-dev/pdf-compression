import React from 'react';
import {
  AlertTriangle,
  Archive,
  ArrowRight,
  CheckCircle2,
  Columns2,
  Download,
  FileText,
  Loader2,
  Microscope,
  Play,
  Plus,
  RotateCw,
  Trash2,
  XCircle,
} from 'lucide-react';
import { CompressionSettings, PdfQueueItem } from '../types/pdf';
import {
  estimateCompressedSize,
  formatBytes,
  formatDeltaPercent,
  formatDuration,
} from '../utils/format';

interface QueueViewProps {
  items: PdfQueueItem[];
  selectedId: string | null;
  globalSettings: CompressionSettings;
  isBatchRunning: boolean;
  isZipping: boolean;
  onSelect: (id: string) => void;
  onAddFiles: () => void;
  onCompressOne: (id: string) => void;
  onDownloadOne: (id: string) => void;
  onDownloadZip: () => void;
  onRemoveOne: (id: string) => void;
  onInspect: (id: string) => void;
  onCompare: (id: string) => void;
}

export const QueueView: React.FC<QueueViewProps> = ({
  items,
  selectedId,
  globalSettings,
  isBatchRunning,
  isZipping,
  onSelect,
  onAddFiles,
  onCompressOne,
  onDownloadOne,
  onDownloadZip,
  onRemoveOne,
  onInspect,
  onCompare,
}) => {
  const completedItems = items.filter((i) => i.status === 'done' && i.compressedBytes);
  const totalOrig = items.reduce((s, i) => s + i.originalSize, 0);
  const completedOrig = completedItems.reduce((s, i) => s + i.originalSize, 0);
  const completedOut = completedItems.reduce((s, i) => s + (i.compressedSize ?? i.originalSize), 0);
  const completedDelta = completedOrig > 0 ? formatDeltaPercent(completedOrig, completedOut) : null;

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#080B10]">
      {/* Scrollable Queue Container */}
      <div className="flex-1 overflow-y-auto p-3.5 sm:p-4 space-y-2.5">
        {items.map((item) => {
          const isSelected = item.id === selectedId;
          const activeSettings = item.customSettings ?? globalSettings;
          const includedCount = item.pages.filter((p) => p.included).length;
          const totalPages = item.pages.length || item.analysis?.pageCount || 0;
          const hasPageExclusion = totalPages > 0 && includedCount < totalPages;
          const hasRotations = item.pages.some((p) => p.addedRotation !== 0);
          const estimate = estimateCompressedSize(
            item.originalSize,
            item.analysis,
            activeSettings,
            totalPages > 0 ? includedCount : undefined
          );

          const isDone = item.status === 'done' && item.compressedSize !== undefined;
          const isProcessing = item.status === 'processing' || item.status === 'analyzing';
          const isError = item.status === 'error';

          const delta = isDone ? formatDeltaPercent(item.originalSize, item.compressedSize!) : null;
          const ratioWidthPct = isDone
            ? Math.max(4, Math.min(100, (item.compressedSize! / Math.max(1, item.originalSize)) * 100))
            : Math.max(6, Math.min(100, (estimate.midBytes / Math.max(1, item.originalSize)) * 100));

          const targetMissed = isDone && item.stats?.targetSizeMet === false;
          const modeLabel =
            activeSettings.mode === 'smart'
              ? 'Smart'
              : activeSettings.mode === 'rasterize'
              ? 'Rasterize'
              : 'Lossless';

          return (
            <div
              key={item.id}
              onClick={() => onSelect(item.id)}
              className={`group relative rounded-md border transition-all cursor-pointer overflow-hidden ${
                isSelected
                  ? 'bg-[#101621] border-[#2E405B] shadow-[inset_2px_0_0_0_#22D3EE]'
                  : 'bg-[#0C1018] border-[#1C2534] hover:border-[#29364C] hover:bg-[#0E131D]'
              }`}
            >
              <div className="p-3 sm:p-3.5 flex flex-col sm:flex-row sm:items-center gap-3.5">
                {/* Thumbnail + File identity */}
                <div className="flex items-start sm:items-center gap-3 min-w-0 flex-1">
                  <div className="relative w-11 h-14 shrink-0 rounded-[4px] bg-[#141B27] border border-[#243045] overflow-hidden flex items-center justify-center">
                    {item.previewThumbnail ? (
                      <img
                        src={item.previewThumbnail}
                        alt={`Page 1 of ${item.name}`}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <FileText className="w-4 h-4 text-slate-500" />
                    )}
                    {totalPages > 0 && (
                      <span className="absolute bottom-0.5 right-0.5 px-1 py-px rounded-[2px] bg-[#090C11]/90 border border-[#273347] font-mono text-[9px] text-slate-200 leading-none tabular-nums">
                        {totalPages}p
                      </span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <p
                        className="text-[13px] font-medium text-slate-100 truncate"
                        title={item.name}
                      >
                        {item.name}
                      </p>
                      {item.customSettings && (
                        <span className="shrink-0 font-mono text-[9.5px] px-1.5 py-0.5 rounded bg-cyan-500/12 text-cyan-300 border border-cyan-500/30">
                          Custom
                        </span>
                      )}
                      {isDone && !targetMissed && (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                      )}
                      {targetMissed && (
                        <span
                          title={item.stats?.note}
                          className="shrink-0 inline-flex items-center gap-1 font-mono text-[9.5px] px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-300 border border-amber-500/30"
                        >
                          <AlertTriangle className="w-2.5 h-2.5" />
                          Target floor
                        </span>
                      )}
                      {isError && <XCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />}
                    </div>

                    {/* Metadata chips line */}
                    <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-mono text-[10.5px] text-slate-400 tabular-nums">
                      {item.analysis ? (
                        <>
                          <span className="text-slate-500">PDF {item.analysis.metadata.pdfVersion}</span>
                          <span>
                            {item.analysis.imageCount} img
                          </span>
                          <span>
                            {item.analysis.fontCount} font{item.analysis.fontCount === 1 ? '' : 's'}
                          </span>
                          {item.analysis.duplicateStreamCount > 0 && !isDone && (
                            <span
                              className="text-cyan-400/90"
                              title="Duplicate binary streams detected that can be merged."
                            >
                              {item.analysis.duplicateStreamCount} dup ({formatBytes(item.analysis.duplicateStreamBytes, 0)})
                            </span>
                          )}
                          {item.analysis.metadata.isEncrypted && (
                            <span className="text-rose-400">Encrypted</span>
                          )}
                        </>
                      ) : (
                        <span className="text-slate-500">Inspecting document structure...</span>
                      )}

                      {hasPageExclusion && (
                        <span className="text-amber-300/90">
                          {includedCount}/{totalPages} pages
                        </span>
                      )}
                      {hasRotations && <span className="text-indigo-300">Rotated</span>}
                      <span className="text-slate-600 hidden md:inline">·</span>
                      <span className="text-slate-500 hidden md:inline">
                        {modeLabel}
                        {activeSettings.mode !== 'lossless'
                          ? ` · ${activeSettings.targetDpi} DPI · Q${activeSettings.imageQuality}`
                          : ''}
                        {activeSettings.colorSpace !== 'original' && activeSettings.mode !== 'lossless'
                          ? ` · ${activeSettings.colorSpace}`
                          : ''}
                      </span>
                    </div>

                    {/* Active status / error / completion micro-note */}
                    {isProcessing && (
                      <div className="mt-2 flex items-center gap-2 text-[11px] text-cyan-300">
                        <Loader2 className="w-3 h-3 animate-spin shrink-0" />
                        <span className="truncate font-mono text-[10.5px]">{item.statusDetail}</span>
                        <span className="ml-auto font-mono text-[10.5px] tabular-nums text-cyan-200">
                          {Math.round(item.progress)}%
                        </span>
                      </div>
                    )}
                    {isError && item.error && (
                      <p className="mt-1.5 text-[11px] text-rose-400 leading-snug">{item.error}</p>
                    )}
                    {isDone && item.stats && (
                      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 font-mono text-[10px] text-slate-500 tabular-nums">
                        <span>{formatDuration(item.stats.elapsedMs)}</span>
                        {item.stats.passesRun > 1 && <span>{item.stats.passesRun} passes (Q{item.stats.finalQuality}, {item.stats.finalDpi} DPI)</span>}
                        {item.stats.imagesRecompressed > 0 && (
                          <span>{item.stats.imagesRecompressed} img optimized</span>
                        )}
                        {item.stats.duplicatesMerged > 0 && (
                          <span className="text-emerald-400/80">
                            {item.stats.duplicatesMerged} dup merged
                          </span>
                        )}
                        {item.stats.keptOriginalFallback && (
                          <span className="text-amber-300/80">Original retained (already optimal)</span>
                        )}
                      </div>
                    )}
                  </div>
                </div>

                {/* Size Telemetry Column */}
                <div className="sm:w-52 shrink-0 flex flex-col justify-center gap-1.5 sm:pl-2 sm:border-l sm:border-[#1B2433]">
                  <div className="flex items-center justify-between gap-1.5 font-mono text-[11.5px] tabular-nums">
                    <span className="text-slate-400">{formatBytes(item.originalSize)}</span>
                    <ArrowRight className="w-3 h-3 text-slate-600 shrink-0" />
                    {isDone && delta ? (
                      <div className="flex items-center gap-1.5">
                        <span className="text-slate-100 font-semibold">
                          {formatBytes(item.compressedSize!)}
                        </span>
                        <span
                          className={`px-1.5 py-0.5 rounded text-[10px] font-semibold leading-none ${
                            delta.improved
                              ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                              : 'bg-slate-700/40 text-slate-300 border border-slate-600/40'
                          }`}
                        >
                          {delta.label}
                        </span>
                      </div>
                    ) : (
                      <span className="text-slate-500 text-[11px]">
                        ~{formatBytes(estimate.midBytes, 1)} <span className="text-[9.5px]">est.</span>
                      </span>
                    )}
                  </div>

                  {/* Proportional size bar */}
                  <div className="h-1.5 w-full rounded-full bg-[#18202E] overflow-hidden relative">
                    {isDone ? (
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          delta?.improved ? 'bg-emerald-400' : 'bg-slate-400'
                        }`}
                        style={{ width: `${ratioWidthPct}%` }}
                      />
                    ) : (
                      <div
                        className="h-full rounded-full bg-cyan-500/35 border-r border-cyan-400/70 transition-all duration-300"
                        style={{ width: `${ratioWidthPct}%` }}
                      />
                    )}
                  </div>
                </div>

                {/* Row Actions */}
                <div
                  className="flex items-center justify-end gap-1 shrink-0"
                  onClick={(e) => e.stopPropagation()}
                >
                  <button
                    type="button"
                    onClick={() => onInspect(item.id)}
                    disabled={item.status === 'analyzing'}
                    className="h-7 px-2 rounded-[4px] bg-[#131A26] hover:bg-[#1A2435] border border-[#232F43] text-[11px] font-medium text-slate-300 hover:text-slate-100 inline-flex items-center gap-1 transition-colors disabled:opacity-40 cursor-pointer"
                    title="Inspect pages, metadata, and stream composition"
                  >
                    <Microscope className="w-3.5 h-3.5 text-slate-400" />
                    <span className="hidden xl:inline">Inspect</span>
                  </button>

                  {isDone && (
                    <button
                      type="button"
                      onClick={() => onCompare(item.id)}
                      className="h-7 px-2 rounded-[4px] bg-[#131A26] hover:bg-[#1A2435] border border-[#232F43] text-[11px] font-medium text-slate-300 hover:text-cyan-300 inline-flex items-center gap-1 transition-colors cursor-pointer"
                      title="Compare original vs. compressed pages side by side"
                    >
                      <Columns2 className="w-3.5 h-3.5 text-cyan-400" />
                      <span className="hidden xl:inline">Compare</span>
                    </button>
                  )}

                  {isDone ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onCompressOne(item.id)}
                        disabled={isBatchRunning || isProcessing}
                        className="h-7 w-7 rounded-[4px] bg-[#131A26] hover:bg-[#1A2435] border border-[#232F43] text-slate-400 hover:text-slate-100 inline-flex items-center justify-center transition-colors disabled:opacity-40 cursor-pointer"
                        title="Re-compress with current settings"
                      >
                        <RotateCw className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDownloadOne(item.id)}
                        className="h-7 px-2.5 rounded-[4px] bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors cursor-pointer"
                        title={`Download ${item.outputFilename || item.name}`}
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Save</span>
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      onClick={() => onCompressOne(item.id)}
                      disabled={isBatchRunning || isProcessing || item.analysis?.metadata.isEncrypted}
                      className="h-7 px-2.5 rounded-[4px] bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-cyan-300 text-[11px] font-semibold inline-flex items-center gap-1 transition-colors disabled:opacity-40 cursor-pointer"
                      title="Compress this document"
                    >
                      {isProcessing ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Play className="w-3 h-3 fill-current" />
                      )}
                      <span>Run</span>
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onRemoveOne(item.id)}
                    disabled={isProcessing}
                    className="h-7 w-7 rounded-[4px] hover:bg-rose-500/15 border border-transparent hover:border-rose-500/30 text-slate-500 hover:text-rose-400 inline-flex items-center justify-center transition-colors disabled:opacity-30 cursor-pointer"
                    title="Remove from queue"
                    aria-label={`Remove ${item.name}`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Determinate bottom progress rail during processing */}
              {isProcessing && (
                <div className="h-[2.5px] w-full bg-[#131B28] overflow-hidden">
                  <div
                    className="h-full animate-progress-shimmer transition-all duration-150"
                    style={{ width: `${Math.max(6, Math.min(100, item.progress))}%` }}
                  />
                </div>
              )}
            </div>
          );
        })}

        {/* Compact inline add-more trigger */}
        <button
          type="button"
          onClick={onAddFiles}
          className="w-full py-3 rounded-md border border-dashed border-[#212B3D] hover:border-cyan-500/50 bg-[#0A0E15]/60 hover:bg-[#0D131D] text-[12px] text-slate-400 hover:text-cyan-300 flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Add more PDF files or drop them anywhere in this window</span>
        </button>
      </div>

      {/* Batch Summary Sticky Footer */}
      <div className="shrink-0 bg-[#0C1017] border-t border-[#1D2635] px-4 py-2.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono text-[11px] tabular-nums">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">Queue:</span>
            <span className="text-slate-200">
              {completedItems.length}/{items.length} done
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">Total input:</span>
            <span className="text-slate-200">{formatBytes(totalOrig)}</span>
          </div>
          {completedDelta && completedItems.length > 0 && (
            <div className="flex items-center gap-1.5">
              <span className="text-slate-500">Saved:</span>
              <span className={completedDelta.improved ? 'text-emerald-300 font-semibold' : 'text-slate-300'}>
                {completedDelta.improved ? formatBytes(completedDelta.savedBytes) : '0 B'} ({completedDelta.label})
              </span>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {completedItems.length === 1 && (
            <button
              type="button"
              onClick={() => onDownloadOne(completedItems[0].id)}
              className="h-8 px-3 rounded-[5px] bg-emerald-500 hover:bg-emerald-400 text-[#04150E] text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download PDF</span>
            </button>
          )}
          {completedItems.length >= 2 && (
            <button
              type="button"
              onClick={onDownloadZip}
              disabled={isZipping}
              className="h-8 px-3 rounded-[5px] bg-emerald-500 hover:bg-emerald-400 text-[#04150E] text-[12px] font-semibold inline-flex items-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
            >
              {isZipping ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Archive className="w-3.5 h-3.5" />
              )}
              <span>Download All ({completedItems.length}) as ZIP</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
