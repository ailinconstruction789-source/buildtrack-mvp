import { NextResponse } from 'next/server';
import {
  computeDailySummaryReport,
  createLineSummarySupabaseClient,
  fetchDailySummaryRawData,
  fetchDefectUpdatesByDefectIds,
  fetchPlotPhotoHistory,
} from '@/lib/line/dailySummaryData';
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
  buildTransferReadinessReport,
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
  formatTransferReadinessCommand,
  formatTransfersCommand,
} from '@/lib/line/lineCommandFormatters';
import {
  replyLineTextMessage,
  verifyLineSignature,
  type LineMessage,
} from '@/lib/line/lineMessagingClient';
import { buildDailyPhotosFlexMessage } from '@/lib/line/linePhotoFlex';
import {
  buildForemanReport,
  buildPlotPhotosReport,
  buildScopedHandoverDefectsReport,
  buildTodayPhotosReport,
  buildWorkersTodayReport,
  formatForemanCommand,
  formatPlotPhotosCommand,
  formatPlotPhotosFlex,
  formatScopedHandoverDefectsCommand,
  formatScopedHandoverDefectsFlex,
  formatTodayPhotosCommand,
  formatTodayPhotosFlex,
  formatWorkersTodayCommand,
  resolveDefectIdsForScopedHandover,
  resolveSinglePlotForPhotos,
} from '@/lib/line/lineSiteCommands';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

interface LineWebhookEvent {
  type?: string;
  replyToken?: string;
  source?: {
    type?: 'user' | 'group' | 'room';
    groupId?: string;
    roomId?: string;
    userId?: string;
  };
  message?: {
    type?: string;
    text?: string;
  };
}

interface OperationalCommandReply {
  text: string;
  extraMessages?: LineMessage[];
}

async function executeOperationalCommand(
  cmd: Exclude<ParsedLineCommand, { kind: 'help' } | { kind: 'group_id' }>,
): Promise<OperationalCommandReply> {
  if (cmd.kind === 'plot_detail' && !cmd.query.trim()) {
    return {
      text: formatPlotDetailCommand({
        reportDate: '',
        query: '',
        matches: [],
        totalMatched: 0,
      }),
    };
  }

  if (cmd.kind === 'transfer_readiness' && cmd.range === 'invalid') {
    return {
      text: formatTransferReadinessCommand({
        reportDate: '',
        range: 'invalid',
        rawArgs: cmd.rawArgs,
        startDate: '',
        endDate: '',
        items: [],
      }),
    };
  }

  const supabase = createLineSummarySupabaseClient();
  const raw = await fetchDailySummaryRawData(supabase);

  switch (cmd.kind) {
    case 'summary': {
      const appUrl =
        process.env.NEXT_PUBLIC_APP_URL ??
        (process.env.VERCEL_PROJECT_PRODUCTION_URL
          ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
          : null);
      const report = computeDailySummaryReport(raw, { appUrl });
      const flex = buildDailyPhotosFlexMessage(report.todayPhotos, report.reportDate, report.appUrl);
      return {
        text: formatDailySummaryText(report),
        extraMessages: flex ? [flex] : [],
      };
    }
    case 'qc':
      return { text: formatQcCommand(buildQcCommandReport(raw)) };
    case 'transfers':
      return { text: formatTransfersCommand(buildMonthlyTransfersReport(raw)) };
    case 'bookings':
      return { text: formatBookingsCommand(buildMonthlyBookingsReport(raw)) };
    case 'expected_transfers':
      return { text: formatExpectedTransfersCommand(buildExpectedTransfersReport(raw)) };
    case 'transfer_readiness':
      return {
        text: formatTransferReadinessCommand(
          buildTransferReadinessReport(raw, cmd.range, cmd.rawArgs),
        ),
      };
    case 'handover_defects': {
      if (cmd.rawArgs?.trim()) {
        const appUrl =
          process.env.NEXT_PUBLIC_APP_URL ??
          (process.env.VERCEL_PROJECT_PRODUCTION_URL
            ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
            : null);
        const defectIds = resolveDefectIdsForScopedHandover(raw, cmd.rawArgs);
        const defectUpdates = await fetchDefectUpdatesByDefectIds(supabase, defectIds);
        const report = buildScopedHandoverDefectsReport(raw, cmd.rawArgs, {
          appUrl,
          defectUpdates,
        });
        const flex = formatScopedHandoverDefectsFlex(report);
        return {
          text: formatScopedHandoverDefectsCommand(report),
          extraMessages: flex ? [flex] : [],
        };
      }
      return { text: formatHandoverDefectsCommand(buildHandoverDefectsReport(raw)) };
    }
    case 'delayed':
      return { text: formatDelayedPlotsCommand(buildDelayedPlotsReport(raw)) };
    case 'stock':
      return { text: formatStockCommand(buildStockReport(raw)) };
    case 'follow_up':
      return { text: formatFollowUpCommand(buildFollowUpReport(raw)) };
    case 'plot_detail':
      return { text: formatPlotDetailCommand(buildPlotDetailReport(raw, cmd.query)) };
    case 'completed_houses':
      return { text: formatCompletedHousesCommand(buildCompletedHousesReport(raw, cmd.rawArgs)) };
    case 'admin_doc': {
      const report = buildAdminDocReport(raw, cmd.docType, cmd.rawArgs);
      const flex = formatAdminDocPhotoFlex(report);
      return {
        text: formatAdminDocCommand(report),
        extraMessages: flex ? [flex] : [],
      };
    }
    case 'photos_today': {
      const appUrl =
        process.env.NEXT_PUBLIC_APP_URL ??
        (process.env.VERCEL_PROJECT_PRODUCTION_URL
          ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
          : null);
      const report = buildTodayPhotosReport(raw, cmd.rawArgs, { appUrl });
      const flex = formatTodayPhotosFlex(report);
      return {
        text: formatTodayPhotosCommand(report),
        extraMessages: flex ? [flex] : [],
      };
    }
    case 'plot_photos': {
      const appUrl =
        process.env.NEXT_PUBLIC_APP_URL ??
        (process.env.VERCEL_PROJECT_PRODUCTION_URL
          ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
          : null);
      const resolved = resolveSinglePlotForPhotos(raw, cmd.rawArgs);
      const history =
        resolved.status === 'found' && resolved.plot
          ? await fetchPlotPhotoHistory(supabase, resolved.plot.id, resolved.defectIds)
          : { taskUpdates: [], defectUpdates: [] };
      const report = buildPlotPhotosReport(raw, cmd.rawArgs, {
        appUrl,
        plotTaskUpdates: history.taskUpdates,
        plotDefectUpdates: history.defectUpdates,
      });
      const flex = formatPlotPhotosFlex(report);
      return {
        text: formatPlotPhotosCommand(report),
        extraMessages: flex ? [flex] : [],
      };
    }
    case 'workers_today':
      return { text: formatWorkersTodayCommand(buildWorkersTodayReport(raw, cmd.rawArgs)) };
    case 'foreman':
      return { text: formatForemanCommand(buildForemanReport(raw, cmd.query)) };
  }
}

