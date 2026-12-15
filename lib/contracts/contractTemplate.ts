import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { ContractTemplateVariables } from '@/types/contracts';

export const MASTER_TEMPLATE_KEY = 'buildtrack-master-17-clauses';
export const MASTER_TEMPLATE_VERSION = 1;

export const LOCKED_HIRING_COMPANY = {
  legal_name: 'บริษัท สมสมัยพร็อพเพอร์ตี้ จำกัด',
  authorized_signatory: 'นายกษิเดช  สมมิตร',
  address: 'บ้านเลขที่  51 หมู่ที่ 1 ตำบลสันทรายหลวง อำเภอสันทราย จังหวัดเชียงใหม่',
  signature_display_name: 'บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด โดยนายกษิเดช สมมิตร',
} as const;

export const MASTER_DOCX_TEMPLATE_PATH = path.join(
  process.cwd(),
  'lib',
  'contracts',
  'templates',
  'master-contract-v1.docx'
);

export const AILIN_LOGO_PATH = path.join(
  process.cwd(),
  'lib',
  'contracts',
  'templates',
  'ailin-logo.png'
);

let cachedTemplateBuffer: Buffer | null = null;
let cachedTemplateSha256: string | null = null;
let cachedLogoDataUri: string | null = null;
let cachedFontCss: string | null = null;

export function getMasterDocxTemplateBuffer(): { buffer: Buffer; sha256: string } {
  if (!cachedTemplateBuffer || !cachedTemplateSha256) {
    cachedTemplateBuffer = fs.readFileSync(MASTER_DOCX_TEMPLATE_PATH);
    cachedTemplateSha256 = crypto
      .createHash('sha256')
      .update(cachedTemplateBuffer)
      .digest('hex');
  }
  return { buffer: cachedTemplateBuffer, sha256: cachedTemplateSha256 };
}

export function getAilinLogoDataUri(): string {
  if (!cachedLogoDataUri) {
    const png = fs.readFileSync(AILIN_LOGO_PATH);
    cachedLogoDataUri = `data:image/png;base64,${png.toString('base64')}`;
  }
  return cachedLogoDataUri;
}

function loadSarabunWoff2DataUri(fileName: string): string | null {
  const full = path.join(process.cwd(), 'node_modules', '@fontsource', 'sarabun', 'files', fileName);
  if (!fs.existsSync(full)) return null;
  const buf = fs.readFileSync(full);
  return `data:font/woff2;base64,${buf.toString('base64')}`;
}

