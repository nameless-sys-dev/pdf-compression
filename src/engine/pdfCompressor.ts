import * as pako from 'pako';
import {
  degrees,
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
} from 'pdf-lib';
import {
  ColorSpaceMode,
  CompressionSettings,
  CompressionStats,
  EmbeddedImageInfo,
  LogLevel,
  PdfPageInfo,
} from '../types/pdf';
import { formatBytes, getTargetSizeBytes } from '../utils/format';
import { hashBytes } from './pdfAnalyzer';
import { openPdfJsDocument, renderPageToCanvas } from './pdfWorker';

export interface CompressCallbacks {
  onProgress?: (progress: number, detail: string) => void;
  onLog?: (level: LogLevel, message: string) => void;
  signal?: AbortSignal;
}

export interface CompressResult {
  bytes: Uint8Array;
  stats: CompressionStats;
  imageUpdates: Map<string, Partial<EmbeddedImageInfo>>;
}

function checkAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException('Compression cancelled by user.', 'AbortError');
  }
}

async function yieldFrame(): Promise<void> {
  await new Promise((r) => setTimeout(r, 10));
}

function applyColorSpaceToCanvas(
  canvas: HTMLCanvasElement,
  colorSpace: ColorSpaceMode,
  monochromeThreshold: number
): void {
  if (colorSpace === 'original') return;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;

  if (colorSpace === 'grayscale') {
    for (let i = 0; i < d.length; i += 4) {
      const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) | 0;
      d[i] = lum;
      d[i + 1] = lum;
      d[i + 2] = lum;
    }
  } else if (colorSpace === 'monochrome') {
    const t = Math.max(40, Math.min(220, monochromeThreshold));
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      const v = lum >= t ? 255 : 0;
      d[i] = v;
      d[i + 1] = v;
      d[i + 2] = v;
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

async function canvasToJpegBytes(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  const q = Math.max(0.08, Math.min(1, quality / 100));
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', q));
  if (!blob) {
    // Fallback via dataURL
    const dataUrl = canvas.toDataURL('image/jpeg', q);
    const base64 = dataUrl.split(',')[1] || '';
    const bin = atob(base64);
    const arr = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
    return arr;
  }
  const ab = await blob.arrayBuffer();
  return new Uint8Array(ab);
}

async function decodeJpegToCanvas(
  jpegBytes: Uint8Array,
  targetWidth: number,
  targetHeight: number
): Promise<HTMLCanvasElement> {
  const safeCopy = new Uint8Array(jpegBytes.byteLength);
  safeCopy.set(jpegBytes);
  const blob = new Blob([safeCopy], { type: 'image/jpeg' });
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, targetWidth);
  canvas.height = Math.max(1, targetHeight);
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Canvas context unavailable');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  if (typeof createImageBitmap === 'function') {
    const bmp = await createImageBitmap(blob);
    try {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    } finally {
      bmp.close();
    }
    return canvas;
  }

  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Failed to decode JPEG stream'));
      el.src = url;
    });
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Reconstruct PNG-filtered rows for PDF FlateDecode streams with Predictor 10..15 */
function unfilterPngRows(raw: Uint8Array, width: number, height: number, channels: number): Uint8Array | null {
  const rowBytes = width * channels;
  const stride = rowBytes + 1;
  if (raw.length < stride * height) return null;
  const out = new Uint8Array(rowBytes * height);

  const paeth = (a: number, b: number, c: number) => {
    const p = a + b - c;
    const pa = Math.abs(p - a);
    const pb = Math.abs(p - b);
    const pc = Math.abs(p - c);
    if (pa <= pb && pa <= pc) return a;
    if (pb <= pc) return b;
    return c;
  };

  for (let y = 0; y < height; y++) {
    const filter = raw[y * stride];
    const inOff = y * stride + 1;
    const outOff = y * rowBytes;
    const prevOff = (y - 1) * rowBytes;

    for (let x = 0; x < rowBytes; x++) {
      const v = raw[inOff + x];
      const left = x >= channels ? out[outOff + x - channels] : 0;
      const up = y > 0 ? out[prevOff + x] : 0;
      const upLeft = x >= channels && y > 0 ? out[prevOff + x - channels] : 0;
      let recon = v;
      if (filter === 0) recon = v;
      else if (filter === 1) recon = (v + left) & 0xff;
      else if (filter === 2) recon = (v + up) & 0xff;
      else if (filter === 3) recon = (v + ((left + up) >> 1)) & 0xff;
      else if (filter === 4) recon = (v + paeth(left, up, upLeft)) & 0xff;
      else return null;
      out[outOff + x] = recon;
    }
  }
  return out;
}

function rawPixelsToCanvas(
  pixels: Uint8Array,
  srcW: number,
  srcH: number,
  channels: 1 | 3,
  dstW: number,
  dstH: number
): HTMLCanvasElement {
  const srcCanvas = document.createElement('canvas');
  srcCanvas.width = srcW;
  srcCanvas.height = srcH;
  const sCtx = srcCanvas.getContext('2d');
  if (!sCtx) throw new Error('Canvas context unavailable');
  const imgData = sCtx.createImageData(srcW, srcH);
  const d = imgData.data;

  if (channels === 3) {
    let si = 0;
    for (let di = 0; di < d.length; di += 4) {
      d[di] = pixels[si++];
      d[di + 1] = pixels[si++];
      d[di + 2] = pixels[si++];
      d[di + 3] = 255;
    }
  } else {
    let si = 0;
    for (let di = 0; di < d.length; di += 4) {
      const g = pixels[si++];
      d[di] = g;
      d[di + 1] = g;
      d[di + 2] = g;
      d[di + 3] = 255;
    }
  }
  sCtx.putImageData(imgData, 0, 0);

  if (srcW === dstW && srcH === dstH) return srcCanvas;

  const dstCanvas = document.createElement('canvas');
  dstCanvas.width = Math.max(1, dstW);
  dstCanvas.height = Math.max(1, dstH);
  const dCtx = dstCanvas.getContext('2d', { willReadFrequently: true });
  if (!dCtx) throw new Error('Canvas context unavailable');
  dCtx.imageSmoothingEnabled = true;
  dCtx.imageSmoothingQuality = 'high';
  dCtx.drawImage(srcCanvas, 0, 0, dstCanvas.width, dstCanvas.height);
  return dstCanvas;
}

