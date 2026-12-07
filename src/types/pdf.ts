export type CompressionMode = 'smart' | 'rasterize' | 'lossless';

export type PresetId = 'balanced' | 'high_quality' | 'maximum' | 'lossless' | 'custom';

export type ColorSpaceMode = 'original' | 'grayscale' | 'monochrome';

export type TargetSizeUnit = 'KB' | 'MB';

export type ActiveTab = 'queue' | 'inspector' | 'compare';

export interface CompressionSettings {
  preset: PresetId;
  mode: CompressionMode;
  // Image optimization
  imageQuality: number; // 10 - 100
  targetDpi: number; // 72 - 300
  colorSpace: ColorSpaceMode;
  monochromeThreshold: number; // 80 - 200
  convertRawBitmapsToJpeg: boolean;
  skipSmallImages: boolean;
  minImageSizeKb: number; // e.g. 16 KB
  onlyKeepIfSmaller: boolean;
  // Target file size solver
  enableTargetSize: boolean;
  targetSizeValue: number;
  targetSizeUnit: TargetSizeUnit;
  minQualityFloor: number; // 15 - 65
  // Structure & Cleanup
  useObjectStreams: boolean;
  recompressStreams: boolean;
  deduplicateStreams: boolean;
  removeMetadata: boolean;
  removeAnnotations: boolean;
  flattenForms: boolean;
  removeOutlines: boolean;
  removeThumbnails: boolean;
  removeJavaScript: boolean;
  // Page selection
  pageRange: string; // e.g. "" or "1-4, 6"
  // Output
  filenamePattern: string; // e.g. "{name}_compressed"
  updateProducerTag: boolean;
}

export interface CustomPreset {
  id: string;
  name: string;
  createdAt: string;
  settings: CompressionSettings;
}

export interface CompositionBreakdown {
  totalBytes: number;
  imagesBytes: number;
  fontsBytes: number;
  contentBytes: number;
  metadataBytes: number;
  structureBytes: number;
}

export interface EmbeddedImageInfo {
  objectRef: string;
  width: number;
  height: number;
  bitsPerComponent: number;
  colorSpace: string;
  filter: string;
  sizeBytes: number;
  hasAlphaMask: boolean;
  isMask: boolean;
  // Populated after compression
  compressedBytes?: number;
  newWidth?: number;
  newHeight?: number;
  status?: 'recompressed' | 'skipped_small' | 'skipped_larger' | 'skipped_mask' | 'unsupported' | 'deduplicated' | 'untouched';
}

export interface PdfMetadataInfo {
  title: string;
  author: string;
  subject: string;
  keywords: string;
  creator: string;
  producer: string;
  creationDate: string;
  modificationDate: string;
  pdfVersion: string;
  hasXmpMetadata: boolean;
  xmpBytes: number;
  formFieldCount: number;
  annotationCount: number;
  hasOutlines: boolean;
  hasJavaScript: boolean;
  thumbnailCount: number;
  isEncrypted: boolean;
}

export interface PdfPageInfo {
  pageNumber: number; // 1-indexed original page number
  widthPt: number;
  heightPt: number;
  originalRotation: number;
  included: boolean;
  addedRotation: number; // 0, 90, 180, 270
  thumbnailUrl?: string;
}

export interface PdfAnalysis {
  pageCount: number;
  objectCount: number;
  streamCount: number;
  fontCount: number;
  imageCount: number;
  duplicateStreamCount: number;
  duplicateStreamBytes: number;
  composition: CompositionBreakdown;
  metadata: PdfMetadataInfo;
  images: EmbeddedImageInfo[];
  pages: PdfPageInfo[];
}

export interface CompressionStats {
  elapsedMs: number;
  passesRun: number;
  finalQuality: number;
  finalDpi: number;
  imagesProcessed: number;
  imagesRecompressed: number;
  imagesSavedBytes: number;
  streamsRecompressed: number;
  streamsSavedBytes: number;
  duplicatesMerged: number;
  duplicatesSavedBytes: number;
  metadataRemovedBytes: number;
  pagesIncluded: number;
  pagesRemoved: number;
  keptOriginalFallback: boolean;
  targetSizeMet?: boolean;
  targetSizeBytes?: number;
  note?: string;
}

export type QueueItemStatus = 'analyzing' | 'ready' | 'processing' | 'done' | 'error';

export interface PdfQueueItem {
  id: string;
  name: string;
  originalBytes: Uint8Array;
  originalSize: number;
  addedAt: number;
  status: QueueItemStatus;
  progress: number; // 0 - 100
  statusDetail: string;
  error?: string;
  previewThumbnail?: string;
  analysis?: PdfAnalysis;
  // Optional per-file settings override
  customSettings?: CompressionSettings;
  // Per-file page transforms (maintained directly on item so toggling persists across runs)
  pages: PdfPageInfo[];
  // Compressed output
  compressedBytes?: Uint8Array;
  compressedSize?: number;
  compressedAnalysis?: PdfAnalysis;
  stats?: CompressionStats;
  usedSettings?: CompressionSettings;
  outputFilename?: string;
}

