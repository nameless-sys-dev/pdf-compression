import React from 'react';
import { FileUp, Gauge, Layers, Loader2, Sparkles, Upload } from 'lucide-react';
import { SAMPLE_PDFS, SamplePdfKind } from '../engine/sampleGenerator';

interface DropZoneProps {
  isDragging: boolean;
  loadingSample: SamplePdfKind | null;
  onBrowseClick: () => void;
  onLoadSample: (kind: SamplePdfKind) => void;
}

export const DropZone: React.FC<DropZoneProps> = ({
  isDragging,
  loadingSample,
  onBrowseClick,
  onLoadSample,
}) => {
  return (
    <div className="flex-1 flex flex-col items-center justify-center p-6 sm:p-10 bg-dot-grid overflow-y-auto">
      <div className="w-full max-w-2xl flex flex-col gap-6">
        {/* Main Drop Canvas */}
        <div
          onClick={onBrowseClick}
          role="button"
          tabIndex={0}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              onBrowseClick();
            }
          }}
          className={`group relative rounded-lg border border-dashed transition-all duration-150 px-6 py-12 sm:py-16 flex flex-col items-center text-center cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 ${
            isDragging
              ? 'border-cyan-400 bg-cyan-500/[0.06] shadow-[0_0_40px_-10px_rgba(34,211,238,0.3)]'
              : 'border-[#2D3B52] bg-[#0B0F16]/90 hover:border-cyan-500/60 hover:bg-[#0D121B]'
          }`}
        >
          {/* Corner registration brackets */}
          <span
            className={`pointer-events-none absolute top-2.5 left-2.5 w-3.5 h-3.5 border-t-2 border-l-2 transition-colors ${
              isDragging ? 'border-cyan-400' : 'border-[#34445F] group-hover:border-cyan-400/70'
            }`}
          />
          <span
            className={`pointer-events-none absolute top-2.5 right-2.5 w-3.5 h-3.5 border-t-2 border-r-2 transition-colors ${
              isDragging ? 'border-cyan-400' : 'border-[#34445F] group-hover:border-cyan-400/70'
            }`}
          />
          <span
            className={`pointer-events-none absolute bottom-2.5 left-2.5 w-3.5 h-3.5 border-b-2 border-l-2 transition-colors ${
              isDragging ? 'border-cyan-400' : 'border-[#34445F] group-hover:border-cyan-400/70'
            }`}
          />
          <span
            className={`pointer-events-none absolute bottom-2.5 right-2.5 w-3.5 h-3.5 border-b-2 border-r-2 transition-colors ${
              isDragging ? 'border-cyan-400' : 'border-[#34445F] group-hover:border-cyan-400/70'
            }`}
          />

          {/* Top subtle technical line */}
          <div className="mb-5 font-mono text-[10px] tracking-wider uppercase text-slate-500 flex items-center gap-2">
            <span>APPLICATION/PDF</span>
            <span className="text-slate-700">·</span>
            <span>BATCH SUPPORTED</span>
            <span className="text-slate-700">·</span>
            <span>NO SERVER UPLOAD</span>
          </div>

          <div
            className={`w-12 h-12 rounded-lg border flex items-center justify-center mb-4 transition-all ${
              isDragging
                ? 'bg-cyan-500/20 border-cyan-400 text-cyan-300 scale-105'
                : 'bg-[#121824] border-[#263246] text-slate-300 group-hover:border-cyan-500/50 group-hover:text-cyan-300'
            }`}
          >
            {isDragging ? <FileUp className="w-5 h-5" /> : <Upload className="w-5 h-5" />}
          </div>

          <h1 className="text-[19px] sm:text-[21px] font-semibold text-slate-100 tracking-tight mb-2">
            {isDragging ? 'Release to add PDF files' : 'Drop PDF files to compress'}
          </h1>
          <p className="text-[13px] text-slate-400 max-w-md leading-relaxed mb-6">
            Select single or multiple documents for compression, structural cleanup, page management, and visual quality comparison. All operations run locally in your browser.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-2.5">
            <span className="h-9 px-4 rounded-[5px] bg-cyan-500 hover:bg-cyan-400 text-[#051016] text-[13px] font-semibold inline-flex items-center gap-2 transition-colors shadow-sm shadow-cyan-500/20">
              <FileUp className="w-4 h-4" />
              Select PDF Files
            </span>
            <span className="font-mono text-[11px] text-slate-500 px-2">
              or press <kbd className="px-1.5 py-0.5 rounded bg-[#131A26] border border-[#273347] text-slate-300">Ctrl+O</kbd>
            </span>
          </div>
        </div>

        {/* Quick Sample Generator Strip */}
        <div className="rounded-md bg-[#0C1017]/95 border border-[#1E2736] p-3.5">
          <div className="flex items-center justify-between gap-2 mb-2.5">
            <span className="text-[11px] font-medium text-slate-400">
              Try with a generated sample document:
            </span>
            <span className="font-mono text-[10px] text-slate-500">Generated in-browser</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {SAMPLE_PDFS.map((s) => {
              const isBusy = loadingSample === s.kind;
              return (
                <button
                  key={s.kind}
                  type="button"
                  disabled={loadingSample !== null}
                  onClick={() => onLoadSample(s.kind)}
                  className="text-left px-3 py-2 rounded-[5px] bg-[#111722] hover:bg-[#172030] border border-[#222D40] hover:border-cyan-500/40 transition-colors disabled:opacity-50 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-1.5 mb-0.5">
                    <span className="text-[12px] font-medium text-slate-200 truncate">{s.label}</span>
                    {isBusy ? (
                      <Loader2 className="w-3 h-3 text-cyan-400 animate-spin shrink-0" />
                    ) : (
                      <span className="font-mono text-[10px] text-cyan-400">+ Load</span>
                    )}
                  </div>
                  <p className="text-[10.5px] text-slate-500 truncate">{s.subtitle}</p>
                </button>
              );
            })}
          </div>
        </div>

        {/* Concise Capability Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="rounded-md bg-[#0B0F16]/80 border border-[#1B2331] p-3.5">
            <div className="flex items-center gap-2 mb-1.5">
              <Sparkles className="w-3.5 h-3.5 text-cyan-400" />
              <h2 className="text-[12px] font-medium text-slate-200">Selectable Text Preserved</h2>
            </div>
            <p className="text-[11.5px] text-slate-400 leading-relaxed">
              Smart mode recompresses embedded JPEG and bitmap objects independently without rasterizing vector text.
            </p>
          </div>
          <div className="rounded-md bg-[#0B0F16]/80 border border-[#1B2331] p-3.5">
            <div className="flex items-center gap-2 mb-1.5">
              <Gauge className="w-3.5 h-3.5 text-emerald-400" />
              <h2 className="text-[12px] font-medium text-slate-200">Target Size Solver</h2>
            </div>
            <p className="text-[11.5px] text-slate-400 leading-relaxed">
              Set an exact KB or MB limit to automatically balance image quality and DPI over iterative optimization passes.
            </p>
          </div>
          <div className="rounded-md bg-[#0B0F16]/80 border border-[#1B2331] p-3.5">
            <div className="flex items-center gap-2 mb-1.5">
              <Layers className="w-3.5 h-3.5 text-indigo-400" />
              <h2 className="text-[12px] font-medium text-slate-200">Stream Cleanup & Diff</h2>
            </div>
            <p className="text-[11.5px] text-slate-400 leading-relaxed">
              Merge duplicate streams, remove metadata, flatten forms, exclude pages, and inspect visual output side by side.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
};
