'use client';
// ==============================================================================
// ⏱️ BUILDTRACK: QC INSPECTION TIME INTERVAL ANALYSIS TAB
// components/qc/QCTimeAnalysisTab.tsx
//
// ข้อความอธิบายบนแท็บ:
// "วิเคราะห์ช่วงเวลาระหว่างส่งผลตรวจ โดยช่วงเวลาอาจรวมการตรวจ การเคลื่อนย้าย การรอ และกิจกรรมระหว่างงาน"
// ==============================================================================

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Clock,
  Timer,
  Calendar,
  User,
  Building2,
  Filter,
  Search,
  Zap,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  HelpCircle,
  SlidersHorizontal,
  RefreshCw,
  FileText,
  ArrowRight,
  ChevronRight,
  TrendingUp,
  MapPin,
  List,
  GitCommit,
  Info,
  Layers,
  Navigation,
} from 'lucide-react';
import {
  fetchQCInspectionTimeRecords,
  buildQCTimeIntervalRecords,
  calculateQCTimeIntervalSummary,
  filterQCTimeIntervalItems,
  formatIntervalDuration,
  getBangkokDateStr,
  DEFAULT_QC_TIME_THRESHOLDS,
  type RawQCInspectionRecord,
  type QCTimeIntervalItem,
  type QCTimeIntervalSummary,
  type QCTimeIntervalFilters,
  type QCTimeThresholds,
  type QCTransitionType,
  type QCTimeMarker,
} from '@/lib/qc/qcTimeAnalysisService';
import QCInspectionReportModal from './QCInspectionReportModal';
import QCMapRouteVisualizer from './QCMapRouteVisualizer';

interface QCTimeAnalysisTabProps {
  projects?: any[];
  currentUserRole?: string;
  loggedInUsername?: string;
  defaultProjectName?: string;
  defaultDate?: string;
}

