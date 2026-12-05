'use client';

import React, { useEffect, useState } from 'react';
import { Check, X } from 'lucide-react';

interface ExpectedTransferDateControlProps {
  value: string;
  ariaLabel: string;
  saving?: boolean;
  compact?: boolean;
  onSave: (newDate: string) => Promise<void> | void;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Deliberate confirm-before-save expected transfer date editor.
 * Allows selecting a valid YYYY-MM-DD date or clearing to blank, without firing RPCs while scrolling/typing.
 */
export default function ExpectedTransferDateControl({
  value,
  ariaLabel,
  saving = false,
  compact = false,
  onSave,
}: ExpectedTransferDateControlProps) {
  const saved = value || '';
  const [draft, setDraft] = useState(saved);

  useEffect(() => {
    setDraft(saved);
  }, [saved]);

  const isDirty = draft !== saved;
  const isValid = draft === '' || DATE_RE.test(draft);

  const handleConfirm = async () => {
    if (!isDirty || !isValid || saving) return;
    await onSave(draft);
  };

  const handleCancel = () => {
    if (saving) return;
    setDraft(saved);
  };

  return (
    <div
      className="inline-flex items-center gap-1 flex-wrap"
      onClick={(e) => e.stopPropagation()}
    >
      <input
        type="date"
        aria-label={ariaLabel}
        value={draft}
        disabled={saving}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && isDirty && isValid) {
            e.preventDefault();
            handleConfirm();
          } else if (e.key === 'Escape' && isDirty) {
            e.preventDefault();
            handleCancel();
          }
        }}
        className={`border rounded-md font-semibold focus:outline-none focus:ring-1 disabled:opacity-50 cursor-pointer transition-colors ${
          compact
            ? 'px-1.5 py-0.5 text-[11px]'
            : 'px-2 py-1 text-xs'
        } ${
          isDirty
            ? 'border-amber-400 bg-amber-50/70 text-amber-950 focus:border-amber-500 focus:ring-amber-500'
            : 'border-blue-200 bg-blue-50/30 text-slate-800 focus:border-blue-500 focus:ring-blue-500'
        }`}
        title="เลือกวันคาดโอน แล้วกดปุ่มบันทึก"
      />

      {saving ? (
        <span className="text-[10px] text-blue-600 animate-pulse font-bold whitespace-nowrap">
          บันทึก...
        </span>
      ) : isDirty ? (
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={!isValid}
            onClick={handleConfirm}
            aria-label={`บันทึก${ariaLabel}`}
            title="บันทึกวันคาดโอน"
            className="inline-flex items-center gap-0.5 px-2 py-1 rounded-md bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-[11px] font-bold shadow-xs transition-colors cursor-pointer"
          >
            <Check size={12} />
            <span>บันทึก</span>
          </button>
          <button
            type="button"
            onClick={handleCancel}
            aria-label={`ยกเลิก${ariaLabel}`}
            title="ยกเลิกการเปลี่ยนแปลง"
            className="inline-flex items-center justify-center p-1 rounded-md bg-slate-100 hover:bg-slate-200 text-slate-600 transition-colors cursor-pointer"
          >
            <X size={12} />
          </button>
        </div>
      ) : null}
    </div>
  );
}
