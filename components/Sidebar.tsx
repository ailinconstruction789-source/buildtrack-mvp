'use client';
import React, { useState, useEffect } from 'react';
import { LayoutDashboard, ClipboardList, Home, PieChart, BarChartHorizontal, TrendingUp, Building2, Users, Lightbulb, Grid, Calendar, Activity, ShieldAlert, PlusCircle, MapIcon, Building, DollarSign, Monitor, FileSpreadsheet, Wrench, FolderOpen, Smartphone, ChevronRight, Gift, CalendarDays, FileText, ShieldCheck, Key, User, Award, Target, Clock, HardHat, Snowflake } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import Link from 'next/link';
import { ChristmasSantaHat } from '@/components/ui/ChristmasLoginDecorations';
import { computeOverdueRentalPeriods, getBangkokTodayDateStr, parseDateParts } from '@/lib/rentalHelper';

const Sidebar = React.memo(({
  activeView,
  setView,
  setSelectedProject,
  isAdmin,
  isOwner,
  isSiteEngineer,
  isProjectPlanner,
  isQC,
  isForeman,
  isSales,
  isSalesExecutive,
  isProcurement,
  isStore,
  isMobilePreview,
  setIsMobilePreview,
  isMobileLayout,
  isChristmas,
  christmasSnowEnabled,
  onToggleChristmasSnow
}: any) => {
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(true);
  const [todayVisitsCount, setTodayVisitsCount] = useState<number>(0);
  const [rentalAlertsCount, setRentalAlertsCount] = useState<number>(0);

  useEffect(() => {
    if (!isSales && !isAdmin && !isOwner) return;
    const fetchTodayVisits = async () => {
      try {
        const today = new Date();
        const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
        const { data } = await supabase
          .from('leads')
          .select('id, appointment_date, actual_visit_date, crm_status, status');
        
        if (data) {
          const count = data.filter(l => {
            if (!l.appointment_date || l.actual_visit_date) return false;
            if (l.crm_status?.includes('Lost') || l.status === 'Cancelled') return false;
            const d = new Date(l.appointment_date);
            if (isNaN(d.getTime())) return false;
            const dStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
            return dStr === todayStr;
          }).length;
          setTodayVisitsCount(count);
        }
      } catch (e) {
        // silent fallback
      }
    };

    const fetchRentalAlerts = async () => {
      try {
        const todayStr = getBangkokTodayDateStr();
        const todayParts = parseDateParts(todayStr);
        const todayUtc = Date.UTC(todayParts.year, todayParts.month, todayParts.day);
        
        // 1. Active / Renewed contracts for expiry (<= 60d) & overdue installment checks
        let contractsQuery: any = supabase
          .from('rental_contracts')
          .select('id, plot_id, plot_name, project_name, tenant_name, tenant_phone, lead_id, status, program_type, monthly_rent, savings_per_month, lease_start_date, lease_end_date, lease_duration_months');

        if (typeof contractsQuery.in === 'function') {
          contractsQuery = contractsQuery.in('status', ['Active', 'Renewed']);
        } else if (typeof contractsQuery.eq === 'function') {
          contractsQuery = contractsQuery.eq('status', 'Active');
        }

        const { data: rawContracts } = await contractsQuery;
        const contracts = (rawContracts || []).filter((c: any) => ['Active', 'Renewed'].includes(String(c.status || '')));
        
        let expiring = 0;
        contracts.forEach((c: any) => {
          if (!c.lease_end_date) return;
          const endParts = parseDateParts(c.lease_end_date);
          const endUtc = Date.UTC(endParts.year, endParts.month, endParts.day);
          const diffDays = Math.round((endUtc - todayUtc) / (1000 * 60 * 60 * 24));
          if (diffDays <= 60 && diffDays >= 0) expiring++;
        });

        // 2. Overdue installments computed from contract schedules + persisted rental_payments
        let overdueCount = 0;
        if (contracts.length > 0) {
          const contractIds = contracts.map((c: any) => c.id).filter(Boolean);
          let paymentsQuery: any = supabase
            .from('rental_payments')
            .select('id, contract_id, period_month, due_date, amount_due, amount_paid, payment_status');

          if (contractIds.length > 0 && typeof paymentsQuery.in === 'function') {
            paymentsQuery = paymentsQuery.in('contract_id', contractIds);
          }

          const { data: paymentRows } = await paymentsQuery;
          overdueCount = computeOverdueRentalPeriods(contracts, paymentRows || [], todayStr).length;
        }

        setRentalAlertsCount(expiring + overdueCount);
      } catch (e) {
        // silent fallback
      }
    };

    fetchTodayVisits();
    fetchRentalAlerts();
  }, [isSales, isAdmin, isOwner]);

  return (
    <aside className={`bg-slate-900 text-slate-300 flex-col justify-between hidden md:flex shrink-0 shadow-2xl z-[120] transition-all duration-300 relative ${isSidebarCollapsed ? 'w-[88px] sidebar-collapsed' : 'w-72'}`}>

            {/* 🌟 ปุ่มพับ/กางเมนู (ลูกศร) วางทับเส้นขอบขวา 🌟 */}
            <button
              onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
              className="absolute -right-3.5 top-8 bg-white/95 backdrop-blur-xl text-slate-600 hover:text-slate-900 hover:bg-white rounded-full p-1.5 z-[130] shadow-[0_4px_12px_rgba(0,0,0,0.15)] border border-slate-200/80 transition-all duration-300 hover:scale-110"
              title={isSidebarCollapsed ? 'กางเมนู' : 'พับเมนู'}
            >
              <ChevronRight size={18} strokeWidth={2.5} className={`transition-transform duration-300 ${isSidebarCollapsed ? '' : 'rotate-180'}`} />
            </button>

            {/* 🌟 CSS Trick: ซ่อนข้อความเมนูอัตโนมัติเมื่อพับ 🌟 */}
            <style>{`
               .sidebar-collapsed p { display: none !important; }
               .sidebar-collapsed button { justify-content: center !important; padding-left: 0 !important; padding-right: 0 !important; font-size: 0 !important; }
               .sidebar-collapsed button svg { margin-right: 0 !important; margin-left: 0 !important; }
             `}</style>

            <div className={`flex-1 overflow-y-auto dark-scrollbar p-8 pb-4 ${isSidebarCollapsed ? 'px-4' : ''}`}>
              <div className={`flex items-center mb-10 text-white cursor-pointer hover:scale-105 transition-transform shrink-0 ${isSidebarCollapsed ? 'justify-center gap-0' : 'gap-3'}`} onClick={() => { setView('dashboard'); setSelectedProject(null); }}>
                <div className="relative bg-blue-600 p-2 rounded-xl shadow-lg shadow-blue-500/50 shrink-0">
                  {isChristmas && <ChristmasSantaHat className="w-8 h-6 -top-3 -right-2.5 rotate-[14deg]" />}
                  <LayoutDashboard size={28} />
                </div>
                {!isSidebarCollapsed && <h1 className="font-black text-2xl tracking-tighter uppercase italic">BuildTrack</h1>}
              </div>

              <div className="space-y-6">
                <div>
                  <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-3 px-2">Overview</p>
                    <nav className="space-y-1">
                      {/* 📜 เมนูแรกสุด: ไทม์ไลน์รวมหน้าไซต์ (สำหรับ Owner, Admin, SE และ PE) */}
                      {(isAdmin || isOwner || isSiteEngineer || isProjectPlanner) && (
                        <button onClick={() => { setView('global-feed'); setSelectedProject(null); }} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'global-feed' ? 'bg-blue-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><ClipboardList size={18} /> Live Feed หน้าไซต์</button>
                      )}
                      {(isAdmin || isOwner || isSiteEngineer || isForeman || isQC || isProjectPlanner) && (
                        <button onClick={() => { setView('daily-activities'); setSelectedProject(null); }} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'daily-activities' ? 'bg-blue-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><Clock size={18} /> ดูกิจกรรมประจำวัน</button>
                      )}
                      {(isAdmin || isOwner || isSiteEngineer || isForeman || isProjectPlanner) && (
                        <button onClick={() => { setView('foreman-workspace'); setSelectedProject(null); }} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'foreman-workspace' ? 'bg-amber-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><HardHat size={18} /> ห้องทำงานโฟร์แมน</button>
                      )}
                      <button onClick={() => { setView('dashboard'); setSelectedProject(null); }} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'dashboard' ? 'bg-blue-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><Home size={18} /> Dashboard</button>
                      {(isAdmin || isProjectPlanner || isQC || isSiteEngineer || isOwner || isForeman) && (
                        <button onClick={() => { setView('reports'); setSelectedProject(null); }} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'reports' ? 'bg-blue-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><PieChart size={18} /> Reports & Analytics</button>
                      )}
                      {isSiteEngineer && !isAdmin && !isOwner && !isSales && !isProjectPlanner && (
                        <button
                          onClick={() => { setSelectedProject(null); setView('transfer-tracking-matrix'); }}
                          onMouseEnter={() => { import('@/components/sales/TransferTrackingMatrixView').catch(() => {}); }}
                          title="ตารางติดตามบ้านรอโอน (Transfer Matrix)"
                          aria-label="ตารางติดตามบ้านรอโอน (Transfer Matrix)"
                          className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'transfer-tracking-matrix' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}
                        >
                          <FileSpreadsheet size={18} /> ตารางติดตามบ้านรอโอน
                        </button>
                      )}
                    </nav>
                  </div>

                  {/* SALES & CRM */}
                  {(isAdmin || isOwner || isSales) && (
                    <div className="space-y-4">
                      <div className="flex items-center gap-2 px-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#d4af37]" />
                        <p className="text-[10px] font-black uppercase tracking-widest text-[#d4af37]">Sales & CRM</p>
                      </div>

                      {/* 1. 👥 ลูกค้า & การนัดหมาย (Lead & CRM) */}
                      <div className="space-y-1">
                        {!isSidebarCollapsed && (
                          <div className="text-[9px] font-bold text-slate-400 px-3 uppercase tracking-wider flex items-center gap-1.5">
                            <span className="w-1 h-1 rounded-full bg-slate-500" />
                            ลูกค้า & การนัดหมาย
                          </div>
                        )}
                        <nav className="space-y-1">
                          <button
                            onClick={() => { setView('my-sales-workspace'); setSelectedProject(null); }}
                            onMouseEnter={() => { import('@/components/sales/MySalesWorkspace').catch(() => {}); }}
                            title="ลูกค้าของฉัน (My Leads)"
                            aria-label="ลูกค้าของฉัน (My Leads)"
                            className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'my-sales-workspace' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                          >
                            <User size={17} />{!isSidebarCollapsed && <span>ลูกค้าของฉัน (My Leads)</span>}
                          </button>
                          <button
                            onClick={() => { setView('central-leads'); setSelectedProject(null); }}
                            onMouseEnter={() => { import('@/components/sales/CentralLeadsView').catch(() => {}); }}
                            title="Lead ส่วนกลาง (CRM)"
                            aria-label="Lead ส่วนกลาง (CRM)"
                            className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'central-leads' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                          >
                            <Users size={17} />{!isSidebarCollapsed && <span>Lead ส่วนกลาง (CRM)</span>}
                          </button>
                          <button 
                            onClick={() => setView('sales-daily-visits')}
                            title="ตารางนัดเข้าชม (Visits)"
                            aria-label="ตารางนัดเข้าชม (Visits)"
                            className={`w-full flex items-center justify-between py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'sales-daily-visits' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                          >
                            <div className="flex items-center gap-3">
                              <CalendarDays size={17} /> 
                              {!isSidebarCollapsed && <span>ตารางนัดเข้าชม (Visits)</span>}
                            </div>
                            {todayVisitsCount > 0 && !isSidebarCollapsed && (
                              <span className="bg-rose-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full animate-pulse shadow-sm">
                                {todayVisitsCount}
                              </span>
                            )}
                          </button>
                        </nav>
                      </div>

                      {/* 2. 🏷️ การขาย & แปลงบ้าน (Sales Pipeline) */}
                      <div className="space-y-1">
                        {!isSidebarCollapsed && (
                          <div className="text-[9px] font-bold text-slate-400 px-3 uppercase tracking-wider flex items-center gap-1.5 pt-1">
                            <span className="w-1 h-1 rounded-full bg-slate-500" />
                            การขาย & แปลงบ้าน
                          </div>
                        )}
                        <nav className="space-y-1">
                          <button 
                            onClick={() => setView('sales-dashboard')} 
                            title="ระบบฝ่ายขาย (Kanban)"
                            aria-label="ระบบฝ่ายขาย (Kanban)"
                            className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'sales-dashboard' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                          >
                            <LayoutDashboard size={17} />{!isSidebarCollapsed && <span>ระบบฝ่ายขาย (Kanban)</span>}
                          </button>
                          <button 
                            onClick={() => setView('sales-summary-table')} 
                            title="ตารางสรุปฝั่งขาย"
                            aria-label="ตารางสรุปฝั่งขาย"
                            className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'sales-summary-table' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                          >
                            <Building2 size={17} />{!isSidebarCollapsed && <span>ตารางสรุปฝั่งขาย</span>}
                          </button>
                          <button 
                            onClick={() => { setSelectedProject(null); setView('transfer-tracking-matrix'); }} 
                            onMouseEnter={() => { import('@/components/sales/TransferTrackingMatrixView').catch(() => {}); }}
                            title="ตารางติดตามบ้านรอโอน (Transfer Matrix)"
                            aria-label="ตารางติดตามบ้านรอโอน (Transfer Matrix)"
                            className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'transfer-tracking-matrix' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                          >
                            <FileSpreadsheet size={17} />{!isSidebarCollapsed && <span>ตารางติดตามบ้านรอโอน</span>}
                          </button>
                          {(isAdmin || isSales) && (
                            <button 
                              onClick={() => setView('sales-promotions')} 
                              title="ของแถมโครงการ (Promotions)"
                              aria-label="ของแถมโครงการ (Promotions)"
                              className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'sales-promotions' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                            >
                              <Gift size={17} />{!isSidebarCollapsed && <span>ของแถมโครงการ (Promotions)</span>}
                            </button>
                          )}
                        </nav>
                      </div>

                      {/* 3. 📊 สรุปยอด & วิเคราะห์ (Analytics & KPI) */}
                      <div className="space-y-1">
                        {!isSidebarCollapsed && (
                          <div className="text-[9px] font-bold text-slate-400 px-3 uppercase tracking-wider flex items-center gap-1.5 pt-1">
                            <span className="w-1 h-1 rounded-full bg-slate-500" />
                            สรุปยอด & วิเคราะห์ (KPI)
                          </div>
                        )}
                        <nav className="space-y-1">
                          <button 
                            onClick={() => { setSelectedProject(null); setView('sales-dashboard-excel'); }} 
                            title="Dashboard (Excel)"
                            aria-label="Dashboard (Excel)"
                            className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'sales-dashboard-excel' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                          >
                            <BarChartHorizontal size={17} />{!isSidebarCollapsed && <span>Dashboard (Excel)</span>}
                          </button>
                          <button 
                            onClick={() => { setView('sales-funnel-analytics'); setSelectedProject(null); }} 
                            title="Funnel & KPI Analytics"
                            aria-label="Funnel & KPI Analytics"
                            className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'sales-funnel-analytics' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                          >
                            <TrendingUp size={17} />{!isSidebarCollapsed && <span>Funnel & KPI Analytics</span>}
                          </button>
                          <button 
                            onClick={() => setView('sales-reports')} 
                            title="รายงานสรุปยอด (Sales)"
                            aria-label="รายงานสรุปยอด (Sales)"
                            className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'sales-reports' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                          >
                            <PieChart size={17} />{!isSidebarCollapsed && <span>รายงานสรุปยอด (Sales)</span>}
                          </button>
                          <button 
                            onClick={() => setView('agent-performance')} 
                            title="สรุปผลงานเซลล์"
                            aria-label="สรุปผลงานเซลล์"
                            className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'agent-performance' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                          >
                            <Award size={17} />{!isSidebarCollapsed && <span>สรุปผลงานเซลล์</span>}
                          </button>
                          <button 
                            onClick={() => setView('sales-intelligence')} 
                            title="Strategic Report"
                            aria-label="Strategic Report"
                            className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'sales-intelligence' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                          >
                            <Lightbulb size={17} />{!isSidebarCollapsed && <span>Strategic Report</span>}
                          </button>
                          {isSalesExecutive && (
                            <button 
                              onClick={() => { setView('sales-kpi-master'); setSelectedProject(null); }} 
                              title="แดชบอร์ด KPI ฝ่ายขาย"
                              aria-label="แดชบอร์ด KPI ฝ่ายขาย"
                              className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'sales-kpi-master' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                            >
                              <Target size={17} />{!isSidebarCollapsed && <span className="flex items-center gap-1.5">แดชบอร์ด KPI ฝ่ายขาย <span className="text-[9px] bg-amber-500/20 text-amber-300 px-1 py-0.2 rounded font-black">Admin</span></span>}
                            </button>
                          )}
                        </nav>
                      </div>

                      {/* 4. 📑 ธุรการ & ตรวจสอบไซต์ (Operations) */}
                      <div className="space-y-1">
                        {!isSidebarCollapsed && (
                          <div className="text-[9px] font-bold text-slate-400 px-3 uppercase tracking-wider flex items-center gap-1.5 pt-1">
                            <span className="w-1 h-1 rounded-full bg-slate-500" />
                            ธุรการ & ตรวจสอบไซต์
                          </div>
                        )}
                        <nav className="space-y-1">
                          <button 
                            onClick={() => { setView('sales-admin-docs'); setSelectedProject(null); }} 
                            title="อัพเดทเอกสาร & สาธารณูปโภค (ธุรการ)"
                            aria-label="อัพเดทเอกสาร & สาธารณูปโภค (ธุรการ)"
                            className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'sales-admin-docs' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                          >
                            <FileText size={17} />{!isSidebarCollapsed && <span>อัพเดทเอกสาร & สาธารณูปโภค</span>}
                          </button>
                          <button 
                            onClick={() => { setView('sales-sample-house-logs'); setSelectedProject(null); }} 
                            title="บันทึกตรวจบ้านตัวอย่าง"
                            aria-label="บันทึกตรวจบ้านตัวอย่าง"
                            className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${activeView === 'sales-sample-house-logs' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-[#d4af37]'} ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                          >
                            <ShieldCheck size={17} />{!isSidebarCollapsed && <span>บันทึกตรวจบ้านตัวอย่าง</span>}
                          </button>
                        </nav>
                      </div>
                    </div>
                  )}

                  {/* 🔑 AILIN RENTAL (งานเช่า & ผ่อนตรง) */}
                  {(isAdmin || isOwner || isSales) && (
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 px-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-500" />
                        <p className="text-[10px] font-black uppercase tracking-widest text-amber-500">Ailin Rental (งานเช่า)</p>
                      </div>
                      <nav className="space-y-1">
                        <button
                          onClick={() => { setView('rental-contracts'); setSelectedProject(null); }}
                          onMouseEnter={() => { import('@/components/sales/RentalManagementWorkspace').catch(() => {}); }}
                          title="สัญญาเช่า & ตารางค่างวด"
                          aria-label="สัญญาเช่า & ตารางค่างวด"
                          className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${
                            activeView === 'rental-contracts' ? 'bg-amber-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-amber-400'
                          } ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                        >
                          <Key size={17} />{!isSidebarCollapsed && <span>สัญญาเช่า & ตารางค่างวด</span>}
                        </button>

                        <button
                          onClick={() => { setView('rental-analytics'); setSelectedProject(null); }}
                          onMouseEnter={() => { import('@/components/sales/RentalPortfolioAnalytics').catch(() => {}); }}
                          title="วิเคราะห์พอร์ตบ้านเช่า & Yield"
                          aria-label="วิเคราะห์พอร์ตบ้านเช่า & Yield"
                          className={`w-full flex items-center gap-3 py-2.5 rounded-xl font-bold text-xs transition-all ${
                            activeView === 'rental-analytics' ? 'bg-amber-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-amber-400'
                          } ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                        >
                          <TrendingUp size={17} />{!isSidebarCollapsed && <span>วิเคราะห์พอร์ต & Yield</span>}
                        </button>

                        <button
                          onClick={() => { setView('rental-alerts'); setSelectedProject(null); }}
                          onMouseEnter={() => { import('@/components/sales/RentalAlertsWidget').catch(() => {}); }}
                          title="แจ้งเตือนสัญญา & ค้างชำระ"
                          aria-label="แจ้งเตือนสัญญา & ค้างชำระ"
                          className={`w-full flex items-center justify-between py-2.5 rounded-xl font-bold text-xs transition-all ${
                            activeView === 'rental-alerts' ? 'bg-amber-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-amber-400'
                          } ${isSidebarCollapsed ? 'justify-center px-0' : 'px-3.5'}`}
                        >
                          <div className="flex items-center gap-3">
                            <ShieldAlert size={17} />
                            {!isSidebarCollapsed && <span>แจ้งเตือนสัญญา & ค้างชำระ</span>}
                          </div>
                          {!isSidebarCollapsed && rentalAlertsCount > 0 && (
                            <span className="bg-rose-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full animate-pulse shadow-sm">
                              {rentalAlertsCount}
                            </span>
                          )}
                        </button>
                      </nav>
                    </div>
                  )}

                  {(isAdmin || isProjectPlanner || isOwner) && (
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-3 px-2">Planning & Schedule</p>
                      <nav className="space-y-1">
                        <button onClick={() => setView('master-gantt')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'master-gantt' ? 'bg-blue-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><Grid size={18} /> Master Gantt Chart</button>
                        <button onClick={() => { setView('planner-scoring'); setSelectedProject(null); }} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'planner-scoring' ? 'bg-amber-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><Award size={18} /> คะแนนแผนงานก่อสร้าง</button>
                        {isProjectPlanner && !isAdmin && !isOwner && (
                          <button
                            onClick={() => { setSelectedProject(null); setView('transfer-tracking-matrix'); }}
                            onMouseEnter={() => { import('@/components/sales/TransferTrackingMatrixView').catch(() => {}); }}
                            className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'transfer-tracking-matrix' ? 'bg-[#d4af37] text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}
                          >
                            <FileSpreadsheet size={18} /> ตารางติดตามบ้านรอโอน
                          </button>
                        )}
                      </nav>
                    </div>
                  )}

                  {(isAdmin || isQC || isSiteEngineer || isOwner || isForeman || isProjectPlanner || isProcurement) && (
                    <div>
                      <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-3 px-2">Quality Control</p>
                      <nav className="space-y-1">
                        {(isAdmin || isOwner || isProjectPlanner || isQC || isSiteEngineer || isProcurement) && (
                          <button onClick={() => setView('qc-performance')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'qc-performance' ? 'bg-rose-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><Activity size={18} /> ประเมินผล QC</button>
                        )}
                        {(isAdmin || isOwner || isProjectPlanner || isQC || isSiteEngineer) && (
                          <button onClick={() => setView('qc-daily-plan')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'qc-daily-plan' ? 'bg-purple-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><CalendarDays size={18} /> แผนตรวจงานประจำวัน QC</button>
                        )}
                        {(isAdmin || isQC || isSiteEngineer || isOwner || isForeman) && (
                          <button onClick={() => setView('defects')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'defects' ? 'bg-blue-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><ShieldAlert size={18} /> Defect Tracking</button>
                        )}
                        {(isAdmin || isOwner || isQC) && (
                          <button onClick={() => setView('qc-standard-config')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'qc-standard-config' ? 'bg-indigo-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`} title="ตั้งค่า QC ฟอร์มใหม่"><ShieldCheck size={18} /> ตั้งค่า QC ฟอร์มใหม่</button>
                        )}
                      </nav>
                    </div>
                  )}
                </div>

                {(isAdmin || isProcurement || isOwner || isStore) && (
                  <div>
                    <p className="text-[10px] font-black uppercase tracking-widest text-slate-500 mb-3 px-2">Management</p>
                    <nav className="space-y-1">
                      {isAdmin && (
                        <>
                          <button onClick={() => setView('admin-project')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'admin-project' ? 'bg-rose-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><PlusCircle size={18} /> สร้างโครงการ</button>
                          <button onClick={() => { setSelectedProject(null); setView('admin-demo-projects'); }} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'admin-demo-projects' ? 'bg-violet-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><MapIcon size={18} /> โครงการ Demo</button>
                          <button onClick={() => setView('admin-plot')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'admin-plot' ? 'bg-rose-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><MapIcon size={18} /> เพิ่มแปลงบ้าน</button>
                          <button onClick={() => setView('admin-users')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'admin-users' ? 'bg-rose-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><Users size={18} /> จัดการผู้ใช้งาน</button>
                          {/* ✅ ปุ่มเมนูจัดการแบบบ้าน (Desktop) */}
                          <button onClick={() => setView('admin-house-types')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'admin-house-types' ? 'bg-rose-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><Building size={18} /> จัดการแบบบ้าน</button>
                          {/* ✅ ปุ่มเมนูจัดการงวดงาน (Desktop) */}
                          <button onClick={() => setView('admin-tasks')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'admin-tasks' ? 'bg-rose-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><ClipboardList size={18} /> จัดการงวดงาน (Tasks)</button>
                          {/* ✅ ปุ่มเมนูกำหนดราคาขาย (Desktop) */}
                          <button onClick={() => setView('admin-pricing')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'admin-pricing' ? 'bg-rose-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><DollarSign size={18} /> กำหนดราคาขาย</button>
                          {/* ✅ ปุ่มเมนูตั้งค่า 2.5D สำหรับ Admin (Desktop) */}
                          <button onClick={() => setView('admin-visualizer')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'admin-visualizer' ? 'bg-rose-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><Monitor size={18} /> ตั้งค่า 2.5D แบบบ้าน</button>
                        </>
                      )}
                      {(isAdmin || isProcurement || isOwner) && (
                        <button onClick={() => setView('procurement-contractors')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'procurement-contractors' ? 'bg-emerald-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><Wrench size={18} /> จัดการช่างและสัญญา</button>
                      )}
                      {(isAdmin || isProcurement) && (
                        <>
                          <button onClick={() => setView('billing-queue')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'billing-queue' ? 'bg-indigo-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><FileSpreadsheet size={18} /> คิวตั้งเบิก (Billing Queue)</button>
                          <button onClick={() => setView('procurement-dashboard')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'procurement-dashboard' ? 'bg-emerald-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><Users size={18} /> ระบุช่างแบบรวดเร็ว</button>
                        </>
                      )}
                      {(isAdmin || isStore) && (
                        <button onClick={() => setView('store-dashboard')} className={`w-full flex items-center gap-3 px-4 py-3 rounded-xl font-bold transition-all ${activeView === 'store-dashboard' ? 'bg-blue-600 text-white shadow-md' : 'hover:bg-slate-800 hover:text-white'}`}><FolderOpen size={18} /> เบิกจ่ายวัสดุ (Store)</button>
                      )}
                    </nav>
                  </div>
                )}
              </div>

            <div className={`mt-auto space-y-2 ${isSidebarCollapsed ? 'px-4 pb-6 pt-3' : 'p-8 pt-4'}`}>
              {isChristmas && onToggleChristmasSnow && (
                <button
                  type="button"
                  onClick={onToggleChristmasSnow}
                  aria-pressed={Boolean(christmasSnowEnabled)}
                  title={christmasSnowEnabled ? 'ปิดหิมะคริสต์มาส' : 'เปิดหิมะคริสต์มาส'}
                  className={`w-full flex items-center justify-center gap-2 p-3 rounded-xl font-bold text-xs transition-colors ${
                    christmasSnowEnabled
                      ? 'bg-sky-500/20 text-sky-200 border border-sky-400/40 hover:bg-sky-500/30'
                      : 'bg-slate-800/80 text-slate-400 hover:text-sky-200 hover:bg-slate-800'
                  }`}
                >
                  <Snowflake size={16} className={christmasSnowEnabled ? 'text-sky-300' : ''} />
                  {!isSidebarCollapsed && (
                    <span>{christmasSnowEnabled ? 'หิมะคริสต์มาส: เปิด' : 'หิมะคริสต์มาส: ปิด'}</span>
                  )}
                </button>
              )}
              {isAdmin && (
                <button onClick={() => setIsMobilePreview(!isMobilePreview)} className="w-full flex items-center justify-center gap-2 p-3 bg-slate-800 rounded-xl font-bold text-xs text-slate-400 hover:text-white hover:bg-slate-700 transition-colors">
                  <Smartphone size={16} /> {!isSidebarCollapsed && 'จำลองมือถือ (Mobile View)'}
                </button>
              )}
            </div>
    </aside>

  );
});

export default Sidebar;
