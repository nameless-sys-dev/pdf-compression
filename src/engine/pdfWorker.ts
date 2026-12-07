import * as pdfjsLib from 'pdfjs-dist';
import type { PDFDocumentProxy } from 'pdfjs-dist';
// Bundle the pdf.js worker source inline so single-file builds work offline without external fetches
import pdfWorkerSource from 'pdfjs-dist/build/pdf.worker.min.mjs?raw';

let workerInitialized = false;
let workerBlobUrl: string | null = null;

export function ensurePdfJsWorker(): void {
  if (workerInitialized) return;
  workerInitialized = true;
  try {
    const blob = new Blob([pdfWorkerSource], { type: 'text/javascript' });
    workerBlobUrl = URL.createObjectURL(blob);
    pdfjsLib.GlobalWorkerOptions.workerSrc = workerBlobUrl;
  } catch (err) {
    console.warn('Unable to initialize inline PDF.js worker Blob URL:', err);
  }
}

export async function openPdfJsDocument(bytes: Uint8Array): Promise<PDFDocumentProxy> {
  ensurePdfJsWorker();
  // Always clone bytes before transferring to pdf.js worker so source ArrayBuffer is never detached
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const task = pdfjsLib.getDocument({
    data: copy,
    useSystemFonts: true,
    isEvalSupported: false,
    verbosity: pdfjsLib.VerbosityLevel.ERRORS,
  });
  return task.promise;
}

export async function renderPageToCanvas(
  doc: PDFDocumentProxy,
  pageNumber: number,
  options: {
    scale?: number;
    maxWidth?: number;
    maxHeight?: number;
    addedRotation?: number;
    background?: string;
  } = {}
): Promise<{ canvas: HTMLCanvasElement; width: number; height: number }> {
  const page = await doc.getPage(pageNumber);
  const addedRotation = ((options.addedRotation ?? 0) % 360 + 360) % 360;
  const baseViewport = page.getViewport({
    scale: 1,
    rotation: (page.rotate + addedRotation) % 360,
  });

  let scale = options.scale ?? 1;
  if (options.maxWidth && baseViewport.width * scale > options.maxWidth) {
    scale = options.maxWidth / baseViewport.width;
  }
  if (options.maxHeight && baseViewport.height * scale > options.maxHeight) {
    scale = Math.min(scale, options.maxHeight / baseViewport.height);
  }
  scale = Math.max(0.1, Math.min(scale, 5));

  const viewport = page.getViewport({
    scale,
    rotation: (page.rotate + addedRotation) % 360,
  });

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(viewport.width));
  canvas.height = Math.max(1, Math.round(viewport.height));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) {
    throw new Error('Could not initialize 2D canvas context.');
  }

  ctx.fillStyle = options.background ?? '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  await page.render({
    canvas,
    canvasContext: ctx,
    viewport,
  }).promise;

  page.cleanup();
  return { canvas, width: canvas.width, height: canvas.height };
}

export async function renderSingleThumbnail(
  bytes: Uint8Array,
  pageNumber = 1,
  maxWidth = 220
): Promise<string | undefined> {
  let doc: PDFDocumentProxy | null = null;
  try {
    doc = await openPdfJsDocument(bytes);
    if (pageNumber > doc.numPages) return undefined;
    const { canvas } = await renderPageToCanvas(doc, pageNumber, {
      scale: 1,
      maxWidth,
      maxHeight: Math.round(maxWidth * 1.5),
    });
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch {
    return undefined;
  } finally {
    if (doc) {
      await doc.destroy().catch(() => {});
    }
  }
}

export async function renderAllThumbnails(
  bytes: Uint8Array,
  maxWidth = 240,
  onPageRendered?: (pageNumber: number, dataUrl: string) => void,
  maxPages = 60
): Promise<Map<number, string>> {
  const result = new Map<number, string>();
  let doc: PDFDocumentProxy | null = null;
  try {
    doc = await openPdfJsDocument(bytes);
    const limit = Math.min(doc.numPages, maxPages);
    for (let p = 1; p <= limit; p++) {
      const { canvas } = await renderPageToCanvas(doc, p, {
        scale: 1,
        maxWidth,
        maxHeight: Math.round(maxWidth * 1.45),
      });
      const dataUrl = canvas.toDataURL('image/jpeg', 0.78);
      result.set(p, dataUrl);
      onPageRendered?.(p, dataUrl);
      // Yield briefly to keep UI responsive
      await new Promise((r) => setTimeout(r, 8));
    }
  } catch {
    // Graceful no-op if document cannot be previewed
  } finally {
    if (doc) {
      await doc.destroy().catch(() => {});
    }
  }
  return result;
}
