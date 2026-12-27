import { supabase } from '@/lib/supabase';

export interface RentalBillingSettings {
  companyName: string;
  companyAddress: string;
  taxId: string;
  logoText: string;
  contactPhone: string;
  bankName: string;
  bankAccountNo: string;
  bankAccountName: string;
  bankBranch: string;
  preparedByName: string;
  preparedBySignatureUrl: string;
  updatedBy?: string | null;
  updatedAt?: string | null;
}

export const RENTAL_BILLING_STORAGE_KEY = 'buildtrack_rental_billing_settings_v1';
const LEGACY_BANK_STORAGE_KEY = 'buildtrack_rental_company_bank';

const LEGACY_MOCK_COMPANY_NAMES = new Set([
  'ไอลิน พร็อพเพอร์ตี้ (AILIN GROUP)',
  'บริษัท ไอลิน พร็อพเพอร์ตี้ จำกัด',
  'ไอลิน พร็อพเพอร์ตี้',
]);

export const DEFAULT_RENTAL_BILLING_SETTINGS: RentalBillingSettings = {
  companyName: 'บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด',
  companyAddress: '51 หมู่ที่ 1 ตำบลสันทรายหลวง อำเภอสันทราย จังหวัดเชียงใหม่ 50210',
  taxId: '0505560008767',
  logoText: 'AL',
  contactPhone: '',
  bankName: 'ธนาคารกสิกรไทย (KBANK)',
  bankAccountNo: '',
  bankAccountName: 'บริษัท สมสมัย พร็อพเพอร์ตี้ จำกัด',
  bankBranch: 'สาขาสันทราย เชียงใหม่',
  preparedByName: '',
  preparedBySignatureUrl: '',
};

let memoryCache: { settings: RentalBillingSettings; fromDb: boolean } | null = null;

export function clearRentalBillingSettingsCache(): void {
  memoryCache = null;
}

export function canEditRentalBillingSettings(role?: string | null): boolean {
  const normalized = String(role || '').trim().toLowerCase();
  return normalized === 'admin' || normalized === 'owner' || normalized === 'sales';
}

function sanitizeSettings(partial: Partial<RentalBillingSettings>): RentalBillingSettings {
  const companyName = String(partial.companyName ?? '').trim() || DEFAULT_RENTAL_BILLING_SETTINGS.companyName;
  const logoText = (String(partial.logoText ?? '').trim() || DEFAULT_RENTAL_BILLING_SETTINGS.logoText).slice(0, 6);

  return {
    companyName,
    companyAddress:
      partial.companyAddress !== undefined
        ? String(partial.companyAddress).trim()
        : DEFAULT_RENTAL_BILLING_SETTINGS.companyAddress,
    taxId:
      partial.taxId !== undefined
        ? String(partial.taxId).trim()
        : DEFAULT_RENTAL_BILLING_SETTINGS.taxId,
    logoText,
    contactPhone:
      partial.contactPhone !== undefined
        ? String(partial.contactPhone).trim()
        : DEFAULT_RENTAL_BILLING_SETTINGS.contactPhone,
    bankName: String(partial.bankName ?? '').trim() || DEFAULT_RENTAL_BILLING_SETTINGS.bankName,
    bankAccountNo:
      partial.bankAccountNo !== undefined
        ? String(partial.bankAccountNo).trim()
        : DEFAULT_RENTAL_BILLING_SETTINGS.bankAccountNo,
    bankAccountName:
      String(partial.bankAccountName ?? '').trim() || companyName,
    bankBranch:
      partial.bankBranch !== undefined
        ? String(partial.bankBranch).trim()
        : DEFAULT_RENTAL_BILLING_SETTINGS.bankBranch,
    preparedByName:
      partial.preparedByName !== undefined
        ? String(partial.preparedByName).trim()
        : DEFAULT_RENTAL_BILLING_SETTINGS.preparedByName,
    preparedBySignatureUrl:
      partial.preparedBySignatureUrl !== undefined
        ? String(partial.preparedBySignatureUrl).trim()
        : DEFAULT_RENTAL_BILLING_SETTINGS.preparedBySignatureUrl,
    updatedBy: partial.updatedBy ?? null,
    updatedAt: partial.updatedAt ?? null,
  };
}

