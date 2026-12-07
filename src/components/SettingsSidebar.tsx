import React, { useEffect, useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  FileOutput,
  Gauge,
  Image as ImageIcon,
  Layers,
  Loader2,
  Play,
  RotateCcw,
  Scissors,
  Square,
  X,
} from 'lucide-react';
import {
  ColorSpaceMode,
  CompressionMode,
  CompressionSettings,
  CustomPreset,
  PdfQueueItem,
  PRESET_CONFIGS,
  PresetId,
} from '../types/pdf';
import {
  buildOutputFilename,
  estimateCompressedSize,
  formatBytes,
  serializePageSelection,
} from '../utils/format';

interface SettingsSidebarProps {
  globalSettings: CompressionSettings;
  selectedItem: PdfQueueItem | null;
  scope: 'global' | 'file';
  onScopeChange: (scope: 'global' | 'file') => void;
  onUpdateSettings: (patch: Partial<CompressionSettings>) => void;
  onApplyPreset: (presetId: Exclude<PresetId, 'custom'>) => void;
  onApplyCustomPreset: (preset: CustomPreset) => void;
  onClearFileOverride: () => void;
  onResetSettings: () => void;
  onPageRangeApply: (rangeStr: string) => void;
  customPresets: CustomPreset[];
  items: PdfQueueItem[];
  isBatchRunning: boolean;
  onCompressAll: () => void;
  onCompressSelected: () => void;
  onCancel: () => void;
  isMobileOpen: boolean;
  onCloseMobile: () => void;
}

const DPI_OPTIONS = [72, 96, 120, 150, 200, 300];

const ToggleRow: React.FC<{
  label: string;
  description?: string;
  checked: boolean;
  disabled?: boolean;
  badge?: string;
  onChange: (checked: boolean) => void;
}> = ({ label, description, checked, disabled, badge, onChange }) => (
  <label
    className={`flex items-start justify-between gap-3 py-1.5 select-none ${
      disabled ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer group'
    }`}
  >
    <div className="min-w-0">
      <div className="flex items-center gap-1.5">
        <span className="text-[12px] text-slate-200 group-hover:text-white transition-colors leading-tight">
          {label}
        </span>
        {badge && (
          <span className="font-mono text-[9.5px] px-1 py-px rounded bg-[#182232] border border-[#28364C] text-slate-400">
            {badge}
          </span>
        )}
      </div>
      {description && (
        <p className="text-[10.5px] text-slate-500 leading-snug mt-0.5">{description}</p>
      )}
    </div>
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      disabled={disabled}
      onClick={(e) => {
        e.preventDefault();
        if (!disabled) onChange(!checked);
      }}
      className={`mt-0.5 shrink-0 w-8 h-[18px] rounded-full border transition-colors relative cursor-pointer disabled:cursor-not-allowed ${
        checked
          ? 'bg-cyan-500/25 border-cyan-400/70'
          : 'bg-[#121824] border-[#293548]'
      }`}
    >
      <span
        className={`block w-3 h-3 rounded-full transition-transform duration-150 ${
          checked
            ? 'translate-x-[15px] bg-cyan-300 shadow-[0_0_6px_rgba(34,211,238,0.6)]'
            : 'translate-x-[2px] bg-slate-500'
        }`}
      />
    </button>
  </label>
);

const AccordionSection: React.FC<{
  title: string;
  icon: React.ReactNode;
  badge?: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}> = ({ title, icon, badge, open, onToggle, children }) => (
  <div className="border-b border-[#1A2230]">
    <button
      type="button"
      onClick={onToggle}
      className="w-full px-4 py-2.5 flex items-center justify-between gap-2 hover:bg-[#121823] transition-colors cursor-pointer select-none"
    >
      <div className="flex items-center gap-2 min-w-0">
        <span className="text-slate-400 shrink-0">{icon}</span>
        <span className="text-[11.5px] font-semibold uppercase tracking-wider text-slate-300 truncate">
          {title}
        </span>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        {badge && (
          <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-[#141C29] border border-[#243146] text-cyan-300 tabular-nums">
            {badge}
          </span>
        )}
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
        )}
      </div>
    </button>
    {open && <div className="px-4 pb-3.5 pt-1 space-y-3">{children}</div>}
  </div>
);

