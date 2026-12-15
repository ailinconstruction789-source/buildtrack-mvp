'use client';
import React from 'react';
import {
  CheckCircle2,
  Clock,
  FileEdit,
  XCircle,
  AlertTriangle,
  Archive,
  FileWarning,
} from 'lucide-react';
import type { ContractStatus } from '@/types/contracts';
import { computeContractTiming } from '@/lib/contracts/contractDateUtils';

export function ContractStatusBadge({
  status,
  endDate,
  expiringThresholdDays = 30,
  showTiming = true,
  compact = false,
}: {
  status: ContractStatus | 'draft' | 'no_contract';
  endDate?: string | null;
  expiringThresholdDays?: number;
  showTiming?: boolean;
  compact?: boolean;
}) {
  const sizeClass = compact ? 'text-[10px] px-2 py-0.5' : 'text-xs px-2.5 py-1';

  const renderPrimary = () => {
    switch (status) {
      case 'no_contract':
        return (
          <span className={`inline-flex items-center gap-1 rounded-full font-bold bg-slate-100 text-slate-600 border border-slate-200 ${sizeClass}`}>
            <FileWarning size={12} /> ยังไม่มีสัญญา
          </span>
        );
      case 'draft':
        return (
          <span className={`inline-flex items-center gap-1 rounded-full font-bold bg-slate-100 text-slate-700 border border-slate-300 ${sizeClass}`}>
            <FileEdit size={12} /> ฉบับร่าง
          </span>
        );
      case 'pending_signature':
        return (
          <span className={`inline-flex items-center gap-1 rounded-full font-bold bg-amber-50 text-amber-700 border border-amber-200 ${sizeClass}`}>
            <Clock size={12} /> รอลงนาม
          </span>
        );
      case 'signed':
        return (
          <span className={`inline-flex items-center gap-1 rounded-full font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 ${sizeClass}`}>
            <CheckCircle2 size={12} /> ลงนามแล้ว
          </span>
        );
      case 'completed':
        return (
          <span className={`inline-flex items-center gap-1 rounded-full font-bold bg-blue-50 text-blue-700 border border-blue-200 ${sizeClass}`}>
            <Archive size={12} /> สิ้นสุดสัญญา
          </span>
        );
      case 'cancelled':
        return (
          <span className={`inline-flex items-center gap-1 rounded-full font-bold bg-rose-50 text-rose-700 border border-rose-200 ${sizeClass}`}>
            <XCircle size={12} /> ยกเลิก
          </span>
        );
    }
  };

  const timing =
    showTiming &&
    endDate &&
    status !== 'draft' &&
    status !== 'no_contract'
      ? computeContractTiming(endDate, status, expiringThresholdDays)
      : null;

  return (
    <div className="inline-flex flex-wrap items-center gap-1">
      {renderPrimary()}
      {timing?.isOverdue && (
        <span className={`inline-flex items-center gap-1 rounded-full font-bold bg-rose-600 text-white ${sizeClass}`}>
          <AlertTriangle size={11} /> เกินกำหนด {Math.abs(timing.daysRemaining || 0)} วัน
        </span>
      )}
      {timing?.isExpiringSoon && (
        <span className={`inline-flex items-center gap-1 rounded-full font-bold bg-orange-100 text-orange-800 border border-orange-300 ${sizeClass}`}>
          <Clock size={11} /> ใกล้ครบกำหนด ({timing.daysRemaining} วัน)
        </span>
      )}
    </div>
  );
}
