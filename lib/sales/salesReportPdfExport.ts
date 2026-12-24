export type SalesReportPdfKind = 'booking' | 'transfer';

export interface SalesReportPdfRow {
  id: string;
  dateIso: string | null;
  sortTimestamp: number;
  monthLabel: string;
  dateLabel: string;
  project: string;
  plot: string;
  customerName: string;
  landAppraisalPrice: number;
  salePrice: number;
  statusLabel?: string;
}

export interface SalesReportPdfDataset {
  kind: SalesReportPdfKind;
  year: string;
  yearBuddhistLabel: string;
  projectName: string;
  rows: SalesReportPdfRow[];
  totalCount: number;
  totalAppraisalValue: number;
  totalSaleValue: number;
}

const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.',
];

function parseDateParts(dateStr?: string | null): { year: number; month: number; day: number; timestamp: number } | null {
  if (!dateStr) return null;
  const isoMatch = String(dateStr).trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (year > 1900 && month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return { year, month, day, timestamp: Date.UTC(year, month - 1, day) };
    }
  }
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  return {
    year: d.getFullYear(),
    month: d.getMonth() + 1,
    day: d.getDate(),
    timestamp: Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()),
  };
}

function formatThaiMonthShort(parts: { year: number; month: number } | null): string {
  if (!parts) return 'ไม่ระบุ';
  return `${THAI_MONTHS_SHORT[parts.month - 1]} ${parts.year + 543}`;
}

function formatThaiDateSlash(parts: { year: number; month: number; day: number } | null): string {
  if (!parts) return '-';
  return `${parts.day}/${parts.month}/${parts.year + 543}`;
}

