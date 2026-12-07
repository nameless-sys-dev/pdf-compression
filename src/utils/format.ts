import { CompressionSettings, PdfAnalysis, PdfPageInfo } from '../types/pdf';

export function formatBytes(bytes: number, decimals = 2): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes === 0) return '0 B';
  const k = 1024;
  const dm = bytes < k ? 0 : decimals;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.min(Math.floor(Math.log(bytes) / Math.log(k)), sizes.length - 1);
  const val = bytes / Math.pow(k, i);
  const adjustedDecimals = val >= 100 && i > 0 ? 1 : dm;
  return `${val.toFixed(adjustedDecimals)} ${sizes[i]}`;
}

export function formatDeltaPercent(original: number, compressed: number): {
  label: string;
  pct: number;
  savedBytes: number;
  improved: boolean;
} {
  if (original <= 0) {
    return { label: '0.0%', pct: 0, savedBytes: 0, improved: false };
  }
  const savedBytes = original - compressed;
  const pct = (savedBytes / original) * 100;
  if (Math.abs(pct) < 0.05) {
    return { label: '0.0%', pct: 0, savedBytes: 0, improved: false };
  }
  if (savedBytes > 0) {
    return { label: `-${pct.toFixed(1)}%`, pct, savedBytes, improved: true };
  }
  return { label: `+${Math.abs(pct).toFixed(1)}%`, pct, savedBytes, improved: false };
}

