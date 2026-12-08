import { extractCancelledDate } from '@/lib/sales/customerDealDetails';
import {
  classifyDashboardRecord,
  findActiveOrPendingRentalContract,
} from '@/lib/sales/dashboardRentalClassification';
import { classifySalesDeal } from '@/lib/sales/dealClassification';
import { toBangkokDateString } from './bangkokDate';
import type {
  DailySummaryRawData,
  RawLeadRow,
  RawPlotRow,
  RawRentalContractRow,
  RawSaleRow,
} from './dailySummaryData';

export interface UnifiedBookingRecord {
  id: string;
  isSyntheticLead: boolean;
  /** Internal lead ID used only for cross-table deduplication (never exposed in LINE text). */
  customerId: string | null;
  /** Internal trimmed name used only for cross-table deduplication (never exposed in LINE text). */
  customerNameNorm: string;
  projectName: string;
  plotId: string | null;
  plotLabel: string;
  stage: 'booked' | 'contracted' | 'transferred' | 'rented' | 'cancelled';
  stageLabel: string;
  bookDate: string | null;
  transferDate: string | null;
  cancelDate: string | null;
  isCancelled: boolean;
  isTransferred: boolean;
  isRental: boolean;
  isRentalActive: boolean;
  isRentalPending: boolean;
  agentName: string | null;
}

const ACTIVE_RENTAL_CONTRACT_STATUSES = new Set(['active', 'renewed']);
const PENDING_RENTAL_CONTRACT_STATUSES = new Set(['pendingcontract', 'pending_contract']);
const ENDED_RENTAL_CONTRACT_STATUSES = new Set([
  'movedout',
  'cancelled',
  'canceled',
  'convertedtobuy',
  'ended',
  'terminated',
  'expired',
]);

function normalizeProjectKey(name: unknown): string {
  return String(name || '')
    .trim()
    .replace(/\s+/g, '')
    .toLowerCase();
}