function getResolvedNumber(dict: PDFDict, key: string, doc: PDFDocument): number {
  const raw = dict.get(PDFName.of(key));
  const resolved = raw instanceof PDFRef ? doc.context.lookup(raw) : raw;
  return resolved instanceof PDFNumber ? resolved.asNumber() : 0;
}

/** Rewrite all indirect references matching `remap` across every PDFDict and PDFArray */
function remapPdfRefs(doc: PDFDocument, remap: Map<string, PDFRef>): void {
  if (remap.size === 0) return;

  const visit = (val: unknown) => {
    if (val instanceof PDFDict) {
      const entries = val.entries();
      for (const [k, v] of entries) {
        if (v instanceof PDFRef) {
          const replacement = remap.get(v.toString());
          if (replacement) val.set(k, replacement);
        } else if (v instanceof PDFDict || v instanceof PDFArray) {
          visit(v);
        }
      }
    } else if (val instanceof PDFArray) {
      for (let i = 0; i < val.size(); i++) {
        const v = val.get(i);
        if (v instanceof PDFRef) {
          const replacement = remap.get(v.toString());
          if (replacement) val.set(i, replacement);
        } else if (v instanceof PDFDict || v instanceof PDFArray) {
          visit(v);
        }
      }
    }
  };

  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (obj instanceof PDFDict || obj instanceof PDFArray) {
      visit(obj);
    } else if (obj instanceof PDFRawStream) {
      visit(obj.dict);
    }
  }
}

function applyMetadataAndCleanup(
  doc: PDFDocument,
  settings: CompressionSettings,
  onLog?: (level: LogLevel, msg: string) => void
): { metadataRemovedBytes: number } {
  let metadataRemovedBytes = 0;

  // Flatten interactive forms before stripping annotations
  if (settings.flattenForms) {
    try {
      const form = doc.getForm();
      const count = form.getFields().length;
      if (count > 0) {
        form.flatten();
        onLog?.('opt', `Flattened ${count} interactive form field${count === 1 ? '' : 's'}`);
      }
    } catch {
      // Ignore documents with malformed AcroForm
    }
  }

  // Page-level cleanup (annotations & thumbnails)
  let removedAnnots = 0;
  let removedThumbs = 0;
  for (const page of doc.getPages()) {
    if (settings.removeAnnotations) {
      const annots = page.node.get(PDFName.of('Annots'));
      if (annots) {
        page.node.delete(PDFName.of('Annots'));
        removedAnnots++;
      }
    }
    if (settings.removeThumbnails) {
      const thumb = page.node.get(PDFName.of('Thumb'));
      if (thumb) {
        if (thumb instanceof PDFRef) {
          const tObj = doc.context.lookup(thumb);
          if (tObj instanceof PDFRawStream) metadataRemovedBytes += tObj.contents.byteLength;
          doc.context.delete(thumb);
        }
        page.node.delete(PDFName.of('Thumb'));
        removedThumbs++;
      }
    }
  }
  if (removedAnnots > 0) {
    onLog?.('opt', `Removed annotation dictionaries from ${removedAnnots} page${removedAnnots === 1 ? '' : 's'}`);
  }
  if (removedThumbs > 0) {
    onLog?.('opt', `Removed ${removedThumbs} embedded page thumbnail${removedThumbs === 1 ? '' : 's'}`);
  }

  // Catalog-level cleanup
  const catalog = doc.catalog;
  if (settings.removeOutlines && catalog.get(PDFName.of('Outlines'))) {
    catalog.delete(PDFName.of('Outlines'));
    onLog?.('opt', 'Removed document outline/bookmark tree');
  }
  if (settings.removeJavaScript) {
    let removedJs = false;
    if (catalog.get(PDFName.of('OpenAction'))) {
      catalog.delete(PDFName.of('OpenAction'));
      removedJs = true;
    }
    if (catalog.get(PDFName.of('AA'))) {
      catalog.delete(PDFName.of('AA'));
      removedJs = true;
    }
    const namesRaw = catalog.get(PDFName.of('Names'));
    const namesDict = namesRaw instanceof PDFRef ? doc.context.lookup(namesRaw) : namesRaw;
    if (namesDict instanceof PDFDict && namesDict.get(PDFName.of('JavaScript'))) {
      namesDict.delete(PDFName.of('JavaScript'));
      removedJs = true;
    }
    if (removedJs) {
      onLog?.('opt', 'Removed embedded JavaScript and open actions');
    }
  }

  // Metadata stripping (XMP XML + Info dict)
  if (settings.removeMetadata) {
    const xmpRaw = catalog.get(PDFName.of('Metadata'));
    if (xmpRaw) {
      if (xmpRaw instanceof PDFRef) {
        const xmpObj = doc.context.lookup(xmpRaw);
        if (xmpObj instanceof PDFRawStream) {
          metadataRemovedBytes += xmpObj.contents.byteLength;
        }
        doc.context.delete(xmpRaw);
      }
      catalog.delete(PDFName.of('Metadata'));
    }

    const oldFields = [
      doc.getTitle(),
      doc.getAuthor(),
      doc.getSubject(),
      doc.getKeywords(),
      doc.getCreator(),
      doc.getProducer(),
    ];
    for (const f of oldFields) {
      if (f) metadataRemovedBytes += f.length;
    }

    doc.setTitle('');
    doc.setAuthor('');
    doc.setSubject('');
    doc.setKeywords([]);
    doc.setCreator('');
    doc.setProducer(settings.updateProducerTag ? 'CompactPDF' : '');
    if (metadataRemovedBytes > 0) {
      onLog?.('opt', `Stripped document metadata & XMP stream (${formatBytes(metadataRemovedBytes)})`);
    }
  } else if (settings.updateProducerTag) {
    doc.setProducer('CompactPDF');
  }

  return { metadataRemovedBytes };
}

