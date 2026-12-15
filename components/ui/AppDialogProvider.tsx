'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  HelpCircle,
  Info,
  PencilLine,
  X,
} from 'lucide-react';
import { registerAppDialogHandler, type AppDialogRequest } from '@/lib/ui/appDialog';

export default function AppDialogProvider({ children }: { children: React.ReactNode }) {
  const [queue, setQueue] = useState<AppDialogRequest[]>([]);
  const [promptDraft, setPromptDraft] = useState<{ id: string; value: string } | null>(null);
  const promptInputRef = useRef<HTMLInputElement | null>(null);
  const activeDialog = queue[0] ?? null;
  const promptValue =
    activeDialog?.kind === 'prompt'
      ? promptDraft?.id === activeDialog.id
        ? promptDraft.value
        : activeDialog.defaultValue
      : '';

  useEffect(() => {
    return registerAppDialogHandler((req) => {
      setQueue((prev) => [...prev, req]);
    });
  }, []);

  useEffect(() => {
    if (activeDialog?.kind === 'prompt') {
      const timer = window.setTimeout(() => {
        promptInputRef.current?.focus();
        promptInputRef.current?.select();
      }, 20);
      return () => window.clearTimeout(timer);
    }
  }, [activeDialog]);

  const shiftQueue = useCallback(() => {
    setQueue((prev) => prev.slice(1));
  }, []);

  const handleCloseCancel = useCallback(() => {
    if (!activeDialog) return;
    if (activeDialog.kind === 'alert') {
      activeDialog.resolve();
    } else if (activeDialog.kind === 'confirm') {
      activeDialog.resolve(false);
    } else {
      activeDialog.resolve(null);
    }
    shiftQueue();
  }, [activeDialog, shiftQueue]);

  const handleConfirm = useCallback(() => {
    if (!activeDialog) return;
    if (activeDialog.kind === 'alert') {
      activeDialog.resolve();
    } else if (activeDialog.kind === 'confirm') {
      activeDialog.resolve(true);
    } else {
      activeDialog.resolve(promptValue);
    }
    shiftQueue();
  }, [activeDialog, promptValue, shiftQueue]);

  useEffect(() => {
    if (!activeDialog) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        handleCloseCancel();
      } else if (e.key === 'Enter' && activeDialog.kind === 'alert') {
        e.preventDefault();
        handleConfirm();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeDialog, handleCloseCancel, handleConfirm]);

  const renderIcon = (dialog: AppDialogRequest) => {
    if (dialog.kind === 'prompt') {
      return (
        <div className="w-11 h-11 rounded-2xl bg-indigo-50 text-indigo-600 border border-indigo-100 flex items-center justify-center shrink-0">
          <PencilLine className="w-5 h-5" />
        </div>
      );
    }
    if (dialog.kind === 'confirm') {
      if (dialog.variant === 'danger') {
        return (
          <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
        );
      }
      if (dialog.variant === 'warning') {
        return (
          <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
        );
      }
      return (
        <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
          <HelpCircle className="w-5 h-5" />
        </div>
      );
    }

    switch (dialog.variant) {
      case 'success':
        return (
          <div className="w-11 h-11 rounded-2xl bg-emerald-50 text-emerald-600 border border-emerald-100 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        );
      case 'error':
        return (
          <div className="w-11 h-11 rounded-2xl bg-rose-50 text-rose-600 border border-rose-100 flex items-center justify-center shrink-0">
            <AlertCircle className="w-5 h-5" />
          </div>
        );
      case 'warning':
        return (
          <div className="w-11 h-11 rounded-2xl bg-amber-50 text-amber-600 border border-amber-100 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
        );
      default:
        return (
          <div className="w-11 h-11 rounded-2xl bg-blue-50 text-blue-600 border border-blue-100 flex items-center justify-center shrink-0">
            <Info className="w-5 h-5" />
          </div>
        );
    }
  };

  const getPrimaryButtonClass = (dialog: AppDialogRequest): string => {
    if (dialog.kind === 'confirm' && dialog.variant === 'danger') {
      return 'bg-rose-600 hover:bg-rose-700 text-white shadow-sm shadow-rose-600/20';
    }
    if (dialog.kind === 'alert') {
      if (dialog.variant === 'error') {
        return 'bg-rose-600 hover:bg-rose-700 text-white shadow-sm shadow-rose-600/20';
      }
      if (dialog.variant === 'warning') {
        return 'bg-amber-600 hover:bg-amber-700 text-white shadow-sm shadow-amber-600/20';
      }
      if (dialog.variant === 'success') {
        return 'bg-emerald-600 hover:bg-emerald-700 text-white shadow-sm shadow-emerald-600/20';
      }
    }
    return 'bg-slate-900 hover:bg-slate-800 text-white shadow-sm shadow-slate-900/15';
  };

  return (
    <>
      {children}
      {activeDialog && (
        <div
          className="fixed inset-0 z-[9999] flex items-center justify-center p-4 bg-slate-900/55 backdrop-blur-sm animate-in fade-in duration-150"
          role="dialog"
          aria-modal="true"
          aria-labelledby="app-dialog-title"
          aria-describedby="app-dialog-message"
          onClick={(e) => {
            if (e.target === e.currentTarget && activeDialog.kind === 'alert') {
              handleCloseCancel();
            }
          }}
        >
          <div className="w-full max-w-md bg-white rounded-2xl shadow-2xl border border-slate-200/90 overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="p-5 sm:p-6">
              <div className="flex items-start gap-3.5">
                {renderIcon(activeDialog)}
                <div className="flex-1 min-w-0 pt-0.5">
                  <h3
                    id="app-dialog-title"
                    className="text-base font-bold text-slate-900 leading-snug"
                  >
                    {activeDialog.title}
                  </h3>
                  <p
                    id="app-dialog-message"
                    className="mt-1.5 text-sm text-slate-600 whitespace-pre-line break-words leading-relaxed max-h-[55vh] overflow-y-auto"
                  >
                    {activeDialog.message}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCloseCancel}
                  aria-label="ปิดหน้าต่าง"
                  className="p-1.5 -mr-1 -mt-1 rounded-lg text-slate-400 hover:text-slate-600 hover:bg-slate-100 transition-colors shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {activeDialog.kind === 'prompt' && (
                <form
                  className="mt-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleConfirm();
                  }}
                >
                  <input
                    ref={promptInputRef}
                    type={activeDialog.inputType}
                    value={promptValue}
                    onChange={(e) => setPromptDraft({ id: activeDialog.id, value: e.target.value })}
                    placeholder={activeDialog.placeholder}
                    className="w-full px-3.5 py-2.5 text-sm text-slate-900 bg-slate-50 border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-slate-900/20 focus:border-slate-900 transition-all"
                  />
                </form>
              )}
            </div>

            <div className="px-5 py-3.5 sm:px-6 bg-slate-50/80 border-t border-slate-100 flex items-center justify-end gap-2.5">
              {activeDialog.kind !== 'alert' && (
                <button
                  type="button"
                  onClick={handleCloseCancel}
                  className="px-4 py-2.5 min-h-[42px] text-sm font-semibold text-slate-700 bg-white border border-slate-300 hover:bg-slate-100 rounded-xl transition-colors"
                >
                  {activeDialog.cancelLabel}
                </button>
              )}
              <button
                type="button"
                onClick={handleConfirm}
                className={`px-5 py-2.5 min-h-[42px] text-sm font-semibold rounded-xl transition-colors ${getPrimaryButtonClass(activeDialog)}`}
              >
                {activeDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
