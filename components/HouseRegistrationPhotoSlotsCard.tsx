'use client';

import React, { useState } from 'react';
import { createPortal } from 'react-dom';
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
  const [isModalOpen, setIsModalOpen] = useState(false);
  const slots = getSlotsForTaskKind(taskKind);
  if (slots.length === 0) return null;

  const filledCount = slots.filter(
    (slot) => Boolean(getReadinessPhotoUrl(existingRecord, slot.key)) || Boolean(stagedFiles[slot.key]),
  ).length;
  const stagedCount = slots.filter((slot) => Boolean(stagedFiles[slot.key])).length;
  const allFilled = filledCount === slots.length;

  const title =
    taskKind === 'aluminum_4_sides'
      ? 'รูปขอทะเบียนบ้าน 4 ทิศ (งานอลูมิเนียม)'
      : 'รูปขอทะเบียนบ้าน (ติดตั้งประตูด้านหลัง)';

  const compactTitle =
    taskKind === 'aluminum_4_sides' ? 'รูปขอทะเบียนบ้าน 4 ทิศ' : 'รูปขอทะเบียนบ้าน (ประตูหลัง)';

  const missingLabels = gateResult.missingSlots.map((s) => s.shortLabel).join(', ');

  return (
    <>
      {/* 🌟 Slim 1-row bar inside chat footer so chat history stays spacious on PC & Mobile */}
      <div
        data-testid="house-reg-photo-slots-card"
        className={`rounded-xl border transition-colors flex items-center justify-between gap-2 ${
          gateResult.blocked
            ? 'bg-rose-50 border-rose-300 text-rose-900'
            : allFilled
              ? 'bg-emerald-50/80 border-emerald-200 text-emerald-900'
              : 'bg-sky-50/80 border-sky-200 text-slate-800'
        } ${isMobileLayout ? 'px-2.5 py-2' : 'px-3.5 py-2'}`}
      >
        <button
          type="button"
          onClick={() => setIsModalOpen(true)}
          className="flex-1 min-w-0 flex items-center gap-2 text-left cursor-pointer"
        >
          {gateResult.blocked ? (
            <AlertTriangle size={15} className="text-rose-600 shrink-0" />
          ) : allFilled ? (
            <CheckCircle2 size={15} className="text-emerald-600 shrink-0" />
          ) : (
            <Home size={15} className="text-sky-600 shrink-0" />
          )}

          <div className="min-w-0 flex-1">
            {gateResult.blocked ? (
              <p
                role="alert"
                className={`font-bold text-rose-800 leading-snug ${isMobileLayout ? 'text-[11px]' : 'text-xs'}`}
              >
                {gateResult.message}
              </p>
            ) : (
              <div className="flex items-center flex-wrap gap-1.5">
                <span className={`font-bold truncate ${isMobileLayout ? 'text-[11px]' : 'text-xs'}`}>
                  {compactTitle}
                </span>
                <span
                  className={`px-1.5 py-0.5 rounded-full font-black text-[10px] shrink-0 ${
                    allFilled
                      ? 'bg-emerald-100 text-emerald-700 border border-emerald-200'
                      : 'bg-white text-sky-700 border border-sky-200'
                  }`}
                >
                  {filledCount}/{slots.length} รูป
                </span>
                {stagedCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200 font-black text-[10px] shrink-0">
                    รอส่ง {stagedCount}
                  </span>
                )}
                {existingRecord?.notified_at && (
                  <span className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-600 text-white font-bold text-[10px] shrink-0">
                    แจ้งทะเบียนบ้านแล้ว
                  </span>
                )}
              </div>
            )}
          </div>
        </button>

        <button
          type="button"
          data-testid="house-reg-open-modal-btn"
          onClick={() => setIsModalOpen(true)}
          className={`shrink-0 font-bold rounded-lg flex items-center gap-1.5 transition-colors cursor-pointer ${
            isMobileLayout ? 'px-2.5 py-1.5 text-[11px]' : 'px-3 py-1.5 text-xs'
          } ${
            gateResult.blocked
              ? 'bg-rose-600 hover:bg-rose-700 text-white shadow-xs'
              : allFilled
                ? 'bg-white hover:bg-emerald-100/80 text-emerald-700 border border-emerald-300'
                : 'bg-sky-600 hover:bg-sky-700 text-white shadow-xs'
          }`}
        >
          <Camera size={13} />
          <span>
            {gateResult.blocked
              ? missingLabels
                ? 'แนบรูปที่ขาด'
                : 'แนบรูป'
              : allFilled
                ? 'ดู / แก้ไข'
                : 'แนบรูป'}
          </span>
        </button>
      </div>

      {/* 🌟 Spacious Centered Pop-up Modal (portaled to document.body so footer backdrop-blur never clips it) */}
      {isModalOpen && typeof document !== 'undefined' && createPortal(
        <div
          data-testid="house-reg-photo-modal"
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={() => setIsModalOpen(false)}
          className="fixed inset-0 z-[9500] bg-slate-900/65 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 animate-in fade-in duration-150"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[88vh] bg-white rounded-3xl shadow-2xl border border-slate-200 overflow-hidden flex flex-col animate-in zoom-in-95 duration-150"
          >
            {/* Modal Header */}
            <div className="px-4 py-3.5 sm:px-6 sm:py-4 bg-slate-900 text-white flex items-center justify-between gap-3 shrink-0">
              <div className="min-w-0">
                <h3 className="font-black text-sm sm:text-base flex items-center gap-2">
                  <Home size={17} className="text-sky-400 shrink-0" />
                  <span className="truncate">{title}</span>
                </h3>
                <p className="text-[11px] text-slate-300 mt-0.5">
                  แนบแล้ว {filledCount}/{slots.length} รูป
                  {stagedCount > 0 ? ` · รอส่งพร้อมรายงาน ${stagedCount} รูป` : ''}
                  {existingRecord?.notified_at ? ' · แจ้งเตือนฝ่ายทะเบียนบ้านแล้ว' : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                aria-label="ปิดหน้าต่างแนบรูปขอทะเบียนบ้าน"
                className="p-1.5 rounded-xl text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
              >
                <X size={20} />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 sm:p-5 overflow-y-auto space-y-3.5 bg-slate-50/70">
              {gateResult.blocked && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-2xl bg-rose-50 border border-rose-300 px-3.5 py-2.5 text-rose-800 text-xs font-bold"
                >
                  <AlertTriangle size={16} className="shrink-0 mt-0.5 text-rose-600" />
                  <span>{gateResult.message}</span>
                </div>
              )}

              <div
                className={
                  taskKind === 'aluminum_4_sides'
                    ? 'grid grid-cols-2 gap-3'
                    : 'grid grid-cols-1 max-w-sm mx-auto gap-3'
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
                      className={`relative rounded-2xl border bg-white p-2.5 flex flex-col gap-2 shadow-2xs transition-all ${
                        staged
                          ? 'border-amber-400 ring-1 ring-amber-200'
                          : savedUrl
                            ? 'border-emerald-300'
                            : isMissingForGate
                              ? 'border-rose-400 ring-1 ring-rose-200 bg-rose-50/30'
                              : 'border-dashed border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-black text-slate-800">{slot.label}</span>
                        {staged ? (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                            รอส่ง
                          </span>
                        ) : savedUrl ? (
                          <span className="text-[10px] font-black px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700">
                            ส่งแล้ว
                          </span>
                        ) : (
                          <span
                            className={`text-[10px] font-bold ${isMissingForGate ? 'text-rose-600' : 'text-slate-400'}`}
                          >
                            {isMissingForGate ? 'จำเป็น' : 'ยังไม่ใส่'}
                          </span>
                        )}
                      </div>

                      {displayUrl ? (
                        <div className="relative h-28 sm:h-36 rounded-xl overflow-hidden bg-slate-100">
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
                              className="absolute top-1.5 right-1.5 p-1 rounded-full bg-rose-600 text-white shadow hover:bg-rose-700 cursor-pointer"
                            >
                              <X size={12} />
                            </button>
                          )}
                          {!readOnly && (
                            <label className="absolute bottom-1.5 right-1.5 px-2.5 py-1 rounded-lg bg-slate-900/80 hover:bg-slate-900 text-white text-[11px] font-bold cursor-pointer flex items-center gap-1">
                              <Camera size={11} /> เปลี่ยนรูป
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
                        <div className="h-28 sm:h-36 rounded-xl bg-slate-50 flex items-center justify-center text-xs font-bold text-slate-400">
                          ยังไม่มีรูป
                        </div>
                      ) : (
                        <label className="h-28 sm:h-36 rounded-xl bg-slate-50 hover:bg-sky-50 border border-dashed border-slate-200 hover:border-sky-400 flex flex-col items-center justify-center gap-1.5 cursor-pointer transition-colors text-slate-500 hover:text-sky-700">
                          <Camera size={22} />
                          <span className="text-xs font-bold">ถ่าย / เลือกรูป</span>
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

              {gateResult.alreadySatisfiedOnce ? (
                <p className="text-xs font-bold text-emerald-700 flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-2">
                  <CheckCircle2 size={14} className="shrink-0" />
                  <span>บันทึกครบแล้ว (หากงานถูกตีกลับ 95% โฟร์แมนสามารถส่งแก้ 100% ได้ทันทีโดยไม่ต้องถ่ายซ้ำ)</span>
                </p>
              ) : isForeman ? (
                <p className="text-xs font-medium text-slate-600 bg-white border border-slate-200 rounded-xl px-3 py-2">
                  💡 โฟร์แมนต้องแนบรูปครบก่อนส่งงาน 100% (บังคับเฉพาะครั้งแรก • รูปจะแสดงในไทม์ไลน์แชทงานและแจ้งเตือนฝ่ายทะเบียนบ้านอัตโนมัติเมื่อครบทั้ง 5 จุด)
                </p>
              ) : (
                <p className="text-xs font-medium text-slate-500 bg-white border border-slate-200 rounded-xl px-3 py-2">
                  รูปที่อัปโหลดในหน้าต่างนี้จะแสดงในไทม์ไลน์แชทงานและส่งต่อให้ฝ่ายทะเบียนบ้านอัตโนมัติเมื่อครบทั้ง 5 จุด
                </p>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-4 py-3 sm:px-6 bg-white border-t border-slate-200 flex items-center justify-between gap-2 shrink-0">
              <span className="text-[11px] text-slate-500 font-medium">
                {stagedCount > 0 ? 'กด "เรียบร้อย" แล้วกดปุ่มส่ง (✈) ในแชทเพื่อบันทึก' : 'เลือกรูปให้ครบตามตำแหน่งที่ระบุ'}
              </span>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="px-5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white font-bold text-xs sm:text-sm cursor-pointer transition-colors"
              >
                เรียบร้อย
              </button>
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
