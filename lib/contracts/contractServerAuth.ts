import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { parseTrustedActor } from '@/lib/auth/trustedActor';

export const CONTRACT_MANAGER_ROLES = ['admin', 'procurement', 'owner'] as const;

export interface ContractServerActor {
  authUserId: string;
  username: string;
  role: string;
  client: SupabaseClient;
}

export class ContractApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string
  ) {
    super(message);
    this.name = 'ContractApiError';
  }
}

function isPublishableOrAnonKey(key: string): boolean {
  if (key.startsWith('sb_publishable_')) return true;
  const parts = key.split('.');
  if (parts.length === 3) {
    try {
      const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
      return payload?.role === 'anon';
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Verifies the caller's Bearer JWT token server-side and returns a user-scoped
 * Supabase client (enforced by PostgreSQL RLS — never using service_role on client/routes).
 */
export async function requireContractManager(request: Request): Promise<ContractServerActor> {
  const authHeader = request.headers.get('authorization') || '';
  const bearerMatch = authHeader.match(/^Bearer\s+([^\s]{1,8192})$/i);
  const bearer = bearerMatch?.[1];
  if (!bearer) {
    throw new ContractApiError(401, 'UNAUTHENTICATED', 'กรุณาเข้าสู่ระบบก่อนดำเนินการ');
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !anonKey || !isPublishableOrAnonKey(anonKey)) {
    throw new ContractApiError(503, 'SETUP_REQUIRED', 'ระบบยังตั้งค่าการเชื่อมต่อฐานข้อมูลไม่สมบูรณ์');
  }

  const client = createClient(url, anonKey, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
    global: {
      headers: {
        Authorization: `Bearer ${bearer}`,
      },
    },
  });

  const { data: userData, error: userErr } = await client.auth.getUser(bearer);
  if (userErr || !userData?.user?.id) {
    throw new ContractApiError(401, 'UNAUTHENTICATED', 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
  }

  const user = userData.user;
  let username = String(user.user_metadata?.username || user.email || 'unknown');
  let role = String(user.user_metadata?.role || '');

  // Prefer trusted actor RPC if installed in database
  try {
    const { data: actorRaw, error: actorErr } = await client.rpc('app_current_actor');
    if (!actorErr && actorRaw) {
      const trusted = parseTrustedActor(actorRaw, user.id);
      username = trusted.username;
      role = trusted.role;
    }
  } catch {
    // Legacy auth mode without reviewed_roles RPC — keep verified JWT user_metadata
  }

  const roleLower = role.trim().toLowerCase();
  if (!CONTRACT_MANAGER_ROLES.includes(roleLower as (typeof CONTRACT_MANAGER_ROLES)[number])) {
    throw new ContractApiError(
      403,
      'FORBIDDEN',
      'คุณไม่มีสิทธิ์เข้าถึงระบบจัดการช่าง นายจ้าง และสัญญาจ้างช่าง (เฉพาะ Admin, Procurement และ Owner)'
    );
  }

  return {
    authUserId: user.id,
    username,
    role,
    client,
  };
}

export function jsonErrorResponse(error: unknown): Response {
  if (error instanceof ContractApiError) {
    return Response.json(
      { error: { code: error.code, message: error.message } },
      {
        status: error.status,
        headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
      }
    );
  }
  const errObj = error as { code?: string; message?: string } | null;
  const pgCode = String(errObj?.code || '');
  if (pgCode === '42501') {
    return Response.json(
      { error: { code: 'FORBIDDEN', message: errObj?.message || 'ไม่มีสิทธิ์ดำเนินการนี้' } },
      { status: 403, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  if (pgCode === '23505') {
    return Response.json(
      { error: { code: 'DUPLICATE', message: 'พบข้อมูลซ้ำในระบบ กรุณาตรวจสอบอีกครั้ง' } },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  if (pgCode === '23503') {
    return Response.json(
      { error: { code: 'REFERENCED', message: errObj?.message || 'ข้อมูลถูกใช้งานอยู่ ไม่สามารถลบได้' } },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }
  const safeMsg = errObj?.message || 'เกิดข้อผิดพลาดในการดำเนินการ กรุณาลองใหม่อีกครั้ง';
  return Response.json(
    { error: { code: 'INTERNAL_ERROR', message: safeMsg } },
    { status: 500, headers: { 'Cache-Control': 'no-store' } }
  );
}
