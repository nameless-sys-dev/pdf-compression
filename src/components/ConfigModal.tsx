import React, { useEffect, useRef, useState } from 'react';
import {
  BookmarkPlus,
  Braces,
  Check,
  Copy,
  Download,
  Terminal,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { CompressionSettings, CustomPreset, DEFAULT_SETTINGS } from '../types/pdf';
import { generateCliCommand } from '../utils/format';

interface ConfigModalProps {
  isOpen: boolean;
  settings: CompressionSettings;
  sampleFilename?: string;
  customPresets: CustomPreset[];
  onClose: () => void;
  onImportSettings: (settings: CompressionSettings) => void;
  onSaveCustomPreset: (name: string, settings: CompressionSettings) => void;
  onDeleteCustomPreset: (id: string) => void;
  onApplyCustomPreset: (preset: CustomPreset) => void;
}

export const ConfigModal: React.FC<ConfigModalProps> = ({
  isOpen,
  settings,
  sampleFilename,
  customPresets,
  onClose,
  onImportSettings,
  onSaveCustomPreset,
  onDeleteCustomPreset,
  onApplyCustomPreset,
}) => {
  const [tab, setTab] = useState<'json' | 'cli'>('json');
  const [jsonText, setJsonText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [presetName, setPresetName] = useState('');
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isOpen) {
      setJsonText(JSON.stringify(settings, null, 2));
      setError(null);
      setCopied(false);
    }
  }, [isOpen, settings]);

  if (!isOpen) return null;

  const cliCommand = generateCliCommand(settings, sampleFilename || 'document.pdf');

  const handleCopy = async (content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDownloadJson = () => {
    const blob = new Blob([jsonText], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `compactpdf-${settings.preset}-config.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const validateAndApply = (raw: string) => {
    try {
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        setError('Configuration must be a JSON object.');
        return;
      }
      const merged: CompressionSettings = {
        ...DEFAULT_SETTINGS,
        ...parsed,
        imageQuality: Math.max(10, Math.min(100, Number(parsed.imageQuality ?? DEFAULT_SETTINGS.imageQuality))),
        targetDpi: Math.max(72, Math.min(300, Number(parsed.targetDpi ?? DEFAULT_SETTINGS.targetDpi))),
        monochromeThreshold: Math.max(
          80,
          Math.min(200, Number(parsed.monochromeThreshold ?? DEFAULT_SETTINGS.monochromeThreshold))
        ),
        minQualityFloor: Math.max(
          15,
          Math.min(65, Number(parsed.minQualityFloor ?? DEFAULT_SETTINGS.minQualityFloor))
        ),
        preset: 'custom',
      };
      if (!['smart', 'rasterize', 'lossless'].includes(merged.mode)) {
        setError('Invalid "mode". Expected "smart", "rasterize", or "lossless".');
        return;
      }
      if (!['original', 'grayscale', 'monochrome'].includes(merged.colorSpace)) {
        setError('Invalid "colorSpace". Expected "original", "grayscale", or "monochrome".');
        return;
      }
      setError(null);
      onImportSettings(merged);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON syntax.');
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const text = await file.text();
    setJsonText(text);
    setError(null);
    e.target.value = '';
  };

  const handleSavePreset = () => {
    const trimmed = presetName.trim();
    if (!trimmed) return;
    onSaveCustomPreset(trimmed, settings);
    setPresetName('');
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/75 backdrop-blur-[2px]" onClick={onClose} />
      <div className="relative w-full max-w-2xl rounded-lg bg-[#0D1119] border border-[#273347] shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        {/* Header */}
        <div className="px-4 py-3 border-b border-[#1D2636] bg-[#0A0E15] flex items-center justify-between gap-2">
          <div>
            <h2 className="text-[14px] font-semibold text-slate-100">
              Configuration &amp; Saved Presets
            </h2>
            <p className="text-[11px] text-slate-500">
              Export or import reusable settings in JSON format, or copy a command-line equivalent.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-7 h-7 rounded hover:bg-[#172030] text-slate-400 hover:text-slate-100 flex items-center justify-center cursor-pointer"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Save Named Preset Row */}
        <div className="px-4 py-3 border-b border-[#1A2332] bg-[#0B0F17] space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              placeholder="Save current settings as preset (e.g. Email Archive)"
              value={presetName}
              onChange={(e) => setPresetName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleSavePreset();
              }}
              maxLength={32}
              className="flex-1 min-w-[200px] h-8 px-2.5 rounded-[4px] bg-[#070A0F] border border-[#243146] focus:border-cyan-400 focus:outline-none text-[12px] text-slate-100 placeholder:text-slate-600"
            />
            <button
              type="button"
              disabled={!presetName.trim()}
              onClick={handleSavePreset}
              className="h-8 px-3 rounded-[4px] bg-cyan-500/18 hover:bg-cyan-500/28 border border-cyan-500/45 text-cyan-200 text-[11.5px] font-medium inline-flex items-center gap-1.5 disabled:opacity-40 cursor-pointer"
            >
              <BookmarkPlus className="w-3.5 h-3.5" />
              <span>Save Preset</span>
            </button>
          </div>
          {customPresets.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {customPresets.map((cp) => (
                <div
                  key={cp.id}
                  className="inline-flex items-center rounded bg-[#121925] border border-[#253247] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onApplyCustomPreset(cp);
                      setJsonText(JSON.stringify(cp.settings, null, 2));
                    }}
                    className="px-2 py-1 text-[11px] font-mono text-slate-200 hover:bg-[#192334] hover:text-cyan-200 cursor-pointer"
                  >
                    {cp.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => onDeleteCustomPreset(cp.id)}
                    className="px-1.5 py-1 text-slate-500 hover:text-rose-400 hover:bg-rose-500/10 border-l border-[#222F44] cursor-pointer"
                    title={`Delete ${cp.name}`}
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Sub-tabs */}
        <div className="px-4 border-b border-[#1D2636] bg-[#0A0E15] flex items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                setTab('json');
                setCopied(false);
              }}
              className={`px-3 py-2 text-[12px] font-medium border-b-2 inline-flex items-center gap-1.5 cursor-pointer ${
                tab === 'json'
                  ? 'border-cyan-400 text-slate-100'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Braces className="w-3.5 h-3.5" />
              <span>JSON Profile</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('cli');
                setCopied(false);
              }}
              className={`px-3 py-2 text-[12px] font-medium border-b-2 inline-flex items-center gap-1.5 cursor-pointer ${
                tab === 'cli'
                  ? 'border-cyan-400 text-slate-100'
                  : 'border-transparent text-slate-400 hover:text-slate-200'
              }`}
            >
              <Terminal className="w-3.5 h-3.5" />
              <span>CLI Reference</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 py-1">
            {tab === 'json' && (
              <>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".json,application/json"
                  onChange={handleFileUpload}
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="h-7 px-2 rounded bg-[#121925] hover:bg-[#192334] border border-[#243146] text-[11px] text-slate-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  <span>Load .json</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadJson}
                  className="h-7 px-2 rounded bg-[#121925] hover:bg-[#192334] border border-[#243146] text-[11px] text-slate-300 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Download className="w-3 h-3" />
                  <span>Export</span>
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => handleCopy(tab === 'json' ? jsonText : cliCommand)}
              className="h-7 px-2 rounded bg-[#121925] hover:bg-[#192334] border border-[#243146] text-[11px] text-slate-300 inline-flex items-center gap-1 cursor-pointer"
            >
              {copied ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              <span>{copied ? 'Copied' : 'Copy'}</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 flex-1 overflow-y-auto space-y-2.5 bg-[#070A0F]">
          {tab === 'json' ? (
            <>
              <textarea
                value={jsonText}
                onChange={(e) => {
                  setJsonText(e.target.value);
                  setError(null);
                }}
                spellCheck={false}
                rows={15}
                className="w-full p-3 rounded-[5px] bg-[#05070B] border border-[#1E2839] focus:border-cyan-400 focus:outline-none font-mono text-[11.5px] leading-relaxed text-cyan-100 resize-none"
              />
              {error && (
                <p className="text-[11.5px] text-rose-400 font-mono bg-rose-500/10 border border-rose-500/30 rounded px-2.5 py-1.5">
                  {error}
                </p>
              )}
            </>
          ) : (
            <div className="space-y-3">
              <p className="text-[12px] text-slate-400 leading-relaxed">
                Equivalent {settings.mode === 'lossless' ? 'qpdf' : 'Ghostscript'} command for server-side automation pipelines matching your current resolution, quality, color space, and cleanup flags:
              </p>
              <pre className="p-3.5 rounded-[5px] bg-[#05070B] border border-[#1E2839] font-mono text-[11.5px] leading-relaxed text-emerald-200 overflow-x-auto whitespace-pre">
                {cliCommand}
              </pre>
              <p className="text-[11px] text-slate-500">
                Note: In-browser compression executes directly with JavaScript stream and canvas optimizers without requiring Ghostscript or qpdf to be installed.
              </p>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 py-3 border-t border-[#1D2636] bg-[#0A0E15] flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-8 px-3 rounded-[4px] bg-[#131A26] hover:bg-[#1B2536] border border-[#263246] text-[12px] font-medium text-slate-300 cursor-pointer"
          >
            Close
          </button>
          {tab === 'json' && (
            <button
              type="button"
              onClick={() => validateAndApply(jsonText)}
              className="h-8 px-3.5 rounded-[4px] bg-cyan-500 hover:bg-cyan-400 text-[#041016] text-[12px] font-semibold cursor-pointer"
            >
              Apply JSON Settings
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