function normLower(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

function resolveAgentName(sale?: RawSaleRow | null, lead?: RawLeadRow | null, fallback?: string | null): string | null {
  const candidates = [
    sale?.agent_name,
    sale?.owner_name,
    lead?.closing_agent,
    lead?.agent_name,
    lead?.created_by_agent,
    fallback,
  ];
  for (const c of candidates) {
    const clean = String(c || '').trim();
    if (clean && clean !== '-') return clean;
  }
  return null;
}

function resolvePurchaseStageLabel(sale?: RawSaleRow | null, lead?: RawLeadRow | null): string {
  const status = normLower(sale?.contract_status || lead?.status);
  const stage = normLower(sale?.crm_stage);
  const crm = String(lead?.crm_status || '');
  const bank = normLower(sale?.bank_status);

  if (stage === 'transfer_pending' || crm.includes('รอโอน')) return 'รอโอน';
  if (stage === 'loan_approved' || bank === 'approved' || crm.includes('สินเชื่อผ่าน')) {
    return 'สินเชื่อผ่าน';
  }
  if (stage === 'loan_rejected' || bank === 'rejected' || crm.includes('ไม่ผ่าน')) {
    return 'สินเชื่อไม่ผ่าน';
  }
  if (status === 'contracted' || stage === 'contracted' || crm.includes('ทำสัญญา')) {
    return 'ทำสัญญาแล้ว';
  }
  return 'จองแล้ว';
}

function isLeadCancelled(lead?: RawLeadRow | null): boolean {
  if (!lead) return false;
  const statusLower = normLower(lead.status);
  const crmText = `${lead.crm_status || ''} ${lead.auto_status || ''} ${lead.lost_reason || ''}`;
  return statusLower === 'cancelled' || /cancelled|ยกเลิกจอง|หลุดจอง/i.test(crmText);
}

/**
 * Builds a unified, deduplicated list of booking/sale/rental records matching
 * `SalesDashboardExcelStyle.tsx` 1:1:
 * 1. Filters out unusable `legacy_import` stub sales when authoritative leads exist.
 * 2. Resolves real booking date: `sale.booked_at || lead.booking_date || (!isCancelled ? sale.created_at : null)`.
 * 3. Checks full cancellation status across `sales` and linked `leads`, plus `extractCancelledDate`.
 * 4. Deduplicates cross-table `sales` + `leads` + orphan `rental_contracts` by lead/customer identity and plot.
 * 5. Classifies Purchase vs Rental (Active / PendingContract) via `classifyDashboardRecord`.
 */
export function buildUnifiedBookingRecords(
  raw: DailySummaryRawData,
  matchesScope: (projectName: unknown) => boolean,
): UnifiedBookingRecord[] {
  const plots = raw.plots || [];
  const leads = raw.leads || [];
  const sales = raw.sales || [];
  const rentalContracts: RawRentalContractRow[] = raw.rentalContracts || [];

  // Canonical project display names from projects table (e.g., map "ไอลิน 6" -> "ไอลิน6")
  const canonicalProjectByKey = new Map<string, string>();
  for (const proj of raw.projects || []) {
    const clean = String(proj?.name || '').trim();
    if (clean) {
      canonicalProjectByKey.set(normalizeProjectKey(clean), clean);
    }
  }
  const canonicalizeProject = (name: unknown): string => {
    const clean = String(name || '').trim();
    if (!clean) return 'ไม่ระบุโครงการ';
    return canonicalProjectByKey.get(normalizeProjectKey(clean)) || clean;
  };

  const plotById = new Map<string, RawPlotRow>();
  for (const p of plots) {
    plotById.set(String(p.id), p);
  }

  const leadById = new Map<string, RawLeadRow>();
  for (const l of leads) {
    leadById.set(String(l.id), l);
  }

  const hasAuthoritativeLeads = leads.some((l) => {
    const st = normLower(l.status);
    return (
      Boolean(l.booking_date) ||
      Boolean(l.transferred_date) ||
      ['transferred', 'reserved', 'booked', 'contracted', 'cancelled'].includes(st)
    );
  });

  const usableSales = hasAuthoritativeLeads
    ? sales.filter(
        (s) =>
          !(
            s.booking_route === 'legacy_import' &&
            !s.lead_id &&
            !s.customer_name &&
            !s.booked_at &&
            !s.transferred_at &&
            !s.cancelled_at
          ),
      )
    : sales;

  const records: UnifiedBookingRecord[] = [];

  // 1. Build records from real `sales` rows
  for (const sale of usableSales) {
    const salePlotIdStr = sale.plot_id !== null && sale.plot_id !== undefined ? String(sale.plot_id) : '';
    const saleProjKey = normalizeProjectKey(sale.project_name);

    const matchedPlot =
      (salePlotIdStr ? plotById.get(salePlotIdStr) : undefined) ||
      plots.find(
        (p) =>
          (salePlotIdStr && String(p.plot_name || '') === salePlotIdStr && (!saleProjKey || normalizeProjectKey(p.project_name) === saleProjKey)) ||
          (sale.plot_name && String(p.plot_name || '') === String(sale.plot_name) && (!saleProjKey || normalizeProjectKey(p.project_name) === saleProjKey)),
      );

    const baseProj = String(sale.project_name || matchedPlot?.project_name || '').trim();
    const baseProjKey = normalizeProjectKey(baseProj);
    const stageRaw = normLower(sale.contract_status || sale.crm_stage);
    const saleSelfCancelled = stageRaw === 'cancelled' || Boolean(sale.cancelled_at);
    const saleCustomerName = String(sale.customer_name || '').trim();

    const matchedLead =
      (sale.lead_id !== null && sale.lead_id !== undefined ? leadById.get(String(sale.lead_id)) : undefined) ||
      (saleCustomerName
        ? leads.find(
            (l) =>
              String(l.customer_name || '').trim() === saleCustomerName &&
              (!baseProjKey || !l.project_name || normalizeProjectKey(l.project_name) === baseProjKey),
          ) || leads.find((l) => String(l.customer_name || '').trim() === saleCustomerName)
        : undefined) ||
      leads.find((l) => {
        if (!matchedPlot?.highlight_note || !l.customer_name) return false;
        const lName = l.customer_name.trim();
        if (!lName || !matchedPlot.highlight_note.includes(lName)) return false;
        if (!saleSelfCancelled && isLeadCancelled(l)) return false;
        return !baseProjKey || !l.project_name || normalizeProjectKey(l.project_name) === baseProjKey;
      }) ||
      (baseProjKey && salePlotIdStr
        ? leads.find((l) => {
            if (normalizeProjectKey(l.project_name) !== baseProjKey) return false;
            if (!saleSelfCancelled && isLeadCancelled(l)) return false;
            const interestedId = l.interested_plot_id !== null && l.interested_plot_id !== undefined ? String(l.interested_plot_id) : '';
            const interestedName = String(l.interested_plot_name || '').trim();
            return (
              (interestedId && interestedId === salePlotIdStr) ||
              (interestedName &&
                (salePlotIdStr === `${baseProj}-${interestedName}` ||
                  String(matchedPlot?.plot_name || '') === interestedName))
            );
          })
        : undefined);

    const rawProjName = baseProj || String(matchedLead?.project_name || '').trim();
    const projectName = canonicalizeProject(rawProjName);

    const isCancelled = saleSelfCancelled || isLeadCancelled(matchedLead);
    const isTransferred =
      !isCancelled &&
      (stageRaw === 'transferred' ||
        stageRaw === 'handover' ||
        Boolean(sale.transferred_at) ||
        Boolean(matchedLead?.transferred_date) ||
        normLower(matchedPlot?.sale_status) === 'transferred');

    const bookDate = toBangkokDateString(
      sale.booked_at || matchedLead?.booking_date || (!isCancelled ? sale.created_at : null),
    );
    const transferDate = isTransferred
      ? toBangkokDateString(sale.transferred_at || matchedLead?.transferred_date)
      : null;
    const cancelDate = isCancelled
      ? toBangkokDateString(
          sale.cancelled_at ||
            matchedLead?.cancelled_at ||
            matchedLead?.cancelled_date ||
            extractCancelledDate(matchedLead?.notes, matchedLead?.lost_reason_detail) ||
            matchedLead?.booking_date ||
            sale.updated_at ||
            matchedLead?.updated_at,
        )
      : null;

    const customerId =
      sale.lead_id !== null && sale.lead_id !== undefined
        ? String(sale.lead_id)
        : matchedLead
          ? String(matchedLead.id)
          : null;
    const customerNameNorm = String(sale.customer_name || matchedLead?.customer_name || '').trim();
    const resolvedPlotId = matchedPlot ? String(matchedPlot.id) : salePlotIdStr || null;
    const resolvedPlotLabel = String(
      matchedPlot?.plot_name || sale.plot_name || salePlotIdStr || matchedLead?.interested_plot_name || 'ไม่ระบุแปลง',
    );

    const matchingLiveContract = findActiveOrPendingRentalContract(rentalContracts, {
      customerId,
      plotId: resolvedPlotId,
      plotName: matchedPlot?.plot_name || sale.plot_name || null,
      projectName: rawProjName || null,
    });

    const rentalClassification = classifyDashboardRecord({
      record: {
        saleId: String(sale.id),
        isSyntheticLead: false,
        stage: isCancelled ? 'cancelled' : isTransferred ? 'transferred' : stageRaw === 'contracted' ? 'contracted' : 'booked',
        bookedAt: bookDate,
        contract_status: sale.contract_status,
        deal_type: sale.deal_type,
        rental_program: sale.rental_program,
        rental_status: sale.rental_status,
        notes: sale.notes,
      },
      matchingLead: matchedLead,
      matchingPlot: matchedPlot,
      matchingLiveContract,
      isCancelled,
      isTransferred,
    });

    const effectiveStage: UnifiedBookingRecord['stage'] = isCancelled
      ? 'cancelled'
      : isTransferred
        ? 'transferred'
        : rentalClassification.isRentalActive
          ? 'rented'
          : stageRaw === 'contracted'
            ? 'contracted'
            : 'booked';

    const stageLabel = isCancelled
      ? 'ยกเลิกจอง'
      : isTransferred
        ? 'โอนแล้ว'
        : rentalClassification.isRentalActive
          ? 'ทำสัญญาเช่าแล้ว'
          : rentalClassification.isRentalPending
            ? 'จองเช่า'
            : resolvePurchaseStageLabel(sale, matchedLead);

    records.push({
      id: String(sale.id),
      isSyntheticLead: false,
      customerId,
      customerNameNorm,
      projectName,
      plotId: resolvedPlotId,
      plotLabel: resolvedPlotLabel,
      stage: effectiveStage,
      stageLabel,
      bookDate,
      transferDate,
      cancelDate,
      isCancelled,
      isTransferred,
      isRental: rentalClassification.isRental,
      isRentalActive: rentalClassification.isRentalActive,
      isRentalPending: rentalClassification.isRentalPending,
      agentName: resolveAgentName(sale, matchedLead),
    });
  }

  // 2. Append sale-stage & rental-stage `leads` not already represented in `records`
  for (const l of leads) {
    const deal = classifySalesDeal(l);
    const statusLower = normLower(l.status);
    const crmText = `${l.crm_status || ''} ${l.auto_status || ''} ${l.lost_reason || ''}`;
    const isCancelled = statusLower === 'cancelled' || /cancelled|ยกเลิกจอง|หลุดจอง/i.test(crmText);
    const isPreBookingLost =
      !isCancelled && (statusLower === 'lost' || /lost|ยุติการซื้อ|ไม่สนใจ|ไม่ซื้อ|ไม่จอง/i.test(crmText));

    if (isPreBookingLost && !l.booking_date && !l.transferred_date) continue;
    if (deal.isRentalEnded && !isCancelled && !l.booking_date) continue;

    const isTransferred =
      !isCancelled &&
      !deal.isRentalActive &&
      !deal.isRentalPending &&
      (statusLower === 'transferred' ||
        Boolean(l.transferred_date) ||
        /transferred|won|โอนแล้ว|โอนกรรมสิทธิ์/i.test(crmText));

    const isRented =
      !isCancelled &&
      !isTransferred &&
      (deal.isRentalActive ||
        statusLower === 'rented' ||
        l.rental_status === 'Active' ||
        l.rental_status === 'Renewed');

    const isRentalPendingLead = !isCancelled && !isTransferred && !isRented && deal.isRentalPending;

    const isContracted =
      !isCancelled &&
      !isTransferred &&
      !isRented &&
      !isRentalPendingLead &&
      (statusLower === 'contracted' ||
        /contracted|ทำสัญญา|ชำระเงินดาวน์|เตรียมเอกสาร|pre-approval|ยื่นกู้|สินเชื่อผ่าน|รอโอน/i.test(crmText));

    const isBooked =
      !isCancelled &&
      !isTransferred &&
      !isRented &&
      !isContracted &&
      (isRentalPendingLead ||
        Boolean(l.booking_date) ||
        ['reserved', 'booked'].includes(statusLower) ||
        l.rental_status === 'PendingContract' ||
        /booked|reserved|จองแล้ว|วางเงินจอง|จองเช่า/i.test(crmText));

    if (!isCancelled && !isTransferred && !isRented && !isContracted && !isBooked) continue;

    const leadProjKey = normalizeProjectKey(l.project_name);
    const interestedPlotIdStr =
      l.interested_plot_id !== null && l.interested_plot_id !== undefined ? String(l.interested_plot_id) : '';
    const interestedPlotNameStr = String(l.interested_plot_name || interestedPlotIdStr).trim();
    const leadNameNorm = String(l.customer_name || '').trim();

    const matchedPlot =
      (leadProjKey && interestedPlotIdStr
        ? plots.find(
            (p) => normalizeProjectKey(p.project_name) === leadProjKey && String(p.id) === interestedPlotIdStr,
          )
        : undefined) ||
      (leadProjKey && interestedPlotNameStr
        ? plots.find(
            (p) =>
              normalizeProjectKey(p.project_name) === leadProjKey &&
              String(p.plot_name || '') === interestedPlotNameStr,
          )
        : undefined) ||
      (interestedPlotIdStr ? plotById.get(interestedPlotIdStr) : undefined) ||
      (!isCancelled && leadNameNorm
        ? plots.find(
            (p) =>
              (!leadProjKey || normalizeProjectKey(p.project_name) === leadProjKey) &&
              Boolean(p.highlight_note && p.highlight_note.includes(leadNameNorm)),
          )
        : undefined);

    const stage: UnifiedBookingRecord['stage'] = isCancelled
      ? 'cancelled'
      : isTransferred
        ? 'transferred'
        : isRented
          ? 'rented'
          : isContracted
            ? 'contracted'
            : 'booked';

    const resolvedPlotId = matchedPlot ? String(matchedPlot.id) : interestedPlotIdStr || null;
    const resolvedPlotLabel = String(
      matchedPlot?.plot_name || l.interested_plot_name || interestedPlotIdStr || 'ไม่ระบุแปลง',
    );
    const rawProjName = String(l.project_name || matchedPlot?.project_name || '').trim();
    const projectName = canonicalizeProject(rawProjName);
    const resolvedProjKey = normalizeProjectKey(projectName);
    const leadIdStr = String(l.id);

    const alreadyExists = records.some(
      (r) =>
        (r.customerId && r.customerId === leadIdStr) ||
        (leadNameNorm &&
          r.customerNameNorm &&
          r.customerNameNorm === leadNameNorm &&
          r.stage === stage &&
          (normalizeProjectKey(r.projectName) === resolvedProjKey ||
            (resolvedPlotId !== null && r.plotId === resolvedPlotId))) ||
        (!r.customerId &&
          !r.customerNameNorm &&
          r.plotId !== null &&
          resolvedPlotId !== null &&
          r.plotId === resolvedPlotId &&
          r.stage === stage),
    );
    if (alreadyExists) continue;

    const bookDate = toBangkokDateString(l.booking_date || (!isCancelled ? l.created_at : null));
    const transferDate = isTransferred ? toBangkokDateString(l.transferred_date) : null;
    const cancelDate = isCancelled
      ? toBangkokDateString(
          l.cancelled_at ||
            l.cancelled_date ||
            extractCancelledDate(l.notes, l.lost_reason_detail) ||
            l.booking_date ||
            l.updated_at,
        )
      : null;

    const matchingLiveContract = findActiveOrPendingRentalContract(rentalContracts, {
      customerId: leadIdStr,
      plotId: resolvedPlotId,
      plotName: matchedPlot?.plot_name || l.interested_plot_name || null,
      projectName: rawProjName || null,
    });

    const rentalClassification = classifyDashboardRecord({
      record: {
        saleId: `lead-${leadIdStr}`,
        isSyntheticLead: true,
        stage,
        bookedAt: bookDate,
        deal_type: deal.isConvertedToBuy ? 'buy' : l.deal_type || (isRented || isRentalPendingLead || l.rental_status ? 'rent' : null),
        rental_program: l.rental_program || null,
        rental_status: deal.isConvertedToBuy
          ? 'ConvertedToBuy'
          : l.rental_status || (isRented ? 'Active' : isRentalPendingLead ? 'PendingContract' : null),
        notes: l.notes,
      },
      matchingLead: l,
      matchingPlot: matchedPlot,
      matchingLiveContract,
      isCancelled,
      isTransferred,
    });

    const effectiveStage: UnifiedBookingRecord['stage'] = isCancelled
      ? 'cancelled'
      : isTransferred
        ? 'transferred'
        : rentalClassification.isRentalActive
          ? 'rented'
          : stage;

    const stageLabel = isCancelled
      ? 'ยกเลิกจอง'
      : isTransferred
        ? 'โอนแล้ว'
        : rentalClassification.isRentalActive
          ? 'ทำสัญญาเช่าแล้ว'
          : rentalClassification.isRentalPending
            ? 'จองเช่า'
            : resolvePurchaseStageLabel(null, l);

    records.push({
      id: `lead-${leadIdStr}`,
      isSyntheticLead: true,
      customerId: leadIdStr,
      customerNameNorm: leadNameNorm,
      projectName,
      plotId: resolvedPlotId,
      plotLabel: resolvedPlotLabel,
      stage: effectiveStage,
      stageLabel,
      bookDate,
      transferDate,
      cancelDate,
      isCancelled,
      isTransferred,
      isRental: rentalClassification.isRental,
      isRentalActive: rentalClassification.isRentalActive,
      isRentalPending: rentalClassification.isRentalPending,
      agentName: resolveAgentName(null, l),
    });
  }

  // 3. Append deduplicated orphan active/pending `rental_contracts` (matching appendDeduplicatedOrphanRentalRecords)
  if (rentalContracts.length > 0) {
    const existingRentalLeadIds = new Set<string>();
    const existingRentalPlotIds = new Set<string>();
    for (const r of records) {
      if (r.isRental && !r.isCancelled) {
        if (r.customerId) existingRentalLeadIds.add(r.customerId);
        if (r.plotId) existingRentalPlotIds.add(r.plotId);
      }
    }

    for (const rc of rentalContracts) {
      const st = normLower(rc.status);
      if (ENDED_RENTAL_CONTRACT_STATUSES.has(st)) continue;
      const isActive = ACTIVE_RENTAL_CONTRACT_STATUSES.has(st);
      const isPending = PENDING_RENTAL_CONTRACT_STATUSES.has(st);
      if (!isActive && !isPending) continue;

      const rcLeadId = rc.lead_id !== null && rc.lead_id !== undefined ? String(rc.lead_id) : null;
      const rcPlotId = rc.plot_id !== null && rc.plot_id !== undefined ? String(rc.plot_id) : null;

      const matchedPlot =
        (rcPlotId ? plotById.get(rcPlotId) : undefined) ||
        plots.find(
          (p) =>
            rc.project_name &&
            normalizeProjectKey(p.project_name) === normalizeProjectKey(rc.project_name) &&
            rc.plot_name &&
            String(p.plot_name || '') === String(rc.plot_name),
        );
      const resolvedPlotId = matchedPlot ? String(matchedPlot.id) : rcPlotId;

      if (rcLeadId && existingRentalLeadIds.has(rcLeadId)) continue;
      if (resolvedPlotId && existingRentalPlotIds.has(resolvedPlotId)) continue;

      if (rcLeadId) existingRentalLeadIds.add(rcLeadId);
      if (resolvedPlotId) existingRentalPlotIds.add(resolvedPlotId);

      const bookDate = toBangkokDateString(rc.booking_date || rc.created_at || rc.lease_start_date);
      const rawProjName = String(rc.project_name || matchedPlot?.project_name || '').trim();

      records.push({
        id: `rental-contract-${rc.id ?? resolvedPlotId ?? 'unknown'}`,
        isSyntheticLead: true,
        customerId: rcLeadId,
        customerNameNorm: String(rc.tenant_name || '').trim(),
        projectName: canonicalizeProject(rawProjName),
        plotId: resolvedPlotId,
        plotLabel: String(matchedPlot?.plot_name || rc.plot_name || resolvedPlotId || 'ไม่ระบุแปลง'),
        stage: isActive ? 'rented' : 'booked',
        stageLabel: isActive ? 'ทำสัญญาเช่าแล้ว' : 'จองเช่า',
        bookDate,
        transferDate: null,
        cancelDate: null,
        isCancelled: false,
        isTransferred: false,
        isRental: true,
        isRentalActive: isActive,
        isRentalPending: isPending,
        agentName: resolveAgentName(null, null, rc.agent_name),
      });
    }
  }

  return records.filter((r) => matchesScope(r.projectName));
}
