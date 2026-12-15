'use client';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileEdit,
  FileText,
  FolderOpen,
  HardHat,
  Loader2,
  RefreshCw,
  Users,
  Wrench,
} from 'lucide-react';
import type {
  ContractDraft,
  ContractDraftPayload,
  ContractFlowType,
  ContractorContract,
  ContractorRecord,
} from '@/types/contracts';
import { computeContractTiming } from '@/lib/contracts/contractDateUtils';
import {
  fetchContractHubData,
  type ContractHubData,
} from '@/lib/contracts/contractService';
import {
  getDeviceSwrMemory,
  readDeviceSwrCache,
  writeDeviceSwrCache,
} from '@/lib/cache/deviceSwrCache';
import ContractorList, { type WorkerStatusFilter } from './ContractorList';
import EmployerManagement from './EmployerManagement';
import WorkTypeManagement from './WorkTypeManagement';
import ProjectContractDocuments from './ProjectContractDocuments';
import ContractList, { type ContractQuickFilter } from '../contracts/ContractList';
import ContractWizard from '../contracts/ContractWizard';
import ContractDetailView from '../contracts/ContractDetailView';

type HubTab = 'workers' | 'employers' | 'contracts' | 'work-types' | 'project-docs';

interface ContractorManagementProps {
  projects: Array<{ name: string; is_closed?: boolean }>;
  plots: Array<{ id: string; plot_name?: string; project_name: string }>;
  taskTemplates: Array<{ id: string; task_name: string }>;
  loggedInUser: { id?: string | number; authUserId?: string; username?: string; role?: string } | null;
  isMobileLayout?: boolean;
  onBackToDashboard: () => void;
  onGlobalRefresh?: () => Promise<void>;
}

const EMPTY_HUB: ContractHubData = {
  contractors: [],
  employers: [],
  employerDocuments: [],
  hiringCompanyDocuments: [],
  employerHistory: [],
  workTypeGroups: [],
  workTypes: [],
  workTypeMappings: [],
  projectProfiles: [],
  landDeeds: [],
  projectDocuments: [],
  drafts: [],
  contracts: [],
  contractDocuments: [],
  contractAttachments: [],
  activityLogs: [],
};

