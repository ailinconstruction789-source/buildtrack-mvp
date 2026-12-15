'use client';

import React from 'react';
import { AlertTriangle, Camera, CheckCircle2, Home, X } from 'lucide-react';
import {
  getReadinessPhotoUrl,
  getSlotsForTaskKind,
  type ForemanGateCheckResult,
  type HouseRegistrationSlotKey,
  type HouseRegistrationTaskKind,
  type PlotHouseRegistrationReadiness,
} from '@/lib/houseRegistration/houseRegistrationReadiness';

export interface StagedHouseRegPhoto {
  file: File;
  previewUrl: string;
}

export interface HouseRegistrationPhotoSlotsCardProps {
  taskKind: HouseRegistrationTaskKind;
  existingRecord: PlotHouseRegistrationReadiness | null;
  stagedFiles: Partial<Record<HouseRegistrationSlotKey, StagedHouseRegPhoto>>;
  onSelectSlotFile: (slotKey: HouseRegistrationSlotKey, file: File) => void;
  onRemoveSlotFile: (slotKey: HouseRegistrationSlotKey) => void;
  onPreviewImage: (url: string) => void;
  isForeman: boolean;
  gateResult: ForemanGateCheckResult;
  isMobileLayout: boolean;
  readOnly?: boolean;
}

