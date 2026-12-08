import crypto from 'node:crypto';
import { NextResponse } from 'next/server';
import {
  computeDailySummaryReport,
  createLineSummarySupabaseClient,
  fetchDailySummaryRawData,
} from '@/lib/line/dailySummaryData';
import { dispatchLineDailySummary } from '@/lib/line/dailySummaryDispatcher';
import { formatDailySummaryText } from '@/lib/line/dailySummaryFormatter';
import {
  buildAdminDocReport,
  buildCompletedHousesReport,
  buildDelayedPlotsReport,
  buildExpectedTransfersReport,
  buildFollowUpReport,
  buildHandoverDefectsReport,
  buildMonthlyBookingsReport,
  buildMonthlyTransfersReport,
  buildPlotDetailReport,
  buildQcCommandReport,
  buildStockReport,
  parseLineCommand,
  type ParsedLineCommand,
} from '@/lib/line/lineCommands';
import {
  formatAdminDocCommand,
  formatAdminDocPhotoFlex,
  formatBookingsCommand,
  formatCompletedHousesCommand,
  formatDelayedPlotsCommand,
  formatExpectedTransfersCommand,
  formatFollowUpCommand,
  formatHandoverDefectsCommand,
  formatHelpCommand,
  formatPlotDetailCommand,
  formatQcCommand,
  formatStockCommand,
  formatTransfersCommand,
} from '@/lib/line/lineCommandFormatters';
import { buildDailyPhotosFlexMessage } from '@/lib/line/linePhotoFlex';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const UTF8_JSON_HEADERS = {
  'Cache-Control': 'no-store',
  'Content-Type': 'application/json; charset=utf-8',
};

function jsonUtf8(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: UTF8_JSON_HEADERS });
}