export default function ContractorManagement({
  projects,
  plots,
  taskTemplates,
  loggedInUser,
  isMobileLayout,
  onBackToDashboard,
  onGlobalRefresh,
}: ContractorManagementProps) {
  const actorUsername = loggedInUser?.username || 'Admin';
  const actorRole = loggedInUser?.role || 'Admin';
  const cacheUserScope = String(loggedInUser?.authUserId || loggedInUser?.id || loggedInUser?.username || '');

  const initialCache = useMemo(
    () => getDeviceSwrMemory<ContractHubData>('contractor_hub', cacheUserScope, 'all'),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [activeTab, setActiveTab] = useState<HubTab>('workers');
  const [hub, setHub] = useState<ContractHubData>(() => initialCache?.data ?? EMPTY_HUB);
  const [loading, setLoading] = useState<boolean>(() => !initialCache);
  const [isRevalidating, setIsRevalidating] = useState<boolean>(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(() => initialCache?.updatedAt ?? null);
  const [errorMsg, setErrorMsg] = useState('');
  const [expiringThresholdDays, setExpiringThresholdDays] = useState<number>(30);

  // Filters synchronized with KPI summary cards
  const [workerFilter, setWorkerFilter] = useState<WorkerStatusFilter>('all');
  const [contractFilter, setContractFilter] = useState<ContractQuickFilter>('all');

  // Wizard state
  const [wizardState, setWizardState] = useState<{
    open: boolean;
    flowType: ContractFlowType;
    targetContractor?: ContractorRecord | null;
    resumeDraft?: ContractDraft | null;
    prefillPayload?: Partial<ContractDraftPayload> | null;
  }>({ open: false, flowType: 'new_contractor' });

  // Selected Contract Detail modal
  const [selectedContractId, setSelectedContractId] = useState<string | null>(null);

  const loadHub = useCallback(async (options?: { background?: boolean }) => {
    const isBackground = Boolean(options?.background);
    if (isBackground) {
      setIsRevalidating(true);
    } else {
      setLoading(true);
    }
    setErrorMsg('');
    try {
      const data = await fetchContractHubData();
      setHub(data);
      const saved = await writeDeviceSwrCache('contractor_hub', cacheUserScope, 'all', data);
      setLastSyncedAt(saved?.updatedAt ?? Date.now());
    } catch (err) {
      if (!isBackground) {
        setErrorMsg(
          err instanceof Error
            ? err.message
            : 'ไม่สามารถโหลดข้อมูลระบบจัดการช่างและสัญญาได้ (กรุณาตรวจสอบว่าได้รัน SQL Migration ล่าสุดแล้ว)'
        );
      }
    } finally {
      setLoading(false);
      setIsRevalidating(false);
    }
  }, [cacheUserScope]);

  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      void (async () => {
        const cached = await readDeviceSwrCache<ContractHubData>('contractor_hub', cacheUserScope, 'all');
        if (cancelled) return;
        if (cached) {
          setHub(cached.data);
          setLastSyncedAt(cached.updatedAt);
          setLoading(false);
          void loadHub({ background: true });
        } else {
          void loadHub({ background: false });
        }
      })();
    }, 0);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [loadHub, cacheUserScope]);

  const handleFullRefresh = useCallback(async () => {
    await loadHub({ background: true });
    if (onGlobalRefresh) {
      await onGlobalRefresh();
    }
  }, [loadHub, onGlobalRefresh]);

  // Compute 7 KPI Summary Metrics
  const metrics = useMemo(() => {
    const activeWorkers = hub.contractors.filter((c) => c.status !== 'pending_contract');
    const contractorIdsWithContracts = new Set(hub.contracts.map((c) => c.contractor_id));
    const withoutContract = activeWorkers.filter(
      (c) => c.status === 'active' && !contractorIdsWithContracts.has(c.id)
    ).length;

    let pendingSig = 0;
    let signed = 0;
    let expiringSoon = 0;
    let overdue = 0;

    hub.contracts.forEach((c) => {
      if (c.status === 'pending_signature') pendingSig++;
      if (c.status === 'signed') signed++;
      const t = computeContractTiming(c.end_date, c.status, expiringThresholdDays);
      if (t.isExpiringSoon) expiringSoon++;
      if (t.isOverdue) overdue++;
    });

    return {
      totalContractors: activeWorkers.length,
      withoutContract,
      drafts: hub.drafts.length,
      pendingSignature: pendingSig,
      signed,
      expiringSoon,
      overdue,
    };
  }, [hub.contractors, hub.contracts, hub.drafts, expiringThresholdDays]);

  const selectedContract = useMemo(
    () => hub.contracts.find((c) => c.id === selectedContractId) || null,
    [hub.contracts, selectedContractId]
  );

  const openCloneNewVersion = (ct: ContractorContract) => {
    const contractor = hub.contractors.find((c) => c.id === ct.contractor_id) || null;
    setSelectedContractId(null);
    setWizardState({
      open: true,
      flowType: 'additional_contract',
      targetContractor: contractor,
      prefillPayload: {
        contractor_id: ct.contractor_id,
        worker_name: contractor?.name || ct.snapshot_data?.worker?.name || '',
        worker_phone: contractor?.phone || ct.snapshot_data?.worker?.phone || '',
        employer_id: ct.employer_id,
        project_name: ct.project_name,
        plot_ids: ct.plot_ids || [],
        work_type_id: ct.work_type_id,
        primary_work_type_id: ct.work_type_id,
        contract_location: ct.contract_location,
        selected_deed_ids: ct.snapshot_data?.project?.deed_ids || [],
        parent_contract_id: ct.id,
      },
    });
  };

  const kpiCards = [
    {
      key: 'total',
      label: 'ช่างทั้งหมด',
      value: metrics.totalContractors,
      icon: HardHat,
      color: 'bg-slate-900 text-white',
      onClick: () => {
        setActiveTab('workers');
        setWorkerFilter('all');
      },
    },
    {
      key: 'no_contract',
      label: 'ยังไม่มีสัญญา',
      value: metrics.withoutContract,
      icon: Wrench,
      color: 'bg-slate-100 text-slate-800 border border-slate-200',
      onClick: () => {
        setActiveTab('workers');
        setWorkerFilter('no_contract');
      },
    },
    {
      key: 'drafts',
      label: 'สัญญาฉบับร่าง',
      value: metrics.drafts,
      icon: FileEdit,
      color: 'bg-blue-50 text-blue-800 border border-blue-200',
      onClick: () => {
        setActiveTab('contracts');
        setContractFilter('draft');
      },
    },
    {
      key: 'pending_sig',
      label: 'สัญญารอลงนาม',
      value: metrics.pendingSignature,
      icon: Clock,
      color: 'bg-amber-50 text-amber-800 border border-amber-200',
      onClick: () => {
        setActiveTab('contracts');
        setContractFilter('pending_signature');
      },
    },
    {
      key: 'signed',
      label: 'สัญญาลงนามแล้ว',
      value: metrics.signed,
      icon: CheckCircle2,
      color: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
      onClick: () => {
        setActiveTab('contracts');
        setContractFilter('signed');
      },
    },
    {
      key: 'expiring',
      label: `ใกล้ครบกำหนด (≤${expiringThresholdDays}ว.)`,
      value: metrics.expiringSoon,
      icon: AlertTriangle,
      color: 'bg-orange-50 text-orange-800 border border-orange-200',
      onClick: () => {
        setActiveTab('contracts');
        setContractFilter('expiring_soon');
      },
    },
    {
      key: 'overdue',
      label: 'สัญญาเกินกำหนด',
      value: metrics.overdue,
      icon: AlertTriangle,
      color: 'bg-rose-50 text-rose-800 border border-rose-200',
      onClick: () => {
        setActiveTab('contracts');
        setContractFilter('overdue');
      },
    },
  ];

  const tabs: Array<{ id: HubTab; label: string; icon: React.ComponentType<{ size?: number }>; count?: number }> = [
    { id: 'workers', label: 'รายชื่อช่าง', icon: HardHat, count: metrics.totalContractors },
    { id: 'employers', label: 'ทะเบียนนายจ้าง', icon: Users, count: hub.employers.length },
    { id: 'contracts', label: 'สัญญาจ้างช่าง', icon: FileText, count: hub.contracts.length },
    { id: 'work-types', label: 'ประเภทงานช่าง', icon: Wrench, count: hub.workTypes.length },
    { id: 'project-docs', label: 'เอกสารโครงการ', icon: FolderOpen, count: hub.landDeeds.length },
  ];

  return (
    <div className="animate-in slide-in-from-bottom duration-300 max-w-7xl mx-auto mt-3 sm:mt-6 px-3 sm:px-6 pb-16 space-y-5">
      {/* Top Breadcrumb & Title */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <button
            onClick={onBackToDashboard}
            className="mb-2 text-xs sm:text-sm font-bold text-blue-600 flex items-center gap-1 hover:underline"
          >
            ← {isMobileLayout ? 'BACK' : 'BACK TO DASHBOARD'}
          </button>
          <h1 className="text-2xl sm:text-3xl font-black text-slate-900 tracking-tight flex items-center gap-2.5">
            <span className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shadow-md">
              <Wrench size={20} />
            </span>
            จัดการช่างและสัญญา
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            ศูนย์กลางจัดการรายชื่อช่างตัวจริง นายจ้างคู่สัญญา ประเภทงาน โฉนด เอกสารโครงการ และสัญญาจ้าง 17 ข้อ
          </p>
        </div>

        <div className="self-start sm:self-center flex items-center gap-2 flex-wrap">
          {isRevalidating ? (
            <span className="px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold flex items-center gap-1.5">
              <RefreshCw size={12} className="animate-spin" /> กำลังซิงค์...
            </span>
          ) : lastSyncedAt ? (
            <span className="text-[11px] font-bold text-slate-400 hidden md:inline">
              อัปเดต {new Date(lastSyncedAt).toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit' })} น.
            </span>
          ) : null}
          <button
            onClick={() => void loadHub({ background: !loading })}
            disabled={loading || isRevalidating}
            className="px-3.5 py-2 rounded-xl bg-white border border-slate-200 text-slate-700 font-bold text-xs flex items-center gap-1.5 hover:bg-slate-50 shadow-sm"
          >
            <RefreshCw size={14} className={loading || isRevalidating ? 'animate-spin' : ''} /> รีเฟรชข้อมูล
          </button>
        </div>
      </div>

      {/* 7 Clickable KPI Summary Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <button
              key={card.key}
              onClick={card.onClick}
              className={`p-3.5 rounded-2xl text-left transition-all hover:scale-[1.02] active:scale-[0.98] shadow-sm ${card.color}`}
            >
              <div className="flex items-center justify-between gap-1">
                <Icon size={16} />
                <span className="text-xl sm:text-2xl font-black">{card.value}</span>
              </div>
              <p className="text-[11px] font-bold mt-1.5 leading-tight opacity-90">{card.label}</p>
            </button>
          );
        })}
      </div>

      {/* Error State */}
      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm flex items-start gap-3">
          <AlertTriangle size={18} className="shrink-0 mt-0.5 text-rose-600" />
          <div className="flex-1">
            <p className="font-black">โหลดข้อมูลไม่สำเร็จ</p>
            <p className="text-xs mt-0.5">{errorMsg}</p>
          </div>
          <button
            onClick={() => void loadHub()}
            className="px-3 py-1.5 rounded-xl bg-rose-600 text-white font-bold text-xs shrink-0"
          >
            ลองใหม่
          </button>
        </div>
      )}

      {/* 5-Tab Navigation Bar */}
      <div className="bg-white p-1.5 rounded-2xl border border-slate-200 shadow-sm flex overflow-x-auto gap-1">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 min-w-max px-3.5 py-2.5 rounded-xl font-bold text-xs sm:text-sm flex items-center justify-center gap-2 transition-all ${
                isActive
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
              }`}
            >
              <Icon size={16} />
              <span>{tab.label}</span>
              {tab.count !== undefined && (
                <span
                  className={`text-[10px] font-black px-1.5 py-0.5 rounded-full ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-600'
                  }`}
                >
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Main Content Area */}
      {loading && hub.contractors.length === 0 && hub.workTypes.length === 0 ? (
        <div className="py-20 text-center bg-white rounded-3xl border border-slate-200 space-y-2">
          <Loader2 size={32} className="animate-spin text-emerald-600 mx-auto" />
          <p className="text-sm font-bold text-slate-500">กำลังโหลดข้อมูลระบบจัดการช่างและสัญญา...</p>
        </div>
      ) : (
        <div>
          {activeTab === 'workers' && (
            <ContractorList
              contractors={hub.contractors}
              employers={hub.employers}
              employerHistory={hub.employerHistory}
              workTypes={hub.workTypes}
              contracts={hub.contracts}
              drafts={hub.drafts}
              projects={projects}
              expiringThresholdDays={expiringThresholdDays}
              statusFilter={workerFilter}
              onChangeStatusFilter={setWorkerFilter}
              actorUsername={actorUsername}
              actorRole={actorRole}
              onStartNewContractor={() =>
                setWizardState({ open: true, flowType: 'new_contractor' })
              }
              onMakeContractForLegacy={(c) =>
                setWizardState({
                  open: true,
                  flowType: 'existing_contractor',
                  targetContractor: c,
                })
              }
              onCreateAdditionalContract={(c) =>
                setWizardState({
                  open: true,
                  flowType: 'additional_contract',
                  targetContractor: c,
                })
              }
              onViewContract={(ct) => setSelectedContractId(ct.id)}
              onRefresh={handleFullRefresh}
            />
          )}

          {activeTab === 'employers' && (
            <EmployerManagement
              employers={hub.employers}
              employerDocuments={hub.employerDocuments}
              contractors={hub.contractors}
              contracts={hub.contracts}
              actorUsername={actorUsername}
              onRefresh={handleFullRefresh}
              onSelectContract={(ct) => setSelectedContractId(ct.id)}
            />
          )}

          {activeTab === 'contracts' && (
            <ContractList
              contracts={hub.contracts}
              drafts={hub.drafts}
              contractDocuments={hub.contractDocuments}
              contractAttachments={hub.contractAttachments}
              employers={hub.employers}
              workTypes={hub.workTypes}
              projects={projects}
              expiringThresholdDays={expiringThresholdDays}
              onChangeExpiringThreshold={setExpiringThresholdDays}
              quickFilter={contractFilter}
              onChangeQuickFilter={setContractFilter}
              onViewContract={(ct) => setSelectedContractId(ct.id)}
              onResumeDraft={(draft) =>
                setWizardState({
                  open: true,
                  flowType: draft.flow_type,
                  resumeDraft: draft,
                  targetContractor: draft.contractor_id
                    ? hub.contractors.find((c) => c.id === draft.contractor_id) || null
                    : null,
                })
              }
              onCloneNewVersion={openCloneNewVersion}
              onRefresh={handleFullRefresh}
            />
          )}

          {activeTab === 'work-types' && (
            <WorkTypeManagement
              groups={hub.workTypeGroups}
              workTypes={hub.workTypes}
              mappings={hub.workTypeMappings}
              contracts={hub.contracts}
              taskTemplates={taskTemplates}
              onRefresh={handleFullRefresh}
            />
          )}

          {activeTab === 'project-docs' && (
            <ProjectContractDocuments
              projects={projects}
              plots={plots}
              projectProfiles={hub.projectProfiles}
              landDeeds={hub.landDeeds}
              projectDocuments={hub.projectDocuments}
              hiringCompanyDocuments={hub.hiringCompanyDocuments}
              onRefresh={handleFullRefresh}
            />
          )}
        </div>
      )}

      {/* 6-Step Contract & Contractor Wizard */}
      {wizardState.open && (
        <ContractWizard
          isOpen={wizardState.open}
          onClose={() => setWizardState({ open: false, flowType: 'new_contractor' })}
          flowType={wizardState.flowType}
          targetContractor={wizardState.targetContractor}
          resumeDraft={wizardState.resumeDraft}
          prefillPayload={wizardState.prefillPayload}
          contractors={hub.contractors}
          employers={hub.employers}
          employerDocuments={hub.employerDocuments}
          hiringCompanyDocuments={hub.hiringCompanyDocuments}
          workTypeGroups={hub.workTypeGroups}
          workTypes={hub.workTypes}
          projects={projects}
          plots={plots}
          projectProfiles={hub.projectProfiles}
          landDeeds={hub.landDeeds}
          projectDocuments={hub.projectDocuments}
          actorUsername={actorUsername}
          onRefreshHub={handleFullRefresh}
          onSuccessComplete={() => {
            // Hub already refreshed inside wizard
          }}
        />
      )}

      {/* Immutable Contract Detail & Signed Upload Modal */}
      {selectedContract && (
        <ContractDetailView
          contract={selectedContract}
          documents={hub.contractDocuments.filter((d) => d.contract_id === selectedContract.id)}
          attachments={hub.contractAttachments.filter((a) => a.contract_id === selectedContract.id)}
          activityLogs={hub.activityLogs.filter((l) => l.contract_id === selectedContract.id)}
          hiringCompanyDocuments={hub.hiringCompanyDocuments}
          employerDocuments={hub.employerDocuments.filter((d) => d.employer_id === selectedContract.employer_id)}
          expiringThresholdDays={expiringThresholdDays}
          onClose={() => setSelectedContractId(null)}
          onRefresh={handleFullRefresh}
          onCloneNewVersion={openCloneNewVersion}
        />
      )}
    </div>
  );
}
