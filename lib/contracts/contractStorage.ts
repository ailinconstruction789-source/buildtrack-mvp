import type { SupabaseClient } from '@supabase/supabase-js';

export const CONTRACT_STORAGE_BUCKET = 'contractor-contracts-private';
export const DEFAULT_SIGNED_URL_TTL_SECONDS = 300; // 5 minutes

export function sanitizeStorageSegment(input: string): string {
  return (input || 'file')
    .normalize('NFKC')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 80) || 'file';
}

export async function uploadPrivateContractFile(
  client: SupabaseClient,
  storagePath: string,
  buffer: Buffer | Uint8Array,
  contentType: string
): Promise<string> {
  const { error } = await client.storage
    .from(CONTRACT_STORAGE_BUCKET)
    .upload(storagePath, buffer, {
      contentType,
      upsert: false,
    });
  if (error) {
    throw new Error(`อัปโหลดไฟล์ไปยังคลังเอกสารไม่สำเร็จ: ${error.message}`);
  }
  return storagePath;
}

export async function downloadPrivateContractFile(
  client: SupabaseClient,
  storagePath: string
): Promise<Buffer> {
  const { data, error } = await client.storage
    .from(CONTRACT_STORAGE_BUCKET)
    .download(storagePath);
  if (error || !data) {
    throw new Error(`ไม่สามารถดาวน์โหลดเอกสารได้: ${error?.message || 'ไม่พบไฟล์'}`);
  }
  const ab = await data.arrayBuffer();
  return Buffer.from(ab);
}

export async function removePrivateContractFiles(
  client: SupabaseClient,
  paths: string[]
): Promise<void> {
  const cleanPaths = paths.filter(Boolean);
  if (cleanPaths.length === 0) return;
  await client.storage.from(CONTRACT_STORAGE_BUCKET).remove(cleanPaths).catch(() => {
    // Best-effort cleanup during compensation rollback
  });
}

export async function createPrivateSignedUrl(
  client: SupabaseClient,
  storagePath: string,
  expiresInSeconds = DEFAULT_SIGNED_URL_TTL_SECONDS,
  downloadFileName?: string
): Promise<string> {
  const options = downloadFileName ? { download: downloadFileName } : undefined;
  const { data, error } = await client.storage
    .from(CONTRACT_STORAGE_BUCKET)
    .createSignedUrl(storagePath, expiresInSeconds, options);
  if (error || !data?.signedUrl) {
    throw new Error(`ไม่สามารถสร้างลิงก์ดาวน์โหลดชั่วคราวได้: ${error?.message || 'unknown'}`);
  }
  return data.signedUrl;
}