function mapDbRowToSettings(row: Record<string, unknown>): RentalBillingSettings {
  return sanitizeSettings({
    companyName: typeof row.company_name === 'string' ? row.company_name : undefined,
    companyAddress: typeof row.company_address === 'string' ? row.company_address : undefined,
    taxId: typeof row.tax_id === 'string' ? row.tax_id : undefined,
    logoText: typeof row.logo_text === 'string' ? row.logo_text : undefined,
    contactPhone: typeof row.contact_phone === 'string' ? row.contact_phone : undefined,
    bankName: typeof row.bank_name === 'string' ? row.bank_name : undefined,
    bankAccountNo: typeof row.bank_account_no === 'string' ? row.bank_account_no : undefined,
    bankAccountName: typeof row.bank_account_name === 'string' ? row.bank_account_name : undefined,
    bankBranch: typeof row.bank_branch === 'string' ? row.bank_branch : undefined,
    preparedByName: typeof row.prepared_by_name === 'string' ? row.prepared_by_name : undefined,
    preparedBySignatureUrl:
      typeof row.prepared_by_signature_url === 'string' ? row.prepared_by_signature_url : undefined,
    updatedBy: typeof row.updated_by === 'string' ? row.updated_by : null,
    updatedAt: typeof row.updated_at === 'string' ? row.updated_at : null,
  });
}

export function readCachedRentalBillingSettings(): {
  settings: RentalBillingSettings;
  hasLocalOverride: boolean;
} {
  if (memoryCache) {
    return { settings: memoryCache.settings, hasLocalOverride: true };
  }

  if (typeof window !== 'undefined') {
    try {
      const savedV1 = window.localStorage.getItem(RENTAL_BILLING_STORAGE_KEY);
      if (savedV1) {
        const parsed = JSON.parse(savedV1);
        return { settings: sanitizeSettings(parsed), hasLocalOverride: true };
      }

      // Migrate legacy bank-only localStorage if user previously entered a real account number
      const legacyRaw = window.localStorage.getItem(LEGACY_BANK_STORAGE_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw);
        const legacyAccountName = String(legacy?.accountName || '').trim();
        const useLegacyAccountName =
          Boolean(legacyAccountName) && !LEGACY_MOCK_COMPANY_NAMES.has(legacyAccountName);

        return {
          settings: sanitizeSettings({
            ...DEFAULT_RENTAL_BILLING_SETTINGS,
            bankName: legacy?.bankName || DEFAULT_RENTAL_BILLING_SETTINGS.bankName,
            bankAccountNo: legacy?.accountNo || '',
            bankAccountName: useLegacyAccountName
              ? legacyAccountName
              : DEFAULT_RENTAL_BILLING_SETTINGS.bankAccountName,
            bankBranch:
              legacy?.branch !== undefined
                ? String(legacy.branch)
                : DEFAULT_RENTAL_BILLING_SETTINGS.bankBranch,
          }),
          hasLocalOverride: Boolean(legacy?.accountNo),
        };
      }
    } catch {
      // ignore storage read errors
    }
  }

  return { settings: { ...DEFAULT_RENTAL_BILLING_SETTINGS }, hasLocalOverride: false };
}

function writeLocalCache(settings: RentalBillingSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(RENTAL_BILLING_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // ignore storage write errors
  }
}

