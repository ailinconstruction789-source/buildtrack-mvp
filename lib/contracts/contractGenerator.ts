import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import PizZip from 'pizzip';
import Docxtemplater from 'docxtemplater';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import type { ContractLayoutWarning, ContractTemplateVariables } from '@/types/contracts';
import {
  buildContractPrintHtml,
  getMasterDocxTemplateBuffer,
} from './contractTemplate';

export interface GeneratedFileResult {
  buffer: Buffer;
  sha256: string;
}

export interface GeneratedPdfResult extends GeneratedFileResult {
  pageCount: number;
  warnings: ContractLayoutWarning[];
}

export interface AttachmentBufferInput {
  title: string;
  category: string;
  deedNumber?: string | null;
  mimeType: string;
  buffer: Buffer;
}

export function sha256Buffer(buffer: Buffer): string {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

/**
 * Generates a .docx file from the master contract Word template using docxtemplater.
 * Only the 18 whitelisted template variables are replaced; all locked clauses, styles,
 * margins, header logo, and footer fields stay untouched.
 */
export function generateContractDocx(vars: ContractTemplateVariables): GeneratedFileResult {
  const { buffer: templateBuf } = getMasterDocxTemplateBuffer();
  const zip = new PizZip(templateBuf);
  const doc = new Docxtemplater(zip, {
    delimiters: { start: '{{', end: '}}' },
    paragraphLoop: true,
    linebreaks: true,
    nullGetter: () => '',
  });

  doc.render({
    contract_date: vars.contract_date,
    contract_location: vars.contract_location,
    work_type_name: vars.work_type_name,
    contract_title: vars.contract_title,
    employer_prefix: vars.employer_prefix,
    employer_full_name: vars.employer_full_name,
    employer_address: vars.employer_address,
    project_name: vars.project_name,
    project_deed_numbers: vars.project_deed_numbers,
    project_address: vars.project_address,
    project_moo: vars.project_moo,
    project_subdistrict: vars.project_subdistrict,
    project_district: vars.project_district,
    project_province: vars.project_province,
    start_date: vars.start_date,
    end_date: vars.end_date,
    duration_days: vars.duration_days,
    employer_signature_name: vars.employer_signature_name,
  });

  const renderedZip = doc.getZip();
  const renderedDocXml = renderedZip.file('word/document.xml')?.asText() || '';
  if (renderedDocXml.includes('{{') || renderedDocXml.includes('}}')) {
    throw new Error('ตรวจพบตัวแปรที่ยังไม่ได้แทนค่าในเอกสารสัญญา (.docx)');
  }

  const outBuffer = renderedZip.generate({
    type: 'nodebuffer',
    compression: 'DEFLATE',
  }) as Buffer;

  return {
    buffer: outBuffer,
    sha256: sha256Buffer(outBuffer),
  };
}

/**
 * Resolves a Chromium executable path that works in both Vercel Serverless (Linux)
 * and local Windows/macOS development environments without external APIs.
 */
async function resolveChromiumLaunchOptions(): Promise<{
  executablePath?: string;
  args: string[];
}> {
  const isServerlessLinux =
    process.platform === 'linux' && (Boolean(process.env.VERCEL) || Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME));

  if (isServerlessLinux) {
    const chromium = (await import('@sparticuz/chromium')).default;
    const executablePath = await chromium.executablePath();
    return {
      executablePath,
      args: chromium.args,
    };
  }

  // Local Windows / macOS / standard Linux: prefer Playwright bundled Chromium or system Chrome/Edge
  const localCandidates: string[] = [];
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    localCandidates.push(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH);
  }
  if (process.platform === 'win32') {
    const localAppData = process.env.LOCALAPPDATA || '';
    if (localAppData) {
      const pwDir = path.join(localAppData, 'ms-playwright');
      if (fs.existsSync(pwDir)) {
        const dirs = fs.readdirSync(pwDir).filter((d) => d.startsWith('chromium-')).sort().reverse();
        for (const d of dirs) {
          localCandidates.push(path.join(pwDir, d, 'chrome-win64', 'chrome.exe'));
          localCandidates.push(path.join(pwDir, d, 'chrome-win', 'chrome.exe'));
        }
      }
    }
    localCandidates.push(
      'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
      'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
      'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe'
    );
  } else if (process.platform === 'darwin') {
    localCandidates.push(
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge'
    );
  } else {
    localCandidates.push('/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome');
  }

  const found = localCandidates.find((p) => p && fs.existsSync(p));
  return {
    executablePath: found,
    args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'],
  };
}

