
import React from 'react';
import { LayoutDashboard, AlertTriangle } from 'lucide-react';
import type { LoginName } from '@/lib/auth/loginDirectory';
import { isChristmasSeason } from '@/lib/ui/seasonalTheme';
import {
  ChristmasBackdrop,
  ChristmasCardAccents,
  ChristmasGreetingPill,
  ChristmasSantaHat,
} from '@/components/ui/ChristmasLoginDecorations';

export interface LoginViewProps {
  dialogConfig?: { isOpen: boolean; title: string; message: string };
  closeDialog?: () => void;
  loginData: { username: string; pin: string };
  setLoginData: (data: { username: string; pin: string }) => void;
  loginNames?: LoginName[];
  namesLoading?: boolean;
  namesError?: string | null;
  onRetryNames?: () => void;
  isLoggingIn?: boolean;
  isLoggingOut?: boolean;
  handleLogin?: () => void;
  /** Optional override for testing/previewing the seasonal Christmas theme */
  isChristmasOverride?: boolean;
}

export default function LoginView({
  dialogConfig,
  closeDialog,
  loginData,
  setLoginData,
  loginNames = [],
  namesLoading = false,
  namesError = null,
  onRetryNames,
  isLoggingIn = false,
  isLoggingOut = false,
  handleLogin,
  isChristmasOverride,
}: LoginViewProps) {
  const isChristmas = isChristmasOverride ?? isChristmasSeason();
  const canSubmit = !namesLoading && !namesError && !isLoggingIn && !isLoggingOut
    && loginNames.some(row => row.username === loginData.username) && /^\d{4}$/.test(loginData.pin);
  const submit = () => { if (canSubmit) handleLogin?.(); };
  return (
    <div className={`min-h-screen flex flex-col items-center justify-center p-4 relative overflow-hidden ${isChristmas ? 'bg-[#0b1324]' : 'bg-slate-900'}`}>
      {isChristmas && <ChristmasBackdrop />}
      {dialogConfig?.isOpen && (
        <div className="fixed inset-0 z-[500] bg-black/30 backdrop-blur-xl flex items-center justify-center p-4">
          <div className="bg-white rounded-[2rem] shadow-2xl max-w-sm w-full p-6 text-center space-y-4">
            <div className="w-16 h-16 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mx-auto mb-2">
              <AlertTriangle size={32} />
            </div>
            <h3 className="text-xl font-bold">{dialogConfig.title}</h3>
            <p className="text-[#86868b] font-medium">{dialogConfig.message}</p>
            <button onClick={closeDialog} className="w-full bg-slate-800 text-white font-bold py-3.5 rounded-xl">รับทราบ</button>
          </div>
        </div>
      )}
      <div className={`bg-white p-6 sm:p-12 rounded-[2.5rem] shadow-2xl w-full max-w-md border relative z-10 overflow-hidden ${isChristmas ? 'border-white/70 shadow-[0_25px_70px_rgba(0,0,0,0.45)]' : 'border-slate-100'}`}>
        {isChristmas ? (
          <ChristmasCardAccents />
        ) : (
          <>
            <div className="absolute -top-20 -right-20 w-40 h-40 bg-blue-500 rounded-full blur-3xl opacity-20 pointer-events-none"></div>
            <div className="absolute -bottom-20 -left-20 w-40 h-40 bg-emerald-500 rounded-full blur-3xl opacity-20 pointer-events-none"></div>
          </>
        )}

        <div className="flex justify-center mb-6 relative z-10">
          <div className={`relative p-4 rounded-3xl ${isChristmas ? 'bg-gradient-to-br from-emerald-50 via-white to-rose-50 ring-1 ring-rose-100/80 shadow-sm' : 'bg-blue-50'}`}>
            {isChristmas && <ChristmasSantaHat />}
            <LayoutDashboard className={isChristmas ? 'text-emerald-700' : 'text-blue-600'} size={48} />
          </div>
        </div>
        <h1 className="text-4xl font-bold text-[#1d1d1f] italic uppercase tracking-tighter mb-2 text-center relative z-10">BuildTrack</h1>
        <p className={`text-center text-slate-400 font-bold text-sm tracking-widest relative z-10 ${isChristmas ? 'mb-3' : 'mb-8'}`}>PROJECT MANAGEMENT SYSTEM</p>
        {isChristmas && <ChristmasGreetingPill />}

        <div className="space-y-4 sm:space-y-5 relative z-10">
          <div>
             <label htmlFor="username-select" className="text-xs font-bold text-slate-400 uppercase tracking-widest ml-1 mb-1 block">Username</label>
             <select id="username-select" value={loginData.username} disabled={namesLoading || !!namesError || isLoggingIn || isLoggingOut} onChange={e => setLoginData({...loginData, username: e.target.value})} className={`w-full bg-[#f5f5f7] border border-black/5 rounded-2xl px-5 py-4 font-bold outline-none focus:bg-white transition-colors text-[#1d1d1f] appearance-none disabled:opacity-50 ${isChristmas ? 'focus:border-emerald-600' : 'focus:border-blue-500'}`}>
               <option value="" disabled>{namesLoading ? 'กำลังโหลดรายชื่อ…' : '-- เลือกชื่อของคุณ --'}</option>
               {loginNames.map(u => <option key={u.username} value={u.username}>{u.username}</option>)}
             </select>
             {namesError && <div className="mt-2 text-sm text-red-700" role="alert">
               <p>{namesError}</p>
               <button type="button" onClick={onRetryNames} className="mt-1 font-bold underline">ลองโหลดรายชื่ออีกครั้ง</button>
             </div>}
             {!namesLoading && !namesError && loginNames.length === 0 && <p role="status" className="mt-2 text-sm text-slate-500">ยังไม่มีรายชื่อสำหรับเข้าสู่ระบบ กรุณาติดต่อ Admin</p>}
          </div>
          <div>
             <label htmlFor="pin-input" className="text-xs font-bold text-slate-400 uppercase tracking-widest ml-1 mb-1 block">PIN Code</label>
             <input id="pin-input" type="password" inputMode="numeric" autoComplete="current-password" disabled={isLoggingIn || isLoggingOut} maxLength={4} value={loginData.pin} onChange={e => setLoginData({...loginData, pin: e.target.value.replace(/[^0-9]/g, '')})} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); submit(); } }} placeholder="••••" className={`w-full bg-[#f5f5f7] border border-black/5 rounded-2xl px-5 py-4 font-bold text-center tracking-[1em] outline-none focus:bg-white transition-colors text-2xl text-[#1d1d1f] ${isChristmas ? 'focus:border-emerald-600' : 'focus:border-blue-500'}`} />
          </div>
          <button onClick={submit} disabled={!canSubmit} className={`w-full text-white font-bold py-4 rounded-[2rem] shadow-[0_20px_50px_rgba(0,0,0,0.1)] transition-all disabled:opacity-50 disabled:cursor-not-allowed mt-4 ${isChristmas ? 'bg-gradient-to-r from-emerald-800 via-emerald-700 to-rose-700 hover:from-emerald-700 hover:via-emerald-600 hover:to-rose-600 shadow-emerald-950/20' : 'bg-slate-900 hover:bg-blue-600'}`}>{isLoggingOut ? 'กำลังออกจากระบบ…' : isLoggingIn ? 'กำลังเข้าสู่ระบบ…' : 'Sign In'}</button>
        </div>
      </div>
    </div>
  );
}
