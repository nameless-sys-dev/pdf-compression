import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  CheckCircle2,
  Columns2,
  FileUp,
  Info,
  List,
  Microscope,
  Plus,
  Trash2,
  AlertTriangle,
} from 'lucide-react';
import { CompareView } from './components/CompareView';
import { ConfigModal } from './components/ConfigModal';
import { DropZone } from './components/DropZone';
import { Header } from './components/Header';
import { InspectorView } from './components/InspectorView';
import { LogDrawer } from './components/LogDrawer';
import { QueueView } from './components/QueueView';
import { SettingsSidebar } from './components/SettingsSidebar';
import { ShortcutsModal } from './components/ShortcutsModal';
import { analyzePdf } from './engine/pdfAnalyzer';
import { compressPdf } from './engine/pdfCompressor';
import { renderAllThumbnails, renderSingleThumbnail } from './engine/pdfWorker';
import { generateSamplePdf, SamplePdfKind } from './engine/sampleGenerator';
import {
  ActiveTab,
  CompressionSettings,
  CustomPreset,
  DEFAULT_SETTINGS,
  LogEntry,
  LogLevel,
  PdfQueueItem,
  PRESET_CONFIGS,
  PresetId,
} from './types/pdf';
import {
  buildOutputFilename,
  formatBytes,
  formatDeltaPercent,
  formatTimestamp,
  parsePageRange,
  serializePageSelection,
  uid,
} from './utils/format';

const STORAGE_PRESETS_KEY = 'compactpdf_custom_presets_v1';

interface ToastState {
  id: string;
  tone: 'success' | 'info' | 'warn';
  message: string;
}

