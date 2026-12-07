import React, { useEffect, useState } from 'react';
import {
  Check,
  Columns2,
  FileText,
  Image as ImageIcon,
  Info,
  Layers,
  Loader2,
  RotateCw,
} from 'lucide-react';
import {
  CompositionBreakdown,
  CompressionSettings,
  PdfQueueItem,
} from '../types/pdf';
import {
  formatBytes,
  formatDeltaPercent,
  formatDimensionsPt,
} from '../utils/format';

interface InspectorViewProps {
  items: PdfQueueItem[];
  selectedItem: PdfQueueItem | null;
  activeSettings: CompressionSettings;
  onSelectFile: (id: string) => void;
  onTogglePage: (fileId: string, pageNumber: number) => void;
  onRotatePage: (fileId: string, pageNumber: number) => void;
  onBulkPageAction: (
    fileId: string,
    action: 'all' | 'odd' | 'even' | 'invert' | 'reset_rotation'
  ) => void;
  onRequestThumbnails: (fileId: string) => void;
  onComparePage: (fileId: string, pageNumber: number) => void;
  onCompressSelected: () => void;
}

const SEGMENTS: Array<{
  key: keyof Omit<CompositionBreakdown, 'totalBytes'>;
  label: string;
  colorClass: string;
  dotClass: string;
}> = [
  { key: 'imagesBytes', label: 'Images', colorClass: 'bg-cyan-400', dotClass: 'bg-cyan-400' },
  { key: 'fontsBytes', label: 'Fonts', colorClass: 'bg-indigo-400', dotClass: 'bg-indigo-400' },
  { key: 'contentBytes', label: 'Page Content', colorClass: 'bg-emerald-400', dotClass: 'bg-emerald-400' },
  { key: 'metadataBytes', label: 'Metadata & XMP', colorClass: 'bg-amber-400', dotClass: 'bg-amber-400' },
  { key: 'structureBytes', label: 'Structure & Overhead', colorClass: 'bg-slate-500', dotClass: 'bg-slate-500' },
];