export function analyzeContractFieldWarnings(vars: ContractTemplateVariables): ContractLayoutWarning[] {
  const warnings: ContractLayoutWarning[] = [];
  if (vars.employer_signature_name.length > 52) {
    warnings.push({
      code: 'LONG_FIELD',
      severity: 'warning',
      message: `ชื่อผู้รับจ้างในช่องลงนามมีความยาว ${vars.employer_signature_name.length} ตัวอักษร กรุณาตรวจสอบการจัดวางในตัวอย่าง PDF ก่อนยืนยัน`,
    });
  }
  if (vars.employer_address.length > 130) {
    warnings.push({
      code: 'LONG_FIELD',
      severity: 'warning',
      message: `ที่อยู่นายจ้างมีความยาว ${vars.employer_address.length} ตัวอักษร อาจทำให้ย่อหน้าคู่สัญญายาวขึ้น กรุณาตรวจสอบตัวอย่าง PDF`,
    });
  }
  const clause1Loc = [
    vars.project_name,
    vars.project_deed_numbers,
    vars.project_address,
    vars.project_moo,
    vars.project_subdistrict,
    vars.project_district,
    vars.project_province,
  ]
    .filter(Boolean)
    .join(' ');
  if (clause1Loc.length > 170) {
    warnings.push({
      code: 'LONG_FIELD',
      severity: 'warning',
      message: `รายละเอียดโครงการและเลขโฉนดมีความยาว ${clause1Loc.length} ตัวอักษร กรุณาตรวจสอบการตัดหน้าในข้อ 1–4`,
    });
  }
  return warnings;
}

/**
 * Renders the 17-clause contract to a print-ready A4 PDF using In-Process Headless Chromium
 * with embedded Thai Sarabun fonts and exact margins/header/footer matching the master Word doc.
 */
export async function generateContractPdf(
  vars: ContractTemplateVariables
): Promise<GeneratedPdfResult> {
  const { html, headerTemplate, footerTemplate } = buildContractPrintHtml(vars);
  const warnings = analyzeContractFieldWarnings(vars);

  const { chromium } = await import('playwright-core');
  const launchOpts = await resolveChromiumLaunchOptions();
  const browser = await chromium.launch({
    headless: true,
    executablePath: launchOpts.executablePath,
    args: launchOpts.args,
  });

  try {
    const page = await browser.newPage({ viewport: { width: 794, height: 1123 } });
    await page.setContent(html, { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);

    const pdfUint8 = await page.pdf({
      format: 'A4',
      printBackground: true,
      displayHeaderFooter: true,
      headerTemplate,
      footerTemplate,
      margin: {
        top: '30.8mm',
        right: '22.7mm',
        bottom: '25.4mm',
        left: '25.4mm',
      },
      preferCSSPageSize: false,
    });

    const buffer = Buffer.from(pdfUint8);
    const pdfDoc = await PDFDocument.load(new Uint8Array(buffer));
    const pageCount = pdfDoc.getPageCount();

    if (pageCount > 3) {
      warnings.push({
        code: 'PAGE_OVERFLOW',
        severity: 'warning',
        message: `เอกสารสัญญามีจำนวน ${pageCount} หน้า (ต้นฉบับมาตรฐาน 3 หน้า) เนื่องจากข้อมูลบางส่วนยาวกว่าปกติ กรุณาตรวจสอบตัวอย่างทุกหน้าก่อนยืนยัน`,
      });
    }

    return {
      buffer,
      sha256: sha256Buffer(buffer),
      pageCount,
      warnings,
    };
  } finally {
    await browser.close();
  }
}

const A4_PORTRAIT: [number, number] = [595.28, 841.89];
const A4_LANDSCAPE: [number, number] = [841.89, 595.28];
const IMAGE_PAGE_MARGIN = 28; // ~10mm clean margin around deed/plan scans

/**
 * Bundles the generated contract PDF with selected project documents (PDF/JPG/PNG).
 * Attachments always start on a new page AFTER the contract's final page without
 * altering the contract pages or their numbering.
 */
export async function bundleContractWithAttachments(
  contractPdfBuffer: Buffer,
  attachments: AttachmentBufferInput[]
): Promise<{ buffer: Buffer; sha256: string; totalPages: number }> {
  const merged = await PDFDocument.load(new Uint8Array(contractPdfBuffer));

  for (const att of attachments) {
    const mime = (att.mimeType || '').toLowerCase();

    if (mime === 'application/pdf') {
      const srcPdf = await PDFDocument.load(new Uint8Array(att.buffer), { ignoreEncryption: true });
      const copiedPages = await merged.copyPages(srcPdf, srcPdf.getPageIndices());
      for (const p of copiedPages) {
        merged.addPage(p);
      }
      continue;
    }

    if (mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/png') {
      // Auto-orient EXIF from mobile camera uploads and normalize to clean JPEG/PNG
      const normalized = await sharp(att.buffer).rotate().jpeg({ quality: 90 }).toBuffer();
      const meta = await sharp(normalized).metadata();
      const imgW = meta.width || 1000;
      const imgH = meta.height || 1414;
      const isLandscape = imgW > imgH;

      const [pageW, pageH] = isLandscape ? A4_LANDSCAPE : A4_PORTRAIT;
      const page = merged.addPage([pageW, pageH]);
      const embeddedImg = await merged.embedJpg(normalized);

      const maxW = pageW - IMAGE_PAGE_MARGIN * 2;
      const maxH = pageH - IMAGE_PAGE_MARGIN * 2;
      const scale = Math.min(maxW / imgW, maxH / imgH);
      const drawW = imgW * scale;
      const drawH = imgH * scale;
      const x = (pageW - drawW) / 2;
      const y = (pageH - drawH) / 2;

      page.drawImage(embeddedImg, { x, y, width: drawW, height: drawH });
    }
  }

  const outUint8 = await merged.save();
  const buffer = Buffer.from(outUint8);
  return {
    buffer,
    sha256: sha256Buffer(buffer),
    totalPages: merged.getPageCount(),
  };
}