function loadSavedPresets(): CustomPreset[] {
  try {
    const raw = localStorage.getItem(STORAGE_PRESETS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((p) => p && typeof p.name === 'string' && p.settings);
  } catch {
    return [];
  }
}

function triggerBlobDownload(bytes: Uint8Array, filename: string, mime = 'application/pdf'): void {
  const safe = new Uint8Array(bytes.byteLength);
  safe.set(bytes);
  const blob = new Blob([safe], { type: mime });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function App() {
  const [items, setItems] = useState<PdfQueueItem[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<ActiveTab>('queue');
  const [comparePageNumber, setComparePageNumber] = useState(1);

  const [globalSettings, setGlobalSettings] = useState<CompressionSettings>(DEFAULT_SETTINGS);
  const [settingsScope, setSettingsScope] = useState<'global' | 'file'>('global');
  const [customPresets, setCustomPresets] = useState<CustomPreset[]>(() => loadSavedPresets());

  const [logs, setLogs] = useState<LogEntry[]>([
    {
      id: uid('log'),
      timestamp: formatTimestamp(),
      level: 'info',
      message: 'Ready. All PDF analysis and compression execute locally in the browser.',
    },
  ]);
  const [logOpen, setLogOpen] = useState(false);

  const [isDragging, setIsDragging] = useState(false);
  const [isBatchRunning, setIsBatchRunning] = useState(false);
  const [isZipping, setIsZipping] = useState(false);
  const [loadingSample, setLoadingSample] = useState<SamplePdfKind | null>(null);

  const [configOpen, setConfigOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [mobileSettingsOpen, setMobileSettingsOpen] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const dragDepthRef = useRef(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const thumbJobsRef = useRef<Set<string>>(new Set());
  const toastTimerRef = useRef<number | null>(null);
  const itemsRef = useRef<PdfQueueItem[]>([]);
  itemsRef.current = items;

  const showToast = useCallback((tone: ToastState['tone'], message: string) => {
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    setToast({ id: uid('toast'), tone, message });
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3600);
  }, []);

  const appendLog = useCallback((level: LogLevel, message: string, file?: string) => {
    setLogs((prev) => {
      const next = [
        ...prev,
        { id: uid('log'), timestamp: formatTimestamp(), level, file, message },
      ];
      return next.length > 500 ? next.slice(next.length - 500) : next;
    });
  }, []);

  // Persist custom presets
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_PRESETS_KEY, JSON.stringify(customPresets));
    } catch {
      // ignore storage quota issues
    }
  }, [customPresets]);

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedId) ?? items[0] ?? null,
    [items, selectedId]
  );

  // Sync scope back to global when no file is selected
  useEffect(() => {
    if (!selectedItem && settingsScope === 'file') {
      setSettingsScope('global');
    }
  }, [selectedItem, settingsScope]);

  const activeSettings = useMemo(() => {
    if (settingsScope === 'file' && selectedItem?.customSettings) {
      return selectedItem.customSettings;
    }
    return globalSettings;
  }, [settingsScope, selectedItem, globalSettings]);

  // Queue aggregate totals
  const queueTotals = useMemo(() => {
    let totalOrig = 0;
    let totalComp = 0;
    let completedCount = 0;
    for (const item of items) {
      totalOrig += item.originalSize;
      if (item.status === 'done' && item.compressedSize !== undefined) {
        totalComp += item.compressedSize;
        completedCount++;
      } else {
        totalComp += item.originalSize;
      }
    }
    return { totalOrig, totalComp, completedCount };
  }, [items]);

  /** Ingest raw PDF byte buffers into the queue and analyze them */
  const ingestBuffers = useCallback(
    async (entries: Array<{ name: string; bytes: Uint8Array }>) => {
      if (entries.length === 0) return;

      const created: PdfQueueItem[] = entries.map((e) => ({
        id: uid('pdf'),
        name: e.name,
        originalBytes: e.bytes,
        originalSize: e.bytes.byteLength,
        addedAt: Date.now(),
        status: 'analyzing',
        progress: 12,
        statusDetail: 'Analyzing PDF structure...',
        pages: [],
      }));

      setItems((prev) => [...prev, ...created]);
      setSelectedId((prev) => prev ?? created[0].id);

      for (const entry of created) {
        appendLog('info', `Added to queue (${formatBytes(entry.originalSize)})`, entry.name);
        try {
          const analysis = await analyzePdf(entry.originalBytes);
          const thumb = await renderSingleThumbnail(entry.originalBytes, 1, 200);

          const pagesWithThumb = analysis.pages.map((p) =>
            p.pageNumber === 1 && thumb ? { ...p, thumbnailUrl: thumb } : p
          );

          setItems((prev) =>
            prev.map((it) =>
              it.id === entry.id
                ? {
                    ...it,
                    status: analysis.metadata.isEncrypted ? 'error' : 'ready',
                    progress: 0,
                    statusDetail: analysis.metadata.isEncrypted ? 'Encrypted PDF' : 'Ready',
                    error: analysis.metadata.isEncrypted
                      ? 'Password-protected / encrypted PDFs cannot be modified locally.'
                      : undefined,
                    previewThumbnail: thumb,
                    analysis,
                    pages: pagesWithThumb,
                  }
                : it
            )
          );

          appendLog(
            analysis.metadata.isEncrypted ? 'warn' : 'info',
            analysis.metadata.isEncrypted
              ? 'File is encrypted and locked from editing.'
              : `Analyzed: ${analysis.pageCount} page${analysis.pageCount === 1 ? '' : 's'}, ${analysis.imageCount} image${analysis.imageCount === 1 ? '' : 's'} (${formatBytes(analysis.composition.imagesBytes)}), ${analysis.objectCount} objects${
                  analysis.duplicateStreamCount > 0
                    ? `, ${analysis.duplicateStreamCount} duplicate stream${analysis.duplicateStreamCount === 1 ? '' : 's'} (${formatBytes(analysis.duplicateStreamBytes)})`
                    : ''
                }`,
            entry.name
          );
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to parse PDF file.';
          setItems((prev) =>
            prev.map((it) =>
              it.id === entry.id
                ? {
                    ...it,
                    status: 'error',
                    progress: 0,
                    statusDetail: 'Parse error',
                    error: `Invalid or unsupported PDF structure: ${msg}`,
                  }
                : it
            )
          );
          appendLog('error', `Failed to analyze file: ${msg}`, entry.name);
        }
      }
    },
    [appendLog]
  );

  const handleFilesSelected = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      const valid: Array<{ name: string; bytes: Uint8Array }> = [];
      let skipped = 0;

      for (const f of files) {
        const isPdf = f.type === 'application/pdf' || f.name.toLowerCase().endsWith('.pdf');
        if (!isPdf) {
          skipped++;
          appendLog('warn', `Skipped non-PDF file: ${f.name}`);
          continue;
        }
        const buf = new Uint8Array(await f.arrayBuffer());
        // Quick %PDF signature check within first 1024 bytes
        const head = new TextDecoder('ascii').decode(buf.subarray(0, Math.min(buf.length, 1024)));
        if (!head.includes('%PDF-')) {
          skipped++;
          appendLog('warn', `Skipped file without valid PDF header: ${f.name}`);
          continue;
        }
        valid.push({ name: f.name, bytes: buf });
      }

      if (skipped > 0) {
        showToast('warn', `Skipped ${skipped} unsupported file${skipped === 1 ? '' : 's'} (PDF only).`);
      }
      if (valid.length > 0) {
        await ingestBuffers(valid);
      }
    },
    [appendLog, ingestBuffers, showToast]
  );

  const handleLoadSample = useCallback(
    async (kind: SamplePdfKind) => {
      if (loadingSample) return;
      setLoadingSample(kind);
      try {
        const { filename, bytes } = await generateSamplePdf(kind);
        await ingestBuffers([{ name: filename, bytes }]);
        showToast('info', `Loaded sample document: ${filename} (${formatBytes(bytes.byteLength)})`);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to generate sample PDF.';
        appendLog('error', msg);
        showToast('warn', msg);
      } finally {
        setLoadingSample(null);
      }
    },
    [loadingSample, ingestBuffers, showToast, appendLog]
  );

  // Lazy-render all thumbnails when user opens the Inspector tab
  const handleRequestThumbnails = useCallback((fileId: string) => {
    if (thumbJobsRef.current.has(fileId)) return;
    const target = itemsRef.current.find((i) => i.id === fileId);
    if (!target || target.analysis?.metadata.isEncrypted) return;
    if (target.pages.every((p) => Boolean(p.thumbnailUrl))) return;

    thumbJobsRef.current.add(fileId);
    renderAllThumbnails(target.originalBytes, 240, (pageNumber, dataUrl) => {
      setItems((prev) =>
        prev.map((it) =>
          it.id === fileId
            ? {
                ...it,
                previewThumbnail: pageNumber === 1 && !it.previewThumbnail ? dataUrl : it.previewThumbnail,
                pages: it.pages.map((p) =>
                  p.pageNumber === pageNumber ? { ...p, thumbnailUrl: dataUrl } : p
                ),
              }
            : it
        )
      );
    }).finally(() => {
      thumbJobsRef.current.delete(fileId);
    });
  }, []);

  // Settings handlers
  const handleUpdateSettings = useCallback(
    (patch: Partial<CompressionSettings>) => {
      if (settingsScope === 'file' && selectedItem) {
        setItems((prev) =>
          prev.map((it) =>
            it.id === selectedItem.id
              ? { ...it, customSettings: { ...(it.customSettings ?? globalSettings), ...patch } }
              : it
          )
        );
      } else {
        setGlobalSettings((prev) => ({ ...prev, ...patch }));
      }
    },
    [settingsScope, selectedItem, globalSettings]
  );

  const handleApplyPreset = useCallback(
    (presetId: Exclude<PresetId, 'custom'>) => {
      const next: CompressionSettings = { ...PRESET_CONFIGS[presetId].settings };
      if (settingsScope === 'file' && selectedItem) {
        setItems((prev) =>
          prev.map((it) =>
            it.id === selectedItem.id
              ? { ...it, customSettings: { ...next, pageRange: it.customSettings?.pageRange ?? '' } }
              : it
          )
        );
      } else {
        setGlobalSettings((prev) => ({ ...next, pageRange: prev.pageRange }));
      }
    },
    [settingsScope, selectedItem]
  );

  const handleApplyCustomPreset = useCallback(
    (preset: CustomPreset) => {
      const next: CompressionSettings = { ...preset.settings, preset: 'custom' };
      if (settingsScope === 'file' && selectedItem) {
        setItems((prev) =>
          prev.map((it) => (it.id === selectedItem.id ? { ...it, customSettings: next } : it))
        );
      } else {
        setGlobalSettings(next);
      }
      showToast('info', `Applied preset "${preset.name}"`);
    },
    [settingsScope, selectedItem, showToast]
  );

  const handleClearFileOverride = useCallback(() => {
    if (!selectedItem) return;
    setItems((prev) =>
      prev.map((it) => (it.id === selectedItem.id ? { ...it, customSettings: undefined } : it))
    );
    showToast('info', `${selectedItem.name} now uses global default settings.`);
  }, [selectedItem, showToast]);

  const handleResetSettings = useCallback(() => {
    if (settingsScope === 'file' && selectedItem) {
      setItems((prev) =>
        prev.map((it) => (it.id === selectedItem.id ? { ...it, customSettings: undefined } : it))
      );
      showToast('info', 'Reset file settings to global default.');
    } else {
      setGlobalSettings({ ...DEFAULT_SETTINGS });
      showToast('info', 'Settings reset to Balanced defaults.');
    }
  }, [settingsScope, selectedItem, showToast]);

  // Page selection / rotation handlers
  const syncRangeField = useCallback(
    (fileId: string, updatedPages: PdfQueueItem['pages']) => {
      const serialized = serializePageSelection(updatedPages);
      if (selectedItem?.id === fileId) {
        if (settingsScope === 'file') {
          setItems((prev) =>
            prev.map((it) =>
              it.id === fileId && it.customSettings
                ? { ...it, customSettings: { ...it.customSettings, pageRange: serialized } }
                : it
            )
          );
        } else {
          setGlobalSettings((prev) => ({ ...prev, pageRange: serialized }));
        }
      }
    },
    [selectedItem?.id, settingsScope]
  );

  const handleTogglePage = useCallback(
    (fileId: string, pageNumber: number) => {
      let nextPages: PdfQueueItem['pages'] = [];
      setItems((prev) =>
        prev.map((it) => {
          if (it.id !== fileId) return it;
          nextPages = it.pages.map((p) =>
            p.pageNumber === pageNumber ? { ...p, included: !p.included } : p
          );
          return { ...it, pages: nextPages };
        })
      );
      if (nextPages.length > 0) syncRangeField(fileId, nextPages);
    },
    [syncRangeField]
  );

  const handleRotatePage = useCallback((fileId: string, pageNumber: number) => {
    setItems((prev) =>
      prev.map((it) =>
        it.id === fileId
          ? {
              ...it,
              pages: it.pages.map((p) =>
                p.pageNumber === pageNumber
                  ? { ...p, addedRotation: (p.addedRotation + 90) % 360 }
                  : p
              ),
            }
          : it
      )
    );
  }, []);

  const handleBulkPageAction = useCallback(
    (fileId: string, action: 'all' | 'odd' | 'even' | 'invert' | 'reset_rotation') => {
      let nextPages: PdfQueueItem['pages'] = [];
      setItems((prev) =>
        prev.map((it) => {
          if (it.id !== fileId) return it;
          nextPages = it.pages.map((p) => {
            if (action === 'all') return { ...p, included: true };
            if (action === 'odd') return { ...p, included: p.pageNumber % 2 === 1 };
            if (action === 'even') return { ...p, included: p.pageNumber % 2 === 0 };
            if (action === 'invert') return { ...p, included: !p.included };
            return { ...p, addedRotation: 0 };
          });
          return { ...it, pages: nextPages };
        })
      );
      if (action !== 'reset_rotation' && nextPages.length > 0) {
        syncRangeField(fileId, nextPages);
      }
    },
    [syncRangeField]
  );

  const handlePageRangeApply = useCallback(
    (rangeStr: string) => {
      if (!selectedItem) return;
      const total = selectedItem.pages.length;
      if (total === 0) return;
      const parsed = parsePageRange(rangeStr, total);
      if (parsed && parsed.size === 0) {
        showToast('warn', `No valid pages matched "${rangeStr}" (document has ${total} pages).`);
        return;
      }
      setItems((prev) =>
        prev.map((it) =>
          it.id === selectedItem.id
            ? {
                ...it,
                pages: it.pages.map((p) => ({
                  ...p,
                  included: parsed === null ? true : parsed.has(p.pageNumber),
                })),
              }
            : it
        )
      );
      showToast(
        'info',
        parsed === null
          ? `Selected all ${total} pages.`
          : `Selected ${parsed.size} of ${total} pages.`
      );
    },
    [selectedItem, showToast]
  );

  // Core compression runner (single or batch)
  const runCompressionForIds = useCallback(
    async (ids: string[]) => {
      if (isBatchRunning || ids.length === 0) return;
      const controller = new AbortController();
      abortControllerRef.current = controller;
      setIsBatchRunning(true);
      setMobileSettingsOpen(false);

      let completed = 0;
      let totalIn = 0;
      let totalOut = 0;
      let aborted = false;

      for (const id of ids) {
        if (controller.signal.aborted) {
          aborted = true;
          break;
        }
        const current = itemsRef.current.find((i) => i.id === id);
        if (!current || current.analysis?.metadata.isEncrypted || current.status === 'analyzing') {
          continue;
        }

        const effectiveCfg: CompressionSettings = {
          ...(current.customSettings ?? globalSettings),
        };

        setItems((prev) =>
          prev.map((it) =>
            it.id === id
              ? {
                  ...it,
                  status: 'processing',
                  progress: 2,
                  statusDetail: 'Preparing document...',
                  error: undefined,
                }
              : it
          )
        );

        try {
          const result = await compressPdf(
            current.originalBytes,
            effectiveCfg,
            current.pages,
            {
              signal: controller.signal,
              onProgress: (progress, detail) => {
                setItems((prev) =>
                  prev.map((it) =>
                    it.id === id ? { ...it, progress, statusDetail: detail } : it
                  )
                );
              },
              onLog: (level, message) => appendLog(level, message, current.name),
            }
          );

          // Analyze compressed output so Inspector shows real measured Before/After bytes
          let compressedAnalysis = undefined;
          try {
            compressedAnalysis = await analyzePdf(result.bytes);
          } catch {
            // Optional secondary analysis
          }

          const outputFilename = buildOutputFilename(current.name, effectiveCfg);

          setItems((prev) =>
            prev.map((it) => {
              if (it.id !== id) return it;
              const updatedImages = it.analysis?.images.map((img) => {
                const upd = result.imageUpdates.get(img.objectRef);
                return upd
                  ? { ...img, ...upd }
                  : {
                      ...img,
                      compressedBytes: undefined,
                      newWidth: undefined,
                      newHeight: undefined,
                      status: effectiveCfg.mode === 'lossless' ? ('untouched' as const) : undefined,
                    };
              });

              return {
                ...it,
                status: 'done',
                progress: 100,
                statusDetail: 'Complete',
                compressedBytes: result.bytes,
                compressedSize: result.bytes.byteLength,
                compressedAnalysis,
                stats: result.stats,
                usedSettings: effectiveCfg,
                outputFilename,
                analysis:
                  it.analysis && updatedImages
                    ? { ...it.analysis, images: updatedImages }
                    : it.analysis,
              };
            })
          );

          completed++;
          totalIn += current.originalSize;
          totalOut += result.bytes.byteLength;
        } catch (err) {
          if (err instanceof DOMException && err.name === 'AbortError') {
            aborted = true;
            setItems((prev) =>
              prev.map((it) =>
                it.id === id
                  ? {
                      ...it,
                      status: it.compressedBytes ? 'done' : 'ready',
                      progress: it.compressedBytes ? 100 : 0,
                      statusDetail: 'Cancelled',
                    }
                  : it
              )
            );
            appendLog('warn', 'Compression cancelled.', current.name);
            break;
          }
          const msg = err instanceof Error ? err.message : 'Compression failed unexpectedly.';
          setItems((prev) =>
            prev.map((it) =>
              it.id === id
                ? { ...it, status: 'error', progress: 0, statusDetail: 'Error', error: msg }
                : it
            )
          );
          appendLog('error', msg, current.name);
        }
      }

      abortControllerRef.current = null;
      setIsBatchRunning(false);

      if (aborted) {
        showToast('warn', 'Processing cancelled.');
      } else if (completed > 0) {
        const d = formatDeltaPercent(totalIn, totalOut);
        showToast(
          'success',
          completed === 1
            ? `Compressed 1 document: ${formatBytes(totalIn)} → ${formatBytes(totalOut)} (${d.label})`
            : `Compressed ${completed} documents: saved ${formatBytes(Math.max(0, d.savedBytes))} (${d.label})`
        );
      }
    },
    [isBatchRunning, globalSettings, appendLog, showToast]
  );

  const handleCompressAll = useCallback(() => {
    const ids = itemsRef.current
      .filter((i) => !i.analysis?.metadata.isEncrypted && i.status !== 'analyzing')
      .map((i) => i.id);
    runCompressionForIds(ids);
  }, [runCompressionForIds]);

  const handleCompressOne = useCallback(
    (id: string) => {
      runCompressionForIds([id]);
    },
    [runCompressionForIds]
  );

  const handleCancel = useCallback(() => {
    abortControllerRef.current?.abort();
  }, []);

  const handleDownloadOne = useCallback((id: string) => {
    const item = itemsRef.current.find((i) => i.id === id);
    if (!item?.compressedBytes) return;
    const filename =
      item.outputFilename ||
      buildOutputFilename(item.name, item.usedSettings ?? item.customSettings ?? globalSettings);
    triggerBlobDownload(item.compressedBytes, filename, 'application/pdf');
    appendLog('info', `Downloaded ${filename} (${formatBytes(item.compressedBytes.byteLength)})`, item.name);
  }, [globalSettings, appendLog]);

  const handleDownloadZip = useCallback(async () => {
    const ready = itemsRef.current.filter((i) => i.status === 'done' && i.compressedBytes);
    if (ready.length === 0 || isZipping) return;
    setIsZipping(true);
    try {
      const zip = new JSZip();
      const usedNames = new Map<string, number>();
      for (const item of ready) {
        let name =
          item.outputFilename ||
          buildOutputFilename(item.name, item.usedSettings ?? item.customSettings ?? globalSettings);
        const count = usedNames.get(name.toLowerCase()) ?? 0;
        usedNames.set(name.toLowerCase(), count + 1);
        if (count > 0) {
          name = name.replace(/\.pdf$/i, ` (${count + 1}).pdf`);
        }
        zip.file(name, item.compressedBytes!);
      }
      const zipBytes = await zip.generateAsync({
        type: 'uint8array',
        compression: 'STORE', // PDFs are already compressed; STORE is instant and avoids wasted CPU
      });
      const stamp = new Date().toISOString().slice(0, 10);
      const archiveName = `compactpdf-batch-${stamp}.zip`;
      triggerBlobDownload(zipBytes, archiveName, 'application/zip');
      appendLog('done', `Exported ZIP archive: ${archiveName} (${ready.length} files, ${formatBytes(zipBytes.byteLength)})`);
      showToast('success', `Downloaded ${archiveName} (${ready.length} files).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to create ZIP archive.';
      appendLog('error', msg);
      showToast('warn', msg);
    } finally {
      setIsZipping(false);
    }
  }, [isZipping, globalSettings, appendLog, showToast]);

  const handleRemoveOne = useCallback((id: string) => {
    setItems((prev) => {
      const next = prev.filter((i) => i.id !== id);
      if (selectedId === id) {
        setSelectedId(next[0]?.id ?? null);
      }
      return next;
    });
  }, [selectedId]);

  const handleClearQueue = useCallback(() => {
    if (isBatchRunning) return;
    setItems([]);
    setSelectedId(null);
    setActiveTab('queue');
    appendLog('info', 'Cleared document queue.');
  }, [isBatchRunning, appendLog]);

  const handleClearCompleted = useCallback(() => {
    if (isBatchRunning) return;
    setItems((prev) => {
      const next = prev.filter((i) => i.status !== 'done');
      if (selectedId && !next.some((i) => i.id === selectedId)) {
        setSelectedId(next[0]?.id ?? null);
      }
      return next;
    });
  }, [isBatchRunning, selectedId]);

  const handleSaveCustomPreset = useCallback(
    (name: string, cfg: CompressionSettings) => {
      const entry: CustomPreset = {
        id: uid('preset'),
        name,
        createdAt: new Date().toISOString(),
        settings: { ...cfg, preset: 'custom' },
      };
      setCustomPresets((prev) => [...prev, entry]);
      showToast('success', `Saved preset "${name}".`);
    },
    [showToast]
  );

  const handleDeleteCustomPreset = useCallback((id: string) => {
    setCustomPresets((prev) => prev.filter((p) => p.id !== id));
  }, []);

  // Global window drag-and-drop listeners
  useEffect(() => {
    const onDragEnter = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      dragDepthRef.current++;
      setIsDragging(true);
    };
    const onDragOver = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.dataTransfer?.types.includes('Files')) return;
      e.preventDefault();
      dragDepthRef.current = Math.max(0, dragDepthRef.current - 1);
      if (dragDepthRef.current === 0) setIsDragging(false);
    };
    const onDrop = (e: DragEvent) => {
      e.preventDefault();
      dragDepthRef.current = 0;
      setIsDragging(false);
      if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
        handleFilesSelected(e.dataTransfer.files);
      }
    };
    window.addEventListener('dragenter', onDragEnter);
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('dragleave', onDragLeave);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragenter', onDragEnter);
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('dragleave', onDragLeave);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleFilesSelected]);

  // Global keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inEditable =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        setConfigOpen(false);
        setShortcutsOpen(false);
        setMobileSettingsOpen(false);
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        fileInputRef.current?.click();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
        if (itemsRef.current.length > 0 && !isBatchRunning) {
          e.preventDefault();
          handleCompressAll();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
        e.preventDefault();
        setLogOpen((v) => !v);
        return;
      }

      if (inEditable || e.ctrlKey || e.metaKey || e.altKey) return;

      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      } else if (e.key === '1') {
        setActiveTab('queue');
      } else if (e.key === '2') {
        setActiveTab('inspector');
      } else if (e.key === '3') {
        setActiveTab('compare');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleCompressAll, isBatchRunning]);

  const openFilePicker = () => fileInputRef.current?.click();

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col bg-[#090B0F] text-[#E6EDF3]">
      {/* Hidden native multi-PDF picker */}
      <input
        ref={fileInputRef}
        type="file"
        accept=".pdf,application/pdf"
        multiple
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleFilesSelected(e.target.files);
            e.target.value = '';
          }
        }}
        className="hidden"
      />

      {/* Global Top Bar */}
      <Header
        fileCount={items.length}
        totalOriginalBytes={queueTotals.totalOrig}
        totalCompressedBytes={queueTotals.totalComp}
        completedCount={queueTotals.completedCount}
        loadingSample={loadingSample}
        onLoadSample={handleLoadSample}
        onOpenConfig={() => setConfigOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onToggleMobileSettings={() => setMobileSettingsOpen((v) => !v)}
      />

      {/* Main Split-Pane Workspace */}
      <div className="flex-1 flex min-h-0 overflow-hidden relative">
        {/* Left/Center Stage */}
        <main className="flex-1 flex flex-col min-w-0 min-h-0">
          {/* Workspace Tab Sub-Bar */}
          <div className="h-[40px] shrink-0 bg-[#0A0D14] border-b border-[#1D2636] px-3 flex items-center justify-between gap-2 select-none">
            <nav className="flex items-center gap-0.5 h-full" aria-label="Workspace views">
              <button
                type="button"
                onClick={() => setActiveTab('queue')}
                className={`h-full px-3 text-[12px] font-medium border-b-2 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === 'queue'
                    ? 'border-cyan-400 text-slate-100 bg-[#0E131C]/60'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <List className="w-3.5 h-3.5" />
                <span>Queue</span>
                {items.length > 0 && (
                  <span className="font-mono text-[10px] px-1.5 py-px rounded bg-[#161F2E] border border-[#253247] text-slate-300 tabular-nums">
                    {items.length}
                  </span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('inspector')}
                className={`h-full px-3 text-[12px] font-medium border-b-2 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === 'inspector'
                    ? 'border-cyan-400 text-slate-100 bg-[#0E131C]/60'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Microscope className="w-3.5 h-3.5" />
                <span>Inspector</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('compare')}
                className={`h-full px-3 text-[12px] font-medium border-b-2 inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                  activeTab === 'compare'
                    ? 'border-cyan-400 text-slate-100 bg-[#0E131C]/60'
                    : 'border-transparent text-slate-400 hover:text-slate-200'
                }`}
              >
                <Columns2 className="w-3.5 h-3.5" />
                <span>Compare</span>
                {selectedItem?.status === 'done' && (
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                )}
              </button>
            </nav>

            <div className="flex items-center gap-1.5">
              {items.length > 0 && (
                <>
                  {queueTotals.completedCount > 0 && queueTotals.completedCount < items.length && (
                    <button
                      type="button"
                      disabled={isBatchRunning}
                      onClick={handleClearCompleted}
                      className="hidden sm:inline-flex h-7 px-2 rounded-[4px] hover:bg-[#161F2E] text-[11px] text-slate-400 hover:text-slate-200 items-center transition-colors disabled:opacity-40 cursor-pointer"
                    >
                      Clear Done
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isBatchRunning}
                    onClick={handleClearQueue}
                    className="h-7 px-2 rounded-[4px] hover:bg-rose-500/12 text-[11px] text-slate-400 hover:text-rose-300 inline-flex items-center gap-1 transition-colors disabled:opacity-40 cursor-pointer"
                    title="Clear all files from queue"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span className="hidden sm:inline">Clear</span>
                  </button>
                  <div className="h-3.5 w-px bg-[#1E2736]" />
                </>
              )}
              <button
                type="button"
                onClick={openFilePicker}
                className="h-7 px-2.5 rounded-[4px] bg-[#131B28] hover:bg-[#1A2537] border border-[#27354C] hover:border-cyan-500/45 text-[11.5px] font-medium text-slate-200 hover:text-cyan-200 inline-flex items-center gap-1 transition-colors cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5 text-cyan-400" />
                <span>Add PDF</span>
              </button>
            </div>
          </div>

          {/* Active Stage Content */}
          {activeTab === 'queue' &&
            (items.length === 0 ? (
              <DropZone
                isDragging={isDragging}
                loadingSample={loadingSample}
                onBrowseClick={openFilePicker}
                onLoadSample={handleLoadSample}
              />
            ) : (
              <QueueView
                items={items}
                selectedId={selectedItem?.id ?? null}
                globalSettings={globalSettings}
                isBatchRunning={isBatchRunning}
                isZipping={isZipping}
                onSelect={(id) => setSelectedId(id)}
                onAddFiles={openFilePicker}
                onCompressOne={handleCompressOne}
                onDownloadOne={handleDownloadOne}
                onDownloadZip={handleDownloadZip}
                onRemoveOne={handleRemoveOne}
                onInspect={(id) => {
                  setSelectedId(id);
                  setActiveTab('inspector');
                }}
                onCompare={(id) => {
                  setSelectedId(id);
                  setComparePageNumber(1);
                  setActiveTab('compare');
                }}
              />
            ))}

          {activeTab === 'inspector' && (
            <InspectorView
              items={items}
              selectedItem={selectedItem}
              activeSettings={selectedItem?.customSettings ?? globalSettings}
              onSelectFile={(id) => setSelectedId(id)}
              onTogglePage={handleTogglePage}
              onRotatePage={handleRotatePage}
              onBulkPageAction={handleBulkPageAction}
              onRequestThumbnails={handleRequestThumbnails}
              onComparePage={(fileId, pageNum) => {
                setSelectedId(fileId);
                setComparePageNumber(pageNum);
                setActiveTab('compare');
              }}
              onCompressSelected={() => {
                if (selectedItem) handleCompressOne(selectedItem.id);
              }}
            />
          )}

          {activeTab === 'compare' && (
            <CompareView
              items={items}
              selectedItem={selectedItem}
              initialPageNumber={comparePageNumber}
              onSelectFile={(id) => setSelectedId(id)}
              onCompressOne={handleCompressOne}
              onDownloadOne={handleDownloadOne}
            />
          )}

          {/* Collapsible Processing Log Drawer */}
          <LogDrawer
            logs={logs}
            isOpen={logOpen}
            isProcessing={isBatchRunning}
            onToggle={() => setLogOpen((v) => !v)}
            onClear={() => setLogs([])}
          />
        </main>

        {/* Right Persistent Settings Sidebar */}
        <SettingsSidebar
          globalSettings={globalSettings}
          selectedItem={selectedItem}
          scope={settingsScope}
          onScopeChange={setSettingsScope}
          onUpdateSettings={handleUpdateSettings}
          onApplyPreset={handleApplyPreset}
          onApplyCustomPreset={handleApplyCustomPreset}
          onClearFileOverride={handleClearFileOverride}
          onResetSettings={handleResetSettings}
          onPageRangeApply={handlePageRangeApply}
          customPresets={customPresets}
          items={items}
          isBatchRunning={isBatchRunning}
          onCompressAll={handleCompressAll}
          onCompressSelected={() => {
            if (selectedItem) handleCompressOne(selectedItem.id);
          }}
          onCancel={handleCancel}
          isMobileOpen={mobileSettingsOpen}
          onCloseMobile={() => setMobileSettingsOpen(false)}
        />

        {/* Full-Window Drag Overlay (when queue already has files or on Inspector/Compare tab) */}
        {isDragging && (items.length > 0 || activeTab !== 'queue') && (
          <div className="pointer-events-none fixed inset-0 z-50 bg-[#06090F]/85 backdrop-blur-xs flex items-center justify-center p-6">
            <div className="w-full max-w-lg rounded-lg border-2 border-dashed border-cyan-400 bg-cyan-500/10 p-10 text-center flex flex-col items-center shadow-[0_0_60px_-10px_rgba(34,211,238,0.4)]">
              <div className="w-12 h-12 rounded-lg bg-cyan-500/20 border border-cyan-400 flex items-center justify-center text-cyan-200 mb-3">
                <FileUp className="w-6 h-6" />
              </div>
              <p className="text-[17px] font-semibold text-slate-100">Drop PDF files to add to queue</p>
              <p className="text-[12.5px] text-slate-300 mt-1">
                Files are analyzed and compressed locally in your browser.
              </p>
            </div>
          </div>
        )}
      </div>

      {/* Modals */}
      <ConfigModal
        isOpen={configOpen}
        settings={activeSettings}
        sampleFilename={selectedItem?.name}
        customPresets={customPresets}
        onClose={() => setConfigOpen(false)}
        onImportSettings={(imported) => {
          handleUpdateSettings(imported);
          showToast('success', 'Applied imported JSON configuration.');
        }}
        onSaveCustomPreset={handleSaveCustomPreset}
        onDeleteCustomPreset={handleDeleteCustomPreset}
        onApplyCustomPreset={handleApplyCustomPreset}
      />

      <ShortcutsModal isOpen={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />

      {/* Subtle Toast Notification */}
      {toast && (
        <div
          key={toast.id}
          role="status"
          className={`fixed bottom-12 left-4 z-50 max-w-md px-3.5 py-2.5 rounded-md border shadow-2xl flex items-center gap-2 text-[12px] font-medium backdrop-blur-md ${
            toast.tone === 'success'
              ? 'bg-[#091A14]/95 border-emerald-500/45 text-emerald-200'
              : toast.tone === 'warn'
              ? 'bg-[#1D1508]/95 border-amber-500/45 text-amber-200'
              : 'bg-[#0C1420]/95 border-cyan-500/40 text-slate-100'
          }`}
        >
          {toast.tone === 'success' ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : toast.tone === 'warn' ? (
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
          ) : (
            <Info className="w-4 h-4 text-cyan-400 shrink-0" />
          )}
          <span className="leading-snug">{toast.message}</span>
        </div>
      )}
    </div>
  );
}

export default App;
