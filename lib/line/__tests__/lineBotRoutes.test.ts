import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { POST as webhookPost } from '@/app/api/line/webhook/route';

function signBody(body: string, secret: string): string {
  return crypto.createHmac('sha256', secret).update(body, 'utf8').digest('base64');
}

describe('LINE webhook route', () => {
  const originalEnv = {
    LINE_CHANNEL_SECRET: process.env.LINE_CHANNEL_SECRET,
    LINE_CHANNEL_ACCESS_TOKEN: process.env.LINE_CHANNEL_ACCESS_TOKEN,
    LINE_GROUP_ID: process.env.LINE_GROUP_ID,
  };

  afterEach(() => {
    vi.restoreAllMocks();
    for (const [k, v] of Object.entries(originalEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it('rejects requests with invalid x-line-signature', async () => {
    process.env.LINE_CHANNEL_SECRET = 'secret_test';
    process.env.LINE_CHANNEL_ACCESS_TOKEN = 'token_test';

    const body = JSON.stringify({ events: [] });
    const req = new Request('https://example.com/api/line/webhook', {
      method: 'POST',
      headers: { 'x-line-signature': 'bad_sig' },
      body,
    });

    const res = await webhookPost(req);
    expect(res.status).toBe(401);
  });

  it('returns 200 on LINE webhook verification (empty events)', async () => {
    process.env.LINE_CHANNEL_SECRET = 'secret_test';
    process.env.LINE_CHANNEL_ACCESS_TOKEN = 'token_test';

    const body = JSON.stringify({ events: [] });
    const req = new Request('https://example.com/api/line/webhook', {
      method: 'POST',
      headers: { 'x-line-signature': signBody(body, 'secret_test') },
      body,
    });

    const res = await webhookPost(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, handled: 0 });
  });

  it('replies with LINE Group ID when /groupid is sent in a group', async () => {
    process.env.LINE_CHANNEL_SECRET = 'secret_test';
    process.env.LINE_CHANNEL_ACCESS_TOKEN = 'token_test';

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 200 }));

    const body = JSON.stringify({
      events: [
        {
          type: 'message',
          replyToken: 'reply_tok_1',
          source: { type: 'group', groupId: 'C1234567890abcdef' },
          message: { type: 'text', text: '/groupid' },
        },
      ],
    });

    const req = new Request('https://example.com/api/line/webhook', {
      method: 'POST',
      headers: { 'x-line-signature': signBody(body, 'secret_test') },
      body,
    });

    const res = await webhookPost(req);
    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0];
    const sent = JSON.parse(String(init?.body));
    expect(sent.replyToken).toBe('reply_tok_1');
    expect(sent.messages[0].text).toContain('C1234567890abcdef');
  });

  it('strictly ignores messages without a "/" prefix so normal group chat never triggers the bot', async () => {
    process.env.LINE_CHANNEL_SECRET = 'secret_test';
    process.env.LINE_CHANNEL_ACCESS_TOKEN = 'token_test';
    process.env.LINE_GROUP_ID = 'C_ALLOWED_GROUP';

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 200 }));

    const body = JSON.stringify({
      events: [
        {
          type: 'message',
          replyToken: 'reply_tok_plain',
          source: { type: 'group', groupId: 'C_ALLOWED_GROUP' },
          message: { type: 'text', text: 'สรุปวันนี้' },
        },
        {
          type: 'message',
          replyToken: 'reply_tok_plain2',
          source: { type: 'group', groupId: 'C_ALLOWED_GROUP' },
          message: { type: 'text', text: 'เดี๋ยวไปเก็บงานแปลง 12 นะครับ' },
        },
      ],
    });

    const req = new Request('https://example.com/api/line/webhook', {
      method: 'POST',
      headers: { 'x-line-signature': signBody(body, 'secret_test') },
      body,
    });

    const res = await webhookPost(req);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true, handled: 0 });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('replies with command menu for /คำสั่ง inside the configured group', async () => {
    process.env.LINE_CHANNEL_SECRET = 'secret_test';
    process.env.LINE_CHANNEL_ACCESS_TOKEN = 'token_test';
    process.env.LINE_GROUP_ID = 'C_ALLOWED_GROUP';

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 200 }));

    const body = JSON.stringify({
      events: [
        {
          type: 'message',
          replyToken: 'reply_tok_help',
          source: { type: 'group', groupId: 'C_ALLOWED_GROUP' },
          message: { type: 'text', text: '/คำสั่ง' },
        },
      ],
    });

    const req = new Request('https://example.com/api/line/webhook', {
      method: 'POST',
      headers: { 'x-line-signature': signBody(body, 'secret_test') },
      body,
    });

    const res = await webhookPost(req);
    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0];
    const sent = JSON.parse(String(init?.body));
    expect(sent.messages[0].text).toContain('/qc');
    expect(sent.messages[0].text).toContain('/เก็บงาน');
    expect(sent.messages[0].text).toContain('/คาดโอน');
    expect(sent.messages[0].text).toContain('/พร้อมโอน');
    expect(sent.messages[0].text).toContain('/พร้อมโอน 7วัน');
    expect(sent.messages[0].text).toContain('/แปลง');
  });

  it('replies with usage instructions for invalid /พร้อมโอน args inside configured group and blocks outside group', async () => {
    process.env.LINE_CHANNEL_SECRET = 'secret_test';
    process.env.LINE_CHANNEL_ACCESS_TOKEN = 'token_test';
    process.env.LINE_GROUP_ID = 'C_ALLOWED_GROUP';

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 200 }));

    const body = JSON.stringify({
      events: [
        {
          type: 'message',
          replyToken: 'reply_tok_invalid_ready',
          source: { type: 'group', groupId: 'C_ALLOWED_GROUP' },
          message: { type: 'text', text: '/พร้อมโอน 30วัน' },
        },
        {
          type: 'message',
          replyToken: 'reply_tok_blocked_ready',
          source: { type: 'group', groupId: 'C_OTHER_GROUP' },
          message: { type: 'text', text: '/พร้อมโอน 7วัน' },
        },
      ],
    });

    const req = new Request('https://example.com/api/line/webhook', {
      method: 'POST',
      headers: { 'x-line-signature': signBody(body, 'secret_test') },
      body,
    });

    const res = await webhookPost(req);
    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(2);

    const firstSent = JSON.parse(String(fetchSpy.mock.calls[0][1]?.body));
    expect(firstSent.messages[0].text).toContain('/พร้อมโอน');
    expect(firstSent.messages[0].text).toContain('/พร้อมโอน 7วัน');

    const secondSent = JSON.parse(String(fetchSpy.mock.calls[1][1]?.body));
    expect(secondSent.messages[0].text).toContain('เฉพาะในกลุ่มกลาง');
  });

  it('blocks /สรุป when sent outside the configured LINE_GROUP_ID', async () => {
    process.env.LINE_CHANNEL_SECRET = 'secret_test';
    process.env.LINE_CHANNEL_ACCESS_TOKEN = 'token_test';
    process.env.LINE_GROUP_ID = 'C_ALLOWED_GROUP';

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response('{}', { status: 200 }));

    const body = JSON.stringify({
      events: [
        {
          type: 'message',
          replyToken: 'reply_tok_2',
          source: { type: 'group', groupId: 'C_OTHER_GROUP' },
          message: { type: 'text', text: '/สรุป' },
        },
      ],
    });

    const req = new Request('https://example.com/api/line/webhook', {
      method: 'POST',
      headers: { 'x-line-signature': signBody(body, 'secret_test') },
      body,
    });

    const res = await webhookPost(req);
    expect(res.status).toBe(200);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [, init] = fetchSpy.mock.calls[0];
    const sent = JSON.parse(String(init?.body));
    expect(sent.messages[0].text).toContain('เฉพาะในกลุ่มกลาง');
  });
});