function deduplicateDocStreams(
  doc: PDFDocument,
  imageUpdates: Map<string, Partial<EmbeddedImageInfo>>,
  onLog?: (level: LogLevel, msg: string) => void
): { duplicatesMerged: number; duplicatesSavedBytes: number } {
  const canonical = new Map<string, PDFRef>();
  const remap = new Map<string, PDFRef>();
  let duplicatesMerged = 0;
  let duplicatesSavedBytes = 0;

  for (const [ref, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const len = obj.contents.byteLength;
    if (len < 1024) continue;

    // Include key dict attributes so images with different ColorSpace/Dimensions/Filter never collide
    const d = obj.dict;
    const subtype = d.get(PDFName.of('Subtype'))?.toString() ?? '';
    const filter = d.get(PDFName.of('Filter'))?.toString() ?? '';
    const w = d.get(PDFName.of('Width'))?.toString() ?? '';
    const h = d.get(PDFName.of('Height'))?.toString() ?? '';
    const cs = d.get(PDFName.of('ColorSpace'))?.toString() ?? '';
    const smask = d.get(PDFName.of('SMask'))?.toString() ?? '';
    const sig = `${subtype}|${filter}|${w}x${h}|${cs}|${smask}|${hashBytes(obj.contents)}`;

    const existing = canonical.get(sig);
    if (existing) {
      remap.set(ref.toString(), existing);
      duplicatesMerged++;
      duplicatesSavedBytes += len;
      if (subtype === '/Image') {
        imageUpdates.set(`${ref.objectNumber} ${ref.generationNumber} R`, {
          compressedBytes: 0,
          status: 'deduplicated',
        });
      }
    } else {
      canonical.set(sig, ref);
    }
  }

  if (remap.size > 0) {
    remapPdfRefs(doc, remap);
    for (const [dupKey] of remap) {
      const parts = dupKey.split(' ');
      if (parts.length >= 2) {
        const dupRef = PDFRef.of(parseInt(parts[0], 10), parseInt(parts[1], 10));
        doc.context.delete(dupRef);
      }
    }
    onLog?.(
      'opt',
      `Merged ${duplicatesMerged} duplicate binary stream${duplicatesMerged === 1 ? '' : 's'} (saved ${formatBytes(duplicatesSavedBytes)})`
    );
  }

  return { duplicatesMerged, duplicatesSavedBytes };
}

function recompressFlateStreams(
  doc: PDFDocument,
  onLog?: (level: LogLevel, msg: string) => void
): { streamsRecompressed: number; streamsSavedBytes: number } {
  let streamsRecompressed = 0;
  let streamsSavedBytes = 0;

  for (const [, obj] of doc.context.enumerateIndirectObjects()) {
    if (!(obj instanceof PDFRawStream)) continue;
    const d = obj.dict;
    const subtype = d.get(PDFName.of('Subtype'));
    const subtypeName = subtype instanceof PDFName ? subtype.decodeText() : '';
    // Skip JPEG/Image streams here (handled separately by image optimizer)
    if (subtypeName === 'Image') continue;

    const filter = d.get(PDFName.of('Filter'));
    const raw = obj.contents;
    if (raw.byteLength < 128) continue;

    try {
      if (!filter) {
        // Uncompressed content / XML / structure stream -> deflate level 9
        const compressed = pako.deflate(raw, { level: 9 });
        if (compressed.byteLength + 24 < raw.byteLength) {
          const saved = raw.byteLength - compressed.byteLength;
          (obj as unknown as { contents: Uint8Array }).contents = compressed;
          d.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
          d.set(PDFName.of('Length'), PDFNumber.of(compressed.byteLength));
          streamsRecompressed++;
          streamsSavedBytes += saved;
        }
      } else if (filter instanceof PDFName && filter.decodeText() === 'FlateDecode' && !d.get(PDFName.of('DecodeParms'))) {
        const inflated = pako.inflate(raw);
        const recompressed = pako.deflate(inflated, { level: 9 });
        if (recompressed.byteLength + 16 < raw.byteLength) {
          const saved = raw.byteLength - recompressed.byteLength;
          (obj as unknown as { contents: Uint8Array }).contents = recompressed;
          d.set(PDFName.of('Length'), PDFNumber.of(recompressed.byteLength));
          streamsRecompressed++;
          streamsSavedBytes += saved;
        }
      }
    } catch {
      // Leave unusual/malformed stream untouched
    }
  }

  if (streamsRecompressed > 0) {
    onLog?.(
      'opt',
      `Recompressed ${streamsRecompressed} Flate stream${streamsRecompressed === 1 ? '' : 's'} at level 9 (saved ${formatBytes(streamsSavedBytes)})`
    );
  }

  return { streamsRecompressed, streamsSavedBytes };
}

/** Single-pass smart or lossless compression using pdf-lib */
async function runStructuredPass(
  originalBytes: Uint8Array,
  settings: CompressionSettings,
  pages: PdfPageInfo[],
  qualityOverride: number,
  dpiOverride: number,
  callbacks: CompressCallbacks,
  progressBase: number,
  progressSpan: number,
  silentDetails = false
): Promise<{
  bytes: Uint8Array;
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
  imageUpdates: Map<string, Partial<EmbeddedImageInfo>>;
}> {
  const { onProgress, onLog, signal } = callbacks;
  const log = silentDetails ? undefined : onLog;
  checkAborted(signal);

  onProgress?.(progressBase + progressSpan * 0.05, 'Loading PDF object graph...');
  const srcDoc = await PDFDocument.load(originalBytes, {
    ignoreEncryption: true,
    updateMetadata: false,
    throwOnInvalidObject: false,
  });

  if (srcDoc.isEncrypted) {
    throw new Error('This PDF is encrypted/password-protected and cannot be modified.');
  }

  // Handle page exclusion & rotations
  const totalPages = srcDoc.getPageCount();
  const includedPageInfos =
    pages.length === totalPages
      ? pages.filter((p) => p.included)
      : Array.from({ length: totalPages }, (_, i) => ({
          pageNumber: i + 1,
          included: true,
          addedRotation: 0,
          originalRotation: 0,
          widthPt: 612,
          heightPt: 792,
        }));

  if (includedPageInfos.length === 0) {
    throw new Error('No pages are selected. Include at least one page to compress.');
  }

  const pagesRemoved = totalPages - includedPageInfos.length;
  let workingDoc = srcDoc;

  // If pages were removed, copy only included pages into a fresh PDFDocument so unreferenced assets are pruned cleanly
  if (pagesRemoved > 0) {
    onProgress?.(progressBase + progressSpan * 0.12, `Extracting ${includedPageInfos.length} of ${totalPages} pages...`);
    const fresh = await PDFDocument.create();
    // Preserve core metadata unless user asked to strip it
    if (!settings.removeMetadata) {
      if (srcDoc.getTitle()) fresh.setTitle(srcDoc.getTitle()!);
      if (srcDoc.getAuthor()) fresh.setAuthor(srcDoc.getAuthor()!);
      if (srcDoc.getSubject()) fresh.setSubject(srcDoc.getSubject()!);
      if (srcDoc.getCreator()) fresh.setCreator(srcDoc.getCreator()!);
      if (srcDoc.getProducer()) fresh.setProducer(srcDoc.getProducer()!);
    }
    const indices = includedPageInfos.map((p) => p.pageNumber - 1);
    const copied = await fresh.copyPages(srcDoc, indices);
    copied.forEach((p, idx) => {
      const info = includedPageInfos[idx];
      if (info.addedRotation) {
        p.setRotation(degrees((p.getRotation().angle + info.addedRotation) % 360));
      }
      fresh.addPage(p);
    });
    workingDoc = fresh;
    log?.('opt', `Excluded ${pagesRemoved} page${pagesRemoved === 1 ? '' : 's'} (${includedPageInfos.length} retained)`);
  } else {
    // Apply per-page rotation in place
    const pdfPages = workingDoc.getPages();
    includedPageInfos.forEach((info) => {
      if (info.addedRotation) {
        const p = pdfPages[info.pageNumber - 1];
        if (p) {
          p.setRotation(degrees((p.getRotation().angle + info.addedRotation) % 360));
        }
      }
    });
  }

  checkAborted(signal);
  const imageUpdates = new Map<string, Partial<EmbeddedImageInfo>>();

  // Step 1: Metadata & document structure cleanup
  onProgress?.(progressBase + progressSpan * 0.18, 'Cleaning document structure...');
  const { metadataRemovedBytes } = applyMetadataAndCleanup(workingDoc, settings, log);

  // Step 2: Deduplicate identical binary streams first (avoids recompressing the same logo 10 times!)
  let duplicatesMerged = 0;
  let duplicatesSavedBytes = 0;
  if (settings.deduplicateStreams) {
    onProgress?.(progressBase + progressSpan * 0.25, 'Scanning for duplicate streams...');
    const dedup = deduplicateDocStreams(workingDoc, imageUpdates, log);
    duplicatesMerged = dedup.duplicatesMerged;
    duplicatesSavedBytes = dedup.duplicatesSavedBytes;
  }

  // Step 3: Embedded Image XObject optimization (Smart mode only)
  let imagesProcessed = 0;
  let imagesRecompressed = 0;
  let imagesSavedBytes = 0;

  if (settings.mode === 'smart') {
    // Compute pixel cap from max physical page size in inches * targetDpi
    const pdfPages = workingDoc.getPages();
    let maxWidthIn = 8.5;
    let maxHeightIn = 11;
    for (const p of pdfPages) {
      const { width, height } = p.getSize();
      maxWidthIn = Math.max(maxWidthIn, width / 72);
      maxHeightIn = Math.max(maxHeightIn, height / 72);
    }
    const maxLongEdgePx = Math.max(240, Math.round(Math.max(maxWidthIn, maxHeightIn) * dpiOverride));

    // Gather soft mask refs so alpha masks aren't turned into opaque JPEGs
    const maskRefs = new Set<string>();
    const imageEntries: Array<[PDFRef, PDFRawStream]> = [];
    for (const [ref, obj] of workingDoc.context.enumerateIndirectObjects()) {
      if (!(obj instanceof PDFRawStream)) continue;
      const subtype = obj.dict.get(PDFName.of('Subtype'));
      if (subtype instanceof PDFName && subtype.decodeText() === 'Image') {
        const smask = obj.dict.get(PDFName.of('SMask'));
        const mask = obj.dict.get(PDFName.of('Mask'));
        if (smask instanceof PDFRef) maskRefs.add(smask.toString());
        if (mask instanceof PDFRef) maskRefs.add(mask.toString());
        imageEntries.push([ref, obj]);
      }
    }

    const minSizeBytes = settings.skipSmallImages ? Math.max(0, settings.minImageSizeKb * 1024) : 0;

    for (let i = 0; i < imageEntries.length; i++) {
      checkAborted(signal);
      const [ref, stream] = imageEntries[i];
      const refLabel = `${ref.objectNumber} ${ref.generationNumber} R`;
      const d = stream.dict;
      const origLen = stream.contents.byteLength;
      imagesProcessed++;

      onProgress?.(
        progressBase + progressSpan * (0.28 + 0.52 * ((i + 1) / Math.max(1, imageEntries.length))),
        `Optimizing image ${i + 1} of ${imageEntries.length}...`
      );

      // Skip transparency masks & 1-bit stencil image masks
      if (maskRefs.has(ref.toString()) || d.get(PDFName.of('ImageMask'))) {
        imageUpdates.set(refLabel, { compressedBytes: origLen, status: 'skipped_mask' });
        continue;
      }

      if (origLen < minSizeBytes) {
        imageUpdates.set(refLabel, { compressedBytes: origLen, status: 'skipped_small' });
        continue;
      }

      const w = getResolvedNumber(d, 'Width', workingDoc);
      const h = getResolvedNumber(d, 'Height', workingDoc);
      const bpc = getResolvedNumber(d, 'BitsPerComponent', workingDoc) || 8;
      if (w < 8 || h < 8 || bpc !== 8) {
        imageUpdates.set(refLabel, { compressedBytes: origLen, status: 'unsupported' });
        continue;
      }

      // Compute resized target dimensions preserving aspect ratio
      const longEdge = Math.max(w, h);
      let newW = w;
      let newH = h;
      if (longEdge > maxLongEdgePx) {
        const scale = maxLongEdgePx / longEdge;
        newW = Math.max(1, Math.round(w * scale));
        newH = Math.max(1, Math.round(h * scale));
      }

      const filterRaw = d.get(PDFName.of('Filter'));
      const filterName =
        filterRaw instanceof PDFName
          ? filterRaw.decodeText()
          : filterRaw instanceof PDFArray && filterRaw.size() === 1 && filterRaw.get(0) instanceof PDFName
          ? (filterRaw.get(0) as PDFName).decodeText()
          : !filterRaw
          ? 'Uncompressed'
          : 'Complex';

      const csRaw = d.get(PDFName.of('ColorSpace'));
      const csResolved = csRaw instanceof PDFRef ? workingDoc.context.lookup(csRaw) : csRaw;
      const csName = csResolved instanceof PDFName ? csResolved.decodeText() : '';

      try {
        let canvas: HTMLCanvasElement | null = null;
        let isRawBitmap = false;
        let rawChannels: 1 | 3 = 3;

        if (filterName === 'DCTDecode') {
          // Skip CMYK JPEGs to prevent color inversion in browsers that don't preserve CMYK profiles
          if (csName === 'DeviceCMYK') {
            imageUpdates.set(refLabel, { compressedBytes: origLen, status: 'unsupported' });
            continue;
          }
          canvas = await decodeJpegToCanvas(stream.contents, newW, newH);
        } else if (filterName === 'FlateDecode' || filterName === 'Uncompressed') {
          if (csName !== 'DeviceRGB' && csName !== 'DeviceGray') {
            imageUpdates.set(refLabel, { compressedBytes: origLen, status: 'unsupported' });
            continue;
          }
          isRawBitmap = true;
          rawChannels = csName === 'DeviceGray' ? 1 : 3;
          const rawDecoded = filterName === 'FlateDecode' ? pako.inflate(stream.contents) : stream.contents;

          const dpRaw = d.get(PDFName.of('DecodeParms'));
          const dp = dpRaw instanceof PDFRef ? workingDoc.context.lookup(dpRaw) : dpRaw;
          const predictor = dp instanceof PDFDict ? getResolvedNumber(dp, 'Predictor', workingDoc) : 1;

          let pixelBuf: Uint8Array | null = null;
          if (!predictor || predictor <= 1) {
            if (rawDecoded.byteLength >= w * h * rawChannels) {
              pixelBuf = rawDecoded;
            }
          } else if (predictor >= 10 && predictor <= 15) {
            pixelBuf = unfilterPngRows(rawDecoded, w, h, rawChannels);
          }

          if (!pixelBuf) {
            imageUpdates.set(refLabel, { compressedBytes: origLen, status: 'unsupported' });
            continue;
          }
          canvas = rawPixelsToCanvas(pixelBuf, w, h, rawChannels, newW, newH);
        } else {
          imageUpdates.set(refLabel, { compressedBytes: origLen, status: 'unsupported' });
          continue;
        }

        if (!canvas) continue;
        applyColorSpaceToCanvas(canvas, settings.colorSpace, settings.monochromeThreshold);

        const encodeAsJpeg = !isRawBitmap || settings.convertRawBitmapsToJpeg;
        if (encodeAsJpeg) {
          const reencoded = await canvasToJpegBytes(canvas, qualityOverride);
          const colorChanged = settings.colorSpace !== 'original';
          if (reencoded.byteLength < origLen || (!settings.onlyKeepIfSmaller && colorChanged)) {
            const saved = origLen - reencoded.byteLength;
            (stream as unknown as { contents: Uint8Array }).contents = reencoded;
            d.set(PDFName.of('Filter'), PDFName.of('DCTDecode'));
            d.set(PDFName.of('Width'), PDFNumber.of(newW));
            d.set(PDFName.of('Height'), PDFNumber.of(newH));
            d.set(PDFName.of('ColorSpace'), PDFName.of('DeviceRGB'));
            d.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
            d.set(PDFName.of('Length'), PDFNumber.of(reencoded.byteLength));
            d.delete(PDFName.of('DecodeParms'));

            imagesRecompressed++;
            imagesSavedBytes += Math.max(0, saved);
            imageUpdates.set(refLabel, {
              compressedBytes: reencoded.byteLength,
              newWidth: newW,
              newHeight: newH,
              status: 'recompressed',
            });
            const pct = origLen > 0 ? ((saved / origLen) * 100).toFixed(1) : '0.0';
            log?.(
              'opt',
              `Image #${ref.objectNumber} (${w}×${h} ${filterName} → ${newW}×${newH} JPEG Q${qualityOverride}): ${formatBytes(origLen)} → ${formatBytes(reencoded.byteLength)} (${saved >= 0 ? '-' : '+'}${Math.abs(Number(pct))}%)`
            );
          } else {
            imageUpdates.set(refLabel, { compressedBytes: origLen, status: 'skipped_larger' });
          }
        } else {
          // Lossless / Flate re-encode resized raw bitmap
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          if (ctx) {
            const id = ctx.getImageData(0, 0, newW, newH).data;
            const outCh = settings.colorSpace !== 'original' || rawChannels === 1 ? 1 : 3;
            const packed = new Uint8Array(newW * newH * outCh);
            if (outCh === 1) {
              for (let p = 0, s = 0; p < packed.length; p++, s += 4) packed[p] = id[s];
            } else {
              for (let p = 0, s = 0; p < packed.length; s += 4) {
                packed[p++] = id[s];
                packed[p++] = id[s + 1];
                packed[p++] = id[s + 2];
              }
            }
            const deflated = pako.deflate(packed, { level: 9 });
            if (deflated.byteLength < origLen) {
              const saved = origLen - deflated.byteLength;
              (stream as unknown as { contents: Uint8Array }).contents = deflated;
              d.set(PDFName.of('Filter'), PDFName.of('FlateDecode'));
              d.set(PDFName.of('Width'), PDFNumber.of(newW));
              d.set(PDFName.of('Height'), PDFNumber.of(newH));
              d.set(PDFName.of('ColorSpace'), PDFName.of(outCh === 1 ? 'DeviceGray' : 'DeviceRGB'));
              d.set(PDFName.of('BitsPerComponent'), PDFNumber.of(8));
              d.set(PDFName.of('Length'), PDFNumber.of(deflated.byteLength));
              d.delete(PDFName.of('DecodeParms'));
              imagesRecompressed++;
              imagesSavedBytes += saved;
              imageUpdates.set(refLabel, {
                compressedBytes: deflated.byteLength,
                newWidth: newW,
                newHeight: newH,
                status: 'recompressed',
              });
            } else {
              imageUpdates.set(refLabel, { compressedBytes: origLen, status: 'skipped_larger' });
            }
          }
        }
      } catch {
        imageUpdates.set(refLabel, { compressedBytes: origLen, status: 'unsupported' });
      }

      if (i % 2 === 1) await yieldFrame();
    }
  }

  checkAborted(signal);

  // Step 4: Recompress Flate content streams
  let streamsRecompressed = 0;
  let streamsSavedBytes = 0;
  if (settings.recompressStreams) {
    onProgress?.(progressBase + progressSpan * 0.85, 'Recompressing content streams...');
    const res = recompressFlateStreams(workingDoc, log);
    streamsRecompressed = res.streamsRecompressed;
    streamsSavedBytes = res.streamsSavedBytes;
  }

  checkAborted(signal);

  // Step 5: Serialize with PDF 1.5 object streams if enabled
  onProgress?.(
    progressBase + progressSpan * 0.94,
    settings.useObjectStreams ? 'Writing compressed object streams...' : 'Serializing PDF...'
  );
  const outBytes = await workingDoc.save({
    useObjectStreams: settings.useObjectStreams,
    addDefaultPage: false,
    objectsPerTick: 100,
    updateFieldAppearances: false,
  });

  return {
    bytes: outBytes,
    imagesProcessed,
    imagesRecompressed,
    imagesSavedBytes,
    streamsRecompressed,
    streamsSavedBytes,
    duplicatesMerged,
    duplicatesSavedBytes,
    metadataRemovedBytes,
    pagesIncluded: includedPageInfos.length,
    pagesRemoved,
    imageUpdates,
  };
}

/** Single-pass full page rasterization using pdf.js -> Canvas -> JPEG -> pdf-lib */
async function runRasterizePass(
  originalBytes: Uint8Array,
  settings: CompressionSettings,
  pages: PdfPageInfo[],
  qualityOverride: number,
  dpiOverride: number,
  callbacks: CompressCallbacks,
  progressBase: number,
  progressSpan: number,
  silentDetails = false
): Promise<{
  bytes: Uint8Array;
  imagesProcessed: number;
  imagesRecompressed: number;
  pagesIncluded: number;
  pagesRemoved: number;
}> {
  const { onProgress, onLog, signal } = callbacks;
  const log = silentDetails ? undefined : onLog;
  checkAborted(signal);

  onProgress?.(progressBase + progressSpan * 0.05, `Initializing renderer at ${dpiOverride} DPI...`);
  const pdfJsDoc = await openPdfJsDocument(originalBytes);

  try {
    const totalPages = pdfJsDoc.numPages;
    const includedPages =
      pages.length === totalPages
        ? pages.filter((p) => p.included)
        : Array.from({ length: totalPages }, (_, i) => ({
            pageNumber: i + 1,
            included: true,
            addedRotation: 0,
            originalRotation: 0,
            widthPt: 612,
            heightPt: 792,
          }));

    if (includedPages.length === 0) {
      throw new Error('No pages are selected. Include at least one page to compress.');
    }

    const outDoc = await PDFDocument.create();

    // Preserve metadata only when removeMetadata is false
    if (!settings.removeMetadata) {
      try {
        const metaSrc = await PDFDocument.load(originalBytes, {
          ignoreEncryption: true,
          updateMetadata: false,
          throwOnInvalidObject: false,
        });
        if (metaSrc.getTitle()) outDoc.setTitle(metaSrc.getTitle()!);
        if (metaSrc.getAuthor()) outDoc.setAuthor(metaSrc.getAuthor()!);
        if (metaSrc.getSubject()) outDoc.setSubject(metaSrc.getSubject()!);
        if (metaSrc.getCreator()) outDoc.setCreator(metaSrc.getCreator()!);
      } catch {
        // ignore metadata copy errors
      }
    }
    if (settings.updateProducerTag) {
      outDoc.setProducer('CompactPDF');
    }

    const scale = Math.max(0.5, dpiOverride / 72);
    let totalImageBytes = 0;

    for (let i = 0; i < includedPages.length; i++) {
      checkAborted(signal);
      const pInfo = includedPages[i];
      onProgress?.(
        progressBase + progressSpan * (0.08 + 0.82 * ((i + 1) / includedPages.length)),
        `Rasterizing page ${pInfo.pageNumber} (${i + 1}/${includedPages.length}) at ${dpiOverride} DPI...`
      );

      const pageObj = await pdfJsDoc.getPage(pInfo.pageNumber);
      const effectiveRot = (pageObj.rotate + (pInfo.addedRotation || 0)) % 360;
      const ptViewport = pageObj.getViewport({ scale: 1, rotation: effectiveRot });
      pageObj.cleanup();

      // Cap canvas max edge to 4096px to prevent browser OOM on huge architectural blueprints
      const { canvas } = await renderPageToCanvas(pdfJsDoc, pInfo.pageNumber, {
        scale,
        maxWidth: 4096,
        maxHeight: 4096,
        addedRotation: pInfo.addedRotation,
        background: '#ffffff',
      });

      applyColorSpaceToCanvas(canvas, settings.colorSpace, settings.monochromeThreshold);
      const jpegBytes = await canvasToJpegBytes(canvas, qualityOverride);
      totalImageBytes += jpegBytes.byteLength;

      const embedded = await outDoc.embedJpg(jpegBytes);
      const newPage = outDoc.addPage([ptViewport.width, ptViewport.height]);
      newPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: ptViewport.width,
        height: ptViewport.height,
      });

      // Release canvas backing store immediately
      canvas.width = 1;
      canvas.height = 1;
      await yieldFrame();
    }

    log?.(
      'opt',
      `Rasterized ${includedPages.length} page${includedPages.length === 1 ? '' : 's'} at ${dpiOverride} DPI · Q${qualityOverride} (${settings.colorSpace}) — image data ${formatBytes(totalImageBytes)}`
    );

    checkAborted(signal);
    onProgress?.(progressBase + progressSpan * 0.95, 'Finalizing PDF document...');
    const outBytes = await outDoc.save({
      useObjectStreams: settings.useObjectStreams,
      addDefaultPage: false,
    });

    return {
      bytes: outBytes,
      imagesProcessed: includedPages.length,
      imagesRecompressed: includedPages.length,
      pagesIncluded: includedPages.length,
      pagesRemoved: totalPages - includedPages.length,
    };
  } finally {
    await pdfJsDoc.destroy().catch(() => {});
  }
}