const StackedBar: React.FC<{
  composition: CompositionBreakdown;
  referenceTotal: number;
  label: string;
}> = ({ composition, referenceTotal, label }) => {
  const outerPct = referenceTotal > 0 ? Math.max(2, Math.min(100, (composition.totalBytes / referenceTotal) * 100)) : 100;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between font-mono text-[10.5px] tabular-nums">
        <span className="text-slate-400">{label}</span>
        <span className="text-slate-200 font-medium">{formatBytes(composition.totalBytes)}</span>
      </div>
      <div className="h-3 w-full rounded-[3px] bg-[#070A0F] border border-[#1B2433] overflow-hidden p-px">
        <div
          className="h-full flex rounded-[2px] overflow-hidden transition-all duration-500 gap-px"
          style={{ width: `${outerPct}%` }}
        >
          {SEGMENTS.map((seg) => {
            const val = composition[seg.key];
            if (val <= 0 || composition.totalBytes <= 0) return null;
            const pct = (val / composition.totalBytes) * 100;
            return (
              <div
                key={seg.key}
                className={`${seg.colorClass} h-full transition-all duration-300`}
                style={{ width: `${pct}%` }}
                title={`${seg.label}: ${formatBytes(val)} (${pct.toFixed(1)}%)`}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
};

export const InspectorView: React.FC<InspectorViewProps> = ({
  items,
  selectedItem,
  activeSettings,
  onSelectFile,
  onTogglePage,
  onRotatePage,
  onBulkPageAction,
  onRequestThumbnails,
  onComparePage,
  onCompressSelected,
}) => {
  const [detailTab, setDetailTab] = useState<'pages' | 'images' | 'metadata'>('pages');

  useEffect(() => {
    if (selectedItem && selectedItem.analysis && selectedItem.pages.some((p) => !p.thumbnailUrl)) {
      onRequestThumbnails(selectedItem.id);
    }
  }, [selectedItem?.id, selectedItem?.analysis]);

  if (!selectedItem) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-dot-grid">
        <FileText className="w-8 h-8 text-slate-600 mb-3" />
        <p className="text-[14px] font-medium text-slate-300">No document selected</p>
        <p className="text-[12px] text-slate-500 mt-1 max-w-sm">
          Add a PDF file to inspect its internal object composition, metadata, embedded images, and individual pages.
        </p>
      </div>
    );
  }

  const analysis = selectedItem.analysis;
  if (!analysis) {
    return (
      <div className="flex-1 flex items-center justify-center gap-2.5 text-slate-400 text-[13px] bg-[#080B10]">
        <Loader2 className="w-4 h-4 text-cyan-400 animate-spin" />
        <span>Analyzing PDF internal structure...</span>
      </div>
    );
  }

  const compAfter = selectedItem.compressedAnalysis?.composition;
  const isDone = selectedItem.status === 'done' && selectedItem.compressedSize !== undefined;
  const delta = isDone ? formatDeltaPercent(selectedItem.originalSize, selectedItem.compressedSize!) : null;
  const includedPages = selectedItem.pages.filter((p) => p.included).length;
  const hasRotations = selectedItem.pages.some((p) => p.addedRotation !== 0);

  const meta = analysis.metadata;
  const metaRows: Array<{ label: string; value: string; willStrip?: boolean }> = [
    { label: 'Title', value: meta.title || '—', willStrip: activeSettings.removeMetadata && Boolean(meta.title) },
    { label: 'Author', value: meta.author || '—', willStrip: activeSettings.removeMetadata && Boolean(meta.author) },
    { label: 'Subject', value: meta.subject || '—', willStrip: activeSettings.removeMetadata && Boolean(meta.subject) },
    { label: 'Keywords', value: meta.keywords || '—', willStrip: activeSettings.removeMetadata && Boolean(meta.keywords) },
    { label: 'Creator Tool', value: meta.creator || '—', willStrip: activeSettings.removeMetadata && Boolean(meta.creator) },
    { label: 'PDF Producer', value: meta.producer || '—', willStrip: activeSettings.removeMetadata && Boolean(meta.producer) },
    { label: 'Created Date', value: meta.creationDate || '—' },
    { label: 'Modified Date', value: meta.modificationDate || '—' },
    {
      label: 'XMP XML Stream',
      value: meta.hasXmpMetadata ? `Present (${formatBytes(meta.xmpBytes)})` : 'None',
      willStrip: activeSettings.removeMetadata && meta.hasXmpMetadata,
    },
    {
      label: 'Interactive Forms',
      value: meta.formFieldCount > 0 ? `${meta.formFieldCount} field${meta.formFieldCount === 1 ? '' : 's'}` : 'None',
      willStrip: activeSettings.flattenForms && meta.formFieldCount > 0,
    },
    {
      label: 'Annotations',
      value: meta.annotationCount > 0 ? `${meta.annotationCount} object${meta.annotationCount === 1 ? '' : 's'}` : 'None',
      willStrip: activeSettings.removeAnnotations && meta.annotationCount > 0,
    },
    {
      label: 'Bookmarks / Outlines',
      value: meta.hasOutlines ? 'Present' : 'None',
      willStrip: activeSettings.removeOutlines && meta.hasOutlines,
    },
    {
      label: 'Embedded Thumbnails',
      value: meta.thumbnailCount > 0 ? `${meta.thumbnailCount} thumbnail${meta.thumbnailCount === 1 ? '' : 's'}` : 'None',
      willStrip: activeSettings.removeThumbnails && meta.thumbnailCount > 0,
    },
    {
      label: 'JavaScript / OpenAction',
      value: meta.hasJavaScript ? 'Present' : 'None',
      willStrip: activeSettings.removeJavaScript && meta.hasJavaScript,
    },
  ];

  // Track mapping of original page number -> output 1-indexed page number for quick compare link
  const outputPageMap = new Map<number, number>();
  let outIdx = 1;
  for (const p of selectedItem.pages) {
    if (p.included) outputPageMap.set(p.pageNumber, outIdx++);
  }

  return (
    <div className="flex-1 flex flex-col min-h-0 bg-[#080B10] overflow-y-auto">
      <div className="p-4 sm:p-5 space-y-4 max-w-6xl w-full mx-auto">
        {/* Top File Selector Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-mono text-[10.5px] uppercase tracking-wider text-slate-500">
              Document
            </span>
            {items.length > 1 ? (
              <select
                value={selectedItem.id}
                onChange={(e) => onSelectFile(e.target.value)}
                className="h-8 max-w-[320px] px-2.5 rounded-[4px] bg-[#0F1520] border border-[#263246] focus:border-cyan-400 focus:outline-none text-[12.5px] text-slate-100 font-medium cursor-pointer"
              >
                {items.map((it) => (
                  <option key={it.id} value={it.id}>
                    {it.name} ({formatBytes(it.originalSize)})
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-[13.5px] font-semibold text-slate-100 truncate">
                {selectedItem.name}
              </span>
            )}
            <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#121925] border border-[#233045] text-slate-400">
              PDF {meta.pdfVersion}
            </span>
          </div>

          {isDone ? (
            <button
              type="button"
              onClick={() => onComparePage(selectedItem.id, 1)}
              className="h-8 px-3 rounded-[4px] bg-[#121925] hover:bg-[#192334] border border-[#28364C] text-[12px] font-medium text-cyan-300 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Columns2 className="w-3.5 h-3.5" />
              <span>Open Visual Diff</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={onCompressSelected}
              disabled={selectedItem.status === 'processing' || meta.isEncrypted}
              className="h-8 px-3 rounded-[4px] bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/40 text-[12px] font-medium text-cyan-200 disabled:opacity-40 cursor-pointer"
            >
              Compress Document
            </button>
          )}
        </div>

        {/* Stat Cards Row */}
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
          <div className="rounded-md bg-[#0C1018] border border-[#1D2636] p-3">
            <span className="block text-[10.5px] font-medium text-slate-500 uppercase tracking-wider">
              File Size
            </span>
            <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
              <span className="text-[16px] font-semibold text-slate-100">
                {isDone ? formatBytes(selectedItem.compressedSize!) : formatBytes(selectedItem.originalSize)}
              </span>
              {delta && (
                <span
                  className={`text-[11px] font-semibold ${
                    delta.improved ? 'text-emerald-400' : 'text-slate-400'
                  }`}
                >
                  {delta.label}
                </span>
              )}
            </div>
            <span className="block font-mono text-[10px] text-slate-500 mt-0.5 tabular-nums">
              {isDone ? `Input: ${formatBytes(selectedItem.originalSize)}` : 'Uncompressed input'}
            </span>
          </div>

          <div className="rounded-md bg-[#0C1018] border border-[#1D2636] p-3">
            <span className="block text-[10.5px] font-medium text-slate-500 uppercase tracking-wider">
              Pages Selected
            </span>
            <div className="mt-1 flex items-baseline gap-1.5 font-mono tabular-nums">
              <span className="text-[16px] font-semibold text-slate-100">{includedPages}</span>
              <span className="text-[12px] text-slate-500">/ {analysis.pageCount}</span>
            </div>
            <span className="block font-mono text-[10px] text-slate-500 mt-0.5">
              {includedPages < analysis.pageCount
                ? `${analysis.pageCount - includedPages} excluded`
                : 'All pages included'}
            </span>
          </div>

          <div className="rounded-md bg-[#0C1018] border border-[#1D2636] p-3">
            <span className="block text-[10.5px] font-medium text-slate-500 uppercase tracking-wider">
              Embedded Images
            </span>
            <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
              <span className="text-[16px] font-semibold text-slate-100">{analysis.imageCount}</span>
              <span className="text-[11px] text-cyan-400">
                {formatBytes(analysis.composition.imagesBytes, 1)}
              </span>
            </div>
            <span className="block font-mono text-[10px] text-slate-500 mt-0.5 tabular-nums">
              {analysis.duplicateStreamCount > 0
                ? `${analysis.duplicateStreamCount} duplicate stream${analysis.duplicateStreamCount === 1 ? '' : 's'}`
                : 'No duplicate streams'}
            </span>
          </div>

          <div className="rounded-md bg-[#0C1018] border border-[#1D2636] p-3">
            <span className="block text-[10.5px] font-medium text-slate-500 uppercase tracking-wider">
              Internal Objects
            </span>
            <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
              <span className="text-[16px] font-semibold text-slate-100">
                {selectedItem.compressedAnalysis?.objectCount ?? analysis.objectCount}
              </span>
              <span className="text-[10.5px] text-slate-500">
                {analysis.fontCount} font{analysis.fontCount === 1 ? '' : 's'}
              </span>
            </div>
            <span className="block font-mono text-[10px] text-slate-500 mt-0.5 tabular-nums">
              {analysis.streamCount} binary streams
            </span>
          </div>
        </div>

        {/* Byte Composition Breakdown Panel */}
        <div className="rounded-md bg-[#0C1018] border border-[#1D2636] p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[12.5px] font-semibold text-slate-200">
                Byte Composition Breakdown
              </h3>
              <p className="text-[11px] text-slate-500">
                Measured from internal PDF indirect object streams
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
              {SEGMENTS.map((seg) => (
                <div key={seg.key} className="flex items-center gap-1.5">
                  <span className={`w-2 h-2 rounded-[2px] ${seg.dotClass}`} />
                  <span>{seg.label}</span>
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2.5">
            <StackedBar
              composition={analysis.composition}
              referenceTotal={Math.max(analysis.composition.totalBytes, compAfter?.totalBytes ?? 0)}
              label="ORIGINAL"
            />
            {compAfter && (
              <StackedBar
                composition={compAfter}
                referenceTotal={Math.max(analysis.composition.totalBytes, compAfter.totalBytes)}
                label="COMPRESSED"
              />
            )}
          </div>

          {/* Numeric category grid */}
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 border-t border-[#18202E]">
            {SEGMENTS.map((seg) => {
              const orig = analysis.composition[seg.key];
              const pct = analysis.composition.totalBytes > 0 ? (orig / analysis.composition.totalBytes) * 100 : 0;
              const after = compAfter ? compAfter[seg.key] : undefined;
              return (
                <div key={seg.key} className="px-2 py-1.5 rounded bg-[#090C12] border border-[#171F2C]">
                  <div className="flex items-center gap-1.5 text-[10px] text-slate-400 truncate">
                    <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${seg.dotClass}`} />
                    <span className="truncate">{seg.label}</span>
                  </div>
                  <div className="mt-1 font-mono text-[11px] text-slate-200 font-medium tabular-nums">
                    {formatBytes(orig, 1)}{' '}
                    <span className="text-[9.5px] text-slate-500">({pct.toFixed(0)}%)</span>
                  </div>
                  {after !== undefined && (
                    <div className="font-mono text-[10px] text-cyan-300/90 tabular-nums mt-0.5">
                      → {formatBytes(after, 1)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Detail Sub-tabs */}
        <div className="rounded-md bg-[#0C1018] border border-[#1D2636] overflow-hidden">
          <div className="px-3 border-b border-[#1D2636] bg-[#0A0D14] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setDetailTab('pages')}
                className={`px-3 py-2.5 text-[12px] font-medium border-b-2 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  detailTab === 'pages'
                    ? 'border-cyan-400 text-slate-100'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Layers className="w-3.5 h-3.5" />
                <span>Pages ({analysis.pageCount})</span>
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('images')}
                className={`px-3 py-2.5 text-[12px] font-medium border-b-2 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  detailTab === 'images'
                    ? 'border-cyan-400 text-slate-100'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>Embedded Images ({analysis.images.length})</span>
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('metadata')}
                className={`px-3 py-2.5 text-[12px] font-medium border-b-2 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  detailTab === 'metadata'
                    ? 'border-cyan-400 text-slate-100'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Info className="w-3.5 h-3.5" />
                <span>Metadata &amp; Features</span>
              </button>
            </div>

            {detailTab === 'pages' && (
              <div className="flex flex-wrap items-center gap-1 py-1.5 font-mono text-[10px]">
                <button
                  type="button"
                  onClick={() => onBulkPageAction(selectedItem.id, 'all')}
                  className="px-2 py-1 rounded bg-[#121925] hover:bg-[#1A2435] border border-[#233044] text-slate-300 cursor-pointer"
                >
                  All
                </button>
                <button
                  type="button"
                  onClick={() => onBulkPageAction(selectedItem.id, 'odd')}
                  className="px-2 py-1 rounded bg-[#121925] hover:bg-[#1A2435] border border-[#233044] text-slate-300 cursor-pointer"
                >
                  Odd
                </button>
                <button
                  type="button"
                  onClick={() => onBulkPageAction(selectedItem.id, 'even')}
                  className="px-2 py-1 rounded bg-[#121925] hover:bg-[#1A2435] border border-[#233044] text-slate-300 cursor-pointer"
                >
                  Even
                </button>
                <button
                  type="button"
                  onClick={() => onBulkPageAction(selectedItem.id, 'invert')}
                  className="px-2 py-1 rounded bg-[#121925] hover:bg-[#1A2435] border border-[#233044] text-slate-300 cursor-pointer"
                >
                  Invert
                </button>
                {hasRotations && (
                  <button
                    type="button"
                    onClick={() => onBulkPageAction(selectedItem.id, 'reset_rotation')}
                    className="px-2 py-1 rounded bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/40 text-indigo-300 cursor-pointer"
                  >
                    Reset Rot
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Tab Body: Interactive Pages Grid */}
          {detailTab === 'pages' && (
            <div className="p-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5 gap-3">
                {selectedItem.pages.map((page) => {
                  const totalRot = page.addedRotation;
                  const outPageNum = outputPageMap.get(page.pageNumber);
                  return (
                    <div
                      key={page.pageNumber}
                      className={`group rounded-md border overflow-hidden transition-all flex flex-col ${
                        page.included
                          ? 'bg-[#0F141F] border-[#243146] hover:border-[#364A6A]'
                          : 'bg-[#0A0D13] border-[#1A2230] opacity-50'
                      }`}
                    >
                      {/* Thumbnail Stage */}
                      <div
                        onClick={() => onTogglePage(selectedItem.id, page.pageNumber)}
                        className="relative aspect-[3/4] bg-[#07090D] flex items-center justify-center p-2 overflow-hidden cursor-pointer"
                      >
                        {page.thumbnailUrl ? (
                          <img
                            src={page.thumbnailUrl}
                            alt={`Page ${page.pageNumber}`}
                            style={{ transform: `rotate(${totalRot}deg)` }}
                            className="max-w-full max-h-full object-contain shadow-md transition-transform duration-200 rounded-[1px]"
                          />
                        ) : (
                          <div className="flex flex-col items-center gap-1.5 text-slate-600">
                            <FileText className="w-6 h-6" />
                            <span className="font-mono text-[9.5px]">Rendering…</span>
                          </div>
                        )}

                        {/* Selection Checkbox Badge */}
                        <span
                          className={`absolute top-2 left-2 w-5 h-5 rounded-[3px] border flex items-center justify-center transition-colors ${
                            page.included
                              ? 'bg-cyan-500 border-cyan-400 text-[#041016]'
                              : 'bg-[#0D1118]/90 border-[#36455E] text-transparent'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.8]" />
                        </span>

                        {!page.included && (
                          <span className="absolute inset-x-2 bottom-2 text-center py-0.5 rounded bg-black/80 border border-slate-700 font-mono text-[9.5px] text-slate-300">
                            EXCLUDED
                          </span>
                        )}

                        {totalRot > 0 && page.included && (
                          <span className="absolute top-2 right-2 px-1.5 py-0.5 rounded bg-indigo-500/90 font-mono text-[9px] font-semibold text-white tabular-nums">
                            +{totalRot}°
                          </span>
                        )}
                      </div>

                      {/* Footer row */}
                      <div className="px-2.5 py-1.5 border-t border-[#1A2332] flex items-center justify-between gap-1 bg-[#0C1018]">
                        <div className="min-w-0">
                          <span className="block font-mono text-[11px] font-medium text-slate-200 tabular-nums leading-tight">
                            Page {page.pageNumber}
                          </span>
                          <span className="block font-mono text-[9px] text-slate-500 tabular-nums truncate">
                            {formatDimensionsPt(page.widthPt, page.heightPt)}
                          </span>
                        </div>
                        <div className="flex items-center gap-0.5 shrink-0">
                          {isDone && outPageNum && (
                            <button
                              type="button"
                              onClick={() => onComparePage(selectedItem.id, page.pageNumber)}
                              className="w-6 h-6 rounded hover:bg-[#1B2638] text-slate-400 hover:text-cyan-300 flex items-center justify-center cursor-pointer"
                              title="Compare this page"
                            >
                              <Columns2 className="w-3 h-3" />
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onRotatePage(selectedItem.id, page.pageNumber)}
                            className="w-6 h-6 rounded hover:bg-[#1B2638] text-slate-400 hover:text-slate-100 flex items-center justify-center cursor-pointer"
                            title="Rotate 90° clockwise"
                          >
                            <RotateCw className="w-3 h-3" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
              {analysis.pageCount > 60 && (
                <p className="mt-3 font-mono text-[10.5px] text-slate-500">
                  Note: Preview thumbnails are rendered for the first 60 pages; all {analysis.pageCount} pages remain selectable and are processed during compression.
                </p>
              )}
            </div>
          )}

          {/* Tab Body: Embedded Image XObjects Table */}
          {detailTab === 'images' && (
            <div className="overflow-x-auto">
              {analysis.images.length === 0 ? (
                <div className="p-8 text-center text-[12.5px] text-slate-500">
                  No embedded raster image objects detected in this PDF (document is primarily vector graphics and text).
                </div>
              ) : (
                <table className="w-full text-left border-collapse font-mono text-[11px] tabular-nums">
                  <thead>
                    <tr className="border-b border-[#1C2535] bg-[#0A0E15] text-[10px] uppercase tracking-wider text-slate-500">
                      <th className="py-2 px-3 font-medium">Object Ref</th>
                      <th className="py-2 px-3 font-medium">Dimensions</th>
                      <th className="py-2 px-3 font-medium">Color</th>
                      <th className="py-2 px-3 font-medium">Filter</th>
                      <th className="py-2 px-3 font-medium text-right">Original</th>
                      <th className="py-2 px-3 font-medium text-right">Compressed</th>
                      <th className="py-2 px-3 font-medium">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#161E2C]">
                    {analysis.images.map((img) => {
                      const imgDelta =
                        img.compressedBytes !== undefined && img.status === 'recompressed'
                          ? formatDeltaPercent(img.sizeBytes, img.compressedBytes)
                          : null;
                      return (
                        <tr key={img.objectRef} className="hover:bg-[#111824]/70">
                          <td className="py-2 px-3 text-slate-300">{img.objectRef}</td>
                          <td className="py-2 px-3 text-slate-200">
                            {img.width}×{img.height}
                            {img.newWidth && (img.newWidth !== img.width || img.newHeight !== img.height) && (
                              <span className="text-cyan-400">
                                {' '}
                                → {img.newWidth}×{img.newHeight}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-slate-400">
                            {img.colorSpace} ({img.bitsPerComponent}b)
                            {img.hasAlphaMask && (
                              <span className="ml-1 text-[9.5px] text-indigo-300">+alpha</span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-slate-400">{img.filter}</td>
                          <td className="py-2 px-3 text-right text-slate-200">
                            {formatBytes(img.sizeBytes)}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {img.status === 'deduplicated' ? (
                              <span className="text-emerald-300">Merged (0 B)</span>
                            ) : img.compressedBytes !== undefined ? (
                              <span className={imgDelta?.improved ? 'text-emerald-300' : 'text-slate-400'}>
                                {formatBytes(img.compressedBytes)}
                                {imgDelta && ` (${imgDelta.label})`}
                              </span>
                            ) : (
                              <span className="text-slate-600">—</span>
                            )}
                          </td>
                          <td className="py-2 px-3">
                            {img.isMask ? (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                                Alpha Mask
                              </span>
                            ) : img.status === 'recompressed' ? (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                Recompressed
                              </span>
                            ) : img.status === 'deduplicated' ? (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-cyan-500/15 text-cyan-300 border border-cyan-500/30">
                                Deduplicated
                              </span>
                            ) : img.status === 'skipped_small' ? (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                                Below min KB
                              </span>
                            ) : img.status === 'skipped_larger' ? (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                                Already optimal
                              </span>
                            ) : img.status === 'unsupported' ? (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-300">
                                Preserved
                              </span>
                            ) : img.status === 'untouched' ? (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                                Untouched
                              </span>
                            ) : isDone && selectedItem.usedSettings?.mode === 'rasterize' ? (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-500/15 text-indigo-300 border border-indigo-500/30">
                                Rasterized
                              </span>
                            ) : isDone ? (
                              <span className="text-[10px] px-1.5 py-0.5 rounded bg-slate-800 text-slate-400">
                                Unchanged
                              </span>
                            ) : (
                              <span className="text-[10px] text-slate-500">Pending</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          )}

          {/* Tab Body: Metadata & Document Features */}
          {detailTab === 'metadata' && (
            <div className="divide-y divide-[#161E2C]">
              {metaRows.map((row) => (
                <div
                  key={row.label}
                  className="px-4 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-[12px]"
                >
                  <span className="text-slate-400 font-medium sm:w-52 shrink-0">{row.label}</span>
                  <div className="flex items-center gap-2 min-w-0 flex-1 sm:justify-end">
                    <span
                      className={`font-mono text-[11.5px] truncate ${
                        row.willStrip
                          ? 'line-through text-slate-500'
                          : row.value === '—' || row.value === 'None'
                          ? 'text-slate-600'
                          : 'text-slate-200'
                      }`}
                      title={row.value}
                    >
                      {row.value}
                    </span>
                    {row.willStrip && (
                      <span className="shrink-0 font-mono text-[9.5px] px-1.5 py-0.5 rounded bg-amber-500/12 text-amber-300 border border-amber-500/30">
                        Will remove
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
