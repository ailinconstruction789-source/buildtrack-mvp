'use client';

import React from 'react';
import {
  extractCashValueFromPromoRow,
  formatShortThaiDate,
  getDefaultTransferPromoDecision,
  type PartitionedPlotPromotions,
  type TransferPromoDecision,
  type TransferPromoRowLike,
} from '@/lib/promotions/transferPromotions';

export interface TransferPromotionPricingPanelProps {
  /** Current net sale price string (already reflects applied transfer/extra discounts) */
  price: string;
  /** Current Land Office appraisal price (ทด.13) string */
  landOfficePrice: string;
  /** Optional catalog selling price from plots.selling_price for reference */
  plotSellingPrice?: number | null;
  /** Reference transfer date (YYYY-MM-DD) for evaluating transfer-day promo deadlines */
  eventDate?: string;
  /** All promotions of the plot partitioned into booking-day, freebies, transfer-conditioned, etc. */
  partitionedPromos: PartitionedPlotPromotions;
  /** Transfer-day promo decisions map */
  transferPromoDecisions: Record<string, TransferPromoDecision>;
  onDecisionChange: (key: string, decision: TransferPromoDecision, autoUndoAmount?: number) => void;
  /** Override reasons map */
  transferPromoOverrideReasons: Record<string, string>;
  onOverrideReasonChange: (key: string, reason: string) => void;
  /** IDs of transfer-conditioned cash promos currently deducted from sale price */
  appliedTransferDiscountIds: string[];
  onToggleApplyTransferDiscount: (key: string, amount: number) => void;
  /** Extra ad-hoc transfer-day discount (บาท) & note */
  extraTransferDiscount: string;
  onExtraTransferDiscountChange: (val: string) => void;
  extraTransferDiscountNote: string;
  onExtraTransferDiscountNoteChange: (val: string) => void;
  /** Numeric sum of currently toggled transfer-conditioned discounts */
  appliedTransferDiscountTotal: number;
  /** Numeric extra transfer-day discount currently deducted from price */
  appliedExtraDiscount: number;
  /** Disable all interactive controls */
  locked?: boolean;
  /** Whether this panel is rendered for an already-handed-over deal */
  isHandoverStage?: boolean;
  /** Render editable sale price & ทด.13 inputs inside this panel (used in Lead modal post-handover) */
  showPriceInputs?: boolean;
  onPriceChange?: (val: string) => void;
  onLandOfficePriceChange?: (val: string) => void;
  /** Standalone save button for post-handover pricing/discount updates */
  canSaveStandalone?: boolean;
  savingStandalone?: boolean;
  onSaveStandalone?: () => void;
  /** Optional inline error message */
  errorMessage?: string;
  /** Compact mode for narrower sidebars like Project Map */
  compact?: boolean;
}

function parseNumericPrice(raw?: string | number | null): number {
  if (raw == null || raw === '') return 0;
  const cleaned = String(raw).replace(/,/g, '').trim();
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? num : 0;
}

function resolvePromoCashAmount(row: TransferPromoRowLike): number {
  const fromHelper = extractCashValueFromPromoRow(row);
  if (fromHelper > 0) return fromHelper;
  const name = String(row.item_name || '');
  const m = name.match(/฿\s*([\d,]+)|([\d,]+)\s*บาท/);
  if (m) {
    const num = Number((m[1] || m[2] || '').replace(/,/g, ''));
    if (Number.isFinite(num) && num > 0) return num;
  }
  return 0;
}