export default function HouseRegistrationPhotoSlotsCard({
  taskKind,
  existingRecord,
  stagedFiles,
  onSelectSlotFile,
  onRemoveSlotFile,
  onPreviewImage,
  isForeman,
  gateResult,
  isMobileLayout,
  readOnly = false,
}: HouseRegistrationPhotoSlotsCardProps) {
  const slots = getSlotsForTaskKind(taskKind);
  if (slots.length === 0) return null;

  const filledCount = slots.filter(
    (slot) => Boolean(getReadinessPhotoUrl(existingRecord, slot.key)) || Boolean(stagedFiles[slot.key]),
  ).length;
  const allFilled = filledCount === slots.length;

  const title =
    taskKind === 'aluminum_4_sides'
      ? 'รูปขอทะเบียนบ้าน 4 ทิศ (งานอลูมิเนียม)'
      : 'รูปขอทะเบียนบ้าน (ติดตั้งประตูด้านหลัง)';

  return (
    <div
      data-testid="house-reg-photo-slots-card"
      className={`rounded-2xl border transition-colors ${
        gateResult.blocked
          ? 'bg-rose-50/90 border-rose-300'
          : allFilled
            ? 'bg-emerald-50/70 border-emerald-200'
            : 'bg-sky-50/70 border-sky-200'
      } ${isMobileLayout ? 'p-2.5 space-y-2' : 'p-3.5 space-y-2.5'}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Home
            size={isMobileLayout ? 14 : 16}
            className={gateResult.blocked ? 'text-rose-600 shrink-0' : allFilled ? 'text-emerald-600 shrink-0' : 'text-sky-600 shrink-0'}
          />
          <span className={`font-black text-slate-800 ${isMobileLayout ? 'text-[11px]' : 'text-xs sm:text-sm'}`}>
            {title}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <span
            className={`px-2 py-0.5 rounded-full font-black ${isMobileLayout ? 'text-[10px]' : 'text-[11px]'} ${
              allFilled
                ? 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                : 'bg-white text-sky-700 border border-sky-200'
            }`}
          >
            {filledCount}/{slots.length} รูป
          </span>
          {existingRecord?.notified_at && (
            <span className="px-2 py-0.5 rounded-full bg-emerald-600 text-white font-bold text-[10px] flex items-center gap-1">
              <CheckCircle2 size={11} /> แจ้งขอทะเบียนบ้านแล้ว
            </span>
          )}
        </div>
      </div>

      {/* Photo slots grid */}
      <div
        className={
          taskKind === 'aluminum_4_sides'
            ? 'grid grid-cols-2 sm:grid-cols-4 gap-2'
            : 'grid grid-cols-1 sm:grid-cols-2 gap-2'
        }
      >
        {slots.map((slot) => {
          const savedUrl = getReadinessPhotoUrl(existingRecord, slot.key);
          const staged = stagedFiles[slot.key];
          const displayUrl = staged?.previewUrl || savedUrl;
          const isMissingForGate =
            gateResult.blocked && gateResult.missingSlots.some((m) => m.key === slot.key);

          return (
            <div
              key={slot.key}
              data-testid={`house-reg-slot-${slot.key}`}
              className={`relative rounded-xl border bg-white p-1.5 flex flex-col gap-1.5 transition-all ${
                staged
                  ? 'border-amber-400 ring-1 ring-amber-200'
                  : savedUrl
                    ? 'border-emerald-300'
                    : isMissingForGate
                      ? 'border-rose-400 ring-1 ring-rose-200 bg-rose-50/40'
                      : 'border-dashed border-slate-300'
              }`}
            >
              <div className="flex items-center justify-between gap-1 px-0.5">
                <span className="text-[11px] font-bold text-slate-700 truncate">{slot.shortLabel}</span>
                {staged ? (
                  <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-amber-100 text-amber-800">
                    รอส่ง
                  </span>
                ) : savedUrl ? (
                  <span className="text-[9px] font-black px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-700">
                    ส่งแล้ว
                  </span>
                ) : (
                  <span
                    className={`text-[9px] font-bold ${isMissingForGate ? 'text-rose-600' : 'text-slate-400'}`}
                  >
                    {isMissingForGate ? 'จำเป็น' : 'ยังไม่ใส่'}
                  </span>
                )}
              </div>

              {displayUrl ? (
                <div className="relative group h-20 sm:h-24 rounded-lg overflow-hidden bg-slate-100">
                  <img
                    src={displayUrl}
                    alt={slot.label}
                    onClick={() => onPreviewImage(displayUrl)}
                    className="w-full h-full object-cover cursor-zoom-in"
                  />
                  {staged && !readOnly && (
                    <button
                      type="button"
                      onClick={() => onRemoveSlotFile(slot.key)}
                      aria-label={`ลบรูป${slot.shortLabel}`}
                      className="absolute top-1 right-1 p-1 rounded-full bg-rose-600 text-white shadow hover:bg-rose-700"
                    >
                      <X size={11} />
                    </button>
                  )}
                  {!readOnly && (
                    <label className="absolute bottom-1 right-1 px-2 py-0.5 rounded-md bg-slate-900/75 hover:bg-slate-900 text-white text-[10px] font-bold cursor-pointer flex items-center gap-1">
                      <Camera size={10} /> เปลี่ยน
                      <input
                        type="file"
                        accept="image/*"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) onSelectSlotFile(slot.key, file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                </div>
              ) : readOnly ? (
                <div className="h-16 sm:h-20 rounded-lg bg-slate-50 flex items-center justify-center text-[10px] font-bold text-slate-400">
                  ยังไม่มีรูป
                </div>
              ) : (
                <label className="h-16 sm:h-20 rounded-lg bg-slate-50 hover:bg-sky-50 border border-dashed border-slate-200 hover:border-sky-400 flex flex-col items-center justify-center gap-1 cursor-pointer transition-colors text-slate-500 hover:text-sky-700">
                  <Camera size={16} />
                  <span className="text-[10px] font-bold">ถ่าย / เลือกรูป</span>
                  <input
                    type="file"
                    accept="image/*"
                    aria-label={`อัปโหลดรูป${slot.shortLabel}`}
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) onSelectSlotFile(slot.key, file);
                      e.target.value = '';
                    }}
                  />
                </label>
              )}
            </div>
          );
        })}
      </div>

      {/* Helper & Foreman 100% Gate Notice */}
      {gateResult.blocked ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl bg-rose-100/90 border border-rose-300 px-3 py-2 text-rose-800 text-[11px] sm:text-xs font-bold"
        >
          <AlertTriangle size={15} className="shrink-0 mt-0.5 text-rose-600" />
          <span>{gateResult.message} (รูปที่อัปโหลดในช่องนี้จะแสดงในไทม์ไลน์แชทงานให้ด้วยอัตโนมัติ)</span>
        </div>
      ) : gateResult.alreadySatisfiedOnce ? (
        <p className="text-[10px] sm:text-[11px] font-bold text-emerald-700 flex items-center gap-1.5 px-0.5">
          <CheckCircle2 size={13} className="shrink-0" />
          <span>บันทึกครบแล้ว (หากงานถูกตีกลับ 95% โฟร์แมนสามารถส่งแก้ 100% ได้ทันทีโดยไม่ต้องถ่ายซ้ำ)</span>
        </p>
      ) : isForeman ? (
        <p className="text-[10px] sm:text-[11px] font-medium text-slate-600 px-0.5">
          💡 โฟร์แมนต้องแนบรูปครบก่อนส่งงาน 100% (บังคับเฉพาะครั้งแรก • รูปจะแสดงในไทม์ไลน์แชทและส่งต่อให้ฝ่ายทะเบียนบ้านอัตโนมัติ)
        </p>
      ) : (
        <p className="text-[10px] sm:text-[11px] font-medium text-slate-500 px-0.5">
          รูปที่อัปโหลดในช่องนี้จะแสดงในไทม์ไลน์แชทและส่งต่อให้ฝ่ายทะเบียนบ้านอัตโนมัติเมื่อครบทั้ง 5 จุด
        </p>
      )}
    </div>
  );
}
