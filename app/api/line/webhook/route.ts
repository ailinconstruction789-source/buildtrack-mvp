import { NextResponse } from 'next/server';
import {
  computeDailySummaryReport,
  createLineSummarySupabaseClient,
  fetchDailySummaryRawData,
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
  parseLineCommand,
  type ParsedLineCommand,
} from '@/lib/line/lineCommands';
import {
  formatAdminDocCommand,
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
import {
  replyLineTextMessage,
  verifyLineSignature,
} from '@/lib/line/lineMessagingClient';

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

async function executeOperationalCommand(cmd: Exclude<ParsedLineCommand, { kind: 'help' } | { kind: 'group_id' }>): Promise<string> {
  if (cmd.kind === 'plot_detail' && !cmd.query.trim()) {
    return formatPlotDetailCommand({
      reportDate: '',
      query: '',
      matches: [],
      totalMatched: 0,
    });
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
      return formatDailySummaryText(computeDailySummaryReport(raw, { appUrl }));
    }
    case 'qc':
      return formatQcCommand(buildQcCommandReport(raw));
    case 'transfers':
      return formatTransfersCommand(buildMonthlyTransfersReport(raw));
    case 'bookings':
      return formatBookingsCommand(buildMonthlyBookingsReport(raw));
    case 'expected_transfers':
      return formatExpectedTransfersCommand(buildExpectedTransfersReport(raw));
    case 'handover_defects':
      return formatHandoverDefectsCommand(buildHandoverDefectsReport(raw));
    case 'delayed':
      return formatDelayedPlotsCommand(buildDelayedPlotsReport(raw));
    case 'stock':
      return formatStockCommand(buildStockReport(raw));
    case 'follow_up':
      return formatFollowUpCommand(buildFollowUpReport(raw));
    case 'plot_detail':
      return formatPlotDetailCommand(buildPlotDetailReport(raw, cmd.query));
    case 'completed_houses':
      return formatCompletedHousesCommand(buildCompletedHousesReport(raw, cmd.rawArgs));
    case 'admin_doc':
      return formatAdminDocCommand(buildAdminDocReport(raw, cmd.docType, cmd.rawArgs));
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
      const replyText = await executeOperationalCommand(command);
      await replyLineTextMessage({
        channelAccessToken,
        replyToken: event.replyToken,
        text: replyText,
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