export async function POST(request: Request) {
  const channelSecret = process.env.LINE_CHANNEL_SECRET?.trim() || '';
  const channelAccessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN?.trim() || '';

  if (!channelSecret) {
    return NextResponse.json(
      { ok: false, error: 'LINE_CHANNEL_SECRET is not configured' },
      { status: 503 },
    );
  }

  const rawBody = await request.text();
  const signature = request.headers.get('x-line-signature');

  if (!verifyLineSignature(rawBody, signature, channelSecret)) {
    return NextResponse.json({ ok: false, error: 'Invalid LINE signature' }, { status: 401 });
  }

  let payload: { events?: LineWebhookEvent[] };
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return NextResponse.json({ ok: false, error: 'Invalid JSON body' }, { status: 400 });
  }

  const events = Array.isArray(payload.events) ? payload.events : [];
  if (events.length === 0 || !channelAccessToken) {
    // LINE Webhook Verification sends an empty events array and expects HTTP 200
    return NextResponse.json({ ok: true, handled: 0 });
  }

  const configuredGroupId = process.env.LINE_GROUP_ID?.trim() || '';
  let handled = 0;

  for (const event of events) {
    if (event.type !== 'message' || event.message?.type !== 'text' || !event.replyToken) {
      continue;
    }

    const command = parseLineCommand(event.message.text || '');
    if (!command) {
      // Strictly ignore any message without a recognized "/" slash command
      continue;
    }

    const sourceId =
      event.source?.groupId || event.source?.roomId || event.source?.userId || '';

    // 1. Setup helper command: /groupid
    if (command.kind === 'group_id') {
      const sourceLabel =
        event.source?.type === 'group'
          ? `LINE Group ID:\n${event.source.groupId}`
          : event.source?.type === 'room'
            ? `LINE Room ID:\n${event.source.roomId}`
            : `LINE User ID:\n${event.source?.userId || 'ไม่พบ ID'}`;

      await replyLineTextMessage({
        channelAccessToken,
        replyToken: event.replyToken,
        text: `🔑 ${sourceLabel}\n\nนำค่านี้ไปใส่ในตัวแปร LINE_GROUP_ID บน Vercel ได้เลยครับ`,
      });
      handled++;
      continue;
    }

    // 2. Help menu command: /คำสั่ง or /help (restricted to configured group if set)
    if (command.kind === 'help') {
      if (configuredGroupId && sourceId !== configuredGroupId) {
        continue;
      }
      await replyLineTextMessage({
        channelAccessToken,
        replyToken: event.replyToken,
        text: formatHelpCommand(),
      });
      handled++;
      continue;
    }

    // 3. Operational data commands (strictly restricted to configured LINE_GROUP_ID)
    if (!configuredGroupId || sourceId !== configuredGroupId) {
      await replyLineTextMessage({
        channelAccessToken,
        replyToken: event.replyToken,
        text: '🔒 คำสั่งนี้ใช้งานได้เฉพาะในกลุ่มกลางที่ตั้งค่าไว้ใน LINE_GROUP_ID เท่านั้นครับ',
      });
      handled++;
      continue;
    }

    try {
      const reply = await executeOperationalCommand(command);
      await replyLineTextMessage({
        channelAccessToken,
        replyToken: event.replyToken,
        text: reply.text,
        extraMessages: reply.extraMessages,
      });
      handled++;
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : 'ไม่สามารถดึงข้อมูลได้';
      await replyLineTextMessage({
        channelAccessToken,
        replyToken: event.replyToken,
        text: `⚠️ เกิดข้อผิดพลาดในการดึงข้อมูล: ${errMsg}`,
      });
      handled++;
    }
  }

  return NextResponse.json({ ok: true, handled });
}
