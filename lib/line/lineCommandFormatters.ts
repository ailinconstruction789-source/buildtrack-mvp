import { formatThaiShortDate } from './bangkokDate';
import type {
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
    '',
    '🏗️ ฝั่งก่อสร้าง & QC (ไอลิน 6+)',
    '• /qc — ดูคิวรอตรวจ QC / รอ PE / งานค้างนาน',
    '• /ล่าช้า — ดูแปลงที่ก่อสร้างช้ากว่าแผน',
    '• /เก็บงาน — แผนเก็บงาน & ติดตามแก้ Defect แปลงคาดโอน',
    '',
    '💼 ฝั่งขาย (รวมโครงการเปิดขาย)',
    '• /จอง — ยอดจองและยกเลิกในเดือนนี้',
    '• /โอน — ยอดโอนสำเร็จในเดือนนี้',
    '• /คาดโอน — ตารางติดตามบ้านรอโอนเดือนนี้ (รอโอน/โอนแล้ว/เช่า)',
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
  const lines: string[] = [
    `📝 ยอดจอง | เดือน ${r.monthLabel}`,
    `• จองใหม่: ${r.bookingsCount} แปลง | ยกเลิก: ${r.cancellationsCount} | สุทธิ: ${r.netBookingsCount} แปลง`,
  ];

  if (r.byProject.length > 0) {
    lines.push(`• แยกโครงการ: ${r.byProject.map((p) => `${p.projectName} ${p.count}`).join(' | ')}`);
  }

  if (r.items.length === 0) {
    lines.push('', 'ยังไม่มีรายการจองใหม่ในเดือนนี้');
    return lines.join('\n');
  }

  lines.push('', '📋 รายการแปลงที่จองเดือนนี้:');
  for (const item of r.items.slice(0, 30)) {
    const d = formatThaiShortDate(item.bookingDate, false);
    const agent = item.agentName ? ` | เซลล์: ${item.agentName}` : '';
    lines.push(`  • [${item.projectName}] แปลง ${item.plotLabel} (${d} | ${item.stageLabel}${agent})`);
  }
  if (r.items.length > 30) {
    lines.push(`  … และอีก ${r.items.length - 30} แปลง`);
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
  }

  if (r.totalMatched > r.matches.length) {
    lines.push(
      '',
      `ℹ️ พบทั้งหมด ${r.totalMatched} แปลง (แสดง ${r.matches.length} รายการแรก — ระบุชื่อโครงการเพิ่มได้ เช่น /แปลง ไอลิน6 ${r.query})`,
    );
  }

  return lines.join('\n');
}
