import {
  PDFArray,
  PDFDict,
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFRawStream,
  PDFRef,
  PDFStream,
} from 'pdf-lib';
import { EmbeddedImageInfo, PdfAnalysis, PdfMetadataInfo, PdfPageInfo } from '../types/pdf';

/** Fast 64-bit-ish two-lane FNV-1a fingerprint for stream deduplication detection */
export function hashBytes(data: Uint8Array): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const len = data.length;
  for (let i = 0; i < len; i++) {
    const b = data[i];
    h1 ^= b;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= b + (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${len}:${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function readPdfVersion(bytes: Uint8Array): string {
  const limit = Math.min(bytes.length, 64);
  let header = '';
  for (let i = 0; i < limit; i++) {
    header += String.fromCharCode(bytes[i]);
  }
  const match = header.match(/%PDF-(\d+\.\d+)/);
  return match ? match[1] : '1.4';
}

function formatPdfDate(d: Date | undefined): string {
  if (!d || Number.isNaN(d.getTime())) return '';
  return d.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

function resolveNameString(val: unknown): string {
  if (!val) return 'Unknown';
  if (val instanceof PDFName) return val.decodeText();
  if (val instanceof PDFArray) {
    const parts: string[] = [];
    for (let i = 0; i < val.size(); i++) {
      const item = val.get(i);
      if (item instanceof PDFName) parts.push(item.decodeText());
      else if (parts.length === 0) parts.push(String(item));
    }
    return parts.join(', ') || 'Array';
  }
  return String(val).replace(/^\//, '');
}

function resolveNumber(dict: PDFDict, key: string, doc: PDFDocument): number {
  const raw = dict.get(PDFName.of(key));
  const resolved = raw instanceof PDFRef ? doc.context.lookup(raw) : raw;
  if (resolved instanceof PDFNumber) return resolved.asNumber();
  return 0;
}

export async function analyzePdf(bytes: Uint8Array): Promise<PdfAnalysis> {
  const pdfVersion = readPdfVersion(bytes);
  const pdfDoc = await PDFDocument.load(bytes, {
    ignoreEncryption: true,
    updateMetadata: false,
    throwOnInvalidObject: false,
  });

  const isEncrypted = pdfDoc.isEncrypted;
  const pdfPages = pdfDoc.getPages();
  const pageContentRefs = new Set<string>();
  const thumbnailRefs = new Set<string>();
  const imageMaskRefs = new Set<string>();

  let annotationCount = 0;
  let thumbnailCount = 0;

  const pages: PdfPageInfo[] = pdfPages.map((page, index) => {
    const { width, height } = page.getSize();
    const originalRotation = page.getRotation().angle || 0;

    // Track content stream references
    const contents = page.node.get(PDFName.of('Contents'));
    if (contents instanceof PDFRef) {
      pageContentRefs.add(contents.toString());
    } else if (contents instanceof PDFArray) {
      for (let i = 0; i < contents.size(); i++) {
        const ref = contents.get(i);
        if (ref instanceof PDFRef) pageContentRefs.add(ref.toString());
      }
    }

    // Track annotations
    const annotsRaw = page.node.get(PDFName.of('Annots'));
    const annots = annotsRaw instanceof PDFRef ? pdfDoc.context.lookup(annotsRaw) : annotsRaw;
    if (annots instanceof PDFArray) {
      annotationCount += annots.size();
    }

    // Track embedded page thumbnails
    const thumbRaw = page.node.get(PDFName.of('Thumb'));
    if (thumbRaw) {
      thumbnailCount++;
      if (thumbRaw instanceof PDFRef) thumbnailRefs.add(thumbRaw.toString());
    }

    return {
      pageNumber: index + 1,
      widthPt: Math.round(width * 10) / 10,
      heightPt: Math.round(height * 10) / 10,
      originalRotation,
      included: true,
      addedRotation: 0,
    };
  });

  // Check catalog metadata / outlines / JS
  const catalog = pdfDoc.catalog;
  const xmpRaw = catalog.get(PDFName.of('Metadata'));
  let xmpRefKey = '';
  let xmpBytes = 0;
  if (xmpRaw instanceof PDFRef) {
    xmpRefKey = xmpRaw.toString();
    const xmpObj = pdfDoc.context.lookup(xmpRaw);
    if (xmpObj instanceof PDFRawStream) {
      xmpBytes = xmpObj.contents.byteLength;
    } else if (xmpObj instanceof PDFStream) {
      xmpBytes = xmpObj.sizeInBytes();
    }
  } else if (xmpRaw instanceof PDFRawStream) {
    xmpBytes = xmpRaw.contents.byteLength;
  }

  const hasOutlines = Boolean(catalog.get(PDFName.of('Outlines')));
  let hasJavaScript = Boolean(catalog.get(PDFName.of('OpenAction')));
  const namesRaw = catalog.get(PDFName.of('Names'));
  const namesDict = namesRaw instanceof PDFRef ? pdfDoc.context.lookup(namesRaw) : namesRaw;
  if (namesDict instanceof PDFDict && namesDict.get(PDFName.of('JavaScript'))) {
    hasJavaScript = true;
  }

  // Form fields count
  let formFieldCount = 0;
  try {
    if (!isEncrypted) {
      formFieldCount = pdfDoc.getForm().getFields().length;
    }
  } catch {
    formFieldCount = 0;
  }

  // Collect font stream refs from FontDescriptor dicts
  const fontStreamRefs = new Set<string>();
  let fontCount = 0;

  const indirectObjects = pdfDoc.context.enumerateIndirectObjects();
  for (const [, obj] of indirectObjects) {
    if (obj instanceof PDFDict) {
      const type = obj.get(PDFName.of('Type'));
      if (type instanceof PDFName) {
        const typeName = type.decodeText();
        if (typeName === 'Font') {
          fontCount++;
        } else if (typeName === 'FontDescriptor') {
          for (const fk of ['FontFile', 'FontFile2', 'FontFile3']) {
            const fRef = obj.get(PDFName.of(fk));
            if (fRef instanceof PDFRef) fontStreamRefs.add(fRef.toString());
          }
        }
      }
    } else if (obj instanceof PDFRawStream || obj instanceof PDFStream) {
      const subtype = obj.dict.get(PDFName.of('Subtype'));
      if (subtype instanceof PDFName && subtype.decodeText() === 'Image') {
        const smask = obj.dict.get(PDFName.of('SMask'));
        const mask = obj.dict.get(PDFName.of('Mask'));
        if (smask instanceof PDFRef) imageMaskRefs.add(smask.toString());
        if (mask instanceof PDFRef) imageMaskRefs.add(mask.toString());
      }
    }
  }

  let imagesBytes = 0;
  let fontsBytes = 0;
  let contentBytes = 0;
  let metadataBytes = xmpBytes;
  let streamCount = 0;

  const images: EmbeddedImageInfo[] = [];
  const seenHashes = new Map<string, number>();
  let duplicateStreamCount = 0;
  let duplicateStreamBytes = 0;

  for (const [ref, obj] of indirectObjects) {
    const refKey = ref.toString();
    if (obj instanceof PDFRawStream || obj instanceof PDFStream) {
      streamCount++;
      const streamData = obj instanceof PDFRawStream ? obj.contents : obj.getContents();
      const sizeBytes = streamData.byteLength;
      const dict = obj.dict;

      const type = dict.get(PDFName.of('Type'));
      const subtype = dict.get(PDFName.of('Subtype'));
      const typeName = type instanceof PDFName ? type.decodeText() : '';
      const subtypeName = subtype instanceof PDFName ? subtype.decodeText() : '';

      // Detect duplicate streams >= 1024 bytes
      if (obj instanceof PDFRawStream && sizeBytes >= 1024) {
        const key = `${subtypeName}|${hashBytes(streamData)}`;
        if (seenHashes.has(key)) {
          duplicateStreamCount++;
          duplicateStreamBytes += sizeBytes;
        } else {
          seenHashes.set(key, sizeBytes);
        }
      }

      if (refKey === xmpRefKey || typeName === 'Metadata' || subtypeName === 'XML') {
        if (refKey !== xmpRefKey) metadataBytes += sizeBytes;
      } else if (subtypeName === 'Image' || thumbnailRefs.has(refKey)) {
        imagesBytes += sizeBytes;
        const width = resolveNumber(dict, 'Width', pdfDoc);
        const height = resolveNumber(dict, 'Height', pdfDoc);
        const bpc = resolveNumber(dict, 'BitsPerComponent', pdfDoc) || 8;
        const csRaw = dict.get(PDFName.of('ColorSpace'));
        const csResolved = csRaw instanceof PDFRef ? pdfDoc.context.lookup(csRaw) : csRaw;
        const filterRaw = dict.get(PDFName.of('Filter'));
        const filterResolved = filterRaw instanceof PDFRef ? pdfDoc.context.lookup(filterRaw) : filterRaw;
        const isImageMask = Boolean(dict.get(PDFName.of('ImageMask')));
        const hasAlphaMask = Boolean(dict.get(PDFName.of('SMask')) || dict.get(PDFName.of('Mask')));

        images.push({
          objectRef: `${ref.objectNumber} ${ref.generationNumber} R`,
          width,
          height,
          bitsPerComponent: bpc,
          colorSpace: resolveNameString(csResolved).replace(/^Device/, ''),
          filter: filterRaw ? resolveNameString(filterResolved) : 'Uncompressed',
          sizeBytes,
          hasAlphaMask,
          isMask: isImageMask || imageMaskRefs.has(refKey),
        });
      } else if (
        fontStreamRefs.has(refKey) ||
        subtypeName === 'Type1C' ||
        subtypeName === 'CIDFontType0C' ||
        subtypeName === 'OpenType' ||
        dict.get(PDFName.of('Length1')) !== undefined
      ) {
        fontsBytes += sizeBytes;
      } else if (pageContentRefs.has(refKey) || subtypeName === 'Form') {
        contentBytes += sizeBytes;
      }
    }
  }

  // Sort images largest first for inspector readability
  images.sort((a, b) => b.sizeBytes - a.sizeBytes);

  // Safe metadata string extraction
  let title = '';
  let author = '';
  let subject = '';
  let keywords = '';
  let creator = '';
  let producer = '';
  let creationDate = '';
  let modificationDate = '';

  try {
    title = pdfDoc.getTitle() ?? '';
    author = pdfDoc.getAuthor() ?? '';
    subject = pdfDoc.getSubject() ?? '';
    keywords = pdfDoc.getKeywords() ?? '';
    creator = pdfDoc.getCreator() ?? '';
    producer = pdfDoc.getProducer() ?? '';
    creationDate = formatPdfDate(pdfDoc.getCreationDate());
    modificationDate = formatPdfDate(pdfDoc.getModificationDate());
  } catch {
    // Ignore malformed date/string fields
  }

  // Account for info dict text bytes roughly
  const infoTextBytes =
    title.length +
    author.length +
    subject.length +
    keywords.length +
    creator.length +
    producer.length +
    creationDate.length +
    modificationDate.length;
  metadataBytes += infoTextBytes;

  const totalBytes = bytes.byteLength;
  const accounted = imagesBytes + fontsBytes + contentBytes + metadataBytes;
  const structureBytes = Math.max(0, totalBytes - accounted);

  // If overlapping streams exceeded file size (rare with decoded streams), normalize proportionally
  let finalImages = imagesBytes;
  let finalFonts = fontsBytes;
  let finalContent = contentBytes;
  let finalMeta = metadataBytes;
  let finalStruct = structureBytes;
  if (accounted > totalBytes && accounted > 0) {
    const scale = (totalBytes * 0.94) / accounted;
    finalImages = Math.round(imagesBytes * scale);
    finalFonts = Math.round(fontsBytes * scale);
    finalContent = Math.round(contentBytes * scale);
    finalMeta = Math.round(metadataBytes * scale);
    finalStruct = Math.max(0, totalBytes - (finalImages + finalFonts + finalContent + finalMeta));
  }

  const metadata: PdfMetadataInfo = {
    title,
    author,
    subject,
    keywords,
    creator,
    producer,
    creationDate,
    modificationDate,
    pdfVersion,
    hasXmpMetadata: Boolean(xmpRaw),
    xmpBytes,
    formFieldCount,
    annotationCount,
    hasOutlines,
    hasJavaScript,
    thumbnailCount,
    isEncrypted,
  };

  return {
    pageCount: pages.length,
    objectCount: indirectObjects.length,
    streamCount,
    fontCount,
    imageCount: images.length,
    duplicateStreamCount,
    duplicateStreamBytes,
    composition: {
      totalBytes,
      imagesBytes: finalImages,
      fontsBytes: finalFonts,
      contentBytes: finalContent,
      metadataBytes: finalMeta,
      structureBytes: finalStruct,
    },
    metadata,
    images,
    pages,
  };
}
