import { supabase } from '@/lib/supabase';
import type { PlotPromotionInsertRow, PromotionSet, PromotionSetItem } from '@/types/promotions';
import { DEFAULT_PROMOTION_SETS } from './promotionCatalog';

const LOCAL_STORAGE_KEY = 'buildtrack_promotion_sets_v1';

export interface LoadPromotionSetsResult {
  sets: PromotionSet[];
  source: 'supabase' | 'local_fallback';
  needsMigration: boolean;
}

function isMissingTableOrColumnError(error: any): boolean {
  if (!error) return false;
  const code = String(error.code || '');
  const msg = String(error.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('schema cache')
  );
}

function readLocalSets(): PromotionSet[] | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function writeLocalSets(sets: PromotionSet[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(sets));
  } catch {
    // Ignore storage quota / SSR errors
  }
}

function mapDbRowToPromotionSet(row: any): PromotionSet {
  const rawItems: any[] = Array.isArray(row.promotion_set_items) ? row.promotion_set_items : [];
  const items: PromotionSetItem[] = rawItems
    .map((it) => ({
      id: String(it.id),
      set_id: String(it.set_id || row.id),
      section: (it.section || 'standard') as PromotionSetItem['section'],
      floor_scope: (it.floor_scope || 'all') as PromotionSetItem['floor_scope'],
      category: String(it.category || 'ของแถมมาตรฐาน'),
      item_name: String(it.item_name || ''),
      quantity: Math.max(1, Number(it.quantity) || 1),
      condition_label: it.condition_label ?? null,
      condition_config: it.condition_config ?? null,
      reward_items: Array.isArray(it.reward_items) ? it.reward_items : null,
      common_fee_config: it.common_fee_config ?? null,
      reward_type: (it.reward_type || 'item') as PromotionSetItem['reward_type'],
      cash_value: Number(it.cash_value) || 0,
      discount_timing: (it.discount_timing || 'transfer') as PromotionSetItem['discount_timing'],
      remarks: it.remarks ?? null,
      sort_order: Number(it.sort_order) || 0,
    }))
    .sort((a, b) => a.sort_order - b.sort_order);

  return {
    id: String(row.id),
    code: row.code ?? null,
    name: String(row.name || ''),
    set_type: (row.set_type || 'base') as PromotionSet['set_type'],
    description: row.description ?? null,
    project_names: Array.isArray(row.project_names) && row.project_names.length > 0 ? row.project_names : ['ALL'],
    start_date: row.start_date ? String(row.start_date).split('T')[0] : null,
    end_date: row.end_date ? String(row.end_date).split('T')[0] : null,
    is_active: row.is_active !== false,
    is_default: Boolean(row.is_default),
    booking_72h_discount: Number(row.booking_72h_discount) || 0,
    booking_72h_label: String(row.booking_72h_label || 'จองบ้านหลังมาดูภายใน 72 ชั่วโมง'),
    booking_window_config: row.booking_window_config ?? null,
    furniture_option_enabled: row.furniture_option_enabled !== false,
    furniture_1f_label: String(row.furniture_1f_label || 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)'),
    furniture_2f_label: String(row.furniture_2f_label || 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)'),
    furniture_1f_discount: Number(row.furniture_1f_discount) || 0,
    furniture_2f_discount: Number(row.furniture_2f_discount) || 0,
    items,
    created_by: row.created_by ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

/**
 * Loads all promotion sets from Supabase with graceful fallback to local defaults
 * if the migration hasn't been executed yet or in unit test mocks.
 */
export async function loadPromotionSets(): Promise<LoadPromotionSetsResult> {
  try {
    const queryBuilder = supabase.from('promotion_sets') as any;
    if (!queryBuilder || typeof queryBuilder.select !== 'function') {
      const local = readLocalSets();
      return {
        sets: local && local.length > 0 ? local : DEFAULT_PROMOTION_SETS,
        source: 'local_fallback',
        needsMigration: false,
      };
    }

    const res = await queryBuilder
      .select('*, promotion_set_items(*)')
      .order('is_default', { ascending: false })
      .order('created_at', { ascending: false });

    if (res?.error) {
      if (isMissingTableOrColumnError(res.error)) {
        const local = readLocalSets();
        return {
          sets: local && local.length > 0 ? local : DEFAULT_PROMOTION_SETS,
          source: 'local_fallback',
          needsMigration: true,
        };
      }
      throw res.error;
    }

    const dbSets = Array.isArray(res?.data) ? res.data.map(mapDbRowToPromotionSet) : [];
    if (dbSets.length === 0) {
      // Table exists, no rows yet — show defaults so user can start immediately
      return {
        sets: DEFAULT_PROMOTION_SETS,
        source: 'supabase',
        needsMigration: false,
      };
    }

    return {
      sets: dbSets,
      source: 'supabase',
      needsMigration: false,
    };
  } catch {
    const local = readLocalSets();
    return {
      sets: local && local.length > 0 ? local : DEFAULT_PROMOTION_SETS,
      source: 'local_fallback',
      needsMigration: true,
    };
  }
}

/**
 * Saves (creates or updates) a PromotionSet and its items.
 */
export async function savePromotionSet(
  input: PromotionSet
): Promise<{ set: PromotionSet; source: 'supabase' | 'local_fallback'; error?: string }> {
  const nowIso = new Date().toISOString();
  const isNewOrBuiltin = !input.id || input.id.startsWith('builtin-') || input.id.startsWith('local-');

  const baseSetPayload = {
    code: input.code || null,
    name: input.name.trim(),
    set_type: input.set_type,
    description: input.description?.trim() || null,
    project_names: input.project_names.length > 0 ? input.project_names : ['ALL'],
    start_date: input.start_date || null,
    end_date: input.end_date || null,
    is_active: input.is_active,
    is_default: input.is_default,
    booking_72h_discount: Math.max(0, Number(input.booking_72h_discount) || 0),
    booking_72h_label: input.booking_72h_label.trim() || 'จองบ้านหลังมาดูภายใน 72 ชั่วโมง',
    furniture_option_enabled: input.furniture_option_enabled,
    furniture_1f_label: input.furniture_1f_label.trim() || 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)',
    furniture_2f_label: input.furniture_2f_label.trim() || 'เฟอร์นิเจอร์ + ผ้าม่านทั้งหลัง (ไม่มีแอร์)',
    furniture_1f_discount: Math.max(0, Number(input.furniture_1f_discount) || 0),
    furniture_2f_discount: Math.max(0, Number(input.furniture_2f_discount) || 0),
    created_by: input.created_by || 'Admin',
    updated_at: nowIso,
  };

  const extendedSetPayload = {
    ...baseSetPayload,
    booking_window_config: input.booking_window_config ?? null,
  };

  const isMissingColumnOnly = (err: any) => {
    const code = String(err?.code || '');
    const msg = String(err?.message || '').toLowerCase();
    return code === '42703' || code === 'PGRST204' || (msg.includes('column') && msg.includes('does not exist'));
  };

  try {
    let savedSetId = input.id;

    if (isNewOrBuiltin) {
      let res = await supabase
        .from('promotion_sets')
        .insert([{ ...extendedSetPayload, created_at: nowIso }])
        .select('*')
        .single();

      if (res.error && isMissingColumnOnly(res.error)) {
        res = await supabase
          .from('promotion_sets')
          .insert([{ ...baseSetPayload, created_at: nowIso }])
          .select('*')
          .single();
      }

      if (res.error) {
        if (isMissingTableOrColumnError(res.error)) {
          return savePromotionSetLocal(input, nowIso);
        }
        throw res.error;
      }
      savedSetId = res.data.id;
    } else {
      let res = await supabase
        .from('promotion_sets')
        .update(extendedSetPayload)
        .eq('id', savedSetId);

      if (res.error && isMissingColumnOnly(res.error)) {
        res = await supabase
          .from('promotion_sets')
          .update(baseSetPayload)
          .eq('id', savedSetId);
      }

      if (res.error) {
        if (isMissingTableOrColumnError(res.error)) {
          return savePromotionSetLocal(input, nowIso);
        }
        throw res.error;
      }
    }

    // Replace items cleanly
    const { error: delItemsErr } = await supabase
      .from('promotion_set_items')
      .delete()
      .eq('set_id', savedSetId);
    if (delItemsErr && !isMissingTableOrColumnError(delItemsErr)) {
      throw delItemsErr;
    }

    let savedItems: PromotionSetItem[] = [];
    if (input.items.length > 0) {
      const baseItemRows = input.items.map((it, idx) => ({
        set_id: savedSetId,
        section: it.section || 'standard',
        floor_scope: it.floor_scope || 'all',
        category: it.category || 'ของแถมมาตรฐาน',
        item_name: it.item_name.trim(),
        quantity: Math.max(1, Number(it.quantity) || 1),
        condition_label: it.condition_label?.trim() || null,
        reward_type: it.reward_type || 'item',
        cash_value: Math.max(0, Number(it.cash_value) || 0),
        discount_timing: it.discount_timing || 'transfer',
        remarks: it.remarks?.trim() || null,
        sort_order: idx + 1,
      }));

      const extendedItemRows = input.items.map((it, idx) => ({
        ...baseItemRows[idx],
        condition_config: it.condition_config ?? null,
        reward_items: it.reward_items ?? null,
        common_fee_config: it.common_fee_config ?? null,
      }));

      let insRes = await supabase
        .from('promotion_set_items')
        .insert(extendedItemRows)
        .select('*');

      if (insRes.error && isMissingColumnOnly(insRes.error)) {
        insRes = await supabase
          .from('promotion_set_items')
          .insert(baseItemRows)
          .select('*');
      }

      if (insRes.error) throw insRes.error;
      savedItems = (insRes.data || []).map((it: any, idx: number) => ({
        ...it,
        condition_config: it.condition_config ?? input.items[idx]?.condition_config ?? null,
        reward_items: it.reward_items ?? input.items[idx]?.reward_items ?? null,
        common_fee_config: it.common_fee_config ?? input.items[idx]?.common_fee_config ?? null,
        cash_value: Number(it.cash_value) || 0,
        quantity: Number(it.quantity) || 1,
        sort_order: Number(it.sort_order) || 0,
      }));
    }

    return {
      set: {
        ...input,
        id: savedSetId,
        items: savedItems,
        updated_at: nowIso,
      },
      source: 'supabase',
    };
  } catch (err: any) {
    if (isMissingTableOrColumnError(err)) {
      return savePromotionSetLocal(input, nowIso);
    }
    return {
      set: input,
      source: 'local_fallback',
      error: err?.message || 'ไม่สามารถบันทึกเซ็ตโปรโมชั่นได้',
    };
  }
}

function savePromotionSetLocal(
  input: PromotionSet,
  nowIso: string
): { set: PromotionSet; source: 'local_fallback' } {
  const existing = readLocalSets() || [...DEFAULT_PROMOTION_SETS];
  const finalId = input.id || `local-${Date.now()}`;
  const finalSet: PromotionSet = {
    ...input,
    id: finalId,
    items: input.items.map((it, idx) => ({
      ...it,
      id: it.id || `local-item-${Date.now()}-${idx}`,
      set_id: finalId,
      sort_order: idx + 1,
    })),
    updated_at: nowIso,
  };
  const idx = existing.findIndex((s) => s.id === finalId);
  if (idx >= 0) {
    existing[idx] = finalSet;
  } else {
    existing.unshift(finalSet);
  }
  writeLocalSets(existing);
  return { set: finalSet, source: 'local_fallback' };
}

export async function deletePromotionSet(
  setId: string
): Promise<{ success: boolean; source: 'supabase' | 'local_fallback'; error?: string }> {
  if (setId.startsWith('builtin-') || setId.startsWith('local-')) {
    const existing = readLocalSets() || [...DEFAULT_PROMOTION_SETS];
    writeLocalSets(existing.filter((s) => s.id !== setId));
    return { success: true, source: 'local_fallback' };
  }

  try {
    const { error } = await supabase.from('promotion_sets').delete().eq('id', setId);
    if (error) {
      if (isMissingTableOrColumnError(error)) {
        const existing = readLocalSets() || [...DEFAULT_PROMOTION_SETS];
        writeLocalSets(existing.filter((s) => s.id !== setId));
        return { success: true, source: 'local_fallback' };
      }
      throw error;
    }
    return { success: true, source: 'supabase' };
  } catch (err: any) {
    return { success: false, source: 'supabase', error: err?.message || 'ไม่สามารถลบเซ็ตโปรโมชั่นได้' };
  }
}

export async function togglePromotionSetActive(
  set: PromotionSet,
  nextActive: boolean
): Promise<{ set: PromotionSet; source: 'supabase' | 'local_fallback'; error?: string }> {
  const updated: PromotionSet = { ...set, is_active: nextActive };
  if (set.id.startsWith('builtin-') || set.id.startsWith('local-')) {
    return savePromotionSetLocal(updated, new Date().toISOString());
  }
  try {
    const { error } = await supabase
      .from('promotion_sets')
      .update({ is_active: nextActive, updated_at: new Date().toISOString() })
      .eq('id', set.id);
    if (error) {
      if (isMissingTableOrColumnError(error)) {
        return savePromotionSetLocal(updated, new Date().toISOString());
      }
      throw error;
    }
    return { set: updated, source: 'supabase' };
  } catch (err: any) {
    return { set, source: 'supabase', error: err?.message || 'ไม่สามารถเปลี่ยนสถานะเซ็ตได้' };
  }
}

/**
 * Inserts rows into `plot_promotions` with automatic schema-cache fallback:
 * If the database hasn't run the new migration columns (`promotion_set_id`, `section`, etc.),
 * retries seamlessly using only the classic `plot_promotions` columns.
 */
export async function insertPlotPromotionsResilient(
  rows: PlotPromotionInsertRow[]
): Promise<{ error: any }> {
  if (!rows || rows.length === 0) return { error: null };

  // Strip optional metadata columns if none are set, or try full payload first
  const hasExtendedCols = rows.some(
    (r) =>
      r.promotion_set_id !== undefined ||
      r.promotion_set_name !== undefined ||
      r.section !== undefined ||
      r.condition_label !== undefined ||
      r.cash_value !== undefined ||
      r.claim_mode !== undefined
  );

  if (!hasExtendedCols) {
    const { error } = await supabase.from('plot_promotions').insert(rows);
    return { error: error || null };
  }

  const { error } = await supabase.from('plot_promotions').insert(rows);
  if (!error) return { error: null };

  if (isMissingTableOrColumnError(error)) {
    // Fallback to classic schema columns while preserving condition/set info in remarks
    const classicRows = rows.map((r) => {
      const extraNotes = [
        r.promotion_set_name ? `เซ็ต: ${r.promotion_set_name}` : null,
        r.condition_label && !(r.remarks || '').includes(r.condition_label)
          ? `เงื่อนไข: ${r.condition_label}`
          : null,
        r.remarks || null,
      ]
        .filter(Boolean)
        .join(' | ');

      return {
        plot_id: r.plot_id,
        category: r.category,
        item_name: r.item_name,
        quantity: r.quantity,
        status: r.status,
        delivery_date: r.delivery_date ?? null,
        remarks: extraNotes || null,
        created_at: r.created_at,
        updated_at: r.updated_at,
      };
    });
    const retry = await supabase.from('plot_promotions').insert(classicRows);
    return { error: retry.error || null };
  }

  return { error };
}