export function getEmbeddedSarabunFontCss(): string {
  if (cachedFontCss !== null) return cachedFontCss;

  const rules: string[] = [];
  const regularThai = loadSarabunWoff2DataUri('sarabun-thai-400-normal.woff2');
  const regularLatin = loadSarabunWoff2DataUri('sarabun-latin-400-normal.woff2');
  const boldThai = loadSarabunWoff2DataUri('sarabun-thai-700-normal.woff2');
  const boldLatin = loadSarabunWoff2DataUri('sarabun-latin-700-normal.woff2');

  if (regularThai) {
    rules.push(`
@font-face {
  font-family: 'ContractSarabun';
  font-style: normal;
  font-weight: 400;
  src: url('${regularThai}') format('woff2');
}`);
  }
  if (regularLatin) {
    rules.push(`
@font-face {
  font-family: 'ContractSarabunLatin';
  font-style: normal;
  font-weight: 400;
  src: url('${regularLatin}') format('woff2');
}`);
  }
  if (boldThai) {
    rules.push(`
@font-face {
  font-family: 'ContractSarabun';
  font-style: normal;
  font-weight: 700;
  src: url('${boldThai}') format('woff2');
}`);
  }
  if (boldLatin) {
    rules.push(`
@font-face {
  font-family: 'ContractSarabunLatin';
  font-style: normal;
  font-weight: 700;
  src: url('${boldLatin}') format('woff2');
}`);
  }

  cachedFontCss = rules.join('\n');
  return cachedFontCss;
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function preserveSpaces(text: string): string {
  return escapeHtml(text).replace(/  /g, ' &nbsp;');
}

/**
 * Builds the exact clause-1 project location string matching the master DOCX template.
 */
export function buildClause1LocationSegment(vars: ContractTemplateVariables): string {
  const parts = [
    vars.project_name,
    vars.project_deed_numbers,
    vars.project_address,
    vars.project_moo,
    vars.project_subdistrict,
    vars.project_district,
    vars.project_province,
  ]
    .map((v) => (v || '').trim())
    .filter(Boolean);
  return parts.join(' ');
}

/**
 * Produces the exact canonical plain-text paragraphs of the 17-clause master contract
 * for automated text verification (TEST 07 / TEST 08) and HTML/PDF rendering.
 * Every locked word, spacing, and punctuation mark is preserved verbatim from
 * สัญญาดำเนินกระเบื้อง04-09-69.doc.
 */
export function buildCanonicalContractParagraphs(vars: ContractTemplateVariables): string[] {
  const locationSegment = buildClause1LocationSegment(vars);
  return [
    vars.contract_date,
    vars.contract_location,
    vars.contract_title,
    `สัญญาฉบับนี้ทำขึ้นระหว่าง บริษัท สมสมัยพร็อพเพอร์ตี้ จำกัด โดยนายกษิเดช  สมมิตร ตั้งอยู่บ้านเลขที่  51 หมู่ที่ 1 ตำบลสันทรายหลวง อำเภอสันทราย จังหวัดเชียงใหม่ ซึ่งต่อไปนี้จะเรียกว่า “ผู้ว่าจ้าง” ฝ่ายหนึ่งกับ กับ ${vars.employer_prefix}${vars.employer_full_name} อยู่บ้านเลขที่ ${vars.employer_address} ซึ่งต่อไปนี้เรียกว่า “ผู้รับจ้าง” อีกฝ่ายหนึ่ง`,
    `\tคู่สัญญาทั้งสองฝ่าย ได้ตกลงทำสัญญาว่าจ้างก่อสร้างฉบับนี้ขึ้นมีข้อความสำคัญดังต่อไปนี้`,
    `ข้อ 1. ลักษณะของงานที่ว่าจ้าง`,
    `\tผู้ว่าจ้างตกลงจ้างและผู้รับจ้างตกลงรับจ้างก่อสร้าง ${vars.work_type_name} ${locationSegment} ตามแบบแปลน และรายละเอียดของงานที่แนบท้ายสัญญาฉบับนี้ และคู่สัญญาทั้งสองฝ่ายตกลงให้ถือเป็นส่วนหนึ่งของสัญญา  อันประกอบด้วย`,
    `ผังลงแปลนบ้าน  `,
    `แบบมาตรฐานก่อสร้างจริง`,
    `ใบกำหนดมาตรฐานของวัสดุก่อสร้างเครื่องมือ และขั้นตอนในการปฏิบัติงาน`,
    `หากผู้ว่าจ้างประสงค์ที่จะทำการแก้ไขเปลี่ยนแปลงแบบแปลนการก่อสร้างใด ๆ ภายหลังวันทำสัญญาฉบับนี้ ต้องแจ้งแก่ผู้รับจ้างเป็นลายลักษณ์อักษรเท่านั้น และหากการแก้ไขเปลี่ยนแปลงอยู่ในวิสัยที่สามารถดำเนินการได้ โดยหากมีค่าใช้จ่ายเพิ่มขึ้นผู้ว่าจ้างจะต้องเป็นผู้รับผิดชอบค่าใช้จ่ายในส่วนนี้และหากมีค่าใช้จ่ายลดลงผู้ว่าจ้างจะหักจากงวดงานตามจริง`,
    `ข้อ 2. อัตราค่าจ้าง  `,
    `\tผู้ว่าจ้างตกลงชำระค่าจ้างแก่ผู้รับจ้าง โดยราคาตามที่ตกลงกับโครงการอาจมีเพิ่มหรือลด ทั้งสองฝ่ายตกลงกันว่าจะคิดตามเนื้องานที่เกิดขึ้นจริงโดยจะคิดตามราคาที่กำหนด `,
    `\tในกรณีที่ผู้ว่าจ้างได้จัดเตรียมวัสดุให้ ผู้รับจ้างต้องคิดเฉพาะค่าแรง (โดยไม่รวมค่าวัสดุ) ตามใบเสนอราคาในส่วนของเนื้องานดังกล่าว`,
    `ข้อ 3. การชำระค่าจ้าง`,
    `ผู้ว่าจ้างได้ตกลงจะชำระค่าจ้างเป็นงวดงาน ดังนี้`,
    `งวดที่ 1 \tเมื่อ ผู้รับจ้าง ได้ทำงานทั้งหมดแล้วเสร็จ และผ่านการตรวจอนุมัติงานจากผู้ว่าจ้างหรือตัวแทนผู้ว่าจ้าง`,
    `ข้อ 4. กำหนดเวลาแล้วเสร็จ และสิทธิของผู้ว่าจ้างในการบอกเลิกสัญญา`,
    `ผู้รับจ้างต้องเริ่มทำงานที่รับจ้างภายใน วันที่ ${vars.start_date} และจะต้องทำงานให้แล้วเสร็จบริบูรณ์ภายในวันที่ วันที่ ${vars.end_date} ถ้าผู้รับจ้างมิได้ลงมือทำงานภายในกำหนดเวลา หรือไม่สามารถทำงานให้แล้วเสร็จตามกำหนดเวลา หรือมีเหตุให้เชื่อได้ว่า ผู้รับจ้างไม่สามารถดำเนินงานให้ แล้วเสร็จภายในกำหนดเวลา....${vars.duration_days}.....วัน หรือจะแล้วเสร็จล่าช้าเกินกว่ากำหนดเวลา หรือผู้รับจ้างทำผิดสัญญาข้อใดข้อหนึ่ง หรือเพิกเฉยไม่ปฏิบัติตามคำสั่งของผู้ว่าจ้างหรือผู้ควบคุมงานหรือบริษัทที่ปรึกษา ซึ่งได้รับมอบอำนาจจากผู้ว่าจ้าง ผู้ว่าจ้าง มีสิทธิ์ที่จะบอกเลิกสัญญานี้ได้ และมีสิทธิจ้างผู้รับจ้างรายใหม่เข้าทำงานแทนให้ลุล่วงไปด้วยดี`,
    `การที่ผู้ว่าจ้างไม่ใช้สิทธิเลิกสัญญาดังกล่าวข้างต้นไม่เป็นเหตุให้ผู้รับจ้างพ้นจากความรับผิดตามสัญญา`,
    `ข้อ 5. ค่าปรับ`,
    `\tหากผู้รับจ้าง ไม่สามารถทำงานให้แล้วเสร็จ ตามเวลาที่กำหนดไว้ในสัญญา และผู้ว่าจ้างยังมิได้บอกเลิกสัญญา  ผู้รับจ้าง จะต้องชำระค่าปรับให้แก่ผู้ว่าจ้าง เป็นจำนวนเงิน วันละ 1000.00 บาท และจะต้องชำระค่าใช้จ่ายในการควบคุมงาน ในเมื่อผู้ว่าจ้างต้องควบคุมงานอีกต่อหนึ่งเป็นจำนวนเงิน วันละ 1000.00 บาท นับถัดจากวันที่กำหนดแล้วเสร็จตามสัญญา จนถึงวันที่ทำงานแล้วเสร็จจริง นอกจากนี้ผู้รับจ้างยอมให้ผู้ว่าจ้าง เรียกค่าเสียหายอันเกิดขึ้นจากการที่ผู้รับจ้างทำงานล่าช้าเฉพาะส่วนที่เกินกว่าจำนวนค่าปรับและค่าใช้จ่ายดังกล่าวได้อีกด้วย`,
    `\tในระหว่างที่ผู้ว่าจ้างยังมิได้บอกเลิกสัญญานั้น หากผู้ว่าจ้างเห็นว่าผู้รับจ้างจะไม่สามารถปฏิบัติตามสัญญาต่อไปได้ ผู้ว่าจ้างจะใช้สิทธิบอกเลิกสัญญาและใช้สิทธิตามข้อ 4 ก็ได้ และถ้าผู้ว่าจ้างได้แจ้งข้อเรียกร้องไปยังผู้รับจ้างเมื่อครบกำหนดแล้วเสร็จของงานขอให้ชำระค่าปรับแล้ว ผู้ว่าจ้างมีสิทธิที่จะปรับผู้รับจ้างจนถึงวันบอกเลิกสัญญาได้อีกด้วย`,
    `ข้อ 6. สิทธิของผู้ว่าจ้างภายหลังบอกเลิกสัญญา`,
    `\tในกรณีที่ผู้ว่าจ้างบอกเลิกสัญญา ผู้ว่าจ้างอาจทำงานนั้นเองหรือว่าจ้างผู้อื่นให้ทำงานนั้นต่อจนแล้วเสร็จได้ ผู้ว่าจ้างหรือผู้ที่รับจ้างทำงานนั้นต่อมีสิทธิ์ใช้เครื่องใช้การก่อสร้างสิ่งที่สร้างขึ้นชั่วคราว สำหรับงานก่อสร้างและวัสดุต่าง ๆ ซึ่งเห็นว่าจะต้องสงวนเอาไว้เพื่อการปฏิบัติงานตามสัญญาตามที่จะเห็นสมควร`,
    `\tในกรณีดังกล่าวผู้ว่าจ้างมีสิทธิริบหลักประกันการปฏิบัติตามสัญญาทั้งหมดหรือบางส่วน ตามแต่จะเห็นสมควร นอกจากนั้นผู้รับจ้างจะต้องรับผิดชอบในค่าเสียหาย ซึ่งเป็นจำนวนเกินกว่าหลักประกัน การปฏิบัติงาน และค่าเสียหาย        ต่างๆ ที่เกิดขึ้น รวมทั้งค่าใช้จ่ายที่เพิ่มขึ้นในการทำงานนั้นต่อให้แล้วเสร็จตามสัญญา และค่าใช้จ่ายในการควบคุมงานเพิ่ม  (ถ้ามี) ซึ่งผู้ว่าจ้างจะหักเอาจากเงินประกันผลงานหรือจำนวนเงินใดๆ ที่จะจ่ายให้แก่ผู้รับจ้างก็ได้`,
    `ข้อ 7. การหักเงินประกันผลงาน`,
    `\tผู้ว่าจ้างจะหักเงินประกัน จำนวนร้อยละ - ของเงินสุทธิ เพื่อเป็นเงินประกันผลงานในงวดงานสุดท้าย ในกรณีที่ เงินประกันผลงานจะต้องถูกหักไว้ทั้งสิ้น ไม่ต่ำกว่า 12 เดือน ผู้รับจ้างมีสิทธิที่จะขอเงินประกันผลงานคืน เมื่อสิ้นสุดระยะประกันผลงานและได้มีการตรวจสอบแก้ไขอย่างสมบูรณ์`,
    `ข้อ 8. การรับมอบงาน`,
    `\tเมื่อผู้รับจ้างได้ทำการก่อสร้างแล้วเสร็จตามงวดงานที่กำหนด ผู้รับจ้างจะทำหนังสือแจ้งเป็นลายลักษณ์อักษรแจ้ง แก่ผู้ว่าจ้าง เมื่อพร้อมส่งงวดงาน 3 วันล่วงหน้า หากตรวจพบปัญหาในงวดงานที่ส่ง หรือไม่เป็นไปตามมาตรฐาน ผู้รับจ้าง ต้องแก้ไขให้สมบูรณ์โดยเร็ว ภายหลังการตรวจสอบงานแก้ไขเสร็จสิ้นสมบูรณ์ ผู้ว่าจ้างจะชำระเงินงวดงานภายใน 7 วัน `,
    `\tกรณีเกิดความชำรุด บกพร่อง เสียหาย เกิดขึ้นจากการจ้างนี้ภายใน กำหนดระยะเวลา 12 เดือน นับถัดจากวันที่ส่งมอบงานดังกล่าว ซึ่งความชำรุดบกพร่อง หรือเสียหายเกิดจากความบกพร่องของผู้รับจ้างอันเกิดจากการใช้วัสดุที่ไม่ถูกต้องหรือทำไว้ไม่เรียบร้อยตามมาตรฐานแห่งหลักวิชา ผู้รับจ้างจะต้องรีบทำการแก้ไขให้เป็นที่เรียบร้อยโดยไม่ชักช้า โดยผู้ว่าจ้างไม่ต้องออกเงินใดๆ ในการนี้ทั้งสิ้น หากผู้รับจ้างบิดพลิ้วไม่กระทำการดังกล่าว ภายในกำหนด 7 วัน นับแต่วันที่ได้รับแจ้ง เป็นหนังสือจากผู้ว่าจ้าง หรือไม่ทำการแก้ไขให้ถูกต้องเรียบร้อย ภายในเวลาที่ผู้ว่าจ้างกำหนดให้ ผู้ว่าจ้างมีสิทธิ์ที่จะทำการนั้นเอง หรือจ้างผู้อื่นให้ทำงานนั้น โดยผู้รับจ้างต้องเป็นผู้ออกค่าใช้จ่ายทั้งสิ้น`,
    `ข้อ 9. การควบคุมงานของผู้รับจ้าง`,
    `\tผู้รับจ้าง ต้องควบคุมงานที่รับจ้างอย่างเอาใจใส่ ด้วยประสิทธิภาพ และความชำนาญ และในระหว่างทำงานที่ รับจ้างจะต้องจัดให้มีผู้แทน ซึ่งทำงานเต็มเวลา เป็นผู้ควบคุมงาน ผู้ควบคุมงานดังกล่าว จะต้องเป็นผู้แทนได้รับมอบอำนาจ จากผู้รับจ้าง คำสั่ง หรือคำแนะนำต่างๆ ที่ได้แจ้งแก่ผู้แทนผู้ได้รับมอบอำนาจนั้น ให้ถือว่าเป็นคำสั่ง หรือคำแนะนำที่ได้แจ้งแก่ผู้รับจ้าง การแต่งตั้งผู้ควบคุมงาน นั้นจะต้องทำเป็นหนังสือ และต้องได้รับความเห็นชอบจากผู้ว่าจ้าง การเปลี่ยนตัวหรือแต่งตั้งผู้ควบคุมงานใหม่จะทำมิได้หากไม่ได้รับความเห็นชอบจากผู้ว่าจ้างก่อน`,
    `\tผู้ว่าจ้าง มีสิทธิที่จะขอให้เปลี่ยนตัวแทนได้รับมอบอำนาจนั้น โดยแจ้งเป็นหนังสือไปยังผู้รับจ้าง และผู้รับจ้างจะต้องทำการเปลี่ยนตัวโดยพลัน โดยไม่คิดราคาเพิ่ม หรืออ้างเป็นเหตุเพื่อขยายอายุสัญญาอันเนื่องมาจากเหตุนี้`,
    `ข้อ 10. ความรับผิดชอบผู้รับจ้าง`,
    `\tผู้รับจ้างต้องรับผิดชอบต่อความเสียหายต่อทรัพย์สินทุกชนิดตลอดไป จนถึงการบาดเจ็บ อุบัติเหตุ หรือการเสียชีวิตที่เกี่ยวข้องทั้งฝ่ายผู้รับจ้าง ผู้ว่าจ้าง หรือบุคคลที่สาม หากความเสียหายต่างๆ ดังกล่าวเกิดจากการดำเนินงานอย่างหนึ่งอย่างใดของผู้รับจ้างและเมื่อถึงที่สุดแล้วหากความเสียหายที่เกิดขึ้นยังมิได้แก้ไขชดใช้โดยถูกต้อง ผู้รับจ้างยินยอมให้ผู้ว่าจ้าง หักเอาความเสียหายต่างๆ ออกจากค่าจ้างได้ ก่อนที่จะจ่ายเงินงวดงานให้แก่ผู้รับจ้าง`,
    `ข้อ 11. การตรวจงานจ้าง`,
    `\tถ้าผู้ว่าจ้าง แต่งตั้งกรรมการตรวจการจ้าง ผู้ควบคุมงาน หรือบริษัทที่ปรึกษาเพื่อควบคุมการทำงานของผู้รับจ้าง กรรมการตรวจการจ้าง หรือผู้ควบคุมงาน หรือบริษัทที่ปรึกษานั้นมีอำนาจเข้าไปตรวจการงาน และสถานที่ที่ก่อสร้างได้ ทุกเวลาและผู้รับจ้างจะต้องอำนวยความสะดวก และให้ความช่วยเหลือในการนั้นตามสมควร`,
    `\tการที่มีกรรมการตรวจการจ้างผู้ควบคุมงานหรือบริษัทที่ปรึกษา ทำให้ผู้รับจ้างพ้นความรับผิดชอบตามสัญญานี้ ข้อหนึ่งข้อใดไม่`,
    `ข้อ 12. แบบรูปและรายการละเอียดคลาดเคลื่อน`,
    `\tผู้รับจ้างจะต้องรับรองว่า ได้ตรวจสอบ และทำความเข้าใจในรูปแบบ รูปรายการละเอียดโดยถี่ถ้วนแล้ว               หากปรากฏว่า แบบรูปและรายการละเอียดนั้นผิดพลาดหรือคลาดเคลื่อนไปจากหลักการทางวิศวกรรม หรือทางเทคนิค          ผู้รับจ้างตกลงที่จะปฏิบัติตามคำวินิจฉัยของกรรมการตรวจการจ้าง หรือผู้ควบคุมงานหรือบริษัทที่ปรึกษาที่ผู้ว่าจ้างแต่งตั้งเพื่อให้งานแล้วเสร็จบริบูรณ์ โดยจะคิดค่าใช้จ่ายใดๆ เพิ่มขึ้นจากผู้ว่าจ้างไม่ได้`,
    `ข้อ 13. การควบคุมงานโดยผู้ว่าจ้าง`,
    `\tผู้รับจ้าง ตกลงว่า กรรมการตรวจการจ้างผู้ควบคุมงาน หรือบริษัทที่ปรึกษาที่ผู้ว่าจ้างแต่งตั้ง มีอำนาจที่จะ ตรวจสอบ และควบคุมงานเพื่อให้เป็นไปตามเอกสารสัญญา และมีอำนาจที่จะสั่งให้แก้ไขเปลี่ยนแปลง เพิ่มเติม หรือตัดทอน ซึ่งงานตามสัญญานี้ หากผู้รับจ้างขัดขืนไม่ปฏิบัติตามกรรมการตรวจการจ้างผู้ควบคุมงาน หรือบริษัทที่ปรึกษามีอำนาจที่จะสั่งให้หยุดกิจการนั้นชั่วคราวได้ ความล่าช้าในกรณีเช่นนี้ ผู้รับจ้างจะถือเป็นเหตุ ขอขยายวันทำการออกไปมิได้`,
    `ข้อ 14. งานเพิ่มเติมและการแก้ไขงาน `,
    `\tผู้ว่าจ้าง มีสิทธิที่จะสั่งให้ผู้รับจ้าง ทำงานเพิ่มเติม ซึ่งไม่ได้แสดงไว้ หรือรวมอยู่ในเอกสารสัญญา หากงานเพิ่มเติมนั้นๆ อยู่ในขอบข่ายทั่วไปแห่งวัตถุประสงค์ของสัญญานี้ นอกจากนี้ ผู้ว่าจ้างยังมีสิทธิสั่งให้เปลี่ยนแปลงหรือแก้ไขแบบรูป และข้อกำหนดต่าง ๆ ในเอกสารสัญญานี้ด้วย โดยไม่ทำให้สัญญาเป็นโมฆะแต่อย่างใด`,
    `ข้อ 15. การทำบริเวณก่อสร้างให้เรียบร้อย`,
    `\tผู้รับจ้าง จะต้องรักษาบริเวณสถานที่ปฏิบัติงานตามสัญญานี้ หรือสิ่งอำนวยความสะดวกในการทำงานของผู้รับจ้าง ลูกจ้าง ตัวแทน หรือของผู้รับจ้างช่วงให้อยู่ในความสะอาด ปลอดภัย และมีประสิทธิภาพในการใช้งานตลอดระยะเวลา การจ้างและเมื่อทำงานเสร็จสิ้นแล้ว จะต้องขนย้ายบรรดาเครื่องใช้ ในการทำงานจ้างรวมทั้งวัสดุ ขยะมูลฝอย และสิ่งก่อสร้างชั่วคราวต่างๆ (ถ้ามี) ทั้งจะต้องกลบเกลี่ยพื้นดินให้ เรียบร้อย เพื่อให้บริเวณทั้งหมดอยู่ในสภาพที่สะอาด และใช้การได้ทันที`,
    `ข้อ 16. การขยายเวลาปฏิบัติงานตามสัญญา`,
    `\tในกรณีที่มี เหตุสุดวิสัย หรือเหตุใดๆ อันเนื่องมาจากความผิด หรือความบกพร่องของฝ่ายผู้ว่าจ้างหรือพฤติการณ์อันหนึ่งอันใดที่ผู้รับจ้างไม่ต้องรับผิดตามกฎหมาย ทำให้ผู้รับจ้างไม่สามารถทำงานให้แล้วเสร็จตามเงื่อนไขและกำหนดเวลาแห่งสัญญานี้ได้ ผู้รับจ้างจะต้องแจ้งเหตุหรือพฤติการณ์ดังกล่าว พร้อมหลักฐานเป็นหนังสือให้ผู้ว่าจ้างทราบ เพื่อขอ ขยายเวลาทำงานออกไปภายใน 15 วัน นับถัดจากวันที่เหตุนั้นสิ้นสุดลง`,
    `\tถ้าผู้รับจ้าง ไม่ปฏิบัติให้เป็นไปตามความในวรรคหนึ่ง ให้ถือว่าผู้รับจ้างได้สละสิทธิ์เรียกร้องในการที่จะขอขยายเวลาทำงานออกไปไม่มีเงื่อนไขใดๆ ทั้งสิ้น เว้นแต่กรณีเหตุเกิดจากความผิด หรือความบกพร่องของฝ่ายผู้ว่าจ้าง ซึ่งมีหลักฐานชัดแจ้งหรือผู้ว่าจ้างทราบดีอยู่แล้วตั้งแต่ต้น`,
    `\tการขยายกำหนด เวลาทำงานตามวรรคหนึ่ง อยู่ในดุลพินิจ ของผู้ว่าจ้างที่จะพิจารณาตามที่เห็นสมควร`,
    `ข้อ 17. กรณีพิพาท`,
    `\tหากคู่สัญญาฝ่ายใดฝ่ายหนึ่งประพฤติผิดสัญญาหรือเกิดข้อพิพาท เกี่ยวเนื่องกับสัญญาฉบับนี้คู่สัญญาทั้งสองฝ่าย ตกลงยินยอมนำคดีขึ้นฟ้องร้องต่อศาลจังหวัดเชียงใหม่  ได้ทันทีโดยมิต้องพักเตือน`,
    `\tสัญญานี้ทำขึ้นเป็นสองฉบับ มีข้อความถูกต้องตรงกัน คู่สัญญาได้อ่านและเข้าใจข้อความโดยละเอียดตลอดแล้ว จึงได้ลงลายมือชื่อ พร้อมทั้งประทับตรา (ถ้ามี) ไว้เป็นสำคัญต่อหน้าพยาน และคู่สัญญาต่างยึดถือไว้ฝ่ายละหนึ่งฉบับ`,
  ];
}

/**
 * Renders the HTML document that Chromium prints to A4 PDF, calibrated 1:1 to
 * the original Word document margins, header logo, footer page numbers,
 * TH Sarabun 14pt typography, explicit page break before Clause 5, and signature blocks.
 */
export function buildContractPrintHtml(vars: ContractTemplateVariables): {
  html: string;
  headerTemplate: string;
  footerTemplate: string;
} {
  const fontCss = getEmbeddedSarabunFontCss();
  const logoDataUri = getAilinLogoDataUri();
  const paras = buildCanonicalContractParagraphs(vars);

  const renderIndentPara = (text: string) => {
    const body = text.startsWith('\t') ? text.slice(1) : text;
    return `<p class="body indent">${preserveSpaces(body)}</p>`;
  };
  const renderPlainPara = (text: string) => `<p class="body">${preserveSpaces(text)}</p>`;
  const renderClauseHeading = (text: string, extraClass = '') =>
    `<p class="clause-heading ${extraClass}">${preserveSpaces(text)}</p>`;

  const html = `<!DOCTYPE html>
<html lang="th">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(vars.contract_title)}</title>
<style>
${fontCss}

@page {
  size: A4;
  margin: 30.8mm 22.7mm 25.4mm 25.4mm;
}

* {
  box-sizing: border-box;
}

html, body {
  margin: 0;
  padding: 0;
  background: #ffffff;
  color: #000000;
  font-family: 'ContractSarabun', 'ContractSarabunLatin', 'TH SarabunPSK', 'TH Sarabun New', sans-serif;
  font-size: 9.6pt;
  line-height: 1.34;
  -webkit-print-color-adjust: exact;
  print-color-adjust: exact;
}

p {
  margin: 0;
  padding: 0;
}

.date-line {
  text-align: right;
  margin-left: 54pt;
}

.location-line {
  text-align: right;
  margin-left: 54pt;
}

.contract-title {
  text-align: center;
  font-weight: 700;
  text-decoration: underline;
  text-underline-offset: 2px;
  margin-top: 2pt;
  margin-bottom: 2pt;
}

.body {
  text-align: justify;
  text-justify: inter-word;
  word-break: normal;
  overflow-wrap: break-word;
}

.indent {
  text-indent: 36pt;
}

.bullet-list {
  margin: 0;
  padding-left: 36pt;
  list-style-type: disc;
}

.bullet-list li {
  text-align: justify;
  padding-left: 4pt;
}

.installment {
  display: flex;
  align-items: flex-start;
  padding-left: 36pt;
  text-align: justify;
}

.installment-label {
  flex: 0 0 36pt;
  white-space: nowrap;
}

.installment-text {
  flex: 1;
}

.clause-heading {
  text-decoration: underline;
  text-underline-offset: 2px;
  margin-top: 1pt;
  break-after: avoid;
  page-break-after: avoid;
}

.page-break-before {
  page-break-before: always;
  break-before: page;
}

.spacer-line {
  height: 12pt;
}

.signature-section {
  margin-top: 28pt;
  break-inside: avoid;
  page-break-inside: avoid;
}

.sig-row {
  display: grid;
  grid-template-columns: 1.18fr 0.82fr;
  column-gap: 12pt;
  align-items: start;
}

.sig-col {
  text-align: center;
}

.sig-line {
  white-space: nowrap;
  font-size: 9.4pt;
}

.sig-name {
  margin-top: 2pt;
  font-size: 9.2pt;
  word-break: break-word;
}

.sig-name-company {
  white-space: nowrap;
}

.witness-row {
  margin-top: 24pt;
}
</style>
</head>
<body>
  <div id="contract-root">
    <p class="date-line">${preserveSpaces(paras[0])}</p>
    <p class="location-line">${preserveSpaces(paras[1])}</p>
    <p class="contract-title">${preserveSpaces(paras[2])}</p>

    ${renderIndentPara(paras[3])}
    ${renderIndentPara(paras[4])}

    ${renderClauseHeading(paras[5])}
    ${renderIndentPara(paras[6])}
    ${renderPlainPara(paras[7])}
    <ul class="bullet-list">
      <li>${preserveSpaces(paras[8])}</li>
      <li>${preserveSpaces(paras[9])}</li>
    </ul>
    ${renderIndentPara(paras[10])}

    ${renderClauseHeading(paras[11])}
    ${renderIndentPara(paras[12])}
    ${renderIndentPara(paras[13])}

    ${renderClauseHeading(paras[14])}
    ${renderPlainPara(paras[15])}
    <div class="installment">
      <span class="installment-label">งวดที่ 1</span>
      <span class="installment-text">${preserveSpaces('เมื่อ ผู้รับจ้าง ได้ทำงานทั้งหมดแล้วเสร็จ และผ่านการตรวจอนุมัติงานจากผู้ว่าจ้างหรือตัวแทนผู้ว่าจ้าง')}</span>
    </div>

    ${renderClauseHeading(paras[17])}
    ${renderIndentPara(paras[18])}
    ${renderPlainPara(paras[19])}

    ${renderClauseHeading(paras[20], 'page-break-before')}
    ${renderIndentPara(paras[21])}
    ${renderIndentPara(paras[22])}

    ${renderClauseHeading(paras[23])}
    ${renderIndentPara(paras[24])}
    ${renderIndentPara(paras[25])}

    ${renderClauseHeading(paras[26])}
    ${renderIndentPara(paras[27])}

    ${renderClauseHeading(paras[28])}
    ${renderIndentPara(paras[29])}
    ${renderIndentPara(paras[30])}

    ${renderClauseHeading(paras[31])}
    ${renderIndentPara(paras[32])}
    ${renderIndentPara(paras[33])}

    ${renderClauseHeading(paras[34])}
    ${renderIndentPara(paras[35])}

    ${renderClauseHeading(paras[36])}
    ${renderIndentPara(paras[37])}
    ${renderIndentPara(paras[38])}

    ${renderClauseHeading(paras[39])}
    ${renderIndentPara(paras[40])}

    ${renderClauseHeading(paras[41])}
    ${renderIndentPara(paras[42])}

    ${renderClauseHeading(paras[43])}
    ${renderIndentPara(paras[44])}
    <div class="spacer-line"></div>

    ${renderClauseHeading(paras[45])}
    ${renderIndentPara(paras[46])}

    ${renderClauseHeading(paras[47])}
    ${renderIndentPara(paras[48])}
    ${renderIndentPara(paras[49])}
    ${renderIndentPara(paras[50])}

    ${renderClauseHeading(paras[51])}
    ${renderIndentPara(paras[52])}
    ${renderIndentPara(paras[53])}

    <div id="signature-block" class="signature-section">
      <div class="sig-row">
        <div class="sig-col">
          <div class="sig-line">ลงชื่อ.....................................................ผู้ว่าจ้าง</div>
          <div class="sig-name sig-name-company">( บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด โดยนายกษิเดช สมมิตร )</div>
        </div>
        <div class="sig-col">
          <div class="sig-line">ลงชื่อ.....................................................ผู้รับจ้าง</div>
          <div class="sig-name">( ${preserveSpaces(vars.employer_signature_name)} )</div>
        </div>
      </div>

      <div class="sig-row witness-row">
        <div class="sig-col">
          <div class="sig-line">ลงชื่อ.....................................................พยาน</div>
          <div class="sig-name">( ...................................................... )</div>
        </div>
        <div class="sig-col">
          <div class="sig-line">ลงชื่อ......................................................พยาน</div>
          <div class="sig-name">( ..................................................... )</div>
        </div>
      </div>
    </div>
  </div>
</body>
</html>`;

  const headerTemplate = `
    <div style="width:100%; padding: 4mm 12mm 0 0; display:flex; justify-content:flex-end; align-items:flex-start;">
      <img src="${logoDataUri}" style="width:98pt; height:65pt; object-fit:contain;" />
    </div>
  `;

  const footerTemplate = `
    <div style="width:100%; text-align:center; font-family:'Angsana New','TH Sarabun New',sans-serif; font-size:11pt; color:#000000; padding-bottom:6mm;">
      หน้า <span class="pageNumber"></span> จาก <span class="totalPages"></span>
    </div>
  `;

  return { html, headerTemplate, footerTemplate };
}