export async function loadRentalBillingSettings(): Promise<{
  settings: RentalBillingSettings;
  fromDb: boolean;
  error?: string;
}> {
  const cached = readCachedRentalBillingSettings();

  try {
    const query = supabase
      .from('rental_billing_settings')
      .select(
        'id, company_name, company_address, tax_id, logo_text, contact_phone, bank_name, bank_account_no, bank_account_name, bank_branch, prepared_by_name, prepared_by_signature_url, updated_by, updated_at'
      )
      .eq('id', 'default');

    let result =
      typeof query?.maybeSingle === 'function'
        ? await query.maybeSingle()
        : typeof query?.single === 'function'
          ? await query.single()
          : { data: null, error: null };

    // Graceful fallback if DB migration for prepared_by_* columns has not been run yet
    if (result?.error && /prepared_by_/i.test(String(result.error.message || ''))) {
      const legacyQuery = supabase
        .from('rental_billing_settings')
        .select(
          'id, company_name, company_address, tax_id, logo_text, contact_phone, bank_name, bank_account_no, bank_account_name, bank_branch, updated_by, updated_at'
        )
        .eq('id', 'default');
      result =
        typeof legacyQuery?.maybeSingle === 'function'
          ? await legacyQuery.maybeSingle()
          : { data: null, error: null };
      if (!result?.error && result?.data) {
        const mappedLegacy = mapDbRowToSettings({
          ...(result.data as Record<string, unknown>),
          prepared_by_name: cached.settings.preparedByName,
          prepared_by_signature_url: cached.settings.preparedBySignatureUrl,
        });
        memoryCache = { settings: mappedLegacy, fromDb: true };
        writeLocalCache(mappedLegacy);
        return { settings: mappedLegacy, fromDb: true };
      }
    }

    if (!result?.error && result?.data) {
      const mapped = mapDbRowToSettings(result.data as Record<string, unknown>);
      memoryCache = { settings: mapped, fromDb: true };
      writeLocalCache(mapped);
      return { settings: mapped, fromDb: true };
    }

    return {
      settings: cached.settings,
      fromDb: false,
      error: result?.error?.message,
    };
  } catch (err: unknown) {
    return {
      settings: cached.settings,
      fromDb: false,
      error: err instanceof Error ? err.message : 'Failed to load rental billing settings',
    };
  }
}

export async function saveRentalBillingSettings(
  nextSettings: RentalBillingSettings,
  updatedBy?: string | null
): Promise<{
  ok: boolean;
  syncedToDb: boolean;
  settings: RentalBillingSettings;
  error?: string;
}> {
  const sanitized = sanitizeSettings({
    ...nextSettings,
    updatedBy: updatedBy || nextSettings.updatedBy || null,
    updatedAt: new Date().toISOString(),
  });

  memoryCache = { settings: sanitized, fromDb: false };
  writeLocalCache(sanitized);

  try {
    const payload = {
      id: 'default',
      company_name: sanitized.companyName,
      company_address: sanitized.companyAddress,
      tax_id: sanitized.taxId,
      logo_text: sanitized.logoText,
      contact_phone: sanitized.contactPhone,
      bank_name: sanitized.bankName,
      bank_account_no: sanitized.bankAccountNo,
      bank_account_name: sanitized.bankAccountName,
      bank_branch: sanitized.bankBranch,
      prepared_by_name: sanitized.preparedByName,
      prepared_by_signature_url: sanitized.preparedBySignatureUrl,
      updated_by: sanitized.updatedBy || null,
      updated_at: sanitized.updatedAt,
    };

    const { data, error } = await supabase
      .from('rental_billing_settings')
      .upsert(payload, { onConflict: 'id' })
      .select()
      .maybeSingle();

    if (error && /prepared_by_/i.test(String(error.message || ''))) {
      // Retry without new columns so basic header/bank settings still sync while signature stays cached locally
      const { prepared_by_name: _pbn, prepared_by_signature_url: _pbs, ...legacyPayload } = payload;
      const legacyRes = await supabase
        .from('rental_billing_settings')
        .upsert(legacyPayload, { onConflict: 'id' })
        .select()
        .maybeSingle();
      if (!legacyRes.error) {
        const merged = sanitizeSettings({
          ...(legacyRes.data ? mapDbRowToSettings(legacyRes.data) : sanitized),
          preparedByName: sanitized.preparedByName,
          preparedBySignatureUrl: sanitized.preparedBySignatureUrl,
        });
        memoryCache = { settings: merged, fromDb: false };
        writeLocalCache(merged);
        return {
          ok: true,
          syncedToDb: false,
          settings: merged,
          error: 'กรุณารันไฟล์ SQL 20261227_rental_contract_billing_profile.sql เพื่อซิงค์ชื่อผู้จัดทำและลายเซ็นต์ข้ามเครื่อง',
        };
      }
    }

    if (error) {
      return {
        ok: false,
        syncedToDb: false,
        settings: sanitized,
        error: error.message,
      };
    }

    const persisted = data ? mapDbRowToSettings(data) : sanitized;
    memoryCache = { settings: persisted, fromDb: true };
    writeLocalCache(persisted);

    return {
      ok: true,
      syncedToDb: true,
      settings: persisted,
    };
  } catch (err: unknown) {
    return {
      ok: false,
      syncedToDb: false,
      settings: sanitized,
      error: err instanceof Error ? err.message : 'Failed to save rental billing settings',
    };
  }
}
