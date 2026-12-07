import { PDFDocument, PDFName, PDFString, rgb, StandardFonts } from 'pdf-lib';

export type SamplePdfKind = 'brochure' | 'report' | 'scanned';

export interface SamplePdfMeta {
  kind: SamplePdfKind;
  label: string;
  filename: string;
  subtitle: string;
}

export const SAMPLE_PDFS: SamplePdfMeta[] = [
  {
    kind: 'brochure',
    label: 'Product Brochure',
    filename: 'product_brochure_2026.pdf',
    subtitle: '4 pages · High-res images & vector text (~2.8 MB)',
  },
  {
    kind: 'report',
    label: 'Quarterly Report',
    filename: 'q4_financial_report.pdf',
    subtitle: '5 pages · Duplicate assets, forms & metadata (~1.8 MB)',
  },
  {
    kind: 'scanned',
    label: 'Scanned Contract',
    filename: 'scanned_contract_300dpi.pdf',
    subtitle: '3 pages · High-res textured scans (~3.2 MB)',
  },
];

async function canvasToBytes(canvas: HTMLCanvasElement, mime: 'image/jpeg' | 'image/png', quality = 0.98): Promise<Uint8Array> {
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, mime, quality));
  if (!blob) throw new Error('Failed to encode sample image.');
  return new Uint8Array(await blob.arrayBuffer());
}