export const SettingsSidebar: React.FC<SettingsSidebarProps> = ({
  globalSettings,
  selectedItem,
  scope,
  onScopeChange,
  onUpdateSettings,
  onApplyPreset,
  onApplyCustomPreset,
  onClearFileOverride,
  onResetSettings,
  onPageRangeApply,
  customPresets,
  items,
  isBatchRunning,
  onCompressAll,
  onCompressSelected,
  onCancel,
  isMobileOpen,
  onCloseMobile,
}) => {
  const [openSections, setOpenSections] = useState({
    image: true,
    target: true,
    cleanup: false,
    pages: false,
    output: false,
  });

  const derivedPageRange = selectedItem ? serializePageSelection(selectedItem.pages) : '';
  const [rangeDraft, setRangeDraft] = useState(derivedPageRange);

  useEffect(() => {
    setRangeDraft(derivedPageRange);
  }, [selectedItem?.id, derivedPageRange]);

  const toggleSection = (key: keyof typeof openSections) => {
    setOpenSections((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const effectiveScope = scope === 'file' && selectedItem ? 'file' : 'global';
  const settings =
    effectiveScope === 'file' && selectedItem?.customSettings
      ? selectedItem.customSettings
      : globalSettings;
  const isLossless = settings.mode === 'lossless';

  const cleanupActiveCount = [
    settings.useObjectStreams,
    settings.recompressStreams,
    settings.deduplicateStreams,
    settings.removeMetadata,
    settings.removeAnnotations,
    settings.flattenForms,
    settings.removeOutlines,
    settings.removeThumbnails,
    settings.removeJavaScript,
  ].filter(Boolean).length;

  // Compute aggregate estimated output for pinned footer
  const readyOrDoneItems = items.filter((i) => !i.analysis?.metadata.isEncrypted);
  const totalInputBytes = readyOrDoneItems.reduce((s, i) => s + i.originalSize, 0);
  const totalEstMin = readyOrDoneItems.reduce((s, i) => {
    const cfg = i.customSettings ?? globalSettings;
    const inc = i.pages.length > 0 ? i.pages.filter((p) => p.included).length : undefined;
    return s + estimateCompressedSize(i.originalSize, i.analysis, cfg, inc).minBytes;
  }, 0);
  const totalEstMax = readyOrDoneItems.reduce((s, i) => {
    const cfg = i.customSettings ?? globalSettings;
    const inc = i.pages.length > 0 ? i.pages.filter((p) => p.included).length : undefined;
    return s + estimateCompressedSize(i.originalSize, i.analysis, cfg, inc).maxBytes;
  }, 0);
  const estPctLow =
    totalInputBytes > 0 ? Math.max(0, Math.round(((totalInputBytes - totalEstMax) / totalInputBytes) * 100)) : 0;
  const estPctHigh =
    totalInputBytes > 0 ? Math.max(0, Math.round(((totalInputBytes - totalEstMin) / totalInputBytes) * 100)) : 0;

  const qualityTrackPct = ((settings.imageQuality - 10) / 90) * 100;
  const monoTrackPct = ((settings.monochromeThreshold - 80) / 120) * 100;
  const floorTrackPct = ((settings.minQualityFloor - 15) / 50) * 100;

  const sampleFilename = buildOutputFilename(selectedItem?.name || 'document.pdf', settings);

  const sidebarBody = (
    <aside className="w-full lg:w-[356px] xl:w-[372px] shrink-0 h-full bg-[#0C1017] border-l border-[#1E2736] flex flex-col min-h-0">
      {/* Sidebar Header */}
      <div className="px-4 py-3 border-b border-[#1D2635] flex items-center justify-between gap-2 shrink-0">
        <div>
          <h2 className="text-[13px] font-semibold text-slate-100 leading-tight">
            Compression Settings
          </h2>
          <p className="font-mono text-[10px] text-slate-500 mt-0.5">
            {effectiveScope === 'file' && selectedItem
              ? `Override: ${selectedItem.name.slice(0, 26)}${selectedItem.name.length > 26 ? '…' : ''}`
              : 'Applied to all queued files'}
          </p>
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onResetSettings}
            className="h-7 px-2 rounded-[4px] hover:bg-[#161F2D] text-[11px] text-slate-400 hover:text-slate-200 inline-flex items-center gap-1 transition-colors cursor-pointer"
            title="Reset settings to Balanced defaults"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset</span>
          </button>
          <button
            type="button"
            onClick={onCloseMobile}
            className="lg:hidden h-7 w-7 rounded-[4px] hover:bg-[#161F2D] text-slate-400 hover:text-slate-100 inline-flex items-center justify-center cursor-pointer"
            aria-label="Close settings"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Scope Switcher (only shown when a file is selected and multiple files or custom override exist) */}
      {selectedItem && (
        <div className="px-4 py-2 border-b border-[#1A2230] bg-[#0A0D13] flex items-center justify-between gap-2 shrink-0">
          <div className="grid grid-cols-2 p-0.5 rounded-[5px] bg-[#07090D] border border-[#1E2736] flex-1">
            <button
              type="button"
              onClick={() => onScopeChange('global')}
              className={`py-1 rounded-[3px] text-[11px] font-medium transition-colors cursor-pointer ${
                effectiveScope === 'global'
                  ? 'bg-[#172030] text-slate-100 border border-[#2B3950]'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              Global Default
            </button>
            <button
              type="button"
              onClick={() => onScopeChange('file')}
              className={`py-1 rounded-[3px] text-[11px] font-medium transition-colors cursor-pointer flex items-center justify-center gap-1 ${
                effectiveScope === 'file'
                  ? 'bg-cyan-500/15 text-cyan-200 border border-cyan-500/40'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              <span>Selected File</span>
              {selectedItem.customSettings && (
                <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
              )}
            </button>
          </div>
          {effectiveScope === 'file' && selectedItem.customSettings && (
            <button
              type="button"
              onClick={onClearFileOverride}
              className="text-[10.5px] font-mono text-slate-400 hover:text-amber-300 transition-colors cursor-pointer shrink-0"
              title="Revert this file to Global Default settings"
            >
              Inherit
            </button>
          )}
        </div>
      )}

      {/* Scrollable Controls Area */}
      <div className="flex-1 overflow-y-auto min-h-0">
        {/* Preset Selector */}
        <div className="px-4 py-3.5 border-b border-[#1A2230]">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Preset
            </span>
            <span className="font-mono text-[10px] text-slate-500">
              {settings.preset === 'custom' ? 'custom' : PRESET_CONFIGS[settings.preset].label.toLowerCase()}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {(['balanced', 'high_quality', 'maximum', 'lossless'] as const).map((pid) => {
              const p = PRESET_CONFIGS[pid];
              const active = settings.preset === pid;
              return (
                <button
                  key={pid}
                  type="button"
                  onClick={() => onApplyPreset(pid)}
                  className={`px-2.5 py-2 rounded-[5px] border text-left transition-all cursor-pointer ${
                    active
                      ? 'bg-cyan-500/12 border-cyan-400/60 text-cyan-100'
                      : 'bg-[#10151F] border-[#1F293A] text-slate-300 hover:border-[#30405A] hover:bg-[#131A27]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[12px] font-medium leading-none">{p.label}</span>
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        active ? 'bg-cyan-400' : 'bg-slate-600'
                      }`}
                    />
                  </div>
                  <span className="block font-mono text-[9.5px] text-slate-500 mt-1 tabular-nums">
                    {pid === 'lossless'
                      ? 'Structure only'
                      : `${p.settings.targetDpi} DPI · Q${p.settings.imageQuality}`}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Saved Custom Presets (from localStorage) */}
          {customPresets.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {customPresets.map((cp) => (
                <button
                  key={cp.id}
                  type="button"
                  onClick={() => onApplyCustomPreset(cp)}
                  className="font-mono text-[10px] px-2 py-1 rounded bg-[#121925] hover:bg-[#192334] border border-[#263348] hover:border-cyan-500/40 text-slate-300 hover:text-cyan-200 transition-colors cursor-pointer"
                >
                  {cp.name}
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Compression Mode Selector */}
        <div className="px-4 py-3.5 border-b border-[#1A2230]">
          <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2">
            Compression Mode
          </span>
          <div className="space-y-1.5">
            {(
              [
                {
                  id: 'smart',
                  title: 'Smart (Preserve Text)',
                  desc: 'Optimizes embedded images while keeping vector text selectable.',
                },
                {
                  id: 'rasterize',
                  title: 'Rasterize Pages',
                  desc: 'Renders pages to compressed images for maximum size reduction.',
                },
                {
                  id: 'lossless',
                  title: 'Lossless Structure',
                  desc: 'Recompresses internal streams and merges duplicates only.',
                },
              ] as Array<{ id: CompressionMode; title: string; desc: string }>
            ).map((opt) => {
              const active = settings.mode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onUpdateSettings({ mode: opt.id, preset: 'custom' })}
                  className={`w-full text-left px-3 py-2 rounded-[5px] border flex items-start gap-2.5 transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#111A27] border-cyan-500/55'
                      : 'bg-[#0E131C] border-[#1D2636] hover:border-[#2C3B53]'
                  }`}
                >
                  <span
                    className={`mt-0.5 w-3.5 h-3.5 rounded-full border flex items-center justify-center shrink-0 ${
                      active ? 'border-cyan-400' : 'border-slate-600'
                    }`}
                  >
                    {active && <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />}
                  </span>
                  <div className="min-w-0">
                    <span
                      className={`block text-[12px] font-medium leading-tight ${
                        active ? 'text-slate-100' : 'text-slate-300'
                      }`}
                    >
                      {opt.title}
                    </span>
                    <span className="block text-[10.5px] text-slate-500 leading-snug mt-0.5">
                      {opt.desc}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Section: Image Optimization */}
        <AccordionSection
          title="Image Optimization"
          icon={<ImageIcon className="w-3.5 h-3.5" />}
          badge={isLossless ? 'OFF' : `Q${settings.imageQuality} · ${settings.targetDpi}`}
          open={openSections.image}
          onToggle={() => toggleSection('image')}
        >
          {isLossless && (
            <div className="px-2.5 py-2 rounded bg-[#111722] border border-[#222D40] text-[11px] text-slate-400">
              Disabled in Lossless Structure mode. Switch to Smart or Rasterize to adjust image quality and DPI.
            </div>
          )}

          {/* Quality Slider */}
          <div className={isLossless ? 'opacity-45 pointer-events-none' : ''}>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[12px] text-slate-300 font-medium">
                {settings.enableTargetSize ? 'Starting Max Quality' : 'Image Quality'}
              </label>
              <span className="font-mono text-[12px] font-semibold text-cyan-300 tabular-nums bg-[#090C11] border border-[#1E2839] px-1.5 py-0.5 rounded">
                {settings.imageQuality}%
              </span>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              step={1}
              disabled={isLossless}
              value={settings.imageQuality}
              onChange={(e) =>
                onUpdateSettings({ imageQuality: Number(e.target.value), preset: 'custom' })
              }
              className="tech-slider"
              style={{
                background: `linear-gradient(to right, #06B6D4 0%, #22D3EE ${qualityTrackPct}%, #1D2636 ${qualityTrackPct}%, #1D2636 100%)`,
              }}
            />
            <div className="flex justify-between mt-1 font-mono text-[9.5px] text-slate-500 tabular-nums">
              <span>10</span>
              <span>30</span>
              <span>50</span>
              <span>75</span>
              <span>100</span>
            </div>
          </div>

          {/* Target Resolution (DPI) */}
          <div className={isLossless ? 'opacity-45 pointer-events-none' : ''}>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[12px] text-slate-300 font-medium">Max Resolution (DPI)</label>
              <span className="font-mono text-[10.5px] text-slate-400 tabular-nums">
                {settings.targetDpi} dpi
              </span>
            </div>
            <div className="grid grid-cols-6 gap-1">
              {DPI_OPTIONS.map((dpi) => {
                const active = settings.targetDpi === dpi;
                return (
                  <button
                    key={dpi}
                    type="button"
                    disabled={isLossless}
                    onClick={() => onUpdateSettings({ targetDpi: dpi, preset: 'custom' })}
                    className={`py-1.5 rounded-[4px] font-mono text-[10.5px] tabular-nums border transition-colors cursor-pointer ${
                      active
                        ? 'bg-cyan-500/18 border-cyan-400/70 text-cyan-200 font-semibold'
                        : 'bg-[#0F1520] border-[#1F293B] text-slate-400 hover:text-slate-200 hover:border-[#30405A]'
                    }`}
                  >
                    {dpi}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Color Space */}
          <div className={isLossless ? 'opacity-45 pointer-events-none' : ''}>
            <label className="block text-[12px] text-slate-300 font-medium mb-1.5">
              Color Space
            </label>
            <div className="grid grid-cols-3 gap-1">
              {(
                [
                  { id: 'original', label: 'Original' },
                  { id: 'grayscale', label: 'Grayscale' },
                  { id: 'monochrome', label: 'Monochrome' },
                ] as Array<{ id: ColorSpaceMode; label: string }>
              ).map((cs) => {
                const active = settings.colorSpace === cs.id;
                return (
                  <button
                    key={cs.id}
                    type="button"
                    disabled={isLossless}
                    onClick={() => onUpdateSettings({ colorSpace: cs.id, preset: 'custom' })}
                    className={`py-1.5 px-2 rounded-[4px] text-[11px] font-medium border transition-colors cursor-pointer ${
                      active
                        ? 'bg-cyan-500/18 border-cyan-400/70 text-cyan-200'
                        : 'bg-[#0F1520] border-[#1F293B] text-slate-400 hover:text-slate-200 hover:border-[#30405A]'
                    }`}
                  >
                    {cs.label}
                  </button>
                );
              })}
            </div>

            {settings.colorSpace === 'monochrome' && (
              <div className="mt-2.5 p-2.5 rounded bg-[#090C12] border border-[#1D2738]">
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11px] text-slate-400">B&amp;W Luminance Threshold</span>
                  <span className="font-mono text-[11px] text-cyan-300 tabular-nums">
                    {settings.monochromeThreshold}
                  </span>
                </div>
                <input
                  type="range"
                  min={80}
                  max={200}
                  step={1}
                  value={settings.monochromeThreshold}
                  onChange={(e) =>
                    onUpdateSettings({ monochromeThreshold: Number(e.target.value), preset: 'custom' })
                  }
                  className="tech-slider"
                  style={{
                    background: `linear-gradient(to right, #06B6D4 0%, #22D3EE ${monoTrackPct}%, #1D2636 ${monoTrackPct}%, #1D2636 100%)`,
                  }}
                />
              </div>
            )}
          </div>

          <div className="pt-1 border-t border-[#18202E] space-y-0.5">
            {settings.mode === 'smart' && (
              <>
                <ToggleRow
                  label="Convert raw bitmaps to JPEG"
                  description="Re-encodes lossless PNG/Flate RGB images as JPEG."
                  checked={settings.convertRawBitmapsToJpeg}
                  onChange={(v) => onUpdateSettings({ convertRawBitmapsToJpeg: v, preset: 'custom' })}
                />
                <ToggleRow
                  label="Skip small images"
                  badge={`< ${settings.minImageSizeKb} KB`}
                  description="Avoids recompressing small icons and badges."
                  checked={settings.skipSmallImages}
                  onChange={(v) => onUpdateSettings({ skipSmallImages: v, preset: 'custom' })}
                />
                {settings.skipSmallImages && (
                  <div className="pb-1.5 flex items-center gap-1">
                    {[4, 8, 16, 32, 64].map((kb) => (
                      <button
                        key={kb}
                        type="button"
                        onClick={() => onUpdateSettings({ minImageSizeKb: kb, preset: 'custom' })}
                        className={`flex-1 py-1 rounded-[3px] font-mono text-[10px] tabular-nums border transition-colors cursor-pointer ${
                          settings.minImageSizeKb === kb
                            ? 'bg-cyan-500/18 border-cyan-400/60 text-cyan-200'
                            : 'bg-[#090C12] border-[#1D2636] text-slate-500 hover:text-slate-300'
                        }`}
                      >
                        {kb}K
                      </button>
                    ))}
                  </div>
                )}
              </>
            )}
            <ToggleRow
              label="Keep original if larger"
              description="Prevents output file from exceeding input size."
              checked={settings.onlyKeepIfSmaller}
              onChange={(v) => onUpdateSettings({ onlyKeepIfSmaller: v, preset: 'custom' })}
            />
          </div>
        </AccordionSection>

        {/* Section: Target File Size Solver */}
        <AccordionSection
          title="Target File Size"
          icon={<Gauge className="w-3.5 h-3.5" />}
          badge={
            settings.enableTargetSize && !isLossless
              ? `≤ ${settings.targetSizeValue} ${settings.targetSizeUnit}`
              : undefined
          }
          open={openSections.target}
          onToggle={() => toggleSection('target')}
        >
          <ToggleRow
            label="Limit output file size"
            description="Automatically iterates quality & DPI (up to 6 passes)."
            checked={settings.enableTargetSize}
            disabled={isLossless}
            onChange={(v) => onUpdateSettings({ enableTargetSize: v, preset: 'custom' })}
          />

          {settings.enableTargetSize && !isLossless && (
            <div className="space-y-3 pt-1">
              <div className="flex items-stretch gap-1.5">
                <input
                  type="number"
                  min={10}
                  max={500}
                  step={settings.targetSizeUnit === 'MB' ? 0.1 : 25}
                  value={settings.targetSizeValue}
                  onChange={(e) =>
                    onUpdateSettings({
                      targetSizeValue: Math.max(0.05, Number(e.target.value) || 0.1),
                      preset: 'custom',
                    })
                  }
                  className="flex-1 h-8 px-2.5 rounded-[4px] bg-[#070A0F] border border-[#263246] focus:border-cyan-400 focus:outline-none font-mono text-[12px] text-slate-100 tabular-nums"
                />
                <div className="grid grid-cols-2 p-0.5 rounded-[4px] bg-[#070A0F] border border-[#263246] w-24 shrink-0">
                  {(['KB', 'MB'] as const).map((unit) => (
                    <button
                      key={unit}
                      type="button"
                      onClick={() => {
                        if (unit === settings.targetSizeUnit) return;
                        const converted =
                          unit === 'KB'
                            ? Math.round(settings.targetSizeValue * 1024)
                            : Math.max(0.1, Number((settings.targetSizeValue / 1024).toFixed(2)));
                        onUpdateSettings({
                          targetSizeUnit: unit,
                          targetSizeValue: converted,
                          preset: 'custom',
                        });
                      }}
                      className={`rounded-[2px] font-mono text-[11px] font-medium transition-colors cursor-pointer ${
                        settings.targetSizeUnit === unit
                          ? 'bg-cyan-500/20 text-cyan-200'
                          : 'text-slate-400 hover:text-slate-200'
                      }`}
                    >
                      {unit}
                    </button>
                  ))}
                </div>
              </div>

              {/* Quick target size chips */}
              <div className="flex flex-wrap gap-1">
                {[
                  { v: 250, u: 'KB' as const },
                  { v: 500, u: 'KB' as const },
                  { v: 1, u: 'MB' as const },
                  { v: 2, u: 'MB' as const },
                  { v: 5, u: 'MB' as const },
                ].map((chip) => (
                  <button
                    key={`${chip.v}${chip.u}`}
                    type="button"
                    onClick={() =>
                      onUpdateSettings({
                        targetSizeValue: chip.v,
                        targetSizeUnit: chip.u,
                        preset: 'custom',
                      })
                    }
                    className="font-mono text-[10px] px-2 py-0.5 rounded bg-[#101622] hover:bg-[#182132] border border-[#222E42] text-slate-400 hover:text-cyan-200 transition-colors cursor-pointer tabular-nums"
                  >
                    {chip.v} {chip.u}
                  </button>
                ))}
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <span className="text-[11.5px] text-slate-400">Minimum quality floor</span>
                  <span className="font-mono text-[11px] text-slate-200 tabular-nums">
                    {settings.minQualityFloor}%
                  </span>
                </div>
                <input
                  type="range"
                  min={15}
                  max={65}
                  step={1}
                  value={settings.minQualityFloor}
                  onChange={(e) =>
                    onUpdateSettings({ minQualityFloor: Number(e.target.value), preset: 'custom' })
                  }
                  className="tech-slider"
                  style={{
                    background: `linear-gradient(to right, #06B6D4 0%, #22D3EE ${floorTrackPct}%, #1D2636 ${floorTrackPct}%, #1D2636 100%)`,
                  }}
                />
              </div>
            </div>
          )}
        </AccordionSection>

        {/* Section: Document Structure & Cleanup */}
        <AccordionSection
          title="Document Cleanup"
          icon={<Layers className="w-3.5 h-3.5" />}
          badge={`${cleanupActiveCount}/9`}
          open={openSections.cleanup}
          onToggle={() => toggleSection('cleanup')}
        >
          <div className="space-y-0.5">
            <ToggleRow
              label="Use object streams"
              badge="PDF 1.5+"
              description="Compresses internal object and cross-reference tables."
              checked={settings.useObjectStreams}
              onChange={(v) => onUpdateSettings({ useObjectStreams: v, preset: 'custom' })}
            />
            <ToggleRow
              label="Recompress Flate streams"
              badge="lvl 9"
              description="Deflates uncompressed page and vector content streams."
              checked={settings.recompressStreams}
              disabled={settings.mode === 'rasterize'}
              onChange={(v) => onUpdateSettings({ recompressStreams: v, preset: 'custom' })}
            />
            <ToggleRow
              label="Deduplicate identical streams"
              description="Merges repeated images or assets across pages."
              checked={settings.deduplicateStreams}
              disabled={settings.mode === 'rasterize'}
              onChange={(v) => onUpdateSettings({ deduplicateStreams: v, preset: 'custom' })}
            />
            <div className="my-2 border-t border-[#18202E]" />
            <ToggleRow
              label="Remove metadata & XMP"
              description="Clears author, title, dates, creator tags, and XML packet."
              checked={settings.removeMetadata}
              onChange={(v) => onUpdateSettings({ removeMetadata: v, preset: 'custom' })}
            />
            <ToggleRow
              label="Remove annotations"
              description="Deletes comments, markups, and link annotations."
              checked={settings.removeAnnotations}
              disabled={settings.mode === 'rasterize'}
              onChange={(v) => onUpdateSettings({ removeAnnotations: v, preset: 'custom' })}
            />
            <ToggleRow
              label="Flatten form fields"
              description="Converts editable AcroForm fields into static text."
              checked={settings.flattenForms}
              disabled={settings.mode === 'rasterize'}
              onChange={(v) => onUpdateSettings({ flattenForms: v, preset: 'custom' })}
            />
            <ToggleRow
              label="Remove bookmarks & outlines"
              checked={settings.removeOutlines}
              disabled={settings.mode === 'rasterize'}
              onChange={(v) => onUpdateSettings({ removeOutlines: v, preset: 'custom' })}
            />
            <ToggleRow
              label="Remove embedded thumbnails"
              checked={settings.removeThumbnails}
              disabled={settings.mode === 'rasterize'}
              onChange={(v) => onUpdateSettings({ removeThumbnails: v, preset: 'custom' })}
            />
            <ToggleRow
              label="Remove JavaScript & actions"
              checked={settings.removeJavaScript}
              disabled={settings.mode === 'rasterize'}
              onChange={(v) => onUpdateSettings({ removeJavaScript: v, preset: 'custom' })}
            />
          </div>
        </AccordionSection>

        {/* Section: Page Range */}
        <AccordionSection
          title="Page Range"
          icon={<Scissors className="w-3.5 h-3.5" />}
          badge={
            selectedItem && selectedItem.pages.some((p) => !p.included)
              ? `${selectedItem.pages.filter((p) => p.included).length}/${selectedItem.pages.length}`
              : 'All'
          }
          open={openSections.pages}
          onToggle={() => toggleSection('pages')}
        >
          <div>
            <label className="block text-[11.5px] text-slate-300 mb-1.5">
              Include pages {selectedItem ? `(${selectedItem.name})` : ''}
            </label>
            <div className="flex gap-1.5">
              <input
                type="text"
                disabled={!selectedItem}
                placeholder="e.g. 1-3, 5 (blank = all)"
                value={rangeDraft}
                onChange={(e) => setRangeDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    onUpdateSettings({ pageRange: rangeDraft });
                    onPageRangeApply(rangeDraft);
                  }
                }}
                className="flex-1 h-8 px-2.5 rounded-[4px] bg-[#070A0F] border border-[#263246] focus:border-cyan-400 focus:outline-none font-mono text-[11.5px] text-slate-100 placeholder:text-slate-600 disabled:opacity-45"
              />
              <button
                type="button"
                disabled={!selectedItem}
                onClick={() => {
                  onUpdateSettings({ pageRange: rangeDraft });
                  onPageRangeApply(rangeDraft);
                }}
                className="h-8 px-2.5 rounded-[4px] bg-[#141D2B] hover:bg-[#1C283B] border border-[#2A384F] text-[11px] font-medium text-slate-200 disabled:opacity-40 cursor-pointer"
              >
                Apply
              </button>
            </div>
            <p className="text-[10.5px] text-slate-500 mt-1.5 leading-snug">
              You can also visually include, exclude, or rotate individual pages in the <span className="text-slate-300">Inspector</span> tab.
            </p>
          </div>
        </AccordionSection>

        {/* Section: Output Naming */}
        <AccordionSection
          title="Output Naming"
          icon={<FileOutput className="w-3.5 h-3.5" />}
          open={openSections.output}
          onToggle={() => toggleSection('output')}
        >
          <div>
            <label className="block text-[11.5px] text-slate-300 mb-1.5">Filename template</label>
            <input
              type="text"
              value={settings.filenamePattern}
              onChange={(e) => onUpdateSettings({ filenamePattern: e.target.value })}
              className="w-full h-8 px-2.5 rounded-[4px] bg-[#070A0F] border border-[#263246] focus:border-cyan-400 focus:outline-none font-mono text-[11.5px] text-slate-100"
            />
            <div className="mt-1.5 flex flex-wrap gap-1">
              {['{name}', '{preset}', '{mode}', '{dpi}', '{q}'].map((tok) => (
                <button
                  key={tok}
                  type="button"
                  onClick={() =>
                    onUpdateSettings({ filenamePattern: `${settings.filenamePattern}_${tok}` })
                  }
                  className="font-mono text-[9.5px] px-1.5 py-0.5 rounded bg-[#101622] hover:bg-[#192334] border border-[#222E42] text-cyan-300/90 cursor-pointer"
                >
                  {tok}
                </button>
              ))}
            </div>
            <div className="mt-2 px-2.5 py-1.5 rounded bg-[#070A0F] border border-[#1B2433] font-mono text-[10.5px] text-slate-400 truncate">
              Preview: <span className="text-slate-200">{sampleFilename}</span>
            </div>
          </div>
          <ToggleRow
            label="Set producer tag to CompactPDF"
            checked={settings.updateProducerTag}
            onChange={(v) => onUpdateSettings({ updateProducerTag: v })}
          />
        </AccordionSection>
      </div>

      {/* Pinned Action Footer */}
      <div className="shrink-0 p-3.5 border-t border-[#1E2736] bg-[#0A0E14] space-y-2.5">
        {readyOrDoneItems.length > 0 && (
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums px-0.5">
            <span className="text-slate-500">Est. reduction</span>
            <span className="text-emerald-300/90 font-medium">
              {estPctLow === estPctHigh ? `~${estPctHigh}%` : `~${estPctLow}–${estPctHigh}%`}{' '}
              <span className="text-slate-500">
                ({formatBytes(totalEstMin, 1)}–{formatBytes(totalEstMax, 1)})
              </span>
            </span>
          </div>
        )}

        {isBatchRunning ? (
          <button
            type="button"
            onClick={onCancel}
            className="w-full h-10 rounded-[5px] bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/50 text-rose-200 text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <Square className="w-3.5 h-3.5 fill-current" />
            <span>Cancel Processing</span>
          </button>
        ) : (
          <div className="flex flex-col gap-1.5">
            <button
              type="button"
              disabled={readyOrDoneItems.length === 0}
              onClick={onCompressAll}
              className="w-full h-10 rounded-[5px] bg-cyan-500 hover:bg-cyan-400 active:bg-cyan-500 disabled:bg-[#182130] disabled:text-slate-500 disabled:border disabled:border-[#243044] text-[#041016] text-[13px] font-semibold flex items-center justify-center gap-2 transition-colors shadow-sm shadow-cyan-500/15 cursor-pointer disabled:cursor-not-allowed"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>
                {readyOrDoneItems.length <= 1
                  ? 'Compress PDF'
                  : `Compress All (${readyOrDoneItems.length})`}
              </span>
            </button>

            {readyOrDoneItems.length > 1 && selectedItem && !selectedItem.analysis?.metadata.isEncrypted && (
              <button
                type="button"
                disabled={selectedItem.status === 'processing' || selectedItem.status === 'analyzing'}
                onClick={onCompressSelected}
                className="w-full h-8 rounded-[5px] bg-[#121925] hover:bg-[#192334] border border-[#243146] text-slate-300 hover:text-slate-100 text-[11.5px] font-medium flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 cursor-pointer"
              >
                {selectedItem.status === 'processing' ? (
                  <Loader2 className="w-3 h-3 animate-spin" />
                ) : null}
                <span className="truncate px-2">Compress Selected Only</span>
              </button>
            )}
          </div>
        )}
      </div>
    </aside>
  );

  return (
    <>
      {/* Desktop persistent sidebar */}
      <div className="hidden lg:flex h-full shrink-0">{sidebarBody}</div>

      {/* Mobile/Tablet slide-over drawer */}
      {isMobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex justify-end">
          <div
            className="absolute inset-0 bg-black/70 backdrop-blur-[2px]"
            onClick={onCloseMobile}
          />
          <div className="relative w-full max-w-[380px] h-full shadow-2xl">{sidebarBody}</div>
        </div>
      )}
    </>
  );
};