export default function QCTimeAnalysisTab({
  projects = [],
  currentUserRole = 'QC',
  loggedInUsername = 'user',
  defaultProjectName = 'all',
  defaultDate,
}: QCTimeAnalysisTabProps) {
  // 1. Threshold settings state
  const [thresholds, setThresholds] = useState<QCTimeThresholds>(DEFAULT_QC_TIME_THRESHOLDS);
  const [isConfigOpen, setIsConfigOpen] = useState(false);
  const [tempRapidSeconds, setTempRapidSeconds] = useState(thresholds.rapidThresholdSeconds);
  const [tempLongGapMinutes, setTempLongGapMinutes] = useState(thresholds.longGapThresholdMinutes);

  // 2. Filters state
  const [selectedDate, setSelectedDate] = useState<string>(
    defaultDate || getBangkokDateStr(new Date())
  );
  const [selectedInspector, setSelectedInspector] = useState<string>('all');
  const [selectedProject, setSelectedProject] = useState<string>(defaultProjectName);
  const [selectedTransition, setSelectedTransition] = useState<'all' | 'same_plot' | 'moving_plot' | 'cross_project'>('all');
  const [selectedMarker, setSelectedMarker] = useState<'all' | 'rapid' | 'long_gap' | 'normal'>('all');
  const [searchQuery, setSearchQuery] = useState('');

  // 3. View format: Table, Timeline, or GPS Map
  const [viewFormat, setViewFormat] = useState<'table' | 'timeline' | 'map'>('table');

  // 4. Data states
  const [rawRecords, setRawRecords] = useState<RawQCInspectionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // 5. Report modal preview
  const [selectedInspectionForReport, setSelectedInspectionForReport] = useState<any | null>(null);

  // Load records from Supabase
  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchQCInspectionTimeRecords({
        projectName: selectedProject !== 'all' ? selectedProject : undefined,
        inspectorName: selectedInspector !== 'all' ? selectedInspector : undefined,
      });

      if (res.error) {
        setError(res.error);
      } else {
        setRawRecords(res.data);
      }
    } catch (err: any) {
      setError(err?.message || 'ไม่สามารถโหลดข้อมูลเวลาตรวจได้');
    } finally {
      setLoading(false);
    }
  }, [selectedProject, selectedInspector]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Extract unique inspectors and dates for filter dropdowns
  const availableInspectors = useMemo(() => {
    const set = new Set<string>();
    rawRecords.forEach(r => {
      if (r.inspector_name) set.add(r.inspector_name.trim());
    });
    return Array.from(set).sort();
  }, [rawRecords]);

  const availableProjects = useMemo(() => {
    const set = new Set<string>();
    (projects || []).forEach(p => {
      const name = p.name || p.projectName;
      if (name && !name.toLowerCase().includes('demo')) set.add(name);
    });
    rawRecords.forEach(r => {
      if (r.project_name && !r.project_name.toLowerCase().includes('demo')) set.add(r.project_name);
    });
    return Array.from(set).sort();
  }, [projects, rawRecords]);

  const availableDates = useMemo(() => {
    const set = new Set<string>();
    rawRecords.forEach(r => {
      const d = getBangkokDateStr(r.submitted_at);
      if (d) set.add(d);
    });
    return Array.from(set).sort().reverse();
  }, [rawRecords]);

  // 1. Build all interval items on the FULL dataset first (preserves predecessor timeline integrity)
  const allIntervalItems = useMemo(() => {
    return buildQCTimeIntervalRecords(rawRecords, thresholds);
  }, [rawRecords, thresholds]);

  // 2. Filter items according to user selections
  const filteredItems = useMemo(() => {
    return filterQCTimeIntervalItems(allIntervalItems, {
      date: selectedDate,
      inspectorName: selectedInspector,
      projectName: selectedProject,
      transitionType: selectedTransition,
      marker: selectedMarker,
      searchQuery,
    });
  }, [allIntervalItems, selectedDate, selectedInspector, selectedProject, selectedTransition, selectedMarker, searchQuery]);

  // 3. Compute Summary on current filtered items
  const summary: QCTimeIntervalSummary = useMemo(() => {
    return calculateQCTimeIntervalSummary(filteredItems, thresholds);
  }, [filteredItems, thresholds]);

  const handleApplyThresholds = () => {
    setThresholds({
      rapidThresholdSeconds: Math.max(5, tempRapidSeconds),
      longGapThresholdMinutes: Math.max(5, tempLongGapMinutes),
    });
    setIsConfigOpen(false);
  };

  const handleResetThresholds = () => {
    setThresholds(DEFAULT_QC_TIME_THRESHOLDS);
    setTempRapidSeconds(DEFAULT_QC_TIME_THRESHOLDS.rapidThresholdSeconds);
    setTempLongGapMinutes(DEFAULT_QC_TIME_THRESHOLDS.longGapThresholdMinutes);
    setIsConfigOpen(false);
  };

  return (
    <div className="space-y-6 animate-in fade-in duration-200">
      {/* 🌟 1. Header Banner & Mandatory Notice 🌟 */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950 to-slate-900 text-white rounded-3xl p-6 sm:p-7 shadow-lg border border-indigo-900/50 relative overflow-hidden">
        <div className="absolute top-0 right-0 w-80 h-80 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 relative z-10">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <span className="p-2 bg-indigo-500/20 text-indigo-300 rounded-xl border border-indigo-400/30">
                <Timer size={20} />
              </span>
              <h2 className="text-xl sm:text-2xl font-black tracking-tight">
                วิเคราะห์เวลาตรวจ (QC Inspection Time Analysis)
              </h2>
            </div>
            <p className="text-sm font-semibold text-indigo-200/90 leading-relaxed max-w-3xl">
              วิเคราะห์ช่วงเวลาระหว่างส่งผลตรวจ โดยช่วงเวลาอาจรวมการตรวจ การเคลื่อนย้าย การรอ และกิจกรรมระหว่างงาน
            </p>
            <div className="flex items-center gap-2 pt-1 text-xs text-indigo-300/70 flex-wrap">
              <span className="inline-flex items-center gap-1 bg-white/10 px-2.5 py-0.5 rounded-full">
                <Info size={12} />
                <span>ขอบเขต: วิเคราะห์เฉพาะแบบฟอร์มใหม่ (QC Inspection V2) โดยใช้เวลาส่งผลตรวจ (submitted_at) เป็นฐาน</span>
              </span>
              <span>•</span>
              <span>เกณฑ์ปัจจุบัน: ส่งผลติดกัน &lt; {thresholds.rapidThresholdSeconds} วิ | เว้นช่วงนาน &ge; {thresholds.longGapThresholdMinutes} นาที</span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 self-start md:self-center">
            <button
              type="button"
              onClick={() => setIsConfigOpen(!isConfigOpen)}
              className="px-3.5 py-2.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold border border-white/10 transition-all flex items-center gap-1.5 cursor-pointer"
              title="ปรับเปลี่ยนเกณฑ์เวลาตรวจ (Thresholds)"
            >
              <SlidersHorizontal size={14} className="text-indigo-300" />
              <span>ปรับเกณฑ์เวลา</span>
            </button>
            <button
              type="button"
              onClick={loadData}
              disabled={loading}
              className="p-2.5 bg-white/10 hover:bg-white/20 text-white rounded-xl text-xs font-bold border border-white/10 transition-all disabled:opacity-50 cursor-pointer"
              title="รีเฟรชข้อมูล"
            >
              <RefreshCw size={15} className={loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>

        {/* Threshold Adjustment Drawer/Inline Panel */}
        {isConfigOpen && (
          <div className="mt-5 pt-5 border-t border-indigo-800/60 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs">
            <div>
              <label className="block text-indigo-200 font-bold mb-1">
                เกณฑ์ส่งผลติดกัน (วินาที):
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="5"
                  max="300"
                  step="5"
                  value={tempRapidSeconds}
                  onChange={e => setTempRapidSeconds(Number(e.target.value) || 60)}
                  className="w-full bg-slate-800 border border-indigo-400/40 rounded-xl px-3 py-2 text-white font-mono font-bold"
                />
                <span className="text-indigo-300">วิ</span>
              </div>
              <p className="text-[10px] text-indigo-300/70 mt-1">ค่าน้อยกว่านี้จะขึ้นเครื่องหมาย ⚡ ส่งผลติดกัน</p>
            </div>

            <div>
              <label className="block text-indigo-200 font-bold mb-1">
                เกณฑ์เว้นช่วงนาน (นาที):
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min="5"
                  max="180"
                  step="5"
                  value={tempLongGapMinutes}
                  onChange={e => setTempLongGapMinutes(Number(e.target.value) || 30)}
                  className="w-full bg-slate-800 border border-indigo-400/40 rounded-xl px-3 py-2 text-white font-mono font-bold"
                />
                <span className="text-indigo-300">นาที</span>
              </div>
              <p className="text-[10px] text-indigo-300/70 mt-1">ค่าตั้งแต่ตัวเลขนี้ขึ้นไปจะขึ้นเครื่องหมาย ⏳ เว้นช่วงนาน</p>
            </div>

            <div className="flex items-end gap-2">
              <button
                type="button"
                onClick={handleApplyThresholds}
                className="flex-1 py-2 bg-indigo-500 hover:bg-indigo-600 text-white font-bold rounded-xl shadow-md cursor-pointer text-center"
              >
                บันทึกเกณฑ์ที่ใช้
              </button>
              <button
                type="button"
                onClick={handleResetThresholds}
                className="py-2 px-3 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-xl cursor-pointer"
              >
                ค่าเริ่มต้น
              </button>
            </div>
          </div>
        )}
      </div>

      {/* 🌟 2. Summary KPI Ribbon 🌟 */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {/* Card 1: Total Inspections & Unique Plots */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">ใบตรวจที่มีเวลาส่ง</span>
            <FileText size={18} className="text-indigo-500" />
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black text-slate-800">{summary.totalInspectionsWithTime}</span>
              <span className="text-xs text-slate-500 font-bold">ใบตรวจ</span>
            </div>
            <p className="text-xs text-slate-400 mt-1">
              ครอบคลุม <strong className="text-slate-700">{summary.totalUniquePlots}</strong> แปลง
            </p>
          </div>
        </div>

        {/* Card 2: First and Last Submitted Time */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">เวลาส่งผลแรก – สุดท้าย</span>
            <Clock size={18} className="text-emerald-500" />
          </div>
          <div>
            <div className="flex items-baseline gap-1.5 flex-wrap">
              <span className="text-lg sm:text-xl font-black font-mono text-emerald-700">
                {summary.earliestSubmittedTimeBkk || '-'}
              </span>
              <span className="text-slate-400 font-bold">ถึง</span>
              <span className="text-lg sm:text-xl font-black font-mono text-emerald-700">
                {summary.latestSubmittedTimeBkk || '-'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">
              *ไม่ใช่เวลาทำงานจริง เป็นเพียงกรอบเวลาส่งผล
            </p>
          </div>
        </div>

        {/* Card 3: Intervals & Special Markers */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">ช่วงที่คำนวณได้</span>
            <Layers size={18} className="text-purple-500" />
          </div>
          <div>
            <div className="flex items-baseline gap-2">
              <span className="text-3xl font-black text-purple-700">{summary.totalIntervalsCalculated}</span>
              <span className="text-xs text-slate-500 font-bold">ช่วงเวลา (N-1)</span>
            </div>
            <div className="flex items-center gap-2 mt-1.5 text-xs flex-wrap">
              <span className="inline-flex items-center gap-1 text-rose-600 font-bold bg-rose-50 px-2 py-0.5 rounded-md border border-rose-200">
                ⚡ ส่งติดกัน: {summary.rapidCount}
              </span>
              <span className="inline-flex items-center gap-1 text-amber-700 font-bold bg-amber-50 px-2 py-0.5 rounded-md border border-amber-200">
                ⏳ เว้นนาน: {summary.longGapCount}
              </span>
            </div>
          </div>
        </div>

        {/* Card 4: Median by Transition Type */}
        <div className="bg-white p-5 rounded-2xl border border-slate-200 shadow-xs flex flex-col justify-between bg-gradient-to-br from-indigo-50/40 to-white">
          <div className="flex items-center justify-between text-slate-500 mb-2">
            <span className="text-xs font-bold uppercase tracking-wider">ค่ากลาง (Median) แยกกลุ่ม</span>
            <TrendingUp size={18} className="text-indigo-600" />
          </div>
          <div className="space-y-1 text-xs">
            <div className="flex justify-between items-center">
              <span className="font-bold text-slate-600 flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span>หลังเดิม ({summary.samePlot.sampleCount} ตัวอย่าง):</span>
              </span>
              <span className="font-mono font-bold text-emerald-700">
                {formatIntervalDuration(summary.samePlot.medianSeconds)}
              </span>
            </div>
            <div className="flex justify-between items-center">
              <span className="font-bold text-slate-600 flex items-center gap-1">
                <span className="w-2 h-2 rounded-full bg-blue-500" />
                <span>ย้ายแปลง ({summary.movingPlot.sampleCount} ตัวอย่าง):</span>
              </span>
              <span className="font-mono font-bold text-blue-700">
                {formatIntervalDuration(summary.movingPlot.medianSeconds)}
              </span>
            </div>
            {summary.crossProject.sampleCount > 0 && (
              <div className="flex justify-between items-center">
                <span className="font-bold text-slate-600 flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-purple-500" />
                  <span>ข้ามโครงการ ({summary.crossProject.sampleCount} ตัวอย่าง):</span>
                </span>
                <span className="font-mono font-bold text-purple-700">
                  {formatIntervalDuration(summary.crossProject.medianSeconds)}
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 🌟 3. Filter Bar & View Mode Toggle 🌟 */}
      <div className="bg-white p-4 sm:p-5 rounded-3xl border border-slate-200 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2 flex-wrap">
            {/* Date Select */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs">
              <Calendar size={14} className="text-slate-500" />
              <select
                value={selectedDate}
                onChange={e => setSelectedDate(e.target.value)}
                className="bg-transparent font-bold text-slate-700 outline-none cursor-pointer"
              >
                <option value="all">ทุกวันที่</option>
                {availableDates.map(d => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            {/* Inspector Select */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs">
              <User size={14} className="text-slate-500" />
              <select
                value={selectedInspector}
                onChange={e => setSelectedInspector(e.target.value)}
                className="bg-transparent font-bold text-slate-700 outline-none cursor-pointer"
              >
                <option value="all">ผู้ตรวจทุกคน</option>
                {availableInspectors.map(name => (
                  <option key={name} value={name}>
                    QC: {name}
                  </option>
                ))}
              </select>
            </div>

            {/* Project Select */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs">
              <Building2 size={14} className="text-slate-500" />
              <select
                value={selectedProject}
                onChange={e => setSelectedProject(e.target.value)}
                className="bg-transparent font-bold text-slate-700 outline-none cursor-pointer"
              >
                <option value="all">ทุกโครงการ</option>
                {availableProjects.map(p => (
                  <option key={p} value={p}>
                    {p}
                  </option>
                ))}
              </select>
            </div>

            {/* Transition Filter */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs">
              <Filter size={14} className="text-slate-500" />
              <select
                value={selectedTransition}
                onChange={e => setSelectedTransition(e.target.value as any)}
                className="bg-transparent font-bold text-slate-700 outline-none cursor-pointer"
              >
                <option value="all">ทุกประเภทช่วง</option>
                <option value="same_plot">เฉพาะหลังเดิม</option>
                <option value="moving_plot">เฉพาะย้ายแปลง</option>
                <option value="cross_project">เฉพาะข้ามโครงการ</option>
              </select>
            </div>

            {/* Marker Filter */}
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs">
              <Zap size={14} className="text-slate-500" />
              <select
                value={selectedMarker}
                onChange={e => setSelectedMarker(e.target.value as any)}
                className="bg-transparent font-bold text-slate-700 outline-none cursor-pointer"
              >
                <option value="all">ทุกช่วงเวลา</option>
                <option value="rapid">⚡ ส่งผลติดกัน (&lt; {thresholds.rapidThresholdSeconds} วิ)</option>
                <option value="long_gap">⏳ เว้นช่วงนาน (&ge; {thresholds.longGapThresholdMinutes} นาที)</option>
                <option value="normal">ช่วงเวลาปกติ</option>
              </select>
            </div>
          </div>

          {/* Search Query & View Switcher */}
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-xs flex-1 sm:w-56">
              <Search size={14} className="text-slate-400" />
              <input
                type="text"
                placeholder="ค้นหาแปลง, งาน, QC..."
                value={searchQuery}
                onChange={e => setSearchQuery(e.target.value)}
                className="bg-transparent w-full font-bold text-slate-700 outline-none"
              />
            </div>

            <div className="flex items-center bg-slate-100 p-1 rounded-xl border border-slate-200">
              <button
                type="button"
                onClick={() => setViewFormat('table')}
                className={`p-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  viewFormat === 'table' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
                title="มุมมองตาราง"
              >
                <List size={16} />
                <span className="hidden sm:inline">ตาราง</span>
              </button>
              <button
                type="button"
                onClick={() => setViewFormat('timeline')}
                className={`p-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  viewFormat === 'timeline' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
                title="มุมมองไทม์ไลน์"
              >
                <GitCommit size={16} />
                <span className="hidden sm:inline">ไทม์ไลน์</span>
              </button>
              <button
                type="button"
                onClick={() => setViewFormat('map')}
                className={`p-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1 cursor-pointer ${
                  viewFormat === 'map' ? 'bg-white text-indigo-700 shadow-xs' : 'text-slate-500 hover:text-slate-800'
                }`}
                title="มุมมองผังเดินตรวจ GPS บนแผนที่"
              >
                <Navigation size={16} className={viewFormat === 'map' ? 'text-indigo-600' : ''} />
                <span className="hidden sm:inline">ผัง GPS</span>
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* 🌟 4. Data Content: Table or Timeline 🌟 */}
      {loading ? (
        <div className="bg-white rounded-3xl p-16 text-center border border-slate-200">
          <RefreshCw size={36} className="animate-spin text-indigo-500 mx-auto mb-3" />
          <p className="text-slate-600 font-bold text-sm">กำลังคำนวณช่วงเวลาการส่งผลตรวจ QC...</p>
        </div>
      ) : error ? (
        <div className="bg-rose-50 border border-rose-200 p-6 rounded-3xl text-center space-y-2">
          <AlertTriangle size={32} className="text-rose-500 mx-auto" />
          <p className="font-bold text-rose-800">เกิดข้อผิดพลาดในการโหลดข้อมูล</p>
          <p className="text-xs text-rose-600">{error}</p>
          <button
            onClick={loadData}
            className="mt-2 px-4 py-2 bg-rose-600 text-white font-bold rounded-xl text-xs hover:bg-rose-700"
          >
            ลองใหม่อีกครั้ง
          </button>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="bg-white rounded-3xl p-16 text-center border border-dashed border-slate-300">
          <Clock size={40} className="text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-700">ไม่พบประวัติการส่งผลตรวจตามเงื่อนไขที่เลือก</h3>
          <p className="text-xs text-slate-400 mt-1">ลองเปลี่ยนวันที่ หรือปรับเงื่อนไขตัวกรองใหม่อีกครั้ง</p>
        </div>
      ) : viewFormat === 'table' ? (
        /* 📋 TABLE VIEW 📋 */
        <div className="bg-white rounded-3xl border border-slate-200 overflow-hidden shadow-xs">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs border-collapse">
              <thead>
                <tr className="bg-slate-50 text-slate-500 uppercase text-[11px] font-bold border-b border-slate-200">
                  <th className="py-3.5 px-4 w-12 text-center">#</th>
                  <th className="py-3.5 px-4">เวลาส่งตรวจ</th>
                  <th className="py-3.5 px-4">งานตรวจปัจจุบัน</th>
                  <th className="py-3.5 px-4">งานตรวจก่อนหน้า (ในวันเดียวกัน)</th>
                  <th className="py-3.5 px-4 text-center">ช่วงเวลาห่าง</th>
                  <th className="py-3.5 px-4">ประเภทช่วง</th>
                  <th className="py-3.5 px-4">เครื่องหมายสำรวจ</th>
                  <th className="py-3.5 px-4 text-center">รายละเอียด</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredItems.map((item, idx) => {
                  return (
                    <tr key={item.id} className="hover:bg-slate-50/80 transition-colors">
                      {/* 1. Index */}
                      <td className="py-3.5 px-4 text-center font-mono font-bold text-slate-400 text-xs">
                        {idx + 1}
                      </td>

                      {/* 2. Current Submission Time */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <div className="font-mono font-extrabold text-indigo-900 text-sm">
                          {item.submitted_at_bkk}
                        </div>
                        <div className="text-[10px] text-slate-400 font-bold">
                          {item.submitted_date_bkk} • QC: {item.inspector_name}
                        </div>
                      </td>

                      {/* 3. Current Task */}
                      <td className="py-3.5 px-4">
                        <div className="font-bold text-slate-900">
                          แปลง {item.plot_id} - {item.task_name}
                        </div>
                        <div className="text-[11px] text-slate-500 font-semibold flex items-center gap-1.5 mt-0.5">
                          <span>{item.project_name}</span>
                          <span>•</span>
                          <span className={`inline-block px-1.5 py-0.2 rounded font-bold text-[10px] ${
                            item.inspection_result === 'passed' ? 'bg-emerald-100 text-emerald-800' :
                            item.inspection_result === 'conditional' ? 'bg-amber-100 text-amber-800' :
                            'bg-rose-100 text-rose-800'
                          }`}>
                            {item.inspection_result === 'passed' ? 'ผ่าน' :
                             item.inspection_result === 'conditional' ? 'มีเงื่อนไข' : 'ไม่ผ่าน'}
                          </span>
                        </div>
                      </td>

                      {/* 4. Previous Task */}
                      <td className="py-3.5 px-4">
                        {item.has_previous ? (
                          <div>
                            <div className="font-semibold text-slate-700">
                              แปลง {item.prev_plot_id} - {item.prev_task_name}
                            </div>
                            <div className="text-[10px] text-slate-400 font-mono">
                              ส่งเมื่อ {item.prev_submitted_at_bkk} ({item.prev_project_name})
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-400 italic text-xs font-semibold">
                            (ไม่มีรายการก่อนหน้า - งานแรกของวัน)
                          </span>
                        )}
                      </td>

                      {/* 5. Diff Time */}
                      <td className="py-3.5 px-4 text-center whitespace-nowrap">
                        {item.diff_seconds !== null ? (
                          <div>
                            <span className={`font-mono font-black text-sm px-2.5 py-1 rounded-lg ${
                              item.marker === 'rapid' ? 'bg-rose-100 text-rose-800' :
                              item.marker === 'long_gap' ? 'bg-amber-100 text-amber-900' :
                              'bg-slate-100 text-slate-800'
                            }`}>
                              {item.diff_formatted}
                            </span>
                            {item.is_simultaneous && (
                              <p className="text-[9px] text-rose-500 font-bold mt-1">เวลาส่งตรงกัน</p>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-300 text-xs font-bold">-</span>
                        )}
                      </td>

                      {/* 6. Transition Type */}
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl font-bold text-xs ${
                          item.transition_type === 'same_plot'
                            ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                            : item.transition_type === 'moving_plot'
                            ? 'bg-blue-50 text-blue-700 border border-blue-200'
                            : item.transition_type === 'cross_project'
                            ? 'bg-purple-50 text-purple-700 border border-purple-200'
                            : 'bg-slate-100 text-slate-600'
                        }`}>
                          {item.transition_type === 'same_plot' && <CheckCircle2 size={12} className="text-emerald-500" />}
                          {item.transition_type === 'moving_plot' && <ArrowRight size={12} className="text-blue-500" />}
                          {item.transition_type === 'cross_project' && <Building2 size={12} className="text-purple-500" />}
                          <span>{item.transition_label}</span>
                        </span>
                      </td>

                      {/* 7. Marker & Explanation Tooltip */}
                      <td className="py-3.5 px-4">
                        {item.marker === 'rapid' ? (
                          <div className="group relative inline-block">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-bold text-xs bg-rose-50 text-rose-700 border border-rose-200 cursor-help">
                              <Zap size={12} className="text-rose-500" />
                              <span>ส่งผลติดกัน</span>
                            </span>
                            <div className="hidden group-hover:block absolute z-50 bottom-full left-0 mb-1 w-64 p-2 bg-slate-900 text-white text-[11px] rounded-xl shadow-lg border border-slate-700">
                              {item.marker_explanation}
                            </div>
                          </div>
                        ) : item.marker === 'long_gap' ? (
                          <div className="group relative inline-block">
                            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl font-bold text-xs bg-amber-50 text-amber-800 border border-amber-200 cursor-help">
                              <AlertTriangle size={12} className="text-amber-600" />
                              <span>เว้นช่วงนาน</span>
                            </span>
                            <div className="hidden group-hover:block absolute z-50 bottom-full left-0 mb-1 w-64 p-2 bg-slate-900 text-white text-[11px] rounded-xl shadow-lg border border-slate-700">
                              {item.marker_explanation}
                            </div>
                          </div>
                        ) : item.marker === 'normal' ? (
                          <span className="text-slate-500 text-xs font-semibold">ปกติ</span>
                        ) : (
                          <span className="text-slate-400 text-xs italic">งานแรก</span>
                        )}
                      </td>

                      {/* 8. Action: View Inspection */}
                      <td className="py-3.5 px-4 text-center">
                        <button
                          type="button"
                          onClick={() => setSelectedInspectionForReport(item)}
                          className="px-2.5 py-1 bg-slate-100 hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 rounded-lg font-bold text-xs transition-colors flex items-center gap-1 mx-auto cursor-pointer"
                          title="ดูแบบฟอร์มรายงาน QC"
                        >
                          <FileText size={13} />
                          <span>ดูใบตรวจ</span>
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : viewFormat === 'map' ? (
        /* 🗺️ GPS MAP ROUTE VIEW 🗺️ */
        <QCMapRouteVisualizer
          items={filteredItems}
          projects={projects}
          initialProjectName={selectedProject !== 'all' ? selectedProject : undefined}
          onViewInspection={item => setSelectedInspectionForReport(item)}
        />
      ) : (
        /* 🧬 TIMELINE VIEW 🧬 */
        <div className="bg-white rounded-3xl p-6 sm:p-8 border border-slate-200 shadow-xs space-y-6">
          <div className="relative pl-6 sm:pl-8 border-l-2 border-slate-200 space-y-8">
            {filteredItems.map((item, idx) => {
              return (
                <div key={item.id} className="relative group">
                  {/* Timeline Dot */}
                  <div className={`absolute -left-[31px] sm:-left-[39px] top-1.5 w-6 h-6 rounded-full border-4 border-white shadow-sm flex items-center justify-center font-bold text-[10px] ${
                    item.marker === 'rapid' ? 'bg-rose-500 text-white' :
                    item.marker === 'long_gap' ? 'bg-amber-500 text-white' :
                    item.transition_type === 'same_plot' ? 'bg-emerald-500 text-white' :
                    'bg-indigo-600 text-white'
                  }`}>
                    {idx + 1}
                  </div>

                  {/* Preceding Connector Badge if applicable */}
                  {item.has_previous && (
                    <div className="mb-2 -mt-4 flex items-center gap-2 text-xs">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full font-bold text-[11px] ${
                        item.transition_type === 'same_plot'
                          ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                          : 'bg-blue-50 text-blue-800 border border-blue-200'
                      }`}>
                        {item.transition_type === 'same_plot' ? 'หลังเดิม' : `ย้ายแปลง (${item.prev_plot_id} ➔ ${item.plot_id})`}
                        <span>: +{item.diff_formatted}</span>
                      </span>

                      {item.marker === 'rapid' && (
                        <span className="text-rose-700 font-bold bg-rose-50 px-2 py-0.5 rounded-full text-[10px] border border-rose-200">
                          ⚡ ส่งผลติดกัน
                        </span>
                      )}
                      {item.marker === 'long_gap' && (
                        <span className="text-amber-800 font-bold bg-amber-50 px-2 py-0.5 rounded-full text-[10px] border border-amber-200">
                          ⏳ เว้นช่วงนาน
                        </span>
                      )}
                    </div>
                  )}

                  {/* Task Card */}
                  <div className="bg-slate-50 hover:bg-indigo-50/40 p-4 rounded-2xl border border-slate-200/80 transition-all flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono font-black text-indigo-900 text-sm">
                          {item.submitted_at_bkk}
                        </span>
                        <span className="text-slate-300">•</span>
                        <span className="font-bold text-slate-800 text-sm">
                          แปลง {item.plot_id} — {item.task_name}
                        </span>
                      </div>
                      <p className="text-xs text-slate-500 mt-1">
                        โครงการ: <strong>{item.project_name}</strong> • ผู้ตรวจ: <strong>{item.inspector_name}</strong>
                      </p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`px-2 py-0.5 rounded-md font-bold text-xs ${
                        item.inspection_result === 'passed' ? 'bg-emerald-100 text-emerald-800' :
                        item.inspection_result === 'conditional' ? 'bg-amber-100 text-amber-800' :
                        'bg-rose-100 text-rose-800'
                      }`}>
                        {item.inspection_result === 'passed' ? 'ผ่าน' :
                         item.inspection_result === 'conditional' ? 'มีเงื่อนไข' : 'ไม่ผ่าน'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedInspectionForReport(item)}
                        className="px-3 py-1.5 bg-white hover:bg-indigo-600 hover:text-white text-slate-700 rounded-xl font-bold text-xs border border-slate-200 shadow-2xs transition-all flex items-center gap-1 cursor-pointer"
                      >
                        <FileText size={13} />
                        <span>ดูใบตรวจ</span>
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* 🌟 5. QC Inspection Report Modal Preview 🌟 */}
      {selectedInspectionForReport && (
        <QCInspectionReportModal
          isOpen={Boolean(selectedInspectionForReport)}
          onClose={() => setSelectedInspectionForReport(null)}
          inspection={selectedInspectionForReport}
        />
      )}
    </div>
  );
}