/** Draw rich detailed high-resolution artwork with noise so JPEG/PNG streams have authentic real-world byte sizes */
function renderHeroPhotoCanvas(
  w: number,
  h: number,
  palette: [string, string, string, string],
  seed: number
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  const bg = ctx.createLinearGradient(0, 0, w, h);
  bg.addColorStop(0, palette[0]);
  bg.addColorStop(0.55, palette[1]);
  bg.addColorStop(1, palette[2]);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Subtle architectural waves & lighting spheres
  let s = seed * 9301 + 49297;
  const rand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };

  for (let i = 0; i < 14; i++) {
    const cx = rand() * w;
    const cy = rand() * h;
    const r = (0.12 + rand() * 0.28) * Math.min(w, h);
    const rad = ctx.createRadialGradient(cx, cy, r * 0.05, cx, cy, r);
    rad.addColorStop(0, i % 3 === 0 ? palette[3] : 'rgba(255,255,255,0.22)');
    rad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = rad;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine architectural contour lines
  ctx.strokeStyle = 'rgba(255,255,255,0.16)';
  ctx.lineWidth = Math.max(1.5, w / 900);
  for (let row = 0; row < 28; row++) {
    ctx.beginPath();
    const baseY = (row / 28) * h;
    for (let x = 0; x <= w; x += Math.max(16, w / 80)) {
      const wave = Math.sin((x / w) * Math.PI * 3 + seed + row * 0.22) * (h * 0.05);
      const wave2 = Math.cos((x / w) * Math.PI * 7 - row * 0.14) * (h * 0.02);
      if (x === 0) ctx.moveTo(x, baseY + wave + wave2);
      else ctx.lineTo(x, baseY + wave + wave2);
    }
    ctx.stroke();
  }

  // Crisp photographic-style fine sensor grain so JPEG quality differences are authentically visible in Split Compare
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  let gSeed = seed * 1664525 + 1013904223;
  for (let i = 0; i < d.length; i += 4) {
    gSeed = (Math.imul(gSeed, 1664525) + 1013904223) >>> 0;
    const grain = ((gSeed >>> 24) & 31) - 16;
    d[i] = Math.max(0, Math.min(255, d[i] + grain));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + grain));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + grain));
  }
  ctx.putImageData(imgData, 0, 0);

  // Sharp fine geometric registration circles & rule lines (great for inspecting DPI sharpness!)
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = Math.max(2, w / 700);
  const cx = w * 0.72;
  const cy = h * 0.5;
  for (const r of [0.1, 0.17, 0.24, 0.31]) {
    ctx.beginPath();
    ctx.arc(cx, cy, Math.min(w, h) * r, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.fillStyle = 'rgba(255,255,255,0.92)';
  ctx.font = `600 ${Math.round(h * 0.048)}px system-ui, -apple-system, sans-serif`;
  ctx.fillText(`OPTICAL SPECIMEN 0${seed}`, Math.round(w * 0.06), Math.round(h * 0.86));
  ctx.font = `400 ${Math.round(h * 0.026)}px monospace`;
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillText(`${w}×${h}px · sRGB 8-bit · Sample Photographic Asset`, Math.round(w * 0.06), Math.round(h * 0.92));

  return canvas;
}

function renderBarChartCanvas(w: number, h: number, title: string, values: number[], labels: string[]): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#F8FAFC';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#CBD5E1';
  ctx.lineWidth = 2;
  ctx.strokeRect(1, 1, w - 2, h - 2);

  // Subtle textured paper background
  const imgData = ctx.getImageData(0, 0, w, h);
  const d = imgData.data;
  let gs = 424242;
  for (let i = 0; i < d.length; i += 4) {
    gs = (Math.imul(gs, 1664525) + 1013904223) >>> 0;
    const n = ((gs >>> 26) & 7) - 3;
    d[i] = Math.max(0, Math.min(255, d[i] + n));
    d[i + 1] = Math.max(0, Math.min(255, d[i + 1] + n));
    d[i + 2] = Math.max(0, Math.min(255, d[i + 2] + n));
  }
  ctx.putImageData(imgData, 0, 0);

  ctx.fillStyle = '#0F172A';
  ctx.font = `700 ${Math.round(h * 0.055)}px system-ui, sans-serif`;
  ctx.fillText(title, w * 0.05, h * 0.12);

  const padL = w * 0.08;
  const padR = w * 0.05;
  const padT = h * 0.22;
  const padB = h * 0.16;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxV = Math.max(...values) * 1.15;

  // Gridlines
  ctx.strokeStyle = '#E2E8F0';
  ctx.lineWidth = 1.5;
  ctx.fillStyle = '#64748B';
  ctx.font = `500 ${Math.round(h * 0.03)}px monospace`;
  for (let i = 0; i <= 4; i++) {
    const y = padT + (plotH * i) / 4;
    ctx.beginPath();
    ctx.moveTo(padL, y);
    ctx.lineTo(w - padR, y);
    ctx.stroke();
    const labelVal = Math.round(maxV * (1 - i / 4));
    ctx.fillText(`$${labelVal}M`, padL * 0.2, y + 6);
  }

  const slotW = plotW / values.length;
  const barW = slotW * 0.56;
  values.forEach((v, idx) => {
    const bh = (v / maxV) * plotH;
    const x = padL + idx * slotW + (slotW - barW) / 2;
    const y = padT + plotH - bh;
    const grad = ctx.createLinearGradient(x, y, x, padT + plotH);
    grad.addColorStop(0, idx === values.length - 1 ? '#0891B2' : '#1E3A5F');
    grad.addColorStop(1, idx === values.length - 1 ? '#06B6D4' : '#3B82F6');
    ctx.fillStyle = grad;
    ctx.fillRect(x, y, barW, bh);

    ctx.fillStyle = '#0F172A';
    ctx.font = `600 ${Math.round(h * 0.028)}px monospace`;
    ctx.textAlign = 'center';
    ctx.fillText(`${v.toFixed(1)}`, x + barW / 2, y - 10);
    ctx.fillStyle = '#475569';
    ctx.fillText(labels[idx], x + barW / 2, padT + plotH + h * 0.06);
  });
  ctx.textAlign = 'left';

  return canvas;
}