export async function compressPdf(
  originalBytes: Uint8Array,
  settings: CompressionSettings,
  pages: PdfPageInfo[],
  callbacks: CompressCallbacks = {}
): Promise<CompressResult> {
  const startTime = performance.now();
  const { onProgress, onLog, signal } = callbacks;
  const originalSize = originalBytes.byteLength;

  onLog?.(
    'info',
    `Starting ${settings.mode} compression (${formatBytes(originalSize)}, Q${settings.imageQuality}, ${settings.targetDpi} DPI${
      settings.colorSpace !== 'original' ? `, ${settings.colorSpace}` : ''
    }${settings.enableTargetSize ? `, target ≤ ${settings.targetSizeValue} ${settings.targetSizeUnit}` : ''})`
  );

  // Target File Size iterative solver (for smart & rasterize modes)
  if (settings.enableTargetSize && settings.mode !== 'lossless') {
    const targetBytes = getTargetSizeBytes(settings);
    const minQ = Math.max(12, Math.min(80, settings.minQualityFloor));

    if (originalSize <= targetBytes && !pages.some((p) => !p.included || p.addedRotation !== 0)) {
      onLog?.('info', `Document is already below target (${formatBytes(originalSize)} ≤ ${formatBytes(targetBytes)}). Running light optimization.`);
    }

    const maxPasses = 6;
    let lowQ = minQ;
    let highQ = Math.max(minQ, settings.imageQuality);
    let currentDpi = settings.targetDpi;
    let bestUnder: { bytes: Uint8Array; q: number; dpi: number; meta: Awaited<ReturnType<typeof runStructuredPass>> | null; raster: Awaited<ReturnType<typeof runRasterizePass>> | null } | null = null;
    let smallestOverall: { bytes: Uint8Array; q: number; dpi: number; meta: Awaited<ReturnType<typeof runStructuredPass>> | null; raster: Awaited<ReturnType<typeof runRasterizePass>> | null } | null = null;
    let passesRun = 0;

    for (let pass = 1; pass <= maxPasses; pass++) {
      checkAborted(signal);
      passesRun = pass;
      const testQ = pass === 1 ? Math.round((lowQ + highQ) / 2) : Math.round((lowQ + highQ) / 2);
      const base = ((pass - 1) / maxPasses) * 94;
      const span = (1 / maxPasses) * 94;

      onProgress?.(base, `Target solver pass ${pass}/${maxPasses} (Q${testQ}, ${currentDpi} DPI)...`);

      let bytes: Uint8Array;
      let meta: Awaited<ReturnType<typeof runStructuredPass>> | null = null;
      let raster: Awaited<ReturnType<typeof runRasterizePass>> | null = null;

      if (settings.mode === 'smart') {
        meta = await runStructuredPass(originalBytes, settings, pages, testQ, currentDpi, callbacks, base, span, true);
        bytes = meta.bytes;
      } else {
        raster = await runRasterizePass(originalBytes, settings, pages, testQ, currentDpi, callbacks, base, span, true);
        bytes = raster.bytes;
      }

      const ok = bytes.byteLength <= targetBytes;
      onLog?.(
        'pass',
        `Pass ${pass}/${maxPasses}: Q${testQ} @ ${currentDpi} DPI → ${formatBytes(bytes.byteLength)} ${
          ok ? '✓ under target' : `(over by ${formatBytes(bytes.byteLength - targetBytes)})`
        }`
      );

      if (!smallestOverall || bytes.byteLength < smallestOverall.bytes.byteLength) {
        smallestOverall = { bytes, q: testQ, dpi: currentDpi, meta, raster };
      }
      if (ok && (!bestUnder || bytes.byteLength > bestUnder.bytes.byteLength)) {
        // Prefer highest quality still under target size
        bestUnder = { bytes, q: testQ, dpi: currentDpi, meta, raster };
      }

      // Close enough to target (within 8% below target) -> exit early!
      if (ok && bytes.byteLength >= targetBytes * 0.9) {
        break;
      }

      if (ok) {
        lowQ = Math.min(highQ, testQ + 1);
      } else {
        highQ = Math.max(lowQ, testQ - 1);
        // If quality has already hit floor and we are still over target, step DPI down aggressively
        if (testQ <= minQ + 3 && currentDpi > 72) {
          currentDpi = Math.max(72, Math.round(currentDpi * 0.72));
          lowQ = minQ;
          highQ = Math.max(minQ, Math.min(68, settings.imageQuality));
          onLog?.('info', `Stepping resolution down to ${currentDpi} DPI to meet target file size`);
        } else if (testQ <= minQ + 2 && currentDpi <= 72 && settings.mode === 'smart' && pass < maxPasses) {
          // If Smart mode can't hit target even at floor (e.g., dense vectors/fonts), try rasterize fallback pass
          onLog?.('warn', `Smart mode floor reached (${formatBytes(bytes.byteLength)}). Evaluating rasterized pass...`);
          const rPass = await runRasterizePass(originalBytes, settings, pages, minQ, 72, callbacks, base + span * 0.5, span * 0.5, true);
          passesRun++;
          onLog?.(
            'pass',
            `Pass ${passesRun}: Rasterize fallback Q${minQ} @ 72 DPI → ${formatBytes(rPass.bytes.byteLength)} ${
              rPass.bytes.byteLength <= targetBytes ? '✓ under target' : '(still over target)'
            }`
          );
          if (rPass.bytes.byteLength < smallestOverall.bytes.byteLength) {
            smallestOverall = { bytes: rPass.bytes, q: minQ, dpi: 72, meta: null, raster: rPass };
          }
          if (rPass.bytes.byteLength <= targetBytes) {
            bestUnder = { bytes: rPass.bytes, q: minQ, dpi: 72, meta: null, raster: rPass };
          }
          break;
        }
      }

      if (highQ - lowQ < 3 && ok) break;
    }

    const chosen = bestUnder ?? smallestOverall!;
    const targetMet = chosen.bytes.byteLength <= targetBytes;
    const elapsedMs = performance.now() - startTime;

    const structuralChanges = pages.some((p) => !p.included || p.addedRotation !== 0);
    let finalBytes = chosen.bytes;
    let keptOriginalFallback = false;

    if (settings.onlyKeepIfSmaller && !structuralChanges && finalBytes.byteLength >= originalSize) {
      finalBytes = originalBytes;
      keptOriginalFallback = true;
      onLog?.('warn', 'Compressed result was not smaller than input; original bytes retained.');
    }

    if (!targetMet) {
      onLog?.(
        'warn',
        `Minimum floor reached (${formatBytes(finalBytes.byteLength)} vs ${formatBytes(targetBytes)} target). Lower minimum quality or enable Rasterize mode.`
      );
    } else {
      const savedPct = (((originalSize - finalBytes.byteLength) / originalSize) * 100).toFixed(1);
      onLog?.(
        'done',
        `Completed in ${(elapsedMs / 1000).toFixed(2)}s (${passesRun} passes): ${formatBytes(originalSize)} → ${formatBytes(finalBytes.byteLength)} (-${savedPct}%)`
      );
    }

    onProgress?.(100, targetMet ? 'Complete' : 'Complete (floor reached)');

    return {
      bytes: finalBytes,
      imageUpdates: chosen.meta?.imageUpdates ?? new Map(),
      stats: {
        elapsedMs,
        passesRun,
        finalQuality: chosen.q,
        finalDpi: chosen.dpi,
        imagesProcessed: chosen.meta?.imagesProcessed ?? chosen.raster?.imagesProcessed ?? 0,
        imagesRecompressed: chosen.meta?.imagesRecompressed ?? chosen.raster?.imagesRecompressed ?? 0,
        imagesSavedBytes: chosen.meta?.imagesSavedBytes ?? 0,
        streamsRecompressed: chosen.meta?.streamsRecompressed ?? 0,
        streamsSavedBytes: chosen.meta?.streamsSavedBytes ?? 0,
        duplicatesMerged: chosen.meta?.duplicatesMerged ?? 0,
        duplicatesSavedBytes: chosen.meta?.duplicatesSavedBytes ?? 0,
        metadataRemovedBytes: chosen.meta?.metadataRemovedBytes ?? 0,
        pagesIncluded: chosen.meta?.pagesIncluded ?? chosen.raster?.pagesIncluded ?? pages.length,
        pagesRemoved: chosen.meta?.pagesRemoved ?? chosen.raster?.pagesRemoved ?? 0,
        keptOriginalFallback,
        targetSizeMet: targetMet,
        targetSizeBytes: targetBytes,
        note: !targetMet
          ? `Reached quality floor (${chosen.q}%, ${chosen.dpi} DPI) at ${formatBytes(finalBytes.byteLength)}.`
          : undefined,
      },
    };
  }

  // Standard single-pass compression
  const structuralChanges =
    pages.some((p) => !p.included || p.addedRotation !== 0) ||
    settings.removeMetadata ||
    settings.removeAnnotations ||
    settings.flattenForms ||
    settings.colorSpace !== 'original';

  if (settings.mode === 'rasterize') {
    const res = await runRasterizePass(
      originalBytes,
      settings,
      pages,
      settings.imageQuality,
      settings.targetDpi,
      callbacks,
      0,
      98,
      false
    );
    let finalBytes = res.bytes;
    let keptOriginalFallback = false;
    if (settings.onlyKeepIfSmaller && !structuralChanges && finalBytes.byteLength >= originalSize) {
      finalBytes = originalBytes;
      keptOriginalFallback = true;
      onLog?.('warn', 'Rasterized output was larger than original PDF; original bytes retained.');
    }
    const elapsedMs = performance.now() - startTime;
    const saved = originalSize - finalBytes.byteLength;
    const pct = originalSize > 0 ? ((saved / originalSize) * 100).toFixed(1) : '0.0';
    onLog?.(
      'done',
      `Completed in ${(elapsedMs / 1000).toFixed(2)}s: ${formatBytes(originalSize)} → ${formatBytes(finalBytes.byteLength)} (${saved >= 0 ? '-' : '+'}${Math.abs(Number(pct))}%)`
    );
    onProgress?.(100, 'Complete');

    return {
      bytes: finalBytes,
      imageUpdates: new Map(),
      stats: {
        elapsedMs,
        passesRun: 1,
        finalQuality: settings.imageQuality,
        finalDpi: settings.targetDpi,
        imagesProcessed: res.imagesProcessed,
        imagesRecompressed: res.imagesRecompressed,
        imagesSavedBytes: Math.max(0, originalSize - finalBytes.byteLength),
        streamsRecompressed: 0,
        streamsSavedBytes: 0,
        duplicatesMerged: 0,
        duplicatesSavedBytes: 0,
        metadataRemovedBytes: 0,
        pagesIncluded: res.pagesIncluded,
        pagesRemoved: res.pagesRemoved,
        keptOriginalFallback,
      },
    };
  }

  // Smart or Lossless structured pass
  const res = await runStructuredPass(
    originalBytes,
    settings,
    pages,
    settings.imageQuality,
    settings.targetDpi,
    callbacks,
    0,
    98,
    false
  );

  let finalBytes = res.bytes;
  let keptOriginalFallback = false;
  if (settings.onlyKeepIfSmaller && !structuralChanges && finalBytes.byteLength >= originalSize) {
    finalBytes = originalBytes;
    keptOriginalFallback = true;
    onLog?.('warn', 'Optimized output was not smaller than original PDF; original bytes retained.');
  }

  const elapsedMs = performance.now() - startTime;
  const saved = originalSize - finalBytes.byteLength;
  const pct = originalSize > 0 ? ((saved / originalSize) * 100).toFixed(1) : '0.0';
  onLog?.(
    'done',
    `Completed in ${(elapsedMs / 1000).toFixed(2)}s: ${formatBytes(originalSize)} → ${formatBytes(finalBytes.byteLength)} (${saved >= 0 ? '-' : '+'}${Math.abs(Number(pct))}%)`
  );
  onProgress?.(100, 'Complete');

  return {
    bytes: finalBytes,
    imageUpdates: res.imageUpdates,
    stats: {
      elapsedMs,
      passesRun: 1,
      finalQuality: settings.imageQuality,
      finalDpi: settings.targetDpi,
      imagesProcessed: res.imagesProcessed,
      imagesRecompressed: res.imagesRecompressed,
      imagesSavedBytes: res.imagesSavedBytes,
      streamsRecompressed: res.streamsRecompressed,
      streamsSavedBytes: res.streamsSavedBytes,
      duplicatesMerged: res.duplicatesMerged,
      duplicatesSavedBytes: res.duplicatesSavedBytes,
      metadataRemovedBytes: res.metadataRemovedBytes,
      pagesIncluded: res.pagesIncluded,
      pagesRemoved: res.pagesRemoved,
      keptOriginalFallback,
    },
  };
}