function timingSafeSecretEqual(provided: string, expected: string): boolean {
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(expected, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

function isAuthorizedCronRequest(request: Request): boolean {
  const cronSecret = process.env.CRON_SECRET?.trim();
  if (!cronSecret) {
    // Fail closed in production if CRON_SECRET is not configured
    return process.env.NODE_ENV !== 'production';
  }

  const authHeader = request.headers.get('authorization') || '';
  const bearerMatch = /^Bearer\s+(.+)$/i.exec(authHeader);
  const bearerToken = bearerMatch?.[1]?.trim() || '';
  if (bearerToken && timingSafeSecretEqual(bearerToken, cronSecret)) {
    return true;
  }

  const headerSecret = request.headers.get('x-cron-secret')?.trim() || '';
  if (headerSecret && timingSafeSecretEqual(headerSecret, cronSecret)) {
    return true;
  }

  return false;
}

function resolvePreviewCommand(rawCmd: string, plotQuery?: string): ParsedLineCommand | null {
  const clean = rawCmd.trim();
  if (!clean) return null;

  const direct = parseLineCommand(clean.startsWith('/') ? clean : `/${clean}`);
  if (direct) {
    if (direct.kind === 'plot_detail' && !direct.query && plotQuery) {
      return { kind: 'plot_detail', query: plotQuery.trim() };
    }
    if (direct.kind === 'completed_houses' && !direct.rawArgs && plotQuery) {
      return { kind: 'completed_houses', rawArgs: plotQuery.trim() };
    }
    if (direct.kind === 'admin_doc' && !direct.rawArgs && plotQuery) {
      return { kind: 'admin_doc', docType: direct.docType, rawArgs: plotQuery.trim() };
    }
    return direct;
  }

  switch (clean.toLowerCase()) {
    case 'summary':
      return { kind: 'summary' };
    case 'qc':
      return { kind: 'qc' };
    case 'transfers':
      return { kind: 'transfers' };
    case 'bookings':
      return { kind: 'bookings' };
    case 'expected_transfers':
    case 'expected':
    case 'matrix':
      return { kind: 'expected_transfers' };
    case 'handover':
    case 'handover_defects':
    case 'defects':
      return { kind: 'handover_defects' };
    case 'delayed':
      return { kind: 'delayed' };
    case 'stock':
      return { kind: 'stock' };
    case 'followup':
    case 'follow_up':
      return { kind: 'follow_up' };
    case 'plot':
    case 'plot_detail':
      return { kind: 'plot_detail', query: (plotQuery || '').trim() };
    case 'completed':
    case 'completed_houses':
      return { kind: 'completed_houses', rawArgs: (plotQuery || '').trim() };
    case 'registration':
      return { kind: 'admin_doc', docType: 'registration', rawArgs: (plotQuery || '').trim() };
    case 'permit':
      return { kind: 'admin_doc', docType: 'permit', rawArgs: (plotQuery || '').trim() };
    case 'water_meter':
    case 'water':
      return { kind: 'admin_doc', docType: 'water_meter', rawArgs: (plotQuery || '').trim() };
    case 'electric_meter':
    case 'electric':
      return { kind: 'admin_doc', docType: 'electric_meter', rawArgs: (plotQuery || '').trim() };
    case 'help':
      return { kind: 'help' };
    default:
      return null;
  }
}

async function runDryRunCommandPreview(
  cmd: ParsedLineCommand,
  dateParam: string | undefined,
  projectFilter: string | null,
) {
  if (cmd.kind === 'help') {
    return { command: cmd.kind, message: formatHelpCommand() };
  }
  if (cmd.kind === 'group_id') {
    return { command: cmd.kind, message: 'Use /groupid directly inside a LINE group.' };
  }

  const supabase = createLineSummarySupabaseClient();
  const raw = await fetchDailySummaryRawData(supabase, { reportDate: dateParam });

  switch (cmd.kind) {
    case 'summary': {
      const appUrl =
        process.env.NEXT_PUBLIC_APP_URL ??
        (process.env.VERCEL_PROJECT_PRODUCTION_URL
          ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
          : null);
      const report = computeDailySummaryReport(raw, {
        reportDate: dateParam,
        projectFilter,
        appUrl,
      });
      const flexCarousel = buildDailyPhotosFlexMessage(
        report.todayPhotos,
        report.reportDate,
        report.appUrl,
      );
      return {
        command: cmd.kind,
        message: formatDailySummaryText(report),
        photoCount: report.todayPhotos?.totalPhotosToday ?? 0,
        flexCarousel,
        report,
      };
    }
    case 'qc': {
      const report = buildQcCommandReport(raw, dateParam);
      return { command: cmd.kind, message: formatQcCommand(report), report };
    }
    case 'transfers': {
      const report = buildMonthlyTransfersReport(raw, dateParam);
      return { command: cmd.kind, message: formatTransfersCommand(report), report };
    }
    case 'bookings': {
      const report = buildMonthlyBookingsReport(raw, dateParam);
      return { command: cmd.kind, message: formatBookingsCommand(report), report };
    }
    case 'expected_transfers': {
      const report = buildExpectedTransfersReport(raw, dateParam);
      return { command: cmd.kind, message: formatExpectedTransfersCommand(report), report };
    }
    case 'handover_defects': {
      const report = buildHandoverDefectsReport(raw, dateParam);
      return { command: cmd.kind, message: formatHandoverDefectsCommand(report), report };
    }
    case 'delayed': {
      const report = buildDelayedPlotsReport(raw, dateParam);
      return { command: cmd.kind, message: formatDelayedPlotsCommand(report), report };
    }
    case 'stock': {
      const report = buildStockReport(raw, dateParam);
      return { command: cmd.kind, message: formatStockCommand(report), report };
    }
    case 'follow_up': {
      const report = buildFollowUpReport(raw, dateParam);
      return { command: cmd.kind, message: formatFollowUpCommand(report), report };
    }
    case 'plot_detail': {
      const report = buildPlotDetailReport(raw, cmd.query, dateParam);
      return { command: cmd.kind, message: formatPlotDetailCommand(report), report };
    }
    case 'completed_houses': {
      const report = buildCompletedHousesReport(raw, cmd.rawArgs, dateParam);
      return { command: cmd.kind, message: formatCompletedHousesCommand(report), report };
    }
    case 'admin_doc': {
      const report = buildAdminDocReport(raw, cmd.docType, cmd.rawArgs, dateParam);
      const flexCarousel = formatAdminDocPhotoFlex(report);
      const photoItems =
        report.mode === 'selected_plots'
          ? report.selectedItems.filter((i) => i.found && Boolean(i.imageUrl))
          : [...report.doneItems, ...report.paidItems, ...report.inProgressItems].filter((i) =>
              Boolean(i.imageUrl),
            );
      return {
        command: `${cmd.kind}:${cmd.docType}`,
        message: formatAdminDocCommand(report),
        photoCount: photoItems.length,
        flexCarousel,
        report,
      };
    }
  }
}

async function handleCronRequest(request: Request, triggerSource: 'cron' | 'manual') {
  if (!isAuthorizedCronRequest(request)) {
    return jsonUtf8({ ok: false, error: 'Unauthorized: invalid or missing CRON_SECRET' }, 401);
  }

  try {
    const url = new URL(request.url);
    const dryRun = url.searchParams.get('dryRun') === 'true';
    const force = url.searchParams.get('force') === 'true';
    const dateParam = url.searchParams.get('date') || undefined;
    const projectFilter = url.searchParams.get('project') || null;
    const cmdParam = url.searchParams.get('cmd') || '';
    const plotQueryParam = url.searchParams.get('q') || undefined;

    if (dateParam && !/^\d{4}-\d{2}-\d{2}$/.test(dateParam)) {
      return jsonUtf8({ ok: false, error: 'Invalid date parameter. Expected YYYY-MM-DD.' }, 400);
    }

    // Dry-run preview of any slash command (e.g. ?dryRun=true&cmd=expected_transfers)
    if (dryRun && cmdParam) {
      const parsedCmd = resolvePreviewCommand(cmdParam, plotQueryParam);
      if (!parsedCmd) {
        return jsonUtf8(
          {
            ok: false,
            error: `Unknown cmd "${cmdParam}". Supported: summary, qc, transfers, bookings, expected_transfers, handover, delayed, stock, followup, plot, help`,
          },
          400,
        );
      }
      const preview = await runDryRunCommandPreview(parsedCmd, dateParam, projectFilter);
      return jsonUtf8({ ok: true, status: 'dry_run', ...preview }, 200);
    }

    const result = await dispatchLineDailySummary({
      reportDate: dateParam,
      projectFilter,
      dryRun,
      force,
      triggerSource,
    });

    return jsonUtf8(result, result.ok ? 200 : 500);
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Unexpected error';
    return jsonUtf8({ ok: false, error: message }, 500);
  }
}

/**
 * Vercel Cron triggers GET /api/cron/line-daily-summary on Mon/Wed/Fri at 12:00 UTC (19:00 Asia/Bangkok).
 */
export async function GET(request: Request) {
  return handleCronRequest(request, 'cron');
}

/**
 * Allows manual/admin triggers via POST with Authorization: Bearer <CRON_SECRET>.
 */
export async function POST(request: Request) {
  return handleCronRequest(request, 'manual');
}