function attachDummyXmpMetadata(doc: PDFDocument, title: string, author: string): void {
  const padding = ' '.repeat(18432); // 18 KB realistic Adobe/InDesign XMP packet padding
  const xmpXml = `<?xpacket begin="" id="W5M0MpCehiHzreSzNTczkc9d"?>
<x:xmpmeta xmlns:x="adobe:ns:meta/">
  <rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">
    <rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:xmp="http://ns.adobe.com/xap/1.0/">
      <dc:title><rdf:Alt><rdf:li xml:lang="x-default">${title}</rdf:li></rdf:Alt></dc:title>
      <dc:creator><rdf:Seq><rdf:li>${author}</rdf:li></rdf:Seq></dc:creator>
      <xmp:CreatorTool>Sample Document Layout Suite 2026.1</xmp:CreatorTool>
    </rdf:Description>
  </rdf:RDF>
${padding}
</x:xmpmeta>
<?xpacket end="w"?>`;
  const bytes = new TextEncoder().encode(xmpXml);
  const stream = doc.context.stream(bytes, {
    Type: 'Metadata',
    Subtype: 'XML',
    Length: bytes.byteLength,
  });
  const ref = doc.context.register(stream);
  doc.catalog.set(PDFName.of('Metadata'), ref);
}

async function generateBrochureSample(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('Helios Series — Industrial Instrumentation Brochure 2026');
  doc.setAuthor('Northstar Technical Publications');
  doc.setSubject('Product specifications, acoustic chassis profiles, and thermal ratings');
  doc.setKeywords(['brochure', 'hardware', 'specifications', '2026']);
  doc.setCreator('LayoutPro Desktop 14.2');
  doc.setProducer('PDF Export Engine (Unoptimized High-Resolution)');
  doc.setCreationDate(new Date('2026-01-18T10:30:00Z'));
  doc.setModificationDate(new Date('2026-02-04T15:12:00Z'));
  attachDummyXmpMetadata(doc, 'Helios Series Product Brochure 2026', 'Northstar Technical Publications');

  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await doc.embedFont(StandardFonts.Helvetica);
  const fontMono = await doc.embedFont(StandardFonts.Courier);

  const palettes: Array<[string, string, string, string]> = [
    ['#0F172A', '#164E63', '#0E7490', 'rgba(34,211,238,0.45)'],
    ['#1E1B4B', '#1E3A8A', '#0F766E', 'rgba(52,211,153,0.42)'],
    ['#18181B', '#334155', '#0369A1', 'rgba(56,189,248,0.45)'],
    ['#14242E', '#1F4E5F', '#2E7D6B', 'rgba(110,231,183,0.40)'],
  ];

  const pageTitles = [
    'Helios Series 4000 Overview',
    'Optical & Thermal Architecture',
    'Precision Calibration Matrix',
    'Deployment & Compliance Specifications',
  ];

  for (let i = 0; i < 4; i++) {
    const page = doc.addPage([612, 792]);
    // Clean white layout
    page.drawRectangle({ x: 0, y: 0, width: 612, height: 792, color: rgb(0.985, 0.99, 0.995) });

    // Top bar
    page.drawRectangle({ x: 0, y: 742, width: 612, height: 50, color: rgb(0.06, 0.09, 0.14) });
    page.drawText('NORTHSTAR INSTRUMENTATION', {
      x: 42,
      y: 762,
      size: 10,
      font: fontBold,
      color: rgb(0.86, 0.92, 0.96),
    });
    page.drawText(`SECTION 0${i + 1} / 04`, {
      x: 478,
      y: 762,
      size: 9,
      font: fontMono,
      color: rgb(0.35, 0.82, 0.92),
    });

    // High-resolution photographic-style hero JPEG (~650-800 KB each at Q98!)
    const heroCanvas = renderHeroPhotoCanvas(1920, 1080, palettes[i], i + 1);
    const heroJpg = await canvasToBytes(heroCanvas, 'image/jpeg', 0.98);
    const embeddedHero = await doc.embedJpg(heroJpg);
    page.drawImage(embeddedHero, { x: 42, y: 404, width: 528, height: 297 });

    // Crisp vector heading & selectable body text (preserved in Smart mode!)
    page.drawText(pageTitles[i], {
      x: 42,
      y: 362,
      size: 21,
      font: fontBold,
      color: rgb(0.07, 0.1, 0.16),
    });
    page.drawRectangle({ x: 42, y: 348, width: 64, height: 2.5, color: rgb(0.03, 0.65, 0.78) });

    const paragraphs = [
      'Engineered for continuous laboratory and industrial operation, the Series 4000 integrates a dual-stage',
      'anodized enclosure with calibrated optical sensors. Every assembly is pressure-tested across a 65 C',
      'operating envelope and ships with a traceable NIST calibration record.',
      '',
      'Note: In Smart compression mode, this paragraph remains crisp, selectable vector text while the',
      'high-resolution embedded artwork above is downsampled and recompressed at your target quality.',
    ];
    paragraphs.forEach((line, li) => {
      page.drawText(line, {
        x: 42,
        y: 320 - li * 16,
        size: 10.5,
        font: fontReg,
        color: rgb(0.22, 0.27, 0.35),
      });
    });

    // Specification table
    const specs: Array<[string, string, string]> = [
      ['Dynamic Range', `${118 + i * 2}.4 dB`, 'IEC 61672 Class 1'],
      ['Sampling Rate', `${48 * (i + 1)} kHz`, '24-bit synchronous'],
      ['Thermal Drift', `±0.0${2 + i} %/°C`, '-10°C to +55°C'],
      ['Enclosure Rating', 'IP66 / NEMA 4X', '6061-T6 aluminum'],
      ['Supply Voltage', '12 – 48 V DC', 'Isolated dual input'],
    ];

    page.drawRectangle({ x: 42, y: 184, width: 528, height: 22, color: rgb(0.11, 0.15, 0.22) });
    page.drawText('PARAMETER', { x: 54, y: 191, size: 8.5, font: fontMono, color: rgb(0.9, 0.94, 0.98) });
    page.drawText('MEASURED VALUE', { x: 240, y: 191, size: 8.5, font: fontMono, color: rgb(0.9, 0.94, 0.98) });
    page.drawText('STANDARD / NOTE', { x: 400, y: 191, size: 8.5, font: fontMono, color: rgb(0.9, 0.94, 0.98) });

    specs.forEach(([k, v, n], row) => {
      const y = 160 - row * 24;
      if (row % 2 === 0) {
        page.drawRectangle({ x: 42, y: y - 5, width: 528, height: 24, color: rgb(0.94, 0.96, 0.98) });
      }
      page.drawText(k, { x: 54, y: y + 3, size: 9.5, font: fontBold, color: rgb(0.14, 0.18, 0.26) });
      page.drawText(v, { x: 240, y: y + 3, size: 9.5, font: fontMono, color: rgb(0.03, 0.5, 0.62) });
      page.drawText(n, { x: 400, y: y + 3, size: 9, font: fontReg, color: rgb(0.32, 0.38, 0.46) });
    });

    page.drawText(`Document ID: NS-4000-2026-REV${i + 1}`, {
      x: 42,
      y: 28,
      size: 8,
      font: fontMono,
      color: rgb(0.45, 0.5, 0.58),
    });
    page.drawText(`Page ${i + 1} of 4`, {
      x: 520,
      y: 28,
      size: 8,
      font: fontMono,
      color: rgb(0.45, 0.5, 0.58),
    });
  }

  return doc.save({ useObjectStreams: false });
}

