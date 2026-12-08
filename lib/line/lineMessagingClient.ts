import crypto from 'node:crypto';

const LINE_PUSH_API_URL = 'https://api.line.me/v2/bot/message/push';
const LINE_REPLY_API_URL = 'https://api.line.me/v2/bot/message/reply';
const LINE_MAX_TEXT_LENGTH = 4900; // LINE limit is 5000 chars per text message
const LINE_MAX_MESSAGES_PER_CALL = 5;

export interface LineTextMessage {
  type: 'text';
  text: string;
}

export interface LineFlexMessage {
  type: 'flex';
  altText: string;
  contents: Record<string, unknown>;
}

export type LineMessage = LineTextMessage | LineFlexMessage;

export interface LineSendResult {
  ok: boolean;
  status: number;
  messageCount: number;
  error?: string;
}

/**
 * Combines a text message (auto-split for LINE's 5,000-char limit) with optional extra messages
 * (e.g. a Flex Carousel), keeping total messages within LINE's 5-message limit per API call.
 */
export function buildLineMessageBatch(
  text: string,
  extraMessages: LineMessage[] = [],
): LineMessage[] {
  const validExtras = extraMessages.slice(0, Math.max(0, LINE_MAX_MESSAGES_PER_CALL - 1));
  const maxTextChunks = Math.max(1, LINE_MAX_MESSAGES_PER_CALL - validExtras.length);
  const textChunks = splitLineTextMessages(text).slice(0, maxTextChunks);

  const messages: LineMessage[] = textChunks.map((chunk) => ({
    type: 'text',
    text: chunk,
  }));
  messages.push(...validExtras);
  return messages.slice(0, LINE_MAX_MESSAGES_PER_CALL);
}

/**
 * Splits a long text message cleanly at line boundaries to respect LINE's 5,000-char limit.
 */
export function splitLineTextMessages(text: string, maxLength = LINE_MAX_TEXT_LENGTH): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxLength) return [trimmed];

  const lines = trimmed.split('\n');
  const chunks: string[] = [];
  let current = '';

  for (const line of lines) {
    const candidate = current ? `${current}\n${line}` : line;
    if (candidate.length <= maxLength) {
      current = candidate;
      continue;
    }

    if (current) {
      chunks.push(current);
      current = '';
    }

    if (line.length <= maxLength) {
      current = line;
    } else {
      // Fallback hard split for unusually long single line
      for (let i = 0; i < line.length; i += maxLength) {
        chunks.push(line.slice(i, i + maxLength));
      }
    }
  }

  if (current) {
    chunks.push(current);
  }

  return chunks.slice(0, LINE_MAX_MESSAGES_PER_CALL);
}

/**
 * Verifies LINE webhook HMAC-SHA256 signature (`x-line-signature`).
 */
export function verifyLineSignature(
  rawBody: string,
  signature: string | null,
  channelSecret: string,
): boolean {
  if (!signature || !channelSecret) return false;
  const expected = crypto
    .createHmac('sha256', channelSecret)
    .update(rawBody, 'utf8')
    .digest('base64');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expected, 'utf8');
  if (sigBuf.length !== expBuf.length) return false;
  return crypto.timingSafeEqual(sigBuf, expBuf);
}

/**
 * Sends one or more LINE messages (text, Flex, etc.) via Push API in a single call (max 5 bubbles).
 */
export async function pushLineMessages(params: {
  channelAccessToken: string;
  to: string;
  messages: LineMessage[];
  fetchImpl?: typeof fetch;
}): Promise<LineSendResult> {
  const { channelAccessToken, to, fetchImpl = fetch } = params;
  const messages = params.messages.slice(0, LINE_MAX_MESSAGES_PER_CALL);
  if (messages.length === 0) {
    return { ok: false, status: 400, messageCount: 0, error: 'Empty message list' };
  }

  const response = await fetchImpl(LINE_PUSH_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${channelAccessToken}`,
    },
    body: JSON.stringify({
      to,
      messages,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    return {
      ok: false,
      status: response.status,
      messageCount: messages.length,
      error: errorBody || `LINE API returned HTTP ${response.status}`,
    };
  }

  return { ok: true, status: response.status, messageCount: messages.length };
}

/**
 * Sends a push text message (plus optional extra messages like Flex Carousel) via Messaging API.
 */
export async function pushLineTextMessage(params: {
  channelAccessToken: string;
  to: string;
  text: string;
  extraMessages?: LineMessage[];
  fetchImpl?: typeof fetch;
}): Promise<LineSendResult> {
  const { channelAccessToken, to, text, extraMessages = [], fetchImpl = fetch } = params;
  const messages = buildLineMessageBatch(text, extraMessages);
  if (messages.length === 0) {
    return { ok: false, status: 400, messageCount: 0, error: 'Empty message text' };
  }

  return pushLineMessages({
    channelAccessToken,
    to,
    messages,
    fetchImpl,
  });
}

/**
 * Sends one or more free reply messages (text, Flex, etc.) via LINE replyToken (max 5 bubbles).
 */
export async function replyLineMessages(params: {
  channelAccessToken: string;
  replyToken: string;
  messages: LineMessage[];
  fetchImpl?: typeof fetch;
}): Promise<LineSendResult> {
  const { channelAccessToken, replyToken, fetchImpl = fetch } = params;
  const messages = params.messages.slice(0, LINE_MAX_MESSAGES_PER_CALL);
  if (messages.length === 0) {
    return { ok: false, status: 400, messageCount: 0, error: 'Empty message list' };
  }

  const response = await fetchImpl(LINE_REPLY_API_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${channelAccessToken}`,
    },
    body: JSON.stringify({
      replyToken,
      messages,
    }),
  });

  if (!response.ok) {
    const errorBody = await response.text().catch(() => '');
    return {
      ok: false,
      status: response.status,
      messageCount: messages.length,
      error: errorBody || `LINE Reply API returned HTTP ${response.status}`,
    };
  }

  return { ok: true, status: response.status, messageCount: messages.length };
}

/**
 * Sends a free reply text message (plus optional extra messages like Flex Carousel) via LINE replyToken.
 */
export async function replyLineTextMessage(params: {
  channelAccessToken: string;
  replyToken: string;
  text: string;
  extraMessages?: LineMessage[];
  fetchImpl?: typeof fetch;
}): Promise<LineSendResult> {
  const { channelAccessToken, replyToken, text, extraMessages = [], fetchImpl = fetch } = params;
  const messages = buildLineMessageBatch(text, extraMessages);
  if (messages.length === 0) {
    return { ok: false, status: 400, messageCount: 0, error: 'Empty message text' };
  }

  return replyLineMessages({
    channelAccessToken,
    replyToken,
    messages,
    fetchImpl,
  });
}
