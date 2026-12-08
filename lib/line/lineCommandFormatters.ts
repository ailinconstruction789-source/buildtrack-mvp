import { formatThaiShortDate } from './bangkokDate';
import type { LineFlexMessage } from './lineMessagingClient';
import { buildMeterPhotosFlexMessage, type MeterPhotoCardInput } from './linePhotoFlex';
import type {
  AdminDocReport,
  AdminDocType,
  CompletedHousesReport,
  DelayedPlotsReport,
  ExpectedTransferDetailItem,
  ExpectedTransfersReport,
  FollowUpReport,
  HandoverDefectsReport,
  MonthlyBookingsReport,
  MonthlyTransfersReport,
  PlotDetailReport,
  QcCommandReport,
  StockReport,
  TransferReadinessReport,
} from './lineCommands';

function fmtPct(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}%` : `${rounded.toFixed(1)}%`;
}

function fmtSignedPct(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  const sign = rounded > 0 ? '+' : '';
  return Number.isInteger(rounded) ? `${sign}${rounded}%` : `${sign}${rounded.toFixed(1)}%`;
}

function formatExpectedReadiness(item: ExpectedTransferDetailItem): string {
  const parts: string[] = [];
  if (item.openDefectsCount > 0) {
    parts.push(`Defect ${item.openDefectsCount}`);
  } else if (item.houseProgressPct < 100) {
    parts.push(`บ้าน ${fmtPct(item.houseProgressPct)}`);
  } else {
    parts.push('บ้านพร้อม ✅');
  }
  if (item.bankStatus) {
    parts.push(`แบงก์: ${item.bankStatus}`);
  }
  if (item.agentName) {
    parts.push(`เซลล์: ${item.agentName}`);
  }
  return parts.join(' | ');
}

export function formatHelpCommand(): string {
  return [
    '🤖 คำสั่ง BuildTrack Bot (พิมพ์ `/` นำหน้าทุกคำสั่ง)',
    '',
    '📊 ภาพรวม',
    '• /สรุป — สรุปงานก่อสร้าง + QC + ฝ่ายขายวันนี้',
    '• /แปลง <เลขแปลง> — เจาะดูสถานะรายแปลง (เช่น /แปลง A-12)',
    '• /บ้านเสร็จ <โครงการ> [เลขแปลง] — ดูบ้านเสร็จ 100% หรือเช็ก % รายแปลง (เช่น /บ้านเสร็จ ไอลิน6 13,14,15)',
    '',
    '📑 เอกสารธุรการ & มิเตอร์ (ดูทั้งโครงการ หรือเลือกแปลงด้วย `,`)',
    '• /ทะเบียนบ้าน <โครงการ> [เลขแปลง] — สถานะทะเบียนบ้าน + ก่อสร้าง',
    '• /ใบอนุญาต <โครงการ> [เลขแปลง] — สถานะใบอนุญาตก่อสร้าง + ก่อสร้าง',
    '• /มิเตอร์น้ำ <โครงการ> [เลขแปลง] — สถานะมิเตอร์น้ำ + ก่อสร้าง (หรือ /ประปา)',
    '• /มิเตอร์ไฟ <โครงการ> [เลขแปลง] — สถานะมิเตอร์ไฟ + ก่อสร้าง (หรือ /ไฟฟ้า)',
    '',
    '🏗️ ฝั่งก่อสร้าง & QC (ไอลิน 6+)',
    '• /รูปวันนี้ [โครงการ] — การ์ดรูปอัปเดตหน้างาน + QC + เก็บงานวันนี้',
    '• /รูป <โครงการ> <เลขแปลง> — การ์ดรูปล่าสุดของแปลงนั้น (เช่น /รูป ไอลิน6 13)',
    '• /ช่างเข้า [โครงการ] — เช็กว่าวันนี้มีช่างเข้าแปลงไหนบ้าง / แปลงไหนเงียบ (หรือ /วันนี้)',
    '• /โฟร์แมน [ชื่อ] — สรุปภาระงานรายโฟร์แมน หรือเจาะดูแปลงของช่างแต่ละคน (หรือ /fm)',
    '• /qc — ดูคิวรอตรวจ QC / รอ PE / งานค้างนาน',
    '• /ล่าช้า — ดูแปลงที่ก่อสร้างช้ากว่าแผน',
    '• /เก็บงาน [โครงการ] [เลขแปลง] — แผนเก็บงาน & Defect พร้อมรูป (เช่น /เก็บงาน ไอลิน6 13)',
    '',
    '💼 ฝั่งขาย (รวมโครงการเปิดขาย)',
    '• /จอง — ยอดจองและยกเลิกในเดือนนี้',
    '• /โอน — ยอดโอนสำเร็จในเดือนนี้',
    '• /คาดโอน — ตารางติดตามบ้านรอโอนเดือนนี้ (รอโอน/โอนแล้ว/เช่า)',
    '• /พร้อมโอน — เช็กความพร้อมโอนและงานค้างของแปลงรอโอนทั้งเดือนนี้',
    '• /พร้อมโอน 7วัน — เช็กความพร้อมโอนของแปลงรอโอนช่วง 7 วันนี้ (วันนี้ถึงอีก 6 วัน)',
    '• /สต็อก (หรือ /ว่าง) — แปลงว่างพร้อมขาย vs ติดจอง',
    '• /ติดตาม — Lead ค้างติดต่อ >24 ชม. & นัดเข้าชม',
    '',
    '⚙️ แอดมิน',
    '• /groupid — ดูรหัส LINE Group ID',
    '• /คำสั่ง (หรือ /help) — ดูเมนูคำสั่งนี้',
  ].join('\n');
}

export function formatQcCommand(r: QcCommandReport): string {
  const dateLabel = formatThaiShortDate(r.reportDate, true);
  const scope = r.projectNames.length > 0 ? r.projectNames.join(', ') : 'ไอลิน 6+';
  const showProj = r.projectNames.length > 1;

  const lines: string[] = [
    `🔍 คิวตรวจ QC | ${dateLabel}`,
    `โครงการ: ${scope}`,
    '',
    `• รอ QC ตรวจ: ${r.qcPendingCount} งาน${r.qcOverdue3Days > 0 ? ` (🔴 ค้าง >3 วัน: ${r.qcOverdue3Days})` : ''}`,
    `• รอ PE อนุมัติ: ${r.pePendingCount} งาน | รอ SE: ${r.sePendingCount} | แก้ Rework: ${r.reworkCount}`,
  ];

  if (r.qcItems.length === 0 && r.peItems.length === 0) {
    lines.push('', '✅ ไม่มีคิวค้างตรวจ QC / PE ในขณะนี้');
    return lines.join('\n');
  }

  if (r.qcItems.length > 0) {
    lines.push('', `📋 รายการรอ QC (เรียงตามโครงการและเลขแปลง):`);
    for (const item of r.qcItems.slice(0, 20)) {
      const flag = item.waitingDays >= 3 ? '🔴' : '•';
      const proj = showProj ? `[${item.projectName}] ` : '';
      const fm = item.foremanName ? ` | ช่าง/FM: ${item.foremanName}` : '';
      lines.push(
        `  ${flag} ${proj}แปลง ${item.plotLabel} — ${item.taskName} (ค้าง ${item.waitingDays} วัน${fm})`,
      );
    }
    if (r.qcItems.length > 20) {
      lines.push(`  … และอีก ${r.qcItems.length - 20} งาน`);
    }
  }

  if (r.peItems.length > 0) {
    lines.push('', `📝 รอ PE อนุมัติ (${r.peItems.length} งาน):`);
    for (const item of r.peItems.slice(0, 5)) {
      const proj = showProj ? `[${item.projectName}] ` : '';
      lines.push(`  • ${proj}แปลง ${item.plotLabel} — ${item.taskName} (รอ ${item.waitingDays} วัน)`);
    }
    if (r.peItems.length > 5) {
      lines.push(`  … และอีก ${r.peItems.length - 5} งาน`);
    }
  }

  return lines.join('\n');
}

export function formatTransfersCommand(r: MonthlyTransfersReport): string {
  const lines: string[] = [
    `🏠 ยอดโอนสำเร็จ | เดือน ${r.monthLabel}`,
    `• รวมทั้งหมด: ${r.totalCount} แปลง`,
  ];

  if (r.byProject.length > 0) {
    lines.push(`• แยกโครงการ: ${r.byProject.map((p) => `${p.projectName} ${p.count}`).join(' | ')}`);
  }

  if (r.items.length === 0) {
    lines.push('', 'ยังไม่มีรายการโอนสำเร็จในเดือนนี้');
    return lines.join('\n');
  }

  lines.push('', '📋 รายการแปลงที่โอนแล้ว:');
  for (const item of r.items.slice(0, 30)) {
    const d = formatThaiShortDate(item.transferDate, false);
    const agent = item.agentName ? ` | เซลล์: ${item.agentName}` : '';
    lines.push(`  • [${item.projectName}] แปลง ${item.plotLabel} (${d}${agent})`);
  }
  if (r.items.length > 30) {
    lines.push(`  … และอีก ${r.items.length - 30} แปลง`);
  }

  return lines.join('\n');
}

export function formatBookingsCommand(r: MonthlyBookingsReport): string {
  const bookingBreakdown =
    r.rentalBookingsCount > 0
      ? `${r.bookingsCount} แปลง (ซื้อ ${r.purchaseBookingsCount} | เช่า ${r.rentalBookingsCount})`
      : `${r.bookingsCount} แปลง`;

  const lines: string[] = [
    `📝 ยอดจอง | เดือน ${r.monthLabel}`,
    `• จองรวม: ${bookingBreakdown} | ยกเลิก: ${r.cancellationsCount} | สุทธิ: ${r.netBookingsCount} แปลง`,
  ];

  if (r.byProject.length > 0) {
    lines.push(`• แยกโครงการ: ${r.byProject.map((p) => `${p.projectName} ${p.count}`).join(' | ')}`);
  }

  if (r.items.length === 0) {
    lines.push('', 'ยังไม่มีรายการจองใหม่ในเดือนนี้');
    return lines.join('\n');
  }

  lines.push('', '📋 รายการแปลงที่จองเดือนนี้:');
  for (const item of r.items.slice(0, 40)) {
    const d = formatThaiShortDate(item.bookingDate, false);
    const agent = item.agentName ? ` | เซลล์: ${item.agentName}` : '';
    const stageDisplay = item.isRental
      ? item.isCancelled
        ? `🔑 เช่า · ${item.stageLabel}`
        : `🔑 ${item.stageLabel}`
      : item.stageLabel;
    lines.push(`  • [${item.projectName}] แปลง ${item.plotLabel} (${d} | ${stageDisplay}${agent})`);
  }
  if (r.items.length > 40) {
    lines.push(`  … และอีก ${r.items.length - 40} แปลง`);
  }

  return lines.join('\n');
}

export function formatExpectedTransfersCommand(r: ExpectedTransfersReport): string {
  const purchaseTotal = r.waiting.length + r.transferred.length;
  const lines: string[] = [
    `📅 ติดตามบ้านรอโอน | เดือน ${r.monthLabel}`,
    `• รวมทั้งหมดในตาราง: ${r.totalInMatrix} แปลง`,
    `• บ้านขาย (${purchaseTotal}): รอโอน ${r.waiting.length} | โอนแล้ว ${r.transferred.length}${r.rental.length > 0 ? ` | 🔑 บ้านเช่า: ${r.rental.length}` : ''}`,
  ];

  if (r.totalInMatrix === 0) {
    lines.push('', 'ยังไม่มีแปลงที่กำหนดเป้าหมายโอน/เช่าในเดือนนี้');
    return lines.join('\n');
  }

  if (r.waiting.length > 0) {
    lines.push('', `⏳ รอโอน (${r.waiting.length} แปลง):`);
    for (const item of r.waiting.slice(0, 40)) {
      const d = formatThaiShortDate(item.expectedDate, false);
      const dayTag =
        item.daysDiffFromToday === 0
          ? 'วันนี้'
          : item.daysDiffFromToday < 0
            ? `นัด ${d}`
            : d;
      lines.push(
        `  • [${item.projectName}] แปลง ${item.plotLabel} (${dayTag}): ${formatExpectedReadiness(item)}`,
      );
    }
    if (r.waiting.length > 40) {
      lines.push(`  … และอีก ${r.waiting.length - 40} แปลง`);
    }
  }

  if (r.transferred.length > 0) {
    lines.push('', `✅ โอนแล้วตามเป้าเดือนนี้ (${r.transferred.length} แปลง):`);
    for (const item of r.transferred.slice(0, 30)) {
      const d = formatThaiShortDate(item.actualTransferDate || item.expectedDate, false);
      const agent = item.agentName ? ` | เซลล์: ${item.agentName}` : '';
      lines.push(`  • [${item.projectName}] แปลง ${item.plotLabel} (${d}${agent})`);
    }
    if (r.transferred.length > 30) {
      lines.push(`  … และอีก ${r.transferred.length - 30} แปลง`);
    }
  }

  if (r.rental.length > 0) {
    lines.push('', `🔑 บ้านเช่า (${r.rental.length} แปลง):`);
    for (const item of r.rental.slice(0, 20)) {
      const d = formatThaiShortDate(item.expectedDate, false);
      const status = item.isRentalContracted ? 'ทำสัญญาแล้ว ✅' : 'จองเช่า/รอทำสัญญา';
      lines.push(`  • [${item.projectName}] แปลง ${item.plotLabel} (${d} | ${status})`);
    }
    if (r.rental.length > 20) {
      lines.push(`  … และอีก ${r.rental.length - 20} แปลง`);
    }
  }

  return lines.join('\n');
}

function formatThaiDateRange(startDate: string, endDate: string): string {
  const startMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDate);
  const endMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(endDate);
  if (!startMatch || !endMatch) return `${startDate}–${endDate}`;

  const [sYear, sMonth, sDay] = [Number(startMatch[1]), Number(startMatch[2]), Number(startMatch[3])];
  const [eYear, eMonth, eDay] = [Number(endMatch[1]), Number(endMatch[2]), Number(endMatch[3])];

  if (sYear === eYear && sMonth === eMonth) {
    const endShort = formatThaiShortDate(endDate, false); // e.g. "14 ธ.ค."
    const monthPart = endShort.replace(/^\d+\s+/, '');
    return sDay === eDay ? endShort : `${sDay}–${eDay} ${monthPart}`;
  }
  if (sYear === eYear) {
    return `${formatThaiShortDate(startDate, false)}–${formatThaiShortDate(endDate, false)}`;
  }
  return `${formatThaiShortDate(startDate, true)}–${formatThaiShortDate(endDate, true)}`;
}

export function formatTransferReadinessCommand(r: TransferReadinessReport): string {
  if (r.range === 'invalid') {
    return [
      `ℹ️ ไม่รองรับตัวเลือก "${r.rawArgs}" สำหรับคำสั่ง /พร้อมโอน`,
      '',
      'วิธีใช้งาน:',
      '• /พร้อมโอน — ดูความพร้อมโอนของแปลงรอโอนทั้งหมดในเดือนนี้ (รวมแปลงที่เลยกำหนดในเดือนนี้)',
      '• /พร้อมโอน 7วัน — ดูความพร้อมโอนของแปลงรอโอนตั้งแต่วันนี้ถึงอีก 6 วันข้างหน้า (หรือ /พร้อมโอน 7 วัน)',
    ].join('\n');
  }

  const rangeLabel = formatThaiDateRange(r.startDate, r.endDate);
  const header = `🏠 ความพร้อมโอน | ${rangeLabel} | ${r.items.length} แปลง`;

  if (r.items.length === 0) {
    return [header, '', `ไม่พบรายการรอโอนในช่วง ${rangeLabel}`].join('\n');
  }

  const lines: string[] = [header];

  for (const item of r.items.slice(0, 40)) {
    const dateShort = formatThaiShortDate(item.expectedDate, false);
    const dayTag =
      item.daysDiffFromToday < 0
        ? `เลยกำหนด ${Math.abs(item.daysDiffFromToday)} วัน`
        : item.daysDiffFromToday === 0
          ? 'วันนี้'
          : `อีก ${item.daysDiffFromToday} วัน`;

    lines.push(`• ${item.projectName} แปลง ${item.plotLabel} · ${dateShort} (${dayTag})`);

    if (item.status === 'ready') {
      lines.push('  พร้อมโอน');
    } else if (item.status === 'verify') {
      lines.push(`  ต้องตรวจสอบเพิ่ม — ${item.verifyItems.join(' · ')}`);
    } else {
      const verifySuffix =
        item.verifyItems.length > 0 ? ` · ตรวจสอบเพิ่ม: ${item.verifyItems.join(', ')}` : '';
      lines.push(`  ต้องติดตาม — ${item.followUpItems.join(' · ')}${verifySuffix}`);
    }

    const owners: string[] = [];
    if (item.agentName) owners.push(`เซลล์ ${item.agentName}`);
    if (item.foremanName) owners.push(`โฟร์แมน ${item.foremanName}`);
    if (owners.length > 0) {
      lines.push(`  ผู้รับผิดชอบ: ${owners.join(' · ')}`);
    }
  }

  if (r.items.length > 40) {
    lines.push(`… และอีก ${r.items.length - 40} แปลง`);
  }

  return lines.join('\n');
}

export function formatHandoverDefectsCommand(r: HandoverDefectsReport): string {
  const lines: string[] = [
    `🔧 แผนเก็บงาน & ติดตามแก้ไข (แปลงรอโอนเดือนนี้) | ${r.monthLabel}`,
    `• แปลงรอโอนเดือนนี้: ${r.totalTargetPlots} แปลง (มี Defect ค้าง ${r.plotsWithOpenDefects} แปลง)`,
    `• Defect ค้างแก้รวม: ${r.totalOpenDefects} รายการ${r.totalOverdueDefects > 0 ? ` (🔴 เลยแผนแก้: ${r.totalOverdueDefects})` : ''}`,
  ];

  if (r.plots.length === 0) {
    lines.push('', '✅ ไม่มีแปลงรอโอนที่ต้องติดตามเก็บงานในเดือนนี้');
    return lines.join('\n');
  }

  lines.push('');
  for (const p of r.plots.slice(0, 20)) {
    const expShort = formatThaiShortDate(p.expectedDate, false);
    const timeTag = p.daysDiffFromToday === 0 ? '🟡 นัดโอนวันนี้' : `นัดโอน ${expShort}`;
    const fm = p.foremanName ? ` | FM: ${p.foremanName}` : '';

    lines.push(`🏠 [${p.projectName}] แปลง ${p.plotLabel} (${timeTag}${fm})`);

    const rounds: string[] = [];
    if (p.round1Date || p.round1Status) {
      rounds.push(`รอบ 1: ${p.round1Date ? formatThaiShortDate(p.round1Date, false) : '-'}${p.round1Status ? ` (${p.round1Status})` : ''}`);
    }
    if (p.round2Date || p.round2Status) {
      rounds.push(`รอบ 2: ${p.round2Date ? formatThaiShortDate(p.round2Date, false) : '-'}${p.round2Status ? ` (${p.round2Status})` : ''}`);
    }
    if (rounds.length > 0) {
      lines.push(`  • ตรวจรับ: ${rounds.join(' | ')}`);
    }

    if (p.openDefects === 0) {
      lines.push(`  • เก็บงาน: ✅ ไม่มี Defect ค้าง (แก้จบ ${p.resolvedDefects}/${p.totalDefects})`);
    } else {
      const overdueTag = p.overdueDefects > 0 ? ` | 🔴 เลยแผน ${p.overdueDefects}` : '';
      lines.push(
        `  • Defect ค้าง: ${p.openDefects}/${p.totalDefects} รายการ (คืบหน้าเฉลี่ย ${p.avgDefectProgressPct}%${overdueTag})`,
      );
      for (const note of p.urgentDefectNotes) {
        lines.push(`    - ${note}`);
      }
    }
  }

  if (r.plots.length > 20) {
    lines.push('', `… และอีก ${r.plots.length - 20} แปลง (พิมพ์ /แปลง <เลขแปลง> เพื่อเจาะดู)`);
  }

  return lines.join('\n');
}

export function formatDelayedPlotsCommand(r: DelayedPlotsReport): string {
  const dateLabel = formatThaiShortDate(r.reportDate, true);
  const scope = r.projectNames.length > 0 ? r.projectNames.join(', ') : 'ไอลิน 6+';
  const showProj = r.projectNames.length > 1;

  const lines: string[] = [
    `🐢 แปลงก่อสร้างล่าช้ากว่าแผน | ${dateLabel}`,
    `โครงการ: ${scope} | รวมล่าช้า ${r.totalDelayed} แปลง`,
  ];

  if (r.items.length === 0) {
    lines.push('', '✅ ทุกแปลงอยู่ตามแผนหรือเร็วกว่าแผน');
    return lines.join('\n');
  }

  lines.push('');
  for (const item of r.items.slice(0, 25)) {
    const flag = item.variancePct <= -15 ? '🔴' : '🟡';
    const proj = showProj ? `[${item.projectName}] ` : '';
    const fm = item.foremanName ? ` | FM: ${item.foremanName}` : '';
    lines.push(
      `  ${flag} ${proj}แปลง ${item.plotLabel}: ทำได้ ${fmtPct(item.actualPct)} / แผน ${fmtPct(item.plannedPct)} (${fmtSignedPct(item.variancePct)}${fm})`,
    );
  }
  if (r.items.length > 25) {
    lines.push(`  … และอีก ${r.items.length - 25} แปลง`);
  }

  return lines.join('\n');
}

export function formatStockCommand(r: StockReport): string {
  const dateLabel = formatThaiShortDate(r.reportDate, true);
  const lines: string[] = [
    `🏘️ สต็อกบ้านพร้อมขาย | ${dateLabel}`,
    `• ว่างพร้อมขาย: ${r.totalAvailable} แปลง | ติดจอง/รอโอน: ${r.totalBookedOrPending} แปลง`,
    '',
    '📌 แยกรายโครงการ:',
  ];

  if (r.projects.length === 0) {
    lines.push('  ไม่มีแปลงคงเหลือในโครงการเปิดขาย');
    return lines.join('\n');
  }

  for (const p of r.projects) {
    lines.push(
      `  • ${p.projectName}: ว่าง ${p.availablePlots} | จอง/รอโอน ${p.bookedOrPendingPlots} | โอนแล้ว ${p.transferredPlots}/${p.totalPlots}`,
    );
  }

  return lines.join('\n');
}

export function formatFollowUpCommand(r: FollowUpReport): string {
  const dateLabel = formatThaiShortDate(r.reportDate, true);
  const lines: string[] = [
    `📞 สรุปการติดตาม Lead & นัดเข้าชม | ${dateLabel}`,
    '',
    `• ⏰ Lead ค้างติดต่อ (>24 ชม. หลุด SLA): ${r.slaBreachTotal} ราย`,
  ];

  if (r.slaByAgent.length > 0) {
    lines.push(
      `  แยกตามเซลล์: ${r.slaByAgent.slice(0, 8).map((a) => `${a.agentName} (${a.count})`).join(', ')}`,
    );
  }

  lines.push('', `• 📅 นัดเข้าชมวันนี้: ${r.appointmentsTodayTotal} ราย`);
  for (const a of r.appointmentsToday.slice(0, 6)) {
    lines.push(`  - [${a.projectName}] เซลล์ ${a.agentName}: ${a.count} ราย`);
  }

  lines.push(`• 📅 นัดเข้าชมพรุ่งนี้: ${r.appointmentsTomorrowTotal} ราย`);
  for (const a of r.appointmentsTomorrow.slice(0, 6)) {
    lines.push(`  - [${a.projectName}] เซลล์ ${a.agentName}: ${a.count} ราย`);
  }

  return lines.join('\n');
}

export function formatPlotDetailCommand(r: PlotDetailReport): string {
  if (!r.query) {
    return 'ℹ️ กรุณาระบุเลขแปลงต่อท้ายคำสั่ง เช่น:\n/แปลง A-12 หรือ /แปลง ไอลิน6 12';
  }

  if (r.matches.length === 0) {
    return `❌ ไม่พบแปลง "${r.query}" ในโครงการที่เปิดใช้งาน\n(ลองระบุเลขแปลงสั้นๆ เช่น /แปลง 12 หรือ /แปลง A-12)`;
  }

  const lines: string[] = [`🔎 ข้อมูลแปลง "${r.query}" (${formatThaiShortDate(r.reportDate, true)})`];

  for (const m of r.matches) {
    lines.push('');
    lines.push(`🏠 [${m.projectName}] แปลง ${m.plotLabel}`);
    lines.push(
      `• ก่อสร้าง: ทำได้ ${fmtPct(m.actualPct)} / แผน ${fmtPct(m.plannedPct)} (${fmtSignedPct(m.variancePct)})${m.foremanName ? ` | FM: ${m.foremanName}` : ''}`,
    );

    const queueParts: string[] = [];
    if (m.qcPendingCount > 0) queueParts.push(`รอ QC ${m.qcPendingCount}`);
    if (m.sePendingCount > 0) queueParts.push(`รอ SE ${m.sePendingCount}`);
    if (m.reworkCount > 0) queueParts.push(`แก้ Rework ${m.reworkCount}`);
    lines.push(`• คิวตรวจ: ${queueParts.length > 0 ? queueParts.join(' | ') : 'ไม่มีคิวค้าง ✅'}`);

    const defectLine =
      m.openDefectsCount > 0
        ? `ค้างแก้ ${m.openDefectsCount} รายการ${m.overdueDefectsCount > 0 ? ` (🔴 เลยแผน ${m.overdueDefectsCount})` : ''}`
        : 'ไม่มี Defect ค้าง ✅';
    const handoverFm = m.handoverForemanName ? ` | FM เก็บงาน: ${m.handoverForemanName}` : '';
    lines.push(`• เก็บงาน/Defect: ${defectLine}${handoverFm}`);

    if (m.round1Date || m.round2Date) {
      const rounds: string[] = [];
      if (m.round1Date) rounds.push(`รอบ 1: ${formatThaiShortDate(m.round1Date, false)}${m.round1Status ? ` (${m.round1Status})` : ''}`);
      if (m.round2Date) rounds.push(`รอบ 2: ${formatThaiShortDate(m.round2Date, false)}${m.round2Status ? ` (${m.round2Status})` : ''}`);
      lines.push(`• นัดตรวจรับ: ${rounds.join(' | ')}`);
    }

    const salesParts = [m.saleStatusLabel];
    if (m.bankStatus) salesParts.push(`แบงก์: ${m.bankStatus}`);
    if (m.expectedTransferDate) {
      salesParts.push(`คาดโอน: ${formatThaiShortDate(m.expectedTransferDate, false)}`);
    }
    if (m.agentName) salesParts.push(`เซลล์: ${m.agentName}`);
    lines.push(`• ฝ่ายขาย: ${salesParts.join(' | ')}`);
    lines.push(
      `• เอกสาร/มิเตอร์: ใบอนุญาต ${m.permitBadge} | ทะเบียนบ้าน ${m.registrationBadge} | น้ำ ${m.waterMeterBadge} | ไฟ ${m.electricMeterBadge}`,
    );
  }

  if (r.totalMatched > r.matches.length) {
    lines.push(
      '',
      `ℹ️ พบทั้งหมด ${r.totalMatched} แปลง (แสดง ${r.matches.length} รายการแรก — ระบุชื่อโครงการเพิ่มได้ เช่น /แปลง ไอลิน6 ${r.query})`,
    );
  }

  return lines.join('\n');
}

const ADMIN_DOC_META: Record<
  AdminDocType,
  { title: string; command: string; icon: string; isMeter: boolean }
> = {
  registration: { title: 'ทะเบียนบ้าน', command: '/ทะเบียนบ้าน', icon: '📑', isMeter: false },
  permit: { title: 'ใบอนุญาตก่อสร้าง', command: '/ใบอนุญาต', icon: '📋', isMeter: false },
  water_meter: { title: 'มิเตอร์น้ำประปา', command: '/มิเตอร์น้ำ', icon: '💧', isMeter: true },
  electric_meter: { title: 'มิเตอร์ไฟฟ้า', command: '/มิเตอร์ไฟ', icon: '⚡', isMeter: true },
};

export function formatCompletedHousesCommand(r: CompletedHousesReport): string {
  if (!r.projectName) {
    const projectList =
      r.availableProjects.length > 0 ? r.availableProjects.join(', ') : 'ไอลิน6, ไอลิน 4';
    const prefix = r.rawArgs
      ? `❌ ไม่พบโครงการ "${r.rawArgs}"\n`
      : 'ℹ️ กรุณาระบุชื่อโครงการต่อท้ายคำสั่ง เช่น:\n';
    return [
      `${prefix}• /บ้านเสร็จ ไอลิน6 (ดูบ้านเสร็จทั้งโครงการ)`,
      `• /บ้านเสร็จ ไอลิน6 13,14,15,16 (เช็กเฉพาะแปลงที่เลือก)`,
      `โครงการที่เปิดอยู่: ${projectList}`,
    ].join('\n');
  }

  const dateLabel = formatThaiShortDate(r.reportDate, true);

  if (r.mode === 'selected_plots') {
    const foundItems = r.selectedItems.filter((i) => i.found);
    const completedCount = foundItems.filter((i) => i.isCompleted).length;
    const inProgressCount = foundItems.length - completedCount;
    const notFoundCount = r.selectedItems.length - foundItems.length;

    const summaryParts = [
      `ตรวจ ${r.selectedItems.length} แปลง: เสร็จแล้ว ${completedCount} หลัง`,
      `ยังไม่เสร็จ ${inProgressCount} หลัง`,
    ];
    if (notFoundCount > 0) summaryParts.push(`ไม่พบ ${notFoundCount}`);

    const lines: string[] = [
      `🏡 เช็กสถานะบ้านเสร็จ | โครงการ ${r.projectName} (${dateLabel})`,
      `• ${summaryParts.join(' | ')}`,
      '',
    ];

    for (const item of r.selectedItems) {
      if (!item.found) {
        lines.push(`  ❓ แปลง ${item.plotLabel}: ไม่พบในโครงการ ${r.projectName}`);
        continue;
      }
      if (item.isCompleted) {
        const icon = item.isTransferred ? '👑' : '✅';
        lines.push(`  ${icon} แปลง ${item.plotLabel}: เสร็จแล้ว (100% | ${item.saleStatusLabel})`);
      } else {
        const qcNote = item.qcPendingCount > 0 ? ` (รอ QC ${item.qcPendingCount})` : '';
        lines.push(`  🏗️ แปลง ${item.plotLabel}: ${fmtPct(item.actualPct)}${qcNote}`);
      }
    }

    return lines.join('\n');
  }

  const totalCompleted = r.completedNotTransferred.length + r.transferred.length;
  const lines: string[] = [
    `🏡 สรุปบ้านสร้างเสร็จ | โครงการ ${r.projectName} (${dateLabel})`,
    `• สร้างเสร็จแล้วทั้งหมด: ${totalCompleted}/${r.totalPlotsInProject} แปลง (ยังไม่โอน ${r.completedNotTransferred.length} | โอนแล้ว ${r.transferred.length})`,
  ];

  if (totalCompleted === 0) {
    lines.push('', 'ยังไม่มีแปลงที่สร้างเสร็จ 100% ในโครงการนี้');
    return lines.join('\n');
  }

  if (r.completedNotTransferred.length > 0) {
    lines.push('', `✅ สร้างเสร็จแล้ว (ยังไม่โอน — ${r.completedNotTransferred.length} แปลง):`);
    lines.push(`  แปลง ${r.completedNotTransferred.map((i) => i.plotLabel).join(', ')}`);
  }

  if (r.transferred.length > 0) {
    lines.push('', `👑 โอนกรรมสิทธิ์แล้ว (${r.transferred.length} แปลง):`);
    lines.push(`  แปลง ${r.transferred.map((i) => i.plotLabel).join(', ')}`);
  }

  return lines.join('\n');
}

export function formatAdminDocCommand(r: AdminDocReport): string {
  const meta = ADMIN_DOC_META[r.docType];

  if (!r.projectName) {
    const projectList =
      r.availableProjects.length > 0 ? r.availableProjects.join(', ') : 'ไอลิน6, ไอลิน 4';
    const prefix = r.rawArgs
      ? `❌ ไม่พบโครงการ "${r.rawArgs}"\n`
      : 'ℹ️ กรุณาระบุชื่อโครงการต่อท้ายคำสั่ง เช่น:\n';
    return [
      `${prefix}• ${meta.command} ไอลิน6 (ดูทั้งโครงการ)`,
      `• ${meta.command} ไอลิน6 13,14,15,16 (เช็กเฉพาะแปลงที่เลือก)`,
      `โครงการที่เปิดอยู่: ${projectList}`,
    ].join('\n');
  }

  const dateLabel = formatThaiShortDate(r.reportDate, true);
  const formatConstructionTag = (isDone: boolean, pct: number) =>
    isDone ? 'บ้านเสร็จ 100% ✅' : `ก่อสร้าง ${fmtPct(pct)}`;

  if (r.mode === 'selected_plots') {
    const found = r.selectedItems.filter((i) => i.found);
    const doneCnt = found.filter((i) => i.bucket === 'done').length;
    const paidCnt = found.filter((i) => i.bucket === 'paid').length;
    const inProgCnt = found.filter((i) => i.bucket === 'in_progress').length;
    const notStartCnt = found.filter((i) => i.bucket === 'not_started').length;

    const counts: string[] = [`ได้/เสร็จแล้ว ${doneCnt}`];
    if (meta.isMeter && paidCnt > 0) counts.push(`จ่ายแล้วรอติด ${paidCnt}`);
    if (inProgCnt > 0) counts.push(`ยื่น/รอผล ${inProgCnt}`);
    if (notStartCnt > 0) counts.push(`ยังไม่ทำ ${notStartCnt}`);

    const lines: string[] = [
      `${meta.icon} เช็ก${meta.title} | โครงการ ${r.projectName} (${dateLabel})`,
      `• ตรวจ ${r.selectedItems.length} แปลง: ${counts.join(' | ')}`,
      '',
    ];

    for (const item of r.selectedItems) {
      if (!item.found) {
        lines.push(`  ❓ แปลง ${item.plotLabel}: ไม่พบในโครงการ ${r.projectName}`);
        continue;
      }
      const meterPart = item.meterNo ? ` [เลข: ${item.meterNo}]` : '';
      const photoPart = meta.isMeter && item.imageUrl ? ' 📸' : '';
      lines.push(
        `  ${item.docIcon} แปลง ${item.plotLabel}: ${item.docStatusLabel}${meterPart}${photoPart} | ${formatConstructionTag(item.isHouseCompleted, item.actualPct)}`,
      );
    }

    const photoCount = meta.isMeter
      ? r.selectedItems.filter((i) => i.found && Boolean(i.imageUrl)).length
      : 0;
    if (photoCount > 0) {
      lines.push('', `📸 มีรูปถ่าย${meta.title}: ${photoCount} แปลง (ดูการ์ดรูปด้านล่าง)`);
    }

    return lines.join('\n');
  }

  const summaryParts = [
    `${meta.isMeter ? 'ติดตั้ง/ได้แล้ว' : 'ได้รับแล้ว'}: ${r.doneItems.length}`,
  ];
  if (meta.isMeter) {
    summaryParts.push(`จ่ายแล้วรอติด: ${r.paidItems.length}`);
  }
  summaryParts.push(`กำลังยื่น/รอผล: ${r.inProgressItems.length}`);
  summaryParts.push(`ยังไม่ดำเนินการ: ${r.notStartedCount}`);

  const lines: string[] = [
    `${meta.icon} สถานะ${meta.title} | โครงการ ${r.projectName} (${dateLabel})`,
    `• ${summaryParts.join(' | ')} (รวม ${r.totalPlotsInProject} แปลง)`,
  ];

  const allPhotoCount = meta.isMeter
    ? [...r.doneItems, ...r.paidItems, ...r.inProgressItems].filter((i) => Boolean(i.imageUrl))
        .length
    : 0;
  if (allPhotoCount > 0) {
    lines.push(`• 📸 มีรูปถ่าย${meta.title}: ${allPhotoCount} แปลง (ดูการ์ดรูปด้านล่าง)`);
  }

  if (r.doneItems.length > 0) {
    const doneCompleted = r.doneItems.filter((i) => i.isHouseCompleted);
    const doneBuilding = r.doneItems.filter((i) => !i.isHouseCompleted);
    lines.push('', `✅ ${meta.isMeter ? 'ติดตั้ง/ได้รับแล้ว' : 'ได้รับแล้ว'} (${r.doneItems.length} แปลง):`);
    if (doneCompleted.length > 0) {
      lines.push(`  • บ้านเสร็จ 100% (${doneCompleted.length}): แปลง ${doneCompleted.map((i) => i.plotLabel).join(', ')}`);
    }
    if (doneBuilding.length > 0) {
      lines.push(
        `  • กำลังก่อสร้าง (${doneBuilding.length}): ${doneBuilding.map((i) => `แปลง ${i.plotLabel} (${fmtPct(i.actualPct)})`).join(', ')}`,
      );
    }
  }

  if (meta.isMeter && r.paidItems.length > 0) {
    lines.push('', `💳 จ่ายเงินแล้ว รอติดตั้ง (${r.paidItems.length} แปลง):`);
    for (const item of r.paidItems.slice(0, 25)) {
      lines.push(
        `  • แปลง ${item.plotLabel} (${formatConstructionTag(item.isHouseCompleted, item.actualPct)})`,
      );
    }
    if (r.paidItems.length > 25) {
      lines.push(`  … และอีก ${r.paidItems.length - 25} แปลง`);
    }
  }

  if (r.inProgressItems.length > 0) {
    lines.push('', `🟠 กำลังยื่น / รอผล (${r.inProgressItems.length} แปลง):`);
    for (const item of r.inProgressItems.slice(0, 25)) {
      lines.push(
        `  • แปลง ${item.plotLabel}: ${item.docStatusLabel} (${formatConstructionTag(item.isHouseCompleted, item.actualPct)})`,
      );
    }
    if (r.inProgressItems.length > 25) {
      lines.push(`  … และอีก ${r.inProgressItems.length - 25} แปลง`);
    }
  }

  if (r.completedHouseNotStarted.length > 0) {
    lines.push(
      '',
      `⚠️ บ้านเสร็จ 100% แต่ยังไม่ดำเนินการ${meta.title} (${r.completedHouseNotStarted.length} แปลง):`,
      `  แปลง ${r.completedHouseNotStarted.map((i) => i.plotLabel).join(', ')}`,
    );
  }

  return lines.join('\n');
}

/**
 * Builds an optional Flex Message Carousel of meter installation photos for `/มิเตอร์น้ำ` and `/มิเตอร์ไฟ`.
 * Returns `null` for non-meter commands or when no plots have meter photos.
 */
export function formatAdminDocPhotoFlex(r: AdminDocReport): LineFlexMessage | null {
  if (!r.projectName) return null;
  if (r.docType !== 'water_meter' && r.docType !== 'electric_meter') return null;

  const sourceItems =
    r.mode === 'selected_plots'
      ? r.selectedItems.filter((i) => i.found && Boolean(i.imageUrl))
      : [...r.doneItems, ...r.paidItems, ...r.inProgressItems].filter((i) => Boolean(i.imageUrl));

  if (sourceItems.length === 0) return null;

  const cards: MeterPhotoCardInput[] = sourceItems.map((item) => ({
    projectName: r.projectName as string,
    plotLabel: item.plotLabel,
    meterType: r.docType as 'water_meter' | 'electric_meter',
    statusLabel: item.docStatusLabel,
    meterNo: item.meterNo,
    docDate: item.docDate,
    isHouseCompleted: item.isHouseCompleted,
    actualPct: item.actualPct,
    imageUrl: item.imageUrl as string,
  }));

  return buildMeterPhotosFlexMessage(cards, r.projectName, r.docType);
}
