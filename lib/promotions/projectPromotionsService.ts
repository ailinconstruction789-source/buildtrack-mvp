import { supabase } from '@/lib/supabase';
import type { ProjectPromotion, PromotionFreebieItem } from '@/types/promotions';
import { DEFAULT_PROJECT_PROMOTIONS } from './projectPromotions';
import { formatConditionLabel, parseConditionLabelToConfig } from './conditionBuilder';

const LOCAL_STORAGE_KEY = 'buildtrack_project_promotions_v2';

export interface LoadProjectPromotionsResult {
  promotions: ProjectPromotion[];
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

function readLocalPromotions(): ProjectPromotion[] | null {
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

function writeLocalPromotions(promotions: ProjectPromotion[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(promotions));
  } catch {
    // Ignore SSR / quota errors
  }
}

function mapDbRowToProjectPromotion(row: any): ProjectPromotion {
  const rawItems: any[] = Array.isArray(row.project_promotion_items)
    ? row.project_promotion_items
    : [];
  const items: PromotionFreebieItem[] = rawItems
    .sort((a, b) => (Number(a.sort_order) || 0) - (Number(b.sort_order) || 0))
    .map((it) => ({
      id: String(it.id),
      item_name: String(it.item_name || ''),
      room_name: String(it.room_name || 'ทั้งหลัง'),
      quantity: Math.max(1, Number(it.quantity) || 1),
    }));

  const condition_config = row.condition_config || parseConditionLabelToConfig(row.condition_label);
  const condition_label = row.condition_label || formatConditionLabel(condition_config) || null;

  return {
    id: String(row.id),
    code: row.code ?? null,
    project_name: String(row.project_name || 'ALL'),
    tier: (row.tier || 'main') as ProjectPromotion['tier'],
    name: String(row.name || ''),
    start_date: row.start_date ? String(row.start_date).split('T')[0] : null,
    end_date: row.end_date ? String(row.end_date).split('T')[0] : null,
    is_active: row.is_active !== false,
    floor_scope: (row.floor_scope || 'all') as ProjectPromotion['floor_scope'],
    condition_config,
    condition_label,
    reward_mode: (row.reward_mode || 'items_only') as ProjectPromotion['reward_mode'],
    discount_amount: Number(row.discount_amount) || 0,
    discount_timing: (row.discount_timing || 'transfer') as ProjectPromotion['discount_timing'],
    items,
    remarks: row.remarks ?? null,
    sort_order: Number(row.sort_order) || 0,
    created_by: row.created_by ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function loadProjectPromotions(): Promise<LoadProjectPromotionsResult> {
  try {
    const queryBuilder = supabase.from('project_promotions') as any;
    if (!queryBuilder || typeof queryBuilder.select !== 'function') {
      const local = readLocalPromotions();
      return {
        promotions: local && local.length > 0 ? local : DEFAULT_PROJECT_PROMOTIONS,
        source: 'local_fallback',
        needsMigration: false,
      };
    }

    const res = await queryBuilder
      .select('*, project_promotion_items(*)')
      .order('sort_order', { ascending: true })
      .order('created_at', { ascending: false });

    if (res?.error) {
      if (isMissingTableOrColumnError(res.error)) {
        const local = readLocalPromotions();
        return {
          promotions: local && local.length > 0 ? local : DEFAULT_PROJECT_PROMOTIONS,
          source: 'local_fallback',
          needsMigration: true,
        };
      }
      throw res.error;
    }

    const dbPromos = Array.isArray(res?.data) ? res.data.map(mapDbRowToProjectPromotion) : [];
    if (dbPromos.length === 0) {
      return {
        promotions: DEFAULT_PROJECT_PROMOTIONS,
        source: 'supabase',
        needsMigration: false,
      };
    }

    return {
      promotions: dbPromos,
      source: 'supabase',
      needsMigration: false,
    };
  } catch {
    const local = readLocalPromotions();
    return {
      promotions: local && local.length > 0 ? local : DEFAULT_PROJECT_PROMOTIONS,
      source: 'local_fallback',
      needsMigration: true,
    };
  }
}

function savePromotionLocal(
  input: ProjectPromotion,
  nowIso: string
): { promotion: ProjectPromotion; source: 'local_fallback' } {
  const existing = readLocalPromotions() || [...DEFAULT_PROJECT_PROMOTIONS];
  const finalId = input.id || `local-promo-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`;
  const finalPromo: ProjectPromotion = {
    ...input,
    id: finalId,
    items: (input.items || []).map((it, idx) => ({
      ...it,
      id: it.id || `local-item-${Date.now()}-${idx}`,
    })),
    updated_at: nowIso,
  };
  const idx = existing.findIndex((p) => p.id === finalId);
  if (idx >= 0) existing[idx] = finalPromo;
  else existing.push(finalPromo);
  writeLocalPromotions(existing);
  return { promotion: finalPromo, source: 'local_fallback' };
}

export async function saveProjectPromotion(
  input: ProjectPromotion
): Promise<{ promotion: ProjectPromotion; source: 'supabase' | 'local_fallback'; error?: string }> {
  const nowIso = new Date().toISOString();
  const isNewOrLocal = !input.id || input.id.startsWith('builtin-') || input.id.startsWith('local-');
  const computedConditionLabel = input.condition_config
    ? formatConditionLabel(input.condition_config) || null
    : input.condition_label || null;

  const payload = {
    code: input.code || null,
    project_name: input.project_name.trim(),
    tier: input.tier,
    name: input.name.trim(),
    start_date: input.start_date || null,
    end_date: input.end_date || null,
    is_active: input.is_active,
    floor_scope: input.floor_scope || 'all',
    condition_config: input.condition_config ?? null,
    condition_label: computedConditionLabel,
    reward_mode: input.reward_mode,
    discount_amount: Math.max(0, Number(input.discount_amount) || 0),
    discount_timing: input.discount_timing || 'transfer',
    remarks: input.remarks?.trim() || null,
    sort_order: Number(input.sort_order) || 0,
    created_by: input.created_by || 'Admin',
    updated_at: nowIso,
  };

  try {
    let savedId = input.id;

    if (isNewOrLocal) {
      const { data, error } = await supabase
        .from('project_promotions')
        .insert([{ ...payload, created_at: nowIso }])
        .select('*')
        .single();

      if (error) {
        if (isMissingTableOrColumnError(error)) {
          return savePromotionLocal({ ...input, condition_label: computedConditionLabel }, nowIso);
        }
        throw error;
      }
      savedId = data.id;
    } else {
      const { error } = await supabase
        .from('project_promotions')
        .update(payload)
        .eq('id', savedId);

      if (error) {
        if (isMissingTableOrColumnError(error)) {
          return savePromotionLocal({ ...input, condition_label: computedConditionLabel }, nowIso);
        }
        throw error;
      }
    }

    // Replace items
    const { error: delErr } = await supabase
      .from('project_promotion_items')
      .delete()
      .eq('promotion_id', savedId);
    if (delErr && !isMissingTableOrColumnError(delErr)) throw delErr;

    const cleanItems = (input.items || []).filter((it) => it.item_name.trim().length > 0);
    let savedItems: PromotionFreebieItem[] = [];

    if (cleanItems.length > 0 && input.reward_mode !== 'discount_only') {
      const itemRows = cleanItems.map((it, idx) => ({
        promotion_id: savedId,
        item_name: it.item_name.trim(),
        room_name: it.room_name.trim() || 'ทั้งหลัง',
        quantity: Math.max(1, Number(it.quantity) || 1),
        sort_order: idx + 1,
      }));
      const { data: inserted, error: insErr } = await supabase
        .from('project_promotion_items')
        .insert(itemRows)
        .select('*');
      if (insErr) throw insErr;
      savedItems = (inserted || []).map((it: any) => ({
        id: String(it.id),
        item_name: String(it.item_name),
        room_name: String(it.room_name || 'ทั้งหลัง'),
        quantity: Math.max(1, Number(it.quantity) || 1),
      }));
    }

    return {
      promotion: {
        ...input,
        id: savedId,
        condition_label: computedConditionLabel,
        items: savedItems,
        updated_at: nowIso,
      },
      source: 'supabase',
    };
  } catch (err: any) {
    if (isMissingTableOrColumnError(err)) {
      return savePromotionLocal({ ...input, condition_label: computedConditionLabel }, nowIso);
    }
    return {
      promotion: input,
      source: 'local_fallback',
      error: err?.message || 'ไม่สามารถบันทึกโปรโมชั่นได้',
    };
  }
}

export async function deleteProjectPromotion(
  id: string
): Promise<{ success: boolean; source: 'supabase' | 'local_fallback'; error?: string }> {
  if (id.startsWith('builtin-') || id.startsWith('local-')) {
    const existing = readLocalPromotions() || [...DEFAULT_PROJECT_PROMOTIONS];
    writeLocalPromotions(existing.filter((p) => p.id !== id));
    return { success: true, source: 'local_fallback' };
  }
  try {
    const { error } = await supabase.from('project_promotions').delete().eq('id', id);
    if (error) {
      if (isMissingTableOrColumnError(error)) {
        const existing = readLocalPromotions() || [...DEFAULT_PROJECT_PROMOTIONS];
        writeLocalPromotions(existing.filter((p) => p.id !== id));
        return { success: true, source: 'local_fallback' };
      }
      throw error;
    }
    return { success: true, source: 'supabase' };
  } catch (err: any) {
    return { success: false, source: 'supabase', error: err?.message || 'ไม่สามารถลบโปรโมชั่นได้' };
  }
}

export async function toggleProjectPromotionActive(
  promo: ProjectPromotion,
  nextActive: boolean
): Promise<{ promotion: ProjectPromotion; source: 'supabase' | 'local_fallback'; error?: string }> {
  const updated: ProjectPromotion = { ...promo, is_active: nextActive };
  if (promo.id.startsWith('builtin-') || promo.id.startsWith('local-')) {
    return savePromotionLocal(updated, new Date().toISOString());
  }
  try {
    const { error } = await supabase
      .from('project_promotions')
      .update({ is_active: nextActive, updated_at: new Date().toISOString() })
      .eq('id', promo.id);
    if (error) {
      if (isMissingTableOrColumnError(error)) {
        return savePromotionLocal(updated, new Date().toISOString());
      }
      throw error;
    }
    return { promotion: updated, source: 'supabase' };
  } catch (err: any) {
    return { promotion: promo, source: 'supabase', error: err?.message || 'ไม่สามารถเปลี่ยนสถานะโปรโมชั่นได้' };
  }
}

/**
 * Closes out the previous promotion (sets end_date to the day before newPromo.start_date or deactivates it)
 * and saves the new version as a fresh record so historical records remain intact.
 */
export async function rolloverProjectPromotionVersion(
  oldPromo: ProjectPromotion,
  newPromo: ProjectPromotion
): Promise<{ promotion: ProjectPromotion; source: 'supabase' | 'local_fallback'; error?: string }> {
  let closedEndDate = oldPromo.end_date;
  let nextOldActive = oldPromo.is_active;

  if (newPromo.start_date) {
    const d = new Date(`${newPromo.start_date}T00:00:00Z`);
    if (!Number.isNaN(d.getTime())) {
      d.setUTCDate(d.getUTCDate() - 1);
      closedEndDate = d.toISOString().split('T')[0];
    }
  } else {
    nextOldActive = false;
  }

  await saveProjectPromotion({
    ...oldPromo,
    end_date: closedEndDate,
    is_active: nextOldActive,
  });

  return saveProjectPromotion({
    ...newPromo,
    id: '',
    code: null,
  });
}

/**
 * Copies active promotions from a source project into a target project (great for launching a new project).
 */
export async function copyPromotionsToProject(
  sourcePromotions: ProjectPromotion[],
  targetProjectName: string,
  createdBy: string = 'Admin'
): Promise<{ copiedCount: number; source: 'supabase' | 'local_fallback'; error?: string }> {
  let copiedCount = 0;
  let lastSource: 'supabase' | 'local_fallback' = 'supabase';
  for (const promo of sourcePromotions) {
    const res = await saveProjectPromotion({
      ...promo,
      id: '',
      code: null,
      project_name: targetProjectName,
      created_by: createdBy,
      items: (promo.items || []).map((it, idx) => ({
        ...it,
        id: `copy-${Date.now()}-${idx}`,
      })),
    });
    if (res.error) return { copiedCount, source: res.source, error: res.error };
    copiedCount++;
    lastSource = res.source;
  }
  return { copiedCount, source: lastSource };
}