function formatThb(value: number): string {
  return new Intl.NumberFormat('th-TH', {
    style: 'currency',
    currency: 'THB',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(Number(value) || 0);
}

export function escapeReportHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function buildFlatSalesReportDataset(params: {
  kind: SalesReportPdfKind;
  year: string;
  projectName: string;
  grouped: Record<string, { items: any[]; totalValue: number; totalAppraisalValue: number; count: number }>;
  resolveStatusLabel?: (status: string) => string;
}): SalesReportPdfDataset {
  const { kind, year, projectName, grouped, resolveStatusLabel } = params;
  const matchingKeys = Object.keys(grouped).filter(k =>
    (k === 'Unknown' ? 'Unknown' : k.split('-')[0]) === year
  );

  const flatRows: SalesReportPdfRow[] = [];

  for (const key of matchingKeys) {
    const bucket = grouped[key];
    if (!bucket || !Array.isArray(bucket.items)) continue;
    for (const lead of bucket.items) {
      const rawDate = kind === 'transfer' ? (lead.actualTransferDate || null) : (lead.bookingDate || null);
      const parts = parseDateParts(rawDate);
      const fallbackParts = !parts && key !== 'Unknown' ? parseDateParts(`${key}-01`) : null;
      const effectiveMonthParts = parts || fallbackParts;

      flatRows.push({
        id: String(lead.id ?? `${key}-${flatRows.length}`),
        dateIso: rawDate ? String(rawDate) : null,
        sortTimestamp: parts ? parts.timestamp : (fallbackParts ? fallbackParts.timestamp : Number.MAX_SAFE_INTEGER),
        monthLabel: formatThaiMonthShort(effectiveMonthParts),
        dateLabel: formatThaiDateSlash(parts),
        project: String(lead.project || (projectName === 'ทุกโครงการ' ? 'ไม่ระบุ' : projectName)),
        plot: String(lead.plot || '-'),
        customerName: String(lead.name || '-'),
        landAppraisalPrice: Number(lead.landAppraisalPrice || 0),
        salePrice: Number(lead.salePrice || 0),
        statusLabel: kind === 'booking'
          ? (resolveStatusLabel ? resolveStatusLabel(lead.status) : String(lead.status || '-'))
          : undefined,
      });
    }
  }

  // Sort chronologically from start of year (Jan -> Dec), then by project and plot naturally
  flatRows.sort((a, b) => {
    if (a.sortTimestamp !== b.sortTimestamp) {
      return a.sortTimestamp - b.sortTimestamp;
    }
    const projDiff = a.project.localeCompare(b.project, 'th', { numeric: true, sensitivity: 'base' });
    if (projDiff !== 0) return projDiff;
    return a.plot.localeCompare(b.plot, 'th', { numeric: true, sensitivity: 'base' });
  });

  const totalAppraisalValue = flatRows.reduce((sum, r) => sum + r.landAppraisalPrice, 0);
  const totalSaleValue = flatRows.reduce((sum, r) => sum + r.salePrice, 0);
  const yearBuddhistLabel = year === 'Unknown' ? 'ไม่ระบุปี' : String(parseInt(year, 10) + 543);

  return {
    kind,
    year,
    yearBuddhistLabel,
    projectName,
    rows: flatRows,
    totalCount: flatRows.length,
    totalAppraisalValue,
    totalSaleValue,
  };
}

export function buildSalesReportPrintHtml(
  dataset: SalesReportPdfDataset,
  printedAt: Date = new Date()
): string {
  const isTransfer = dataset.kind === 'transfer';
  const reportTitle = isTransfer
    ? `รายงานสรุปยอดโอนกรรมสิทธิ์ ประจำปี ${dataset.yearBuddhistLabel}`
    : `รายงานสรุปยอดจอง ประจำปี ${dataset.yearBuddhistLabel}`;
  const docTitle = isTransfer
    ? `รายงานสรุปยอดโอน_ปี${dataset.yearBuddhistLabel}_${dataset.projectName}`
    : `รายงานสรุปยอดจอง_ปี${dataset.yearBuddhistLabel}_${dataset.projectName}`;
  const accentColor = isTransfer ? '#059669' : '#1d4ed8';
  const accentLightBg = isTransfer ? '#ecfdf5' : '#eff6ff';
  const accentBorder = isTransfer ? '#a7f3d0' : '#bfdbfe';
  const monthColHeader = isTransfer ? 'เดือนที่โอน' : 'เดือนที่จอง';
  const dateColHeader = isTransfer ? 'วันที่โอน' : 'วันที่จอง';
  const countLabel = isTransfer ? 'จำนวนที่โอนทั้งหมด' : 'จำนวนที่จองทั้งหมด';
  const appraisalLabel = isTransfer ? 'ยอดโอน ท.ด. (ประเมิน) รวม' : 'ยอดขาย ท.ด. (ประเมิน) รวม';

  const printedDateStr = printedAt.toLocaleDateString('th-TH', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });

  const rowsHtml = dataset.rows
    .map((row, idx) => {
      const appraisalText = row.landAppraisalPrice > 0 ? formatThb(row.landAppraisalPrice) : '-';
      const saleText = formatThb(row.salePrice);
      return `
        <tr>
          <td class="col-center col-muted">${idx + 1}</td>
          <td class="col-nowrap col-month"><span class="month-pill">${escapeReportHtml(row.monthLabel)}</span></td>
          <td class="col-nowrap">${escapeReportHtml(row.dateLabel)}</td>
          <td class="col-bold">${escapeReportHtml(row.project)}</td>
          <td class="col-center"><span class="plot-pill">${escapeReportHtml(row.plot)}</span></td>
          <td>${escapeReportHtml(row.customerName)}</td>
          <td class="col-right col-appraisal">${escapeReportHtml(appraisalText)}</td>
          <td class="col-right col-sale">${escapeReportHtml(saleText)}</td>
          ${!isTransfer ? `<td class="col-center col-nowrap"><span class="status-pill">${escapeReportHtml(row.statusLabel || '-')}</span></td>` : ''}
        </tr>
      `;
    })
    .join('');

  return `<!DOCTYPE html>
<html lang="th">
<head>
  <meta charset="utf-8" />
  <title>${escapeReportHtml(docTitle)}</title>
  <link rel="preconnect" href="https://fonts.googleapis.com" />
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
  <link href="https://fonts.googleapis.com/css2?family=Noto+Sans+Thai:wght@400;600;700;800&display=swap" rel="stylesheet" />
  <style>
    @page {
      size: A4 landscape;
      margin: 12mm 10mm;
    }
    * {
      box-sizing: border-box;
    }
    body {
      margin: 0;
      padding: 0;
      font-family: "Noto Sans Thai", "Sarabun", "Tahoma", -apple-system, BlinkMacSystemFont, sans-serif;
      color: #0f172a;
      background: #ffffff;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
      font-size: 11px;
      line-height: 1.4;
    }
    .report-header {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      border-bottom: 2px solid ${accentColor};
      padding-bottom: 10px;
      margin-bottom: 12px;
      gap: 16px;
    }
    .company-name {
      font-size: 10px;
      font-weight: 700;
      letter-spacing: 0.08em;
      color: #64748b;
      text-transform: uppercase;
      margin-bottom: 2px;
    }
    .report-title {
      font-size: 18px;
      font-weight: 800;
      color: #0f172a;
      margin: 0;
    }
    .report-subtitle {
      font-size: 11px;
      color: #475569;
      margin-top: 3px;
    }
    .report-meta {
      text-align: right;
      font-size: 10.5px;
      color: #475569;
      white-space: nowrap;
    }
    .summary-grid {
      display: grid;
      grid-template-columns: repeat(3, 1fr);
      gap: 10px;
      margin-bottom: 14px;
    }
    .summary-card {
      border: 1px solid ${accentBorder};
      background: ${accentLightBg};
      border-radius: 8px;
      padding: 8px 12px;
    }
    .summary-label {
      font-size: 10px;
      font-weight: 600;
      color: #475569;
    }
    .summary-value {
      font-size: 16px;
      font-weight: 800;
      margin-top: 2px;
      color: #0f172a;
    }
    .summary-value.appraisal { color: #e11d48; }
    .summary-value.sale { color: ${accentColor}; }
    table {
      width: 100%;
      border-collapse: collapse;
      border: 1px solid #cbd5e1;
    }
    thead {
      display: table-header-group;
    }
    tfoot {
      display: table-row-group;
    }
    th {
      background: #f1f5f9;
      color: #334155;
      font-weight: 700;
      font-size: 10.5px;
      padding: 7px 8px;
      border-bottom: 1.5px solid #94a3b8;
      border-right: 1px solid #e2e8f0;
      text-align: left;
      white-space: nowrap;
    }
    th:last-child, td:last-child {
      border-right: none;
    }
    td {
      padding: 6px 8px;
      border-bottom: 1px solid #e2e8f0;
      border-right: 1px solid #f1f5f9;
      vertical-align: middle;
    }
    tbody tr:nth-child(even) {
      background: #f8fafc;
    }
    tr {
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .col-center { text-align: center; }
    .col-right { text-align: right; font-variant-numeric: tabular-nums; }
    .col-nowrap { white-space: nowrap; }
    .col-muted { color: #64748b; }
    .col-bold { font-weight: 700; color: #0f172a; }
    .col-appraisal { font-weight: 700; color: #e11d48; white-space: nowrap; }
    .col-sale { font-weight: 700; color: ${accentColor}; white-space: nowrap; }
    .month-pill {
      display: inline-block;
      background: ${accentLightBg};
      color: ${accentColor};
      border: 1px solid ${accentBorder};
      border-radius: 999px;
      padding: 1px 7px;
      font-size: 10px;
      font-weight: 700;
    }
    .plot-pill {
      display: inline-block;
      background: #f1f5f9;
      color: #334155;
      border-radius: 4px;
      padding: 1px 6px;
      font-size: 10px;
      font-weight: 700;
    }
    .status-pill {
      display: inline-block;
      background: #f1f5f9;
      color: #334155;
      border-radius: 4px;
      padding: 1px 6px;
      font-size: 9.5px;
      font-weight: 700;
    }
    tfoot td {
      background: ${accentLightBg};
      border-top: 2px solid ${accentColor};
      font-weight: 800;
      padding: 8px;
      font-size: 11.5px;
    }
  </style>
</head>
<body>
  <div class="report-header">
    <div>
      <div class="company-name">SOMSAMAI PROPERTY COMPANY LIMITED</div>
      <h1 class="report-title">${escapeReportHtml(reportTitle)}</h1>
      <div class="report-subtitle">โครงการ: ${escapeReportHtml(dataset.projectName)} • รวมทุกรายการตลอดปี (เรียงจากต้นปี ม.ค. – ธ.ค.)</div>
    </div>
    <div class="report-meta">
      <div><strong>วันที่พิมพ์รายงาน:</strong> ${escapeReportHtml(printedDateStr)}</div>
      <div><strong>จำนวนรายการ:</strong> ${dataset.totalCount} ยูนิต</div>
    </div>
  </div>

  <div class="summary-grid">
    <div class="summary-card">
      <div class="summary-label">${escapeReportHtml(countLabel)}</div>
      <div class="summary-value">${dataset.totalCount.toLocaleString('th-TH')} ยูนิต</div>
    </div>
    <div class="summary-card">
      <div class="summary-label">${escapeReportHtml(appraisalLabel)}</div>
      <div class="summary-value appraisal">${escapeReportHtml(formatThb(dataset.totalAppraisalValue))}</div>
    </div>
    <div class="summary-card">
      <div class="summary-label">มูลค่าราคาขายรวม</div>
      <div class="summary-value sale">${escapeReportHtml(formatThb(dataset.totalSaleValue))}</div>
    </div>
  </div>

  <table>
    <thead>
      <tr>
        <th class="col-center" style="width: 38px;">ลำดับ</th>
        <th style="width: 82px;">${escapeReportHtml(monthColHeader)}</th>
        <th style="width: 82px;">${escapeReportHtml(dateColHeader)}</th>
        <th>โครงการ</th>
        <th class="col-center" style="width: 68px;">รหัสแปลง</th>
        <th>ลูกค้า</th>
        <th class="col-right" style="width: 108px;">ราคา ท.ด.</th>
        <th class="col-right" style="width: 108px;">ราคาขาย</th>
        ${!isTransfer ? '<th class="col-center" style="width: 96px;">สถานะ</th>' : ''}
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="6" class="col-right">รวมทั้งหมด (${dataset.totalCount.toLocaleString('th-TH')} ยูนิต)</td>
        <td class="col-right col-appraisal">${escapeReportHtml(formatThb(dataset.totalAppraisalValue))}</td>
        <td class="col-right col-sale">${escapeReportHtml(formatThb(dataset.totalSaleValue))}</td>
        ${!isTransfer ? '<td></td>' : ''}
      </tr>
    </tfoot>
  </table>
</body>
</html>`;
}

export function exportSalesReportPdf(dataset: SalesReportPdfDataset): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (dataset.rows.length === 0) return false;

  const html = buildSalesReportPrintHtml(dataset);
  const pdfTitle = dataset.kind === 'transfer'
    ? `รายงานสรุปยอดโอน_ปี${dataset.yearBuddhistLabel}_${dataset.projectName}`
    : `รายงานสรุปยอดจอง_ปี${dataset.yearBuddhistLabel}_${dataset.projectName}`;

  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.position = 'fixed';
  iframe.style.right = '0';
  iframe.style.bottom = '0';
  iframe.style.width = '0';
  iframe.style.height = '0';
  iframe.style.border = '0';
  iframe.style.visibility = 'hidden';
  document.body.appendChild(iframe);

  const frameWin = iframe.contentWindow;
  const frameDoc = iframe.contentDocument || frameWin?.document;
  if (!frameWin || !frameDoc) {
    iframe.remove();
    return false;
  }

  frameDoc.open();
  frameDoc.write(html);
  frameDoc.close();

  let cleanedUp = false;
  const previousParentTitle = document.title;
  const cleanupFrame = () => {
    if (cleanedUp) return;
    cleanedUp = true;
    document.title = previousParentTitle;
    if (iframe.parentNode) {
      iframe.parentNode.removeChild(iframe);
    }
  };

  const triggerPrint = () => {
    try {
      document.title = pdfTitle;
      frameWin.focus();
      frameWin.addEventListener?.('afterprint', cleanupFrame, { once: true });
      frameWin.print();
    } finally {
      // Fallback cleanup in case afterprint does not fire in some browsers
      window.setTimeout(cleanupFrame, 1500);
    }
  };

  const fontsReady = (frameDoc as Document & { fonts?: { ready?: Promise<unknown> } }).fonts?.ready;
  if (fontsReady && typeof fontsReady.then === 'function') {
    fontsReady.then(() => window.setTimeout(triggerPrint, 80)).catch(() => window.setTimeout(triggerPrint, 80));
  } else {
    window.setTimeout(triggerPrint, 80);
  }

  return true;
}
