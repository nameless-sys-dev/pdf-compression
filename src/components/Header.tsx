import React, { useEffect, useRef, useState } from 'react';
import {
  Braces,
  ChevronDown,
  FilePlus2,
  Keyboard,
  Loader2,
  ShieldCheck,
  SlidersHorizontal,
} from 'lucide-react';
import { SAMPLE_PDFS, SamplePdfKind } from '../engine/sampleGenerator';
import { formatBytes, formatDeltaPercent } from '../utils/format';

interface HeaderProps {
  fileCount: number;
  totalOriginalBytes: number;
  totalCompressedBytes: number;
  completedCount: number;
  loadingSample: SamplePdfKind | null;
  onLoadSample: (kind: SamplePdfKind) => void;
  onOpenConfig: () => void;
  onOpenShortcuts: () => void;
  onToggleMobileSettings: () => void;
}

export const Header: React.FC<HeaderProps> = ({
  fileCount,
  totalOriginalBytes,
  totalCompressedBytes,
  completedCount,
  loadingSample,
  onLoadSample,
  onOpenConfig,
  onOpenShortcuts,
  onToggleMobileSettings,
}) => {
  const [sampleOpen, setSampleOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setSampleOpen(false);
      }
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  const delta =
    completedCount > 0 && totalOriginalBytes > 0
      ? formatDeltaPercent(totalOriginalBytes, totalCompressedBytes)
      : null;

  return (
    <header className="h-[52px] shrink-0 bg-[#0C1017] border-b border-[#1E2736] px-4 flex items-center justify-between gap-3 select-none z-30">
      {/* Brand */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="flex items-center gap-2.5">
          <div className="w-7 h-7 rounded-[6px] bg-[#121924] border border-[#263348] flex items-center justify-center shadow-inner">
            <svg
              width="16"
              height="16"
              viewBox="0 0 16 16"
              fill="none"
              xmlns="http://www.w3.org/2000/svg"
              aria-hidden="true"
            >
              <rect x="2" y="1.75" width="12" height="3.25" rx="0.75" stroke="#94A3B8" strokeWidth="1.2" />
              <rect x="2" y="11" width="12" height="3.25" rx="0.75" stroke="#94A3B8" strokeWidth="1.2" />
              <path d="M5.5 7.5L8 9.25L10.5 7.5" stroke="#22D3EE" strokeWidth="1.35" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M2 8H4.2M11.8 8H14" stroke="#22D3EE" strokeWidth="1.2" strokeLinecap="round" />
            </svg>
          </div>
          <div className="flex items-baseline gap-2">
            <span className="text-[14px] font-semibold tracking-tight text-slate-100">
              CompactPDF
            </span>
            <span className="hidden sm:inline font-mono text-[10px] text-slate-500 border border-[#1E2736] bg-[#0A0D13] px-1.5 py-0.5 rounded">
              v2.4
            </span>
          </div>
        </div>

        <div className="hidden md:block h-4 w-px bg-[#1E2736]" />

        <div
          className="hidden md:flex items-center gap-1.5 text-[11px] text-slate-400"
          title="Files are processed locally inside your browser. No documents are uploaded to external servers."
        >
          <ShieldCheck className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          <span>Local Processing</span>
        </div>
      </div>

      {/* Live Queue Summary (only when queue is active) */}
      {fileCount > 0 && (
        <div className="hidden xl:flex items-center gap-4 px-3 py-1 rounded-md bg-[#090C11] border border-[#1C2432] font-mono text-[11px] tabular-nums">
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">FILES</span>
            <span className="text-slate-200 font-medium">{fileCount}</span>
          </div>
          <div className="h-3 w-px bg-[#1E2736]" />
          <div className="flex items-center gap-1.5">
            <span className="text-slate-500">INPUT</span>
            <span className="text-slate-200 font-medium">{formatBytes(totalOriginalBytes)}</span>
          </div>
          {delta && (
            <>
              <div className="h-3 w-px bg-[#1E2736]" />
              <div className="flex items-center gap-1.5">
                <span className="text-slate-500">OUTPUT</span>
                <span className="text-cyan-300 font-medium">{formatBytes(totalCompressedBytes)}</span>
                <span
                  className={`px-1.5 py-0.2 rounded text-[10px] font-semibold ${
                    delta.improved
                      ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                      : 'bg-slate-700/40 text-slate-300 border border-slate-600/40'
                  }`}
                >
                  {delta.label}
                </span>
              </div>
            </>
          )}
        </div>
      )}

      {/* Utility Actions */}
      <div className="flex items-center gap-1.5">
        {/* Sample PDF Menu */}
        <div className="relative" ref={menuRef}>
          <button
            type="button"
            onClick={() => setSampleOpen((v) => !v)}
            disabled={loadingSample !== null}
            className="h-8 px-2.5 rounded-[5px] bg-[#121822] hover:bg-[#17202E] border border-[#243044] hover:border-[#32425D] text-[12px] font-medium text-slate-200 flex items-center gap-1.5 transition-colors disabled:opacity-60 cursor-pointer"
          >
            {loadingSample ? (
              <Loader2 className="w-3.5 h-3.5 text-cyan-400 animate-spin" />
            ) : (
              <FilePlus2 className="w-3.5 h-3.5 text-cyan-400" />
            )}
            <span className="hidden sm:inline">Sample PDF</span>
            <ChevronDown className="w-3 h-3 text-slate-400" />
          </button>

          {sampleOpen && (
            <div className="absolute right-0 mt-1.5 w-72 rounded-md bg-[#111620] border border-[#273347] shadow-2xl shadow-black/70 py-1 z-50">
              <div className="px-3 py-1.5 border-b border-[#1D2636]">
                <p className="text-[11px] font-medium text-slate-300">Generate Test PDF Locally</p>
                <p className="text-[10px] text-slate-500">Creates a real multi-page document in memory</p>
              </div>
              {SAMPLE_PDFS.map((sample) => (
                <button
                  key={sample.kind}
                  type="button"
                  onClick={() => {
                    setSampleOpen(false);
                    onLoadSample(sample.kind);
                  }}
                  className="w-full text-left px-3 py-2 hover:bg-[#182130] transition-colors flex flex-col gap-0.5 cursor-pointer"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[12px] font-medium text-slate-100">{sample.label}</span>
                    <span className="font-mono text-[10px] text-cyan-400/90">.pdf</span>
                  </div>
                  <span className="text-[11px] text-slate-400 leading-snug">{sample.subtitle}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onOpenConfig}
          className="h-8 px-2.5 rounded-[5px] bg-[#121822] hover:bg-[#17202E] border border-[#243044] hover:border-[#32425D] text-[12px] font-medium text-slate-300 hover:text-slate-100 flex items-center gap-1.5 transition-colors cursor-pointer"
          title="Import, export, or inspect JSON preset and CLI command"
        >
          <Braces className="w-3.5 h-3.5 text-slate-400" />
          <span className="hidden md:inline">Config</span>
        </button>

        <button
          type="button"
          onClick={onOpenShortcuts}
          className="h-8 w-8 rounded-[5px] bg-[#121822] hover:bg-[#17202E] border border-[#243044] hover:border-[#32425D] text-slate-400 hover:text-slate-100 flex items-center justify-center transition-colors cursor-pointer"
          title="Keyboard shortcuts (?)"
          aria-label="Keyboard shortcuts"
        >
          <Keyboard className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onToggleMobileSettings}
          className="lg:hidden h-8 px-2.5 rounded-[5px] bg-cyan-500/15 border border-cyan-500/40 text-cyan-300 text-[12px] font-medium flex items-center gap-1.5 cursor-pointer"
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Settings</span>
        </button>
      </div>
    </header>
  );
};