export type LogLevel = 'info' | 'opt' | 'pass' | 'done' | 'warn' | 'error';

export interface LogEntry {
  id: string;
  timestamp: string;
  level: LogLevel;
  file?: string;
  message: string;
}

export const PRESET_CONFIGS: Record<Exclude<PresetId, 'custom'>, { label: string; description: string; settings: CompressionSettings }> = {
  balanced: {
    label: 'Balanced',
    description: 'Smart image compression at 150 DPI with selectable text preserved.',
    settings: {
      preset: 'balanced',
      mode: 'smart',
      imageQuality: 72,
      targetDpi: 150,
      colorSpace: 'original',
      monochromeThreshold: 145,
      convertRawBitmapsToJpeg: true,
      skipSmallImages: true,
      minImageSizeKb: 16,
      onlyKeepIfSmaller: true,
      enableTargetSize: false,
      targetSizeValue: 1.5,
      targetSizeUnit: 'MB',
      minQualityFloor: 25,
      useObjectStreams: true,
      recompressStreams: true,
      deduplicateStreams: true,
      removeMetadata: false,
      removeAnnotations: false,
      flattenForms: false,
      removeOutlines: false,
      removeThumbnails: true,
      removeJavaScript: false,
      pageRange: '',
      filenamePattern: '{name}_compressed',
      updateProducerTag: true,
    },
  },
  high_quality: {
    label: 'High Quality',
    description: 'Minimal visual loss at 240 DPI for archival and print preparation.',
    settings: {
      preset: 'high_quality',
      mode: 'smart',
      imageQuality: 88,
      targetDpi: 240,
      colorSpace: 'original',
      monochromeThreshold: 145,
      convertRawBitmapsToJpeg: false,
      skipSmallImages: true,
      minImageSizeKb: 32,
      onlyKeepIfSmaller: true,
      enableTargetSize: false,
      targetSizeValue: 5,
      targetSizeUnit: 'MB',
      minQualityFloor: 45,
      useObjectStreams: true,
      recompressStreams: true,
      deduplicateStreams: true,
      removeMetadata: false,
      removeAnnotations: false,
      flattenForms: false,
      removeOutlines: false,
      removeThumbnails: true,
      removeJavaScript: false,
      pageRange: '',
      filenamePattern: '{name}_hq',
      updateProducerTag: false,
    },
  },
  maximum: {
    label: 'Maximum',
    description: 'Aggressive 96 DPI optimization and full metadata/annotation cleanup.',
    settings: {
      preset: 'maximum',
      mode: 'rasterize',
      imageQuality: 50,
      targetDpi: 96,
      colorSpace: 'original',
      monochromeThreshold: 150,
      convertRawBitmapsToJpeg: true,
      skipSmallImages: false,
      minImageSizeKb: 4,
      onlyKeepIfSmaller: true,
      enableTargetSize: false,
      targetSizeValue: 500,
      targetSizeUnit: 'KB',
      minQualityFloor: 20,
      useObjectStreams: true,
      recompressStreams: true,
      deduplicateStreams: true,
      removeMetadata: true,
      removeAnnotations: true,
      flattenForms: true,
      removeOutlines: true,
      removeThumbnails: true,
      removeJavaScript: true,
      pageRange: '',
      filenamePattern: '{name}_min',
      updateProducerTag: true,
    },
  },
  lossless: {
    label: 'Lossless',
    description: 'Recompresses internal streams and merges duplicates without modifying images.',
    settings: {
      preset: 'lossless',
      mode: 'lossless',
      imageQuality: 100,
      targetDpi: 300,
      colorSpace: 'original',
      monochromeThreshold: 145,
      convertRawBitmapsToJpeg: false,
      skipSmallImages: true,
      minImageSizeKb: 16,
      onlyKeepIfSmaller: true,
      enableTargetSize: false,
      targetSizeValue: 2,
      targetSizeUnit: 'MB',
      minQualityFloor: 50,
      useObjectStreams: true,
      recompressStreams: true,
      deduplicateStreams: true,
      removeMetadata: false,
      removeAnnotations: false,
      flattenForms: false,
      removeOutlines: false,
      removeThumbnails: true,
      removeJavaScript: false,
      pageRange: '',
      filenamePattern: '{name}_optimized',
      updateProducerTag: false,
    },
  },
};

export const DEFAULT_SETTINGS: CompressionSettings = {
  ...PRESET_CONFIGS.balanced.settings,
};