export default function TransferPromotionPricingPanel({
  price,
  landOfficePrice,
  plotSellingPrice,
  eventDate,
  partitionedPromos,
  transferPromoDecisions,
  onDecisionChange,
  transferPromoOverrideReasons,
  onOverrideReasonChange,
  appliedTransferDiscountIds,
  onToggleApplyTransferDiscount,
  extraTransferDiscount,
  onExtraTransferDiscountChange,
  extraTransferDiscountNote,
  onExtraTransferDiscountNoteChange,
  appliedTransferDiscountTotal,
  appliedExtraDiscount,
  locked = false,
  isHandoverStage = false,
  showPriceInputs = false,
  onPriceChange,
  onLandOfficePriceChange,
  canSaveStandalone = false,
  savingStandalone = false,
  onSaveStandalone,
  errorMessage,
  compact = false,
}: TransferPromotionPricingPanelProps) {
  const {
    bookingDayDiscounts,
    regularFreebies,
    transferConditioned,
    legacyFullCashRow,
  } = partitionedPromos;

  const netPriceNum = parseNumericPrice(price);
  const landOfficeNum = parseNumericPrice(landOfficePrice);
  const totalNewDeductions = appliedTransferDiscountTotal + appliedExtraDiscount;
  const preTransferDeductionPrice = netPriceNum + totalNewDeductions;

  const bookingDiscountItems: { id: string; label: string; amount: number; isTransferExtraRecorded: boolean }[] = [];
  if (legacyFullCashRow) {
    bookingDiscountItems.push({
      id: String(legacyFullCashRow.id || 'legacy-cash'),
      label: legacyFullCashRow.item_name || 'เปลี่ยนเป็นส่วนลดเงินสด',
      amount: resolvePromoCashAmount(legacyFullCashRow),
      isTransferExtraRecorded: false,
    });
  }
  bookingDayDiscounts.forEach((row, idx) => {
    const remarks = String(row.remarks || '');
    const isTransferExtraRecorded =
      remarks.includes('[ส่วนลดพิเศษวันโอน]') || String(row.category || '').trim() === 'ส่วนลดวันโอน';
    bookingDiscountItems.push({
      id: String(row.id || `booking-disc-${idx}`),
      label: row.item_name || 'ส่วนลดโปรโมชั่น',
      amount: resolvePromoCashAmount(row),
      isTransferExtraRecorded,
    });
  });

  const totalRecordedPriorDiscounts = bookingDiscountItems.reduce((sum, item) => sum + item.amount, 0);
  const hasAnyPromotions =
    bookingDiscountItems.length > 0 ||
    transferConditioned.length > 0 ||
    regularFreebies.length > 0;

  return (
    <div
      data-testid="transfer-promotion-pricing-panel"
      className={`bg-white/95 rounded-xl border border-amber-300 shadow-xs space-y-3 ${compact ? 'p-3 text-xs' : 'p-3.5 text-xs'}`}
    >
      {/* Header */}
      <div className="flex items-center justify-between gap-2 flex-wrap border-b border-amber-100 pb-2">
        <span className="font-black text-slate-800 text-xs sm:text-sm">
          💰 สรุปโปรโมชั่นและราคาบ้านสุทธิวันโอน
        </span>
        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
          isHandoverStage
            ? 'text-sky-800 bg-sky-50 border-sky-200'
            : 'text-emerald-800 bg-emerald-100 border-emerald-200'
        }`}>
          {isHandoverStage ? 'แก้ไขราคาโอน / ส่วนลดย้อนหลังได้' : 'ขั้นตอนโอนกรรมสิทธิ์'}
        </span>
      </div>

      {/* Optional inline editable Sale Price & ทด.13 inputs (used on Handover deals in Lead modal) */}
      {showPriceInputs && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <label className="block text-xs font-bold text-emerald-800">
            ราคาขายสุทธิ (บาท)
            <input
              type="number"
              aria-label="ราคาขายสุทธิ (หลังโอน)"
              disabled={locked || savingStandalone}
              value={price}
              onChange={(e) => onPriceChange?.(e.target.value)}
              placeholder="เช่น 2080000"
              className="mt-1 block w-full border border-emerald-300 bg-emerald-50/40 rounded-xl px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus:border-emerald-500 disabled:bg-slate-100"
            />
          </label>
          <label className="block text-xs font-bold text-blue-800">
            ราคา ทด.13 (บาท)
            <input
              type="number"
              aria-label="ราคา ทด.13 (หลังโอน)"
              disabled={locked || savingStandalone}
              value={landOfficePrice}
              onChange={(e) => onLandOfficePriceChange?.(e.target.value)}
              placeholder="เช่น 2200000"
              className="mt-1 block w-full border border-blue-300 bg-blue-50/40 rounded-xl px-3 py-2 text-sm font-bold text-slate-900 focus:outline-none focus:border-blue-500 disabled:bg-slate-100"
            />
          </label>
        </div>
      )}

      {/* 1. Booking-day & previously recorded discounts (shown for reference, never double-deducted) */}
      {bookingDiscountItems.length > 0 && (
        <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-2.5 space-y-1.5">
          <div className="flex items-center justify-between gap-1 flex-wrap">
            <span className="text-[11px] font-black text-amber-950">
              🏷️ ส่วนลดที่บันทึกไว้แล้ว ({bookingDiscountItems.length} รายการ)
            </span>
            <span className="text-[10px] font-bold text-amber-800 bg-white border border-amber-200 px-1.5 py-0.5 rounded-md">
              หักรวมในราคาตกลงแล้ว (ไม่หักซ้ำ)
            </span>
          </div>
          <div className="space-y-1">
            {bookingDiscountItems.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-2 text-[11px] bg-white/90 border border-amber-100 rounded-lg px-2.5 py-1.5"
              >
                <span className="font-semibold text-slate-800 truncate">
                  {item.isTransferExtraRecorded ? '💸 ' : '🏷️ '}
                  {item.label}
                </span>
                {item.amount > 0 && (
                  <span className="font-black text-amber-800 shrink-0">
                    -฿{item.amount.toLocaleString('th-TH')}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2. Transfer-day conditioned promotions */}
      {transferConditioned.length > 0 && (
        <div className="bg-white rounded-xl p-2.5 border-2 border-indigo-200 space-y-2">
          <div className="flex items-center justify-between flex-wrap gap-1 border-b border-indigo-100 pb-1.5">
            <span className="text-xs font-black text-indigo-950">
              🎯 ตรวจสิทธิ์โปรเงื่อนไขวันโอน ({transferConditioned.length} รายการ)
            </span>
            {eventDate && (
              <span className="text-[10px] font-bold text-indigo-700 bg-indigo-50 px-2 py-0.5 rounded-full border border-indigo-200">
                เทียบกับวันโอน: {formatShortThaiDate(eventDate) || eventDate}
              </span>
            )}
          </div>

          <div className="space-y-2">
            {transferConditioned.map((tp, idx) => {
              const key = String(tp.row.id || idx);
              const decision = transferPromoDecisions[key] || getDefaultTransferPromoDecision(tp);
              const isDiscountApplied = appliedTransferDiscountIds.includes(key);
              const statusTone =
                tp.eligibility === 'expired'
                  ? 'bg-rose-100 text-rose-900 border-rose-300'
                  : tp.eligibility === 'on_track' || tp.eligibility === 'urgent' || tp.eligibility === 'approved'
                  ? 'bg-emerald-100 text-emerald-900 border-emerald-300'
                  : tp.eligibility === 'forfeited'
                  ? 'bg-slate-200 text-slate-600 border-slate-300'
                  : 'bg-indigo-50 text-indigo-800 border-indigo-200';

              return (
                <div
                  key={key}
                  className={`p-2.5 rounded-xl border space-y-2 ${
                    decision === 'forfeit'
                      ? 'bg-slate-50 border-slate-200'
                      : decision === 'override'
                      ? 'bg-amber-50/60 border-amber-300'
                      : 'bg-emerald-50/40 border-emerald-200'
                  }`}
                >
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-1.5">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-xs font-black text-slate-900">
                          {tp.isCashOrDiscount ? '💵' : '🎁'} {tp.row.item_name}
                        </span>
                        {tp.cashValue > 0 && (
                          <span className="text-[10px] font-black text-emerald-800 bg-emerald-50 border border-emerald-200 px-1.5 py-0.5 rounded">
                            ฿{tp.cashValue.toLocaleString('th-TH')}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] font-semibold text-slate-600 mt-0.5">
                        เงื่อนไข: {tp.conditionText}
                      </p>
                    </div>

                    <span className={`text-[10px] font-black px-2 py-0.5 rounded-lg border shrink-0 w-fit ${statusTone}`}>
                      {tp.eligibility === 'expired'
                        ? `🔴 เลยกำหนด ${Math.abs(tp.daysRemaining || 0)} วัน`
                        : tp.eligibility === 'on_track' || tp.eligibility === 'urgent'
                        ? `🟢 โอนทันกำหนด (${tp.deadlineThaiLabel})`
                        : tp.statusBadgeText}
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      disabled={locked || savingStandalone}
                      onClick={() => onDecisionChange(key, 'approve')}
                      className={`px-2 py-1 rounded-lg text-[11px] font-black border cursor-pointer transition-all ${
                        decision === 'approve'
                          ? 'bg-emerald-600 text-white border-emerald-600 shadow-2xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-emerald-50'
                      }`}
                    >
                      ✅ อนุมัติสิทธิ์
                    </button>
                    <button
                      type="button"
                      disabled={locked || savingStandalone}
                      onClick={() => onDecisionChange(key, 'forfeit', isDiscountApplied ? tp.cashValue : 0)}
                      className={`px-2 py-1 rounded-lg text-[11px] font-black border cursor-pointer transition-all ${
                        decision === 'forfeit'
                          ? 'bg-rose-600 text-white border-rose-600 shadow-2xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-rose-50'
                      }`}
                    >
                      ❌ ตัดสิทธิ์
                    </button>
                    <button
                      type="button"
                      disabled={locked || savingStandalone}
                      onClick={() => onDecisionChange(key, 'override')}
                      className={`px-2 py-1 rounded-lg text-[11px] font-black border cursor-pointer transition-all ${
                        decision === 'override'
                          ? 'bg-amber-500 text-white border-amber-500 shadow-2xs'
                          : 'bg-white text-slate-600 border-slate-200 hover:bg-amber-50'
                      }`}
                    >
                      🟡 อนุโลม
                    </button>

                    {tp.isCashOrDiscount &&
                      tp.cashValue > 0 &&
                      (decision === 'approve' || decision === 'override') &&
                      (tp.isDiscountAlreadyDeducted ? (
                        <span className="ml-auto px-2.5 py-1 rounded-lg text-[11px] font-black border bg-emerald-50 text-emerald-800 border-emerald-200">
                          ✓ หักจากราคาขายแล้ว (-฿{tp.cashValue.toLocaleString('th-TH')})
                        </span>
                      ) : (
                        <button
                          type="button"
                          disabled={locked || savingStandalone}
                          onClick={() => onToggleApplyTransferDiscount(key, tp.cashValue)}
                          className={`ml-auto px-2.5 py-1 rounded-lg text-[11px] font-black border cursor-pointer transition-all ${
                            isDiscountApplied
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-indigo-50 text-indigo-800 border-indigo-300 hover:bg-indigo-100'
                          }`}
                        >
                          {isDiscountApplied
                            ? `✓ หัก ฿${tp.cashValue.toLocaleString('th-TH')} จากราคาขายแล้ว (กดเพื่อยกเลิก)`
                            : `💰 หักส่วนลด ฿${tp.cashValue.toLocaleString('th-TH')} จากราคาขาย`}
                        </button>
                      ))}
                  </div>

                  {decision === 'override' && (
                    <input
                      type="text"
                      disabled={locked || savingStandalone}
                      aria-label={`เหตุผลอนุโลม ${tp.row.item_name}`}
                      value={transferPromoOverrideReasons[key] || ''}
                      onChange={(e) => onOverrideReasonChange(key, e.target.value)}
                      placeholder="ระบุเหตุผลการอนุโลม เช่น ธนาคารอนุมัติช้า / ผู้บริหารอนุมัติ..."
                      className="w-full px-2.5 py-1.5 text-xs font-medium bg-white border border-amber-300 rounded-lg"
                    />
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 3. Regular freebies received by customer */}
      {regularFreebies.length > 0 && (
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-2.5 space-y-1.5">
          <div className="text-[11px] font-black text-emerald-950">
            🎁 ของแถมและสิทธิพิเศษที่ลูกค้าได้รับ ({regularFreebies.length} รายการ)
          </div>
          <div className="flex flex-wrap gap-1.5">
            {regularFreebies.map((row, idx) => (
              <span
                key={String(row.id || `freebie-${idx}`)}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white border border-emerald-200 text-[11px] font-semibold text-emerald-900"
              >
                <span>✓</span>
                <span>{row.item_name || 'ของแถม'}</span>
                {row.quantity && row.quantity > 1 && (
                  <span className="text-[10px] font-bold text-emerald-700">×{row.quantity}</span>
                )}
              </span>
            ))}
          </div>
        </div>
      )}

      {!hasAnyPromotions && (
        <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200/80 rounded-lg px-2.5 py-1.5">
          ℹ️ แปลงนี้ยังไม่มีรายการโปรโมชั่นที่บันทึกไว้ในระบบ (สามารถกรอกส่วนลดเพิ่มเติมด้านล่างได้)
        </p>
      )}

      {/* 4. Extra transfer-day discount input (auto-deducts from sale price) */}
      <div className="rounded-xl border border-sky-200 bg-sky-50/50 p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-1 flex-wrap">
          <span className="text-[11px] font-black text-sky-950">
            ➕ ส่วนลดพิเศษเพิ่มเติม ณ วันโอน (ถ้ามี)
          </span>
          {appliedExtraDiscount > 0 && (
            <span className="text-[10px] font-black text-sky-800 bg-white border border-sky-200 px-1.5 py-0.5 rounded-md">
              หักจากราคาขายแล้ว -฿{appliedExtraDiscount.toLocaleString('th-TH')}
            </span>
          )}
        </div>
        <div className={`grid gap-2 ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'}`}>
          <input
            type="number"
            min={0}
            step="any"
            aria-label="ส่วนลดพิเศษเพิ่มเติม ณ วันโอน (บาท)"
            disabled={locked || savingStandalone}
            value={extraTransferDiscount}
            onChange={(e) => onExtraTransferDiscountChange(e.target.value)}
            placeholder="จำนวนเงินส่วนลด (บาท) เช่น 50000"
            className="w-full px-3 py-1.5 text-xs font-bold bg-white border border-sky-300 rounded-lg text-slate-900 focus:outline-none focus:border-sky-500 disabled:bg-slate-100"
          />
          <input
            type="text"
            aria-label="รายละเอียดส่วนลดเพิ่มเติม"
            disabled={locked || savingStandalone}
            value={extraTransferDiscountNote}
            onChange={(e) => onExtraTransferDiscountNoteChange(e.target.value)}
            placeholder="รายละเอียด เช่น ส่วนลดเพิ่มวันโอน / ช่วยค่าโอน"
            className="w-full px-3 py-1.5 text-xs font-medium bg-white border border-sky-200 rounded-lg text-slate-800 focus:outline-none focus:border-sky-500 disabled:bg-slate-100"
          />
        </div>
      </div>

      {/* 5. Real-time Net Price Calculation Breakdown */}
      <div
        data-testid="transfer-net-price-summary"
        className="rounded-xl border border-slate-200 bg-slate-50/90 p-3 space-y-1.5 text-xs"
      >
        <div className="text-[11px] font-black text-slate-700 uppercase tracking-wide pb-1 border-b border-slate-200/80">
          🧮 สรุปการคำนวณราคาบ้านที่ลูกค้าได้รับจริง
        </div>

        {typeof plotSellingPrice === 'number' && plotSellingPrice > 0 && (
          <div className="flex justify-between items-center text-slate-500">
            <span>ราคาตั้งขายแปลง (List Price):</span>
            <span className="font-semibold">฿{plotSellingPrice.toLocaleString('th-TH')} บาท</span>
          </div>
        )}

        <div className="flex justify-between items-center text-slate-700">
          <span>ราคาขายตกลง (ก่อนหักส่วนลดเพิ่มวันโอน):</span>
          <span className="font-bold text-slate-900">
            {preTransferDeductionPrice > 0 ? `฿${preTransferDeductionPrice.toLocaleString('th-TH')} บาท` : 'ยังไม่ระบุ'}
          </span>
        </div>

        {totalRecordedPriorDiscounts > 0 && (
          <div className="flex justify-between items-center text-amber-800 text-[11px]">
            <span>• ส่วนลดเดิมที่บันทึกไว้แล้ว (รวมในราคาตกลงแล้ว):</span>
            <span className="font-bold">฿{totalRecordedPriorDiscounts.toLocaleString('th-TH')}</span>
          </div>
        )}

        {appliedTransferDiscountTotal > 0 && (
          <div className="flex justify-between items-center text-indigo-700 font-semibold">
            <span>หัก: ส่วนลดเงื่อนไขวันโอนที่กดใช้:</span>
            <span className="font-black">-฿{appliedTransferDiscountTotal.toLocaleString('th-TH')} บาท</span>
          </div>
        )}

        {appliedExtraDiscount > 0 && (
          <div className="flex justify-between items-center text-sky-700 font-semibold">
            <span>หัก: ส่วนลดพิเศษเพิ่มเติม ณ วันโอน:</span>
            <span className="font-black">-฿{appliedExtraDiscount.toLocaleString('th-TH')} บาท</span>
          </div>
        )}

        <div className="flex justify-between items-center pt-1.5 mt-1 border-t border-slate-200">
          <span className="font-black text-emerald-900 text-xs sm:text-sm">
            ราคาบ้านสุทธิที่ลูกค้าได้รับจริง:
          </span>
          <span className="font-black text-emerald-700 text-sm sm:text-base">
            {price !== '' ? `฿${netPriceNum.toLocaleString('th-TH')} บาท` : 'ยังไม่ระบุ'}
          </span>
        </div>

        <div className="flex justify-between items-center text-slate-600 pt-0.5">
          <span>📑 ยอด ทด.13 (ราคาจดทะเบียนที่ดิน):</span>
          <span className="font-bold text-blue-700">
            {landOfficePrice !== ''
              ? `฿${landOfficeNum.toLocaleString('th-TH')} บาท`
              : <span className="text-amber-700 font-medium">ยังไม่ระบุ</span>}
          </span>
        </div>
      </div>

      {/* Standalone Save Action (for Handover deals where main stage button is locked) */}
      {canSaveStandalone && onSaveStandalone && (
        <div className="space-y-1.5 pt-1">
          <button
            type="button"
            disabled={savingStandalone}
            onClick={onSaveStandalone}
            className="w-full py-2.5 px-4 bg-emerald-600 hover:bg-emerald-700 text-white font-black text-xs rounded-xl shadow-xs transition-colors cursor-pointer disabled:opacity-50"
          >
            {savingStandalone ? 'กำลังบันทึกราคาโอน / ส่วนลด...' : '💾 บันทึกราคาโอน / ส่วนลด'}
          </button>
          {errorMessage && (
            <p role="alert" className="text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 rounded-lg px-2.5 py-1.5">
              ⚠️ {errorMessage}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
