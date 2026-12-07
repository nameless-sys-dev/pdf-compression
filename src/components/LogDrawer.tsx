import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  ListFilter,
  Trash2,
} from 'lucide-react';
import { LogEntry, LogLevel } from '../types/pdf';

interface LogDrawerProps {
  logs: LogEntry[];
  isOpen: boolean;
  isProcessing: boolean;
  onToggle: () => void;
  onClear: () => void;
}

const LEVEL_STYLES: Record<LogLevel, { badge: string; label: string }> = {
  info: { badge: 'text-slate-400 bg-slate-800/80 border-slate-700/70', label: 'INFO' },
  opt: { badge: 'text-cyan-300 bg-cyan-500/12 border-cyan-500/30', label: 'OPT ' },
  pass: { badge: 'text-indigo-300 bg-indigo-500/12 border-indigo-500/30', label: 'PASS' },
  done: { badge: 'text-emerald-300 bg-emerald-500/12 border-emerald-500/30', label: 'DONE' },
  warn: { badge: 'text-amber-300 bg-amber-500/12 border-amber-500/30', label: 'WARN' },
  error: { badge: 'text-rose-300 bg-rose-500/12 border-rose-500/30', label: 'ERR ' },
};

export const LogDrawer: React.FC<LogDrawerProps> = ({
  logs,
  isOpen,
  isProcessing,
  onToggle,
  onClear,
}) => {
  const [filter, setFilter] = useState<'all' | 'opt' | 'warn'>('all');
  const [copied, setCopied] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);

  const visibleLogs =
    filter === 'all'
      ? logs
      : filter === 'opt'
      ? logs.filter((l) => l.level === 'opt' || l.level === 'pass' || l.level === 'done')
      : logs.filter((l) => l.level === 'warn' || l.level === 'error');

  useEffect(() => {
    if (isOpen && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [logs.length, isOpen]);

  const handleCopy = async (e: React.MouseEvent) => {
    e.stopPropagation();
    const text = visibleLogs
      .map(
        (l) =>
          `[${l.timestamp}] [${l.level.toUpperCase()}]${l.file ? ` [${l.file}]` : ''} ${l.message}`
      )
      .join('\n');
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard fallback ignored
    }
  };

  const lastLog = logs[logs.length - 1];
  const warnCount = logs.filter((l) => l.level === 'warn' || l.level === 'error').length;

  return (
    <div className="shrink-0 bg-[#07090E] border-t border-[#1E2736] flex flex-col select-none">
      {/* Status / Toggle Header Bar */}
      <div
        onClick={onToggle}
        role="button"
        tabIndex={0}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            onToggle();
          }
        }}
        className="h-[34px] px-3.5 bg-[#0B0F16] hover:bg-[#0E131D] flex items-center justify-between gap-3 cursor-pointer transition-colors"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`w-2 h-2 rounded-full shrink-0 ${
              isProcessing
                ? 'bg-cyan-400 animate-pulse-subtle shadow-[0_0_8px_rgba(34,211,238,0.8)]'
                : warnCount > 0
                ? 'bg-amber-400'
                : 'bg-emerald-400'
            }`}
          />
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300 shrink-0">
            Processing Log
          </span>
          <span className="font-mono text-[10px] px-1.5 py-px rounded bg-[#131A26] border border-[#222E42] text-slate-400 tabular-nums shrink-0">
            {logs.length}
          </span>
          {!isOpen && lastLog && (
            <span className="hidden sm:inline font-mono text-[10.5px] text-slate-500 truncate">
              {lastLog.file ? `${lastLog.file}: ` : ''}
              {lastLog.message}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0" onClick={(e) => e.stopPropagation()}>
          {isOpen && (
            <>
              <div className="hidden sm:flex items-center gap-0.5 p-0.5 rounded bg-[#070A0F] border border-[#1D2635] font-mono text-[9.5px]">
                <ListFilter className="w-3 h-3 text-slate-500 mx-1" />
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'opt', label: 'Results' },
                    { id: 'warn', label: `Issues${warnCount ? ` (${warnCount})` : ''}` },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`px-1.5 py-0.5 rounded-[2px] cursor-pointer transition-colors ${
                      filter === tab.id
                        ? 'bg-[#192334] text-cyan-200'
                        : 'text-slate-500 hover:text-slate-300'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={handleCopy}
                disabled={visibleLogs.length === 0}
                className="h-6 px-2 rounded hover:bg-[#161F2D] text-[10.5px] text-slate-400 hover:text-slate-200 inline-flex items-center gap-1 disabled:opacity-30 cursor-pointer"
                title="Copy log entries"
              >
                {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                <span className="hidden sm:inline">{copied ? 'Copied' : 'Copy'}</span>
              </button>
              <button
                type="button"
                onClick={onClear}
                disabled={logs.length === 0}
                className="h-6 px-1.5 rounded hover:bg-[#161F2D] text-slate-400 hover:text-slate-200 inline-flex items-center justify-center disabled:opacity-30 cursor-pointer"
                title="Clear log"
                aria-label="Clear log"
              >
                <Trash2 className="w-3 h-3" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onToggle}
            className="h-6 w-6 rounded hover:bg-[#161F2D] text-slate-400 hover:text-slate-100 inline-flex items-center justify-center cursor-pointer"
            title={isOpen ? 'Collapse log (Ctrl+L)' : 'Expand log (Ctrl+L)'}
            aria-label={isOpen ? 'Collapse log' : 'Expand log'}
          >
            {isOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Log Output Rows */}
      {isOpen && (
        <div
          ref={scrollRef}
          className="h-[180px] overflow-y-auto px-3.5 py-2 font-mono text-[11px] leading-[1.6] select-text border-t border-[#161E2C] bg-[#06080C]"
        >
          {visibleLogs.length === 0 ? (
            <div className="h-full flex items-center justify-center text-slate-600 text-[11px]">
              {logs.length === 0
                ? 'No processing events recorded yet.'
                : 'No entries match the active filter.'}
            </div>
          ) : (
            visibleLogs.map((entry) => {
              const st = LEVEL_STYLES[entry.level];
              return (
                <div
                  key={entry.id}
                  className="flex items-start gap-2 py-0.5 hover:bg-[#0D121B] px-1 -mx-1 rounded-[2px]"
                >
                  <span className="text-slate-600 shrink-0 tabular-nums">{entry.timestamp}</span>
                  <span
                    className={`shrink-0 px-1 rounded-[2px] border text-[9.5px] leading-[1.45] font-semibold mt-px ${st.badge}`}
                  >
                    {st.label}
                  </span>
                  {entry.file && (
                    <span
                      className="text-slate-400 shrink-0 max-w-[160px] truncate"
                      title={entry.file}
                    >
                      {entry.file}
                    </span>
                  )}
                  <span
                    className={`min-w-0 break-words ${
                      entry.level === 'error'
                        ? 'text-rose-300'
                        : entry.level === 'warn'
                        ? 'text-amber-200'
                        : entry.level === 'done'
                        ? 'text-emerald-200'
                        : 'text-slate-300'
                    }`}
                  >
                    {entry.message}
                  </span>
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
};