async function generateReportSample(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('Q4 2025 Consolidated Financial & Operations Report');
  doc.setAuthor('Finance & Accounting Division');
  doc.setSubject('Quarterly revenue breakdown, margin trends, and approval sign-off');
  doc.setKeywords(['finance', 'quarterly', 'report', 'internal']);
  doc.setCreator('Enterprise Report Builder 9.4');
  doc.setProducer('Uncompressed PDF Writer');
  doc.setCreationDate(new Date('2026-01-12T08:00:00Z'));
  doc.setModificationDate(new Date('2026-01-15T17:45:00Z'));
  attachDummyXmpMetadata(doc, 'Q4 2025 Consolidated Financial Report', 'Finance & Accounting Division');

  const fontBold = await doc.embedFont(StandardFonts.HelveticaBold);
  const fontReg = await doc.embedFont(StandardFonts.Helvetica);
  const fontMono = await doc.embedFont(StandardFonts.Courier);

  // Create a shared high-res header banner and intentionally embed it SEPARATELY on each page
  // to simulate badly exported corporate PDFs with duplicate image streams!
  const bannerCanvas = renderHeroPhotoCanvas(1600, 320, ['#0F172A', '#1E3A5F', '#0C4A6E', 'rgba(56,189,248,0.4)'], 9);
  const bannerBytes = await canvasToBytes(bannerCanvas, 'image/jpeg', 0.96);

  const quarters = [
    { name: 'Executive Revenue Summary', vals: [18.4, 21.2, 24.8, 29.6, 33.1, 38.4], lbls: ['Q3 24', 'Q4 24', 'Q1 25', 'Q2 25', 'Q3 25', 'Q4 25'] },
    { name: 'Regional Subscription Growth', vals: [14.2, 16.5, 19.1, 21.9, 25.0, 28.7], lbls: ['NA', 'EMEA', 'APAC', 'LATAM', 'ANZ', 'TOTAL'] },
    { name: 'Operating Cash Flow ($M)', vals: [4.1, 5.6, 6.2, 7.9, 9.4, 12.1], lbls: ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] },
    { name: 'Infrastructure Efficiency Index', vals: [71.0, 74.5, 78.2, 82.6, 86.1, 91.4], lbls: ['M1', 'M2', 'M3', 'M4', 'M5', 'M6'] },
    { name: 'Review Sign-Off & Governance', vals: [10.0, 11.4, 12.8, 13.5, 14.9, 16.2], lbls: ['CapEx', 'R&D', 'Cloud', 'Sec', 'Ops', 'Total'] },
  ];

  const form = doc.getForm();

  for (let i = 0; i < 5; i++) {
    const page = doc.addPage([612, 792]);
    page.drawRectangle({ x: 0, y: 0, width: 612, height: 792, color: rgb(1, 1, 1) });

    // Separate embedJpg call creates a duplicate indirect XObject stream on each page
    const dupBanner = await doc.embedJpg(bannerBytes);
    page.drawImage(dupBanner, { x: 0, y: 690, width: 612, height: 102 });

    page.drawText('MERIDIAN HOLDINGS INC. · QUARTERLY REPORT', {
      x: 40,
      y: 748,
      size: 11,
      font: fontBold,
      color: rgb(0.95, 0.98, 1),
    });
    page.drawText(quarters[i].name.toUpperCase(), {
      x: 40,
      y: 724,
      size: 15,
      font: fontBold,
      color: rgb(0.45, 0.9, 0.98),
    });

    // Embed PNG chart image on pages 1-4 (tests raw Flate bitmap -> JPEG conversion too!)
    if (i < 4) {
      const chartCanvas = renderBarChartCanvas(1280, 640, quarters[i].name, quarters[i].vals, quarters[i].lbls);
      const chartPng = await canvasToBytes(chartCanvas, 'image/png');
      const embeddedChart = await doc.embedPng(chartPng);
      page.drawImage(embeddedChart, { x: 40, y: 382, width: 532, height: 266 });

      page.drawText('Key Performance Notes', {
        x: 40,
        y: 344,
        size: 13,
        font: fontBold,
        color: rgb(0.08, 0.12, 0.2),
      });
      const notes = [
        `• Recurring revenue rose ${(14.2 + i * 2.3).toFixed(1)}% year-over-year driven by enterprise renewals.`,
        `• Gross margin expanded by ${110 + i * 25} basis points following infrastructure consolidation.`,
        '• This sample embeds a repeated banner image separately on every page so stream deduplication can merge them.',
        '• Charts are embedded as lossless PNG bitmaps to demonstrate raw bitmap-to-JPEG optimization.',
      ];
      notes.forEach((n, ni) => {
        page.drawText(n, { x: 44, y: 316 - ni * 20, size: 10, font: fontReg, color: rgb(0.24, 0.29, 0.37) });
      });

      // Add a PDF text annotation on each report page
      const annotRef = doc.context.register(
        doc.context.obj({
          Type: 'Annot',
          Subtype: 'Text',
          Rect: [540, 340, 562, 362],
          Contents: PDFString.of(`Reviewer note on page ${i + 1}: figures verified against ledger.`),
          Name: 'Comment',
          T: PDFString.of('Internal Audit'),
          C: [0.02, 0.71, 0.83],
        })
      );
      page.node.set(PDFName.of('Annots'), doc.context.obj([annotRef]));
    } else {
      // Page 5: Interactive AcroForm approval fields (can be flattened via "Flatten form fields"!)
      page.drawText('Executive Approval & Sign-Off Form', {
        x: 40,
        y: 636,
        size: 16,
        font: fontBold,
        color: rgb(0.08, 0.12, 0.2),
      });
      page.drawText('Enable "Flatten form fields" in Cleanup settings to convert these fields into static content.', {
        x: 40,
        y: 614,
        size: 10,
        font: fontReg,
        color: rgb(0.35, 0.4, 0.48),
      });

      const reviewerField = form.createTextField('reviewer_name');
      reviewerField.setText('Claire Henderson, VP Finance');
      page.drawText('Prepared / Approved By:', { x: 40, y: 568, size: 10, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
      reviewerField.addToPage(page, { x: 40, y: 534, width: 320, height: 26 });

      const deptField = form.createTextField('department_code');
      deptField.setText('FIN-CORP-2025-Q4');
      page.drawText('Cost Center / Reference:', { x: 390, y: 568, size: 10, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
      deptField.addToPage(page, { x: 390, y: 534, width: 182, height: 26 });

      const notesField = form.createTextField('audit_notes');
      notesField.enableMultiline();
      notesField.setText('All quarterly balances reconciled against external audit schedule B-12. Approved for archive.');
      page.drawText('Governance Notes:', { x: 40, y: 492, size: 10, font: fontBold, color: rgb(0.15, 0.2, 0.28) });
      notesField.addToPage(page, { x: 40, y: 416, width: 532, height: 68 });

      const verifiedCheck = form.createCheckBox('audit_verified');
      verifiedCheck.check();
      verifiedCheck.addToPage(page, { x: 40, y: 374, width: 16, height: 16 });
      page.drawText('Verified accuracy of consolidated balance sheet and cash flow statement', {
        x: 66,
        y: 378,
        size: 10,
        font: fontReg,
        color: rgb(0.15, 0.2, 0.28),
      });
    }

    page.drawLine({ start: { x: 40, y: 48 }, end: { x: 572, y: 48 }, thickness: 0.75, color: rgb(0.82, 0.86, 0.9) });
    page.drawText('CONFIDENTIAL · INTERNAL DISTRIBUTION', { x: 40, y: 30, size: 8, font: fontMono, color: rgb(0.48, 0.54, 0.62) });
    page.drawText(`Page ${i + 1} / 5`, { x: 524, y: 30, size: 8, font: fontMono, color: rgb(0.48, 0.54, 0.62) });
  }

  return doc.save({ useObjectStreams: false });
}

async function generateScannedSample(): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  doc.setTitle('Master Services Agreement — Scanned Copy');
  doc.setAuthor('Office Multifunction Scanner');
  doc.setCreator('Flatbed Scan Utility 3.1 (300 DPI Color)');
  doc.setProducer('Raw Scan-to-PDF Engine');
  doc.setCreationDate(new Date('2026-02-01T14:22:00Z'));

  const clauseSets = [
    [
      '1. SCOPE OF SERVICES. Provider agrees to perform the technical consulting, software',
      '   architecture, and integration services described in each executed Statement of Work.',
      '2. TERM AND RENEWAL. This Agreement commences on the Effective Date and remains in',
      '   effect for twelve (12) months unless terminated earlier pursuant to Section 9.',
      '3. COMPENSATION. Client shall pay undisputed invoices within thirty (30) calendar days',
      '   of receipt via electronic transfer to the designated corporate treasury account.',
      '4. CONFIDENTIALITY. Both parties shall safeguard proprietary source code, financial',
      '   forecasts, customer records, and security documentation using reasonable care.',
      '5. INTELLECTUAL PROPERTY. Upon full payment of applicable fees, deliverable rights',
      '   transfer in accordance with the licensing schedule set forth in Exhibit A.',
    ],
    [
      '6. DATA SECURITY & PRIVACY. Provider maintains industry-standard encryption in transit',
      '   and at rest, role-based access controls, and annual third-party vulnerability testing.',
      '7. SERVICE LEVELS. Production infrastructure managed under this Agreement targets',
      '   99.95% monthly uptime measured across external monitoring regions.',
      '8. LIMITATION OF LIABILITY. Neither party shall be liable for indirect, incidental, or',
      '   consequential damages except arising from breach of confidentiality obligations.',
      '9. TERMINATION. Either party may terminate for convenience with forty-five (45) days',
      '   written notice, paying pro-rata fees for accepted milestones completed to date.',
      '10. GOVERNING LAW. This Agreement is governed by the laws of the State of Delaware.',
    ],
    [
      '11. ENTIRE AGREEMENT. This Agreement, together with all attached Exhibits and Statements',
      '    of Work, constitutes the entire understanding between Client and Provider.',
      '12. COUNTERPARTS. Electronic and scanned signatures carry full legal force and effect.',
      '',
      'IN WITNESS WHEREOF, the authorized representatives have executed this Agreement as of',
      'the Effective Date noted above.',
      '',
      'CLIENT: Meridian Holdings Inc.                 PROVIDER: Northstar Systems LLC',
      'Signed: _____________________________          Signed: _____________________________',
      'Date:   February 1, 2026                       Date:   February 1, 2026',
    ],
  ];

  // High-resolution simulated scanned paper bitmaps (~1700x2200 -> ~1.0-1.2 MB JPEG each at Q97)
  const w = 1650;
  const h = 2135;

  for (let i = 0; i < 3; i++) {
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;

    // Slightly warm unevenly lit flatbed scanner background
    const bg = ctx.createLinearGradient(0, 0, w, h);
    bg.addColorStop(0, '#F5F2EB');
    bg.addColorStop(0.5, '#F9F7F2');
    bg.addColorStop(1, '#EFEBE0');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle scanner paper grain
    const imgData = ctx.getImageData(0, 0, w, h);
    const d = imgData.data;
    let seed = (i + 1) * 777777;
    for (let p = 0; p < d.length; p += 4) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const g = ((seed >>> 24) & 23) - 11;
      d[p] = Math.max(0, Math.min(255, d[p] + g));
      d[p + 1] = Math.max(0, Math.min(255, d[p + 1] + g));
      d[p + 2] = Math.max(0, Math.min(255, d[p + 2] + g));
    }
    ctx.putImageData(imgData, 0, 0);

    // Slight realistic scanner skew
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.rotate((i % 2 === 0 ? 1 : -1) * 0.0045);
    ctx.translate(-w / 2, -h / 2);

    // Document border & header
    ctx.strokeStyle = '#334155';
    ctx.lineWidth = 3;
    ctx.strokeRect(120, 120, w - 240, h - 240);

    ctx.fillStyle = '#1E293B';
    ctx.font = '700 46px Georgia, serif';
    ctx.fillText('MASTER SERVICES AGREEMENT', 180, 240);

    ctx.font = '400 24px monospace';
    ctx.fillStyle = '#475569';
    ctx.fillText(`REF: MSA-2026-0418   |   SCANNED AT 300 DPI   |   PAGE ${i + 1} OF 3`, 180, 290);

    ctx.strokeStyle = '#64748B';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(180, 322);
    ctx.lineTo(w - 180, 322);
    ctx.stroke();

    // Clauses repeated twice nicely down the sheet with spacing
    ctx.fillStyle = '#18181B';
    ctx.font = '400 27px monospace';
    let y = 415;
    for (const line of clauseSets[i]) {
      ctx.fillText(line, 180, y);
      y += 58;
    }

    // Secondary reference table
    y += 90;
    ctx.strokeStyle = '#475569';
    ctx.lineWidth = 2;
    ctx.strokeRect(180, y, w - 360, 420);
    ctx.fillStyle = 'rgba(30, 41, 59, 0.08)';
    ctx.fillRect(180, y, w - 360, 68);
    ctx.fillStyle = '#0F172A';
    ctx.font = '700 24px monospace';
    ctx.fillText('EXHIBIT SCHEDULE ITEM', 210, y + 43);
    ctx.fillText('REFERENCE CODE', 880, y + 43);
    ctx.fillText('STATUS', 1240, y + 43);

    const rows = [
      ['Security Addendum', 'EXH-SEC-01', 'ATTACHED'],
      ['Service Level Schedule', 'EXH-SLA-02', 'ATTACHED'],
      ['Fee & Billing Matrix', 'EXH-FEE-03', 'VERIFIED'],
      ['Data Processing Terms', 'EXH-DPA-04', 'SIGNED'],
    ];
    ctx.font = '400 24px monospace';
    rows.forEach(([item, code, st], rIdx) => {
      const ry = y + 68 + rIdx * 86;
      ctx.beginPath();
      ctx.moveTo(180, ry);
      ctx.lineTo(w - 180, ry);
      ctx.stroke();
      ctx.fillStyle = '#1E293B';
      ctx.fillText(item, 210, ry + 52);
      ctx.fillText(code, 880, ry + 52);
      ctx.fillStyle = '#0F766E';
      ctx.fillText(st, 1240, ry + 52);
    });

    // Authentic rubber stamp mark (great when comparing Original vs Grayscale vs Monochrome!)
    ctx.save();
    ctx.translate(1220, 1780);
    ctx.rotate(-0.18);
    ctx.strokeStyle = 'rgba(185, 28, 28, 0.72)';
    ctx.lineWidth = 6;
    ctx.strokeRect(-180, -56, 360, 112);
    ctx.strokeRect(-170, -46, 340, 92);
    ctx.fillStyle = 'rgba(185, 28, 28, 0.78)';
    ctx.font = '700 38px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RECEIVED COPY', 0, 2);
    ctx.font = '600 20px monospace';
    ctx.fillText('2026-02-01 · LEGAL', 0, 32);
    ctx.restore();

    ctx.restore();

    const jpgBytes = await canvasToBytes(canvas, 'image/jpeg', 0.96);
    const img = await doc.embedJpg(jpgBytes);
    const page = doc.addPage([612, 792]);
    page.drawImage(img, { x: 0, y: 0, width: 612, height: 792 });
  }

  return doc.save({ useObjectStreams: false });
}

export async function generateSamplePdf(kind: SamplePdfKind): Promise<{ filename: string; bytes: Uint8Array }> {
  const meta = SAMPLE_PDFS.find((s) => s.kind === kind)!;
  let bytes: Uint8Array;
  if (kind === 'brochure') bytes = await generateBrochureSample();
  else if (kind === 'report') bytes = await generateReportSample();
  else bytes = await generateScannedSample();
  return { filename: meta.filename, bytes };
}