export function formatDuration(ms: number): string {
  if (ms < 1000) return `${Math.round(ms)} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function formatTimestamp(date = new Date()): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  const s = String(date.getSeconds()).padStart(2, '0');
  const ms = String(date.getMilliseconds()).padStart(3, '0');
  return `${h}:${m}:${s}.${ms}`;
}

export function formatDimensionsPt(widthPt: number, heightPt: number): string {
  const wIn = (widthPt / 72).toFixed(1);
  const hIn = (heightPt / 72).toFixed(1);
  return `${wIn} × ${hIn} in`;
}

export function parsePageRange(rangeStr: string, totalPages: number): Set<number> | null {
  const trimmed = rangeStr.trim().toLowerCase();
  if (!trimmed || trimmed === 'all' || trimmed === '*') {
    return null; // means all pages
  }
  const selected = new Set<number>();
  const parts = trimmed.split(/[,;]+/);
  for (const rawPart of parts) {
    const part = rawPart.trim();
    if (!part) continue;
    const matchRange = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (matchRange) {
      let start = parseInt(matchRange[1], 10);
      let end = parseInt(matchRange[2], 10);
      if (start > end) [start, end] = [end, start];
      for (let p = Math.max(1, start); p <= Math.min(totalPages, end); p++) {
        selected.add(p);
      }
      continue;
    }
    const matchSingle = part.match(/^(\d+)$/);
    if (matchSingle) {
      const p = parseInt(matchSingle[1], 10);
      if (p >= 1 && p <= totalPages) selected.add(p);
    }
  }
  return selected;
}

export function serializePageSelection(pages: PdfPageInfo[]): string {
  if (pages.length === 0) return '';
  const included = pages.filter((p) => p.included).map((p) => p.pageNumber).sort((a, b) => a - b);
  if (included.length === pages.length) return '';
  if (included.length === 0) return 'none';

  const ranges: string[] = [];
  let start = included[0];
  let prev = included[0];
  for (let i = 1; i < included.length; i++) {
    const curr = included[i];
    if (curr === prev + 1) {
      prev = curr;
    } else {
      ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
      start = curr;
      prev = curr;
    }
  }
  ranges.push(start === prev ? `${start}` : `${start}-${prev}`);
  return ranges.join(', ');
}

export function buildOutputFilename(originalName: string, settings: CompressionSettings): string {
  const baseName = originalName.replace(/\.pdf$/i, '');
  const pattern = (settings.filenamePattern || '{name}_compressed').trim();
  const modeTag = settings.mode;
  const presetTag = settings.preset;
  const rendered = pattern
    .replace(/\{name\}/g, baseName)
    .replace(/\{preset\}/g, presetTag)
    .replace(/\{mode\}/g, modeTag)
    .replace(/\{dpi\}/g, String(settings.targetDpi))
    .replace(/\{q\}/g, String(settings.imageQuality))
    .replace(/[<>:"/\\|?*]+/g, '_');

  return rendered.toLowerCase().endsWith('.pdf') ? rendered : `${rendered}.pdf`;
}

export function getTargetSizeBytes(settings: CompressionSettings): number {
  const value = Math.max(10, Number(settings.targetSizeValue) || 100);
  return settings.targetSizeUnit === 'MB' ? Math.round(value * 1024 * 1024) : Math.round(value * 1024);
}

/**
 * Produces a realistic rough output estimate from real PDF stream composition
 * before the user triggers compression.
 */
export function estimateCompressedSize(
  originalSize: number,
  analysis: PdfAnalysis | undefined,
  settings: CompressionSettings,
  includedPageCount?: number
): { minBytes: number; maxBytes: number; midBytes: number; pctMid: number } {
  if (!analysis || originalSize <= 0) {
    const factor = settings.mode === 'lossless' ? 0.88 : settings.mode === 'rasterize' ? 0.32 : 0.48;
    const mid = Math.round(originalSize * factor);
    return {
      minBytes: Math.round(mid * 0.78),
      maxBytes: Math.min(originalSize, Math.round(mid * 1.25)),
      midBytes: mid,
      pctMid: Math.max(0, Math.round((1 - factor) * 100)),
    };
  }

  const pageRatio =
    includedPageCount !== undefined && analysis.pageCount > 0
      ? Math.max(0.05, includedPageCount / analysis.pageCount)
      : 1;

  if (settings.enableTargetSize) {
    const target = getTargetSizeBytes(settings);
    if (target < originalSize) {
      return {
        minBytes: Math.round(target * 0.82),
        maxBytes: target,
        midBytes: Math.round(target * 0.92),
        pctMid: Math.max(0, Math.round((1 - (target * 0.92) / originalSize) * 100)),
      };
    }
  }

  const { imagesBytes, fontsBytes, contentBytes, metadataBytes, structureBytes } = analysis.composition;
  const dedupSavings = settings.deduplicateStreams ? analysis.duplicateStreamBytes * 0.85 : 0;
  const metaRemain = settings.removeMetadata ? metadataBytes * 0.05 : metadataBytes;
  const structFactor = settings.useObjectStreams ? 0.65 : 0.95;
  const contentFactor = settings.recompressStreams ? 0.72 : 0.96;

  let estimatedImages = imagesBytes;
  let estimatedTotal = originalSize;

  if (settings.mode === 'lossless') {
    estimatedTotal =
      Math.max(0, imagesBytes - dedupSavings) * pageRatio +
      fontsBytes +
      contentBytes * contentFactor * pageRatio +
      metaRemain +
      structureBytes * structFactor;
  } else if (settings.mode === 'smart') {
    const qFactor = 0.14 + Math.pow(settings.imageQuality / 100, 1.55) * 0.76;
    const dpiFactor = Math.min(1, Math.pow(settings.targetDpi / 200, 1.15));
    const colorFactor = settings.colorSpace === 'monochrome' ? 0.42 : settings.colorSpace === 'grayscale' ? 0.68 : 1.0;
    estimatedImages = Math.max(0, imagesBytes - dedupSavings) * Math.min(0.95, qFactor * dpiFactor * colorFactor + 0.06);
    estimatedTotal =
      estimatedImages * pageRatio +
      fontsBytes +
      contentBytes * contentFactor * pageRatio +
      metaRemain +
      structureBytes * structFactor;
  } else {
    // Rasterize mode depends primarily on pages * dpi * quality
    const activePages = includedPageCount ?? analysis.pageCount;
    const avgAreaScale =
      analysis.pages.length > 0
        ? analysis.pages.reduce((acc, p) => acc + (p.widthPt * p.heightPt) / (612 * 792), 0) / analysis.pages.length
        : 1;
    const pixelsPerPage = (8.5 * settings.targetDpi) * (11 * settings.targetDpi) * avgAreaScale;
    const bytesPerPixel = 0.025 + Math.pow(settings.imageQuality / 100, 1.8) * 0.18;
    const colorFactor = settings.colorSpace === 'monochrome' ? 0.45 : settings.colorSpace === 'grayscale' ? 0.72 : 1;
    estimatedTotal = activePages * pixelsPerPage * bytesPerPixel * colorFactor + 18 * 1024;
  }

  if (settings.onlyKeepIfSmaller) {
    estimatedTotal = Math.min(originalSize, estimatedTotal);
  }

  const clampedMid = Math.max(4096, Math.round(estimatedTotal));
  const minBytes = Math.max(2048, Math.round(clampedMid * 0.78));
  const maxBytes = settings.onlyKeepIfSmaller
    ? Math.min(originalSize, Math.round(clampedMid * 1.24))
    : Math.round(clampedMid * 1.24);
  const pctMid = Math.max(0, Math.round(((originalSize - clampedMid) / originalSize) * 100));

  return { minBytes, maxBytes, midBytes: clampedMid, pctMid };
}

/**
 * Generates an accurate equivalent Ghostscript / qpdf command for developers.
 */
export function generateCliCommand(settings: CompressionSettings, sampleFile = 'input.pdf'): string {
  const outFile = buildOutputFilename(sampleFile, settings);

  if (settings.mode === 'lossless') {
    const flags = [
      'qpdf',
      '--compress-streams=y',
      settings.recompressStreams ? '--recompress-flate --compression-level=9' : '',
      settings.useObjectStreams ? '--object-streams=generate' : '--object-streams=preserve',
      settings.removeMetadata ? '--remove-metadata' : '',
      `"${sampleFile}"`,
      `"${outFile}"`,
    ].filter(Boolean);
    return flags.join(' \\\n  ');
  }

  const pdfSetting =
    settings.targetDpi <= 96
      ? '/screen'
      : settings.targetDpi <= 150
      ? '/ebook'
      : settings.targetDpi <= 240
      ? '/printer'
      : '/prepress';

  const colorFlag =
    settings.colorSpace === 'grayscale'
      ? '-sColorConversionStrategy=Gray -dProcessColorModel=/DeviceGray'
      : settings.colorSpace === 'monochrome'
      ? '-sColorConversionStrategy=Gray -dProcessColorModel=/DeviceGray'
      : '-sColorConversionStrategy=RGB';

  const lines = [
    'gs -sDEVICE=pdfwrite -dCompatibilityLevel=1.5',
    `  -dPDFSETTINGS=${pdfSetting}`,
    '  -dNOPAUSE -dQUIET -dBATCH',
    '  -dDownsampleColorImages=true -dColorImageDownsampleType=/Bicubic',
    `  -dColorImageResolution=${settings.targetDpi}`,
    `  -dGrayImageResolution=${settings.targetDpi}`,
    `  -dJPEGQ=${settings.imageQuality}`,
    `  ${colorFlag}`,
    settings.useObjectStreams ? '  -dCompressStreams=true' : '',
    settings.deduplicateStreams ? '  -dDetectDuplicateImages=true' : '',
    settings.removeMetadata ? '  -dPreserveHalftoneInfo=false -dDiscardMetadata=true' : '',
    `  -sOutputFile="${outFile}" \\`,
    `  "${sampleFile}"`,
  ].filter(Boolean);

  return lines.join(' \\\n').replace(/\\ \\\n/g, '\\\n');
}

export function uid(prefix = 'id'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}_${Date.now().toString(36)}`;
}
