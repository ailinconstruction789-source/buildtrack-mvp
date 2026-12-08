// ==============================================================================
// 🧪 BUILDTRACK: TESTS FOR QC INSPECTION SERVICE
// ==============================================================================

import { describe, it, expect, vi, beforeEach } from 'vitest';
import { 
  evaluateInspectionAnswers, 
  saveInspectionDraft, 
  submitInspection, 
  approveInspection, 
  createRetestRound, 
  reopenInspection,
  reviewPEInspection
} from '../qcInspectionService';
import { QCFormItem, QCInspectionAnswer, QCDrawingAnnotation, QCInspection } from '@/types/qc.types';
import { buildConstructionLiveFeed, mergeTaskUpdatesWithQCInspections } from '@/lib/constructionLiveFeed';
import { supabase } from '@/lib/supabase';

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: vi.fn()
  }
}));

describe('QC Form Evaluation Logic', () => {
  const sampleItems: QCFormItem[] = [
    {
      id: 'item-1',
      form_template_id: 'tmpl-1',
      item_order: 1,
      item_code: 'Q01',
      item_text: 'ตรวจแนวดิ่งผนัง',
      item_type: 'pass_fail_na',
      is_required: true,
      is_critical: true,
      require_remark_on_fail: true,
      require_photo_on_fail: false
    },
    {
      id: 'item-2',
      form_template_id: 'tmpl-1',
      item_order: 2,
      item_code: 'Q02',
      item_text: 'ความหนาปูนก่อ',
      item_type: 'number',
      is_required: true,
      is_critical: false,
      require_remark_on_fail: false,
      require_photo_on_fail: false,
      unit: 'มม.',
      target_value: 15,
      min_value: 10,
      max_value: 20
    },
    {
      id: 'item-3',
      form_template_id: 'tmpl-1',
      item_order: 3,
      item_code: 'Q03',
      item_text: 'จุดต่อเสากับผนัง (ปักหมุด)',
      item_type: 'drawing_point',
      is_required: true,
      is_critical: false,
      require_remark_on_fail: false,
      require_photo_on_fail: false
    }
  ];

  it('rejects form if required items are uninspected (distinguishes uninspected from na)', () => {
    const answers: QCInspectionAnswer[] = [
      {
        form_item_id: 'item-1',
        item_code: 'Q01',
        item_text: 'ตรวจแนวดิ่งผนัง',
        item_type: 'pass_fail_na',
        is_critical: true,
        status: 'uninspected' // Not inspected yet
      }
    ];

    const result = evaluateInspectionAnswers(sampleItems, answers);
    expect(result.isValid).toBe(false);
    expect(result.errors.some(e => e.message.includes('ยังไม่ได้ทำการตรวจ'))).toBe(true);
  });

  it('accepts 0, negative numbers, and decimals properly without falsy check bug', () => {
    const itemsWithZeroTolerance: QCFormItem[] = [
      {
        id: 'item-num',
        form_template_id: 'tmpl-1',
        item_order: 1,
        item_code: 'Q-DIFF',
        item_text: 'ค่าเบี่ยงเบนระดับ',
        item_type: 'number',
        is_required: true,
        is_critical: false,
        require_remark_on_fail: false,
        require_photo_on_fail: false,
        unit: 'มม.',
        min_value: -5,
        max_value: 5
      }
    ];

    // Case 1: Value is 0 (Valid! Must not be treated as empty)
    const answersZero: QCInspectionAnswer[] = [
      {
        form_item_id: 'item-num',
        item_code: 'Q-DIFF',
        item_text: 'ค่าเบี่ยงเบนระดับ',
        item_type: 'number',
        is_critical: false,
        status: 'passed',
        numeric_value: 0
      }
    ];
    const resZero = evaluateInspectionAnswers(itemsWithZeroTolerance, answersZero);
    expect(resZero.isValid).toBe(true);
    expect(resZero.overallResult).toBe('passed');

    // Case 2: Value is negative -2.5 (Valid within -5 to 5)
    const answersNeg: QCInspectionAnswer[] = [
      {
        form_item_id: 'item-num',
        item_code: 'Q-DIFF',
        item_text: 'ค่าเบี่ยงเบนระดับ',
        item_type: 'number',
        is_critical: false,
        status: 'passed',
        numeric_value: -2.5
      }
    ];
    const resNeg = evaluateInspectionAnswers(itemsWithZeroTolerance, answersNeg);
    expect(resNeg.isValid).toBe(true);
    expect(resNeg.overallResult).toBe('passed');

    // Case 3: Value is -8 (Out of bounds)
    const answersOutOfBound: QCInspectionAnswer[] = [
      {
        form_item_id: 'item-num',
        item_code: 'Q-DIFF',
        item_text: 'ค่าเบี่ยงเบนระดับ',
        item_type: 'number',
        is_critical: false,
        status: 'passed',
        numeric_value: -8
      }
    ];
    const resOut = evaluateInspectionAnswers(itemsWithZeroTolerance, answersOutOfBound);
    expect(resOut.overallResult).toBe('failed');
  });

  it('fails overall inspection if a critical item fails (never averaged out)', () => {
    const answers: QCInspectionAnswer[] = [
      {
        form_item_id: 'item-1',
        item_code: 'Q01',
        item_text: 'ตรวจแนวดิ่งผนัง',
        item_type: 'pass_fail_na',
        is_critical: true,
        status: 'failed',
        remarks: 'แนวดิ่งเบี้ยวเกิน 10 มม.'
      },
      {
        form_item_id: 'item-2',
        item_code: 'Q02',
        item_text: 'ความหนาปูนก่อ',
        item_type: 'number',
        is_critical: false,
        status: 'passed',
        numeric_value: 15
      },
      {
        form_item_id: 'item-3',
        item_code: 'Q03',
        item_text: 'จุดต่อเสากับผนัง',
        item_type: 'drawing_point',
        is_critical: false,
        status: 'passed'
      }
    ];

    const annotations: QCDrawingAnnotation[] = [
      {
        form_item_id: 'item-3',
        page_number: 1,
        pin_label: 'P01',
        x_ratio: 0.5,
        y_ratio: 0.5,
        status: 'passed'
      }
    ];

    const result = evaluateInspectionAnswers(sampleItems, answers, annotations);
    expect(result.isValid).toBe(true);
    expect(result.overallResult).toBe('failed');
    expect(result.criticalFailedItems).toBe(1);
  });

  it('requires remarks when require_remark_on_fail is true', () => {
    const answers: QCInspectionAnswer[] = [
      {
        form_item_id: 'item-1',
        item_code: 'Q01',
        item_text: 'ตรวจแนวดิ่งผนัง',
        item_type: 'pass_fail_na',
        is_critical: true,
        status: 'failed',
        remarks: '' // Empty remark!
      }
    ];

    const result = evaluateInspectionAnswers(sampleItems, answers);
    expect(result.isValid).toBe(false);
    expect(result.errors.some(e => e.message.includes('จำเป็นต้องระบุหมายเหตุ/ข้อบกพร่อง'))).toBe(true);
  });

  it('supports fallback direct pass/fail on numeric items when no number or pin is entered', () => {
    // QC sees numeric item without pin, clicks "passed" directly
    const answers: QCInspectionAnswer[] = [
      {
        form_item_id: 'item-1',
        item_code: 'Q01',
        item_text: 'ตรวจแนวดิ่งผนัง',
        item_type: 'pass_fail_na',
        is_critical: true,
        status: 'passed'
      },
      {
        form_item_id: 'item-2',
        item_code: 'Q02',
        item_text: 'ความหนาปูนก่อ',
        item_type: 'number',
        is_critical: false,
        status: 'passed',
        numeric_value: null // No number entered, evaluated directly!
      },
      {
        form_item_id: 'item-3',
        item_code: 'Q03',
        item_text: 'จุดต่อเสากับผนัง',
        item_type: 'drawing_point',
        is_critical: false,
        status: 'passed'
      }
    ];

    const result = evaluateInspectionAnswers(sampleItems, answers);
    expect(result.isValid).toBe(true);
    expect(result.overallResult).toBe('passed');
    expect(result.passedItems).toBe(3);
  });

  it('handles conditional pass and requires remarks', () => {
    // Case 1: Conditional without remark -> error
    const answersNoRemark: QCInspectionAnswer[] = [
      {
        form_item_id: 'item-1',
        item_code: 'Q01',
        item_text: 'ตรวจแนวดิ่งผนัง',
        item_type: 'pass_fail_na',
        is_critical: false,
        status: 'conditional',
        remarks: ''
      }
    ];
    const resNoRemark = evaluateInspectionAnswers(sampleItems, answersNoRemark);
    expect(resNoRemark.isValid).toBe(false);
    expect(resNoRemark.errors.some(e => e.message.includes('ผ่านแบบมีเงื่อนไข จำเป็นต้องระบุหมายเหตุ'))).toBe(true);

    // Case 2: Conditional with remark -> overall result conditional
    const answersWithRemark: QCInspectionAnswer[] = [
      {
        form_item_id: 'item-1',
        item_code: 'Q01',
        item_text: 'ตรวจแนวดิ่งผนัง',
        item_type: 'pass_fail_na',
        is_critical: false,
        status: 'conditional',
        remarks: 'บิ่นขอบเสาเล็กน้อย ส่งต่อช่างฉาบเก็บงาน'
      },
      {
        form_item_id: 'item-2',
        item_code: 'Q02',
        item_text: 'ความหนาปูนก่อ',
        item_type: 'number',
        is_critical: false,
        status: 'passed',
        numeric_value: 15
      },
      {
        form_item_id: 'item-3',
        item_code: 'Q03',
        item_text: 'จุดต่อเสากับผนัง',
        item_type: 'drawing_point',
        is_critical: false,
        status: 'passed'
      }
    ];
    const resValid = evaluateInspectionAnswers(sampleItems, answersWithRemark);
    expect(resValid.isValid).toBe(true);
    expect(resValid.overallResult).toBe('conditional');
    expect(resValid.conditionalItems).toBe(1);
  });
});

describe('Project Engineer (PE) Review & Conditional Approval', () => {
  it('approves inspection with conditional pass and creates downstream carryover defect', async () => {
    const mockUpdate = vi.fn().mockReturnValue({
      eq: vi.fn().mockResolvedValue({ error: null })
    });
    const mockInsert = vi.fn().mockResolvedValue({ data: [], error: null });

    vi.mocked(supabase.from).mockImplementation((table: string) => {
      if (table === 'qc_inspections') {
        return { update: mockUpdate } as any;
      }
      if (table === 'task_updates' || table === 'defects' || table === 'qc_audit_logs') {
        return { insert: mockInsert } as any;
      }
      return {} as any;
    });

    const inspection: QCInspection = {
      id: 'insp-pe-1',
      project_name: 'ไอลิน6',
      plot_id: 'PLOT-01',
      task_template_id: 'TASK-BRICK',
      task_name: 'งานก่อผนัง',
      round_number: 1,
      inspection_method: 'form_v2',
      form_version: 1,
      form_title: 'แบบฟอร์มงานก่อ',
      inspector_name: 'QCMan',
      inspector_role: 'QC',
      document_status: 'pending_pe',
      inspection_result: 'conditional',
      total_items: 10,
      passed_items: 9,
      failed_items: 0,
      conditional_items: 1,
      na_items: 0
    };

    const answers: QCInspectionAnswer[] = [
      {
        form_item_id: 'item-1',
        item_code: 'Q-WALL',
        item_text: 'ตรวจแนวก่อ',
        item_type: 'pass_fail_na',
        is_critical: false,
        status: 'conditional',
        remarks: 'มีรอยบิ่น รอช่างฉาบแต่ง',
        transferred_to_task_template_id: 'TASK-PLASTER',
        transferred_to_task_name: 'งานฉาบปูน'
      }
    ];

    const result = await reviewPEInspection({
      inspection,
      decision: 'approve',
      peUsername: 'EngSomkid',
      peRole: 'Project Engineer',
      notes: 'อนุมัติให้ผ่านตามเงื่อนไข ให้ช่างฉาบปูนตรวจสอบซ้ำ',
      answers
    });

    expect(result.success).toBe(true);

    // Verifies qc_inspections updated with approved & conditional
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.objectContaining({
        document_status: 'approved',
        inspection_result: 'conditional',
        pe_reviewer_name: 'EngSomkid',
        pe_review_decision: 'approved'
      })
    );

    // Verifies transferred defect was inserted
    expect(mockInsert).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({
          task_id: 'TASK-PLASTER',
          description: expect.stringContaining('งานก่อผนัง')
        })
      ])
    );
  });
});

describe('Retest Round Creation', () => {
  it('creates next round inheriting form and drawing version from round 1', async () => {
    const mockInsert = vi.fn().mockReturnValue({
      select: vi.fn().mockReturnValue({
        single: vi.fn().mockResolvedValue({
          data: { id: 'insp-round-2' },
          error: null
        })
      })
    });

    vi.mocked(supabase.from).mockImplementation((table: string) => {
      if (table === 'qc_inspections') {
        return { insert: mockInsert } as any;
      }
      if (table === 'qc_inspection_answers' || table === 'qc_audit_logs') {
        return { insert: vi.fn().mockResolvedValue({ data: [], error: null }) } as any;
      }
      return {} as any;
    });

    const previousInspection: QCInspection = {
      id: 'insp-round-1',
      project_name: 'The Palm',
      plot_id: 'PLOT-01',
      task_template_id: 'TASK-01',
      task_name: 'งานก่อผนัง',
      round_number: 1,
      inspection_method: 'form_v2',
      form_template_id: 'tmpl-1',
      form_version: 2,
      form_title: 'แบบฟอร์มก่อผนัง',
      drawing_id: 'draw-1',
      drawing_version: 3,
      drawing_title: 'แปลนชั้น 1',
      inspector_name: 'Somchai',
      inspector_role: 'QC',
      document_status: 'rejected',
      inspection_result: 'failed',
      total_items: 5,
      passed_items: 3,
      failed_items: 2,
      na_items: 0
    };

    const previousAnswers: QCInspectionAnswer[] = [
      {
        form_item_id: 'item-1',
        item_code: 'Q01',
        item_text: 'แนวระดับ',
        item_type: 'pass_fail_na',
        is_critical: false,
        status: 'passed'
      },
      {
        form_item_id: 'item-2',
        item_code: 'Q02',
        item_text: 'แนวดิ่ง',
        item_type: 'pass_fail_na',
        is_critical: true,
        status: 'failed',
        remarks: 'เอียง 8 มม.'
      }
    ];

    const result = await createRetestRound({
      previousInspection,
      previousAnswers,
      actorUsername: 'Somchai',
      actorRole: 'QC'
    });

    expect(result.success).toBe(true);
    expect(result.newInspectionId).toBe('insp-round-2');

    // Verify insert payload locked versions and round number
    expect(mockInsert).toHaveBeenCalledWith([
      expect.objectContaining({
        round_number: 2,
        form_version: 2, // Locked from round 1!
        drawing_version: 3, // Locked from round 1!
        previous_inspection_id: 'insp-round-1'
      })
    ]);
  });
});

describe('Reopening Approved Inspection', () => {
  it('blocks reopening if actor is not Admin or Owner', async () => {
    const result = await reopenInspection({
      inspectionId: 'insp-1',
      reason: 'ต้องการตรวจซ้ำเนื่องจากเปลี่ยนช่าง',
      actorUsername: 'ForemanJohn',
      actorRole: 'Foreman'
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('ไม่มีสิทธิ์');
  });

  it('requires a mandatory reason to reopen', async () => {
    const result = await reopenInspection({
      inspectionId: 'insp-1',
      reason: '   ',
      actorUsername: 'AdminUser',
      actorRole: 'Admin'
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('จำเป็นต้องระบุเหตุผล');
  });
});

describe('QC Form Display in Task Chat and Live Feed', () => {
  const sampleInspection: QCInspection = {
    id: 'insp-plot-39',
    project_name: 'ไอลิน 6',
    plot_id: '39',
    task_template_id: 'task-conduit',
    task_name: 'งานเดินท่อร้อยสายไฟ',
    round_number: 1,
    inspection_method: 'form_v2',
    form_version: 1,
    form_title: 'งานร้อยสายไฟ',
    inspector_name: 'QC_SOMCHAI',
    inspector_role: 'QC',
    document_status: 'approved',
    inspection_result: 'passed',
    total_items: 2,
    passed_items: 2,
    failed_items: 0,
    conditional_items: 0,
    na_items: 0,
    photo_urls: ['https://example.com/qc-photo-1.jpg'],
    submitted_at: '2026-11-17T03:00:00.000Z',
    approved_at: '2026-11-17T03:01:00.000Z',
    approved_by: 'QC_SOMCHAI',
    answers: [
      {
        form_item_id: 'item-1',
        item_code: 'E01',
        item_text: 'การยึดกิ๊บจับท่อทุกระยะ 1.5 เมตร',
        item_type: 'pass_fail_na',
        is_critical: true,
        status: 'passed',
        remarks: 'ยึดแน่นหนาครบทุกจุด'
      },
      {
        form_item_id: 'item-2',
        item_code: 'E02',
        item_text: 'ระยะห่างกล่องพักสาย',
        item_type: 'number',
        is_critical: false,
        status: 'passed',
        numeric_value: 120,
        unit: 'ซม.'
      }
    ]
  };

  it('enriches QC task_updates with the recorded QCInspection form data in Task Chat', () => {
    const updates = [
      {
        id: 'upd-1',
        plot_id: '39',
        task_template_id: 'task-conduit',
        user_name: 'ForemanA',
        role: 'Foreman',
        action: 'ส่งตรวจ 100%',
        text_content: 'เดินท่อเสร็จแล้ว',
        progress: 98,
        created_at: '2026-11-17T01:00:00.000Z'
      },
      {
        id: 'upd-2',
        plot_id: '39',
        task_template_id: 'task-conduit',
        user_name: 'QC_SOMCHAI',
        role: 'QC',
        action: 'QC อนุมัติ',
        text_content: 'ผ่านการตรวจ QC แบบฟอร์มใหม่ (งานร้อยสายไฟ v1 - ผ่าน 2/2 ข้อ) [ref:qc_insp_insp-plot-39]',
        progress: 100,
        created_at: '2026-11-17T03:01:00.000Z'
      }
    ];

    const merged = mergeTaskUpdatesWithQCInspections(updates, [sampleInspection], 'งานเดินท่อร้อยสายไฟ');
    expect(merged).toHaveLength(2);
    expect(merged[1].qc_inspection).toBeDefined();
    expect(merged[1].qc_inspection.form_title).toBe('งานร้อยสายไฟ');
    expect(merged[1].qc_inspection.answers).toHaveLength(2);
    expect(merged[1].image_url).toBe('https://example.com/qc-photo-1.jpg');
  });

  it('includes submitted/approved QCInspection in Live Feed with full answers', () => {
    const feed = buildConstructionLiveFeed({
      allUpdatesRecord: [],
      taskTemplates: [{ id: 'task-conduit', task_name: 'งานเดินท่อร้อยสายไฟ' }],
      qcInspections: [sampleInspection]
    });

    expect(feed).toHaveLength(1);
    expect(feed[0].plot_id).toBe('39');
    expect(feed[0].qc_inspection).toBeDefined();
    expect(feed[0].qc_inspection?.answers).toHaveLength(2);
    expect(feed[0].qc_inspection?.answers?.[0].item_text).toBe('การยึดกิ๊บจับท่อทุกระยะ 1.5 เมตร');
  });
});

describe('Save Draft Duplicate Round Protection (uq_qc_inspection_round)', () => {
  const sampleTemplate: any = {
    id: 'tmpl-ceiling',
    title: 'งานฝ้าเพดาน(ยกเว้นห้องน้ำ)',
    version: 1,
    items: [
      {
        id: 'item-5',
        form_template_id: 'tmpl-ceiling',
        item_order: 5,
        item_code: 'Q05',
        item_text: 'ฝ้าภายนอกไม่หย่อน ไม่พริ้ว',
        item_type: 'pass_fail_na',
        is_required: true,
        is_critical: false,
        require_remark_on_fail: true,
        require_photo_on_fail: false
      }
    ]
  };

  const sampleAnswers: QCInspectionAnswer[] = [
    {
      form_item_id: 'item-5',
      item_code: 'Q05',
      item_text: 'ฝ้าภายนอกไม่หย่อน ไม่พริ้ว',
      item_type: 'pass_fail_na',
      is_critical: false,
      status: 'failed',
      remarks: 'ไม่มีรูปฝ้าภายนอก'
    }
  ];

  it('reuses and updates an existing draft row when inspectionId is omitted instead of throwing duplicate key error', async () => {
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const mockUpdate = vi.fn().mockReturnValue({ eq: mockUpdateEq });
    const mockInsert = vi.fn();
    const mockUpsert = vi.fn().mockResolvedValue({ error: null });
    const mockDeleteEq = vi.fn().mockResolvedValue({ error: null });

    vi.mocked(supabase.from).mockImplementation((table: string) => {
      if (table === 'qc_inspections') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { id: 'existing-draft-80', document_status: 'draft' },
                    error: null
                  })
                })
              })
            })
          }),
          update: mockUpdate,
          insert: mockInsert
        } as any;
      }
      if (table === 'qc_inspection_answers') {
        return { upsert: mockUpsert } as any;
      }
      if (table === 'qc_drawing_annotations') {
        return { delete: vi.fn().mockReturnValue({ eq: mockDeleteEq }) } as any;
      }
      return {} as any;
    });

    const result = await saveInspectionDraft({
      projectName: 'ไอลิน6',
      plotId: '80',
      taskTemplateId: 'task-ceiling',
      taskName: 'งานฝ้าเพดานบ้านทั้งหมดยกเว้นห้องน้ำ',
      roundNumber: 1,
      formTemplate: sampleTemplate,
      inspectorName: 'QC1',
      inspectorRole: 'QC',
      answers: sampleAnswers,
      annotations: []
    });

    expect(result.success).toBe(true);
    expect(result.inspectionId).toBe('existing-draft-80');
    expect(mockInsert).not.toHaveBeenCalled();
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 'existing-draft-80');
    expect(mockUpsert).toHaveBeenCalledTimes(1);
  });

  it('recovers gracefully when a concurrent insert hits unique constraint uq_qc_inspection_round (23505)', async () => {
    let lookupCount = 0;
    const mockUpdateEq = vi.fn().mockResolvedValue({ error: null });
    const mockUpsert = vi.fn().mockResolvedValue({ error: null });

    vi.mocked(supabase.from).mockImplementation((table: string) => {
      if (table === 'qc_inspections') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockImplementation(async () => {
                    lookupCount++;
                    // First lookup before insert finds nothing; second lookup after 23505 finds the raced draft
                    if (lookupCount === 1) return { data: null, error: null };
                    return { data: { id: 'raced-draft-80', document_status: 'draft' }, error: null };
                  })
                })
              })
            })
          }),
          insert: vi.fn().mockReturnValue({
            select: vi.fn().mockReturnValue({
              single: vi.fn().mockResolvedValue({
                data: null,
                error: { code: '23505', message: 'duplicate key value violates unique constraint "uq_qc_inspection_round"' }
              })
            })
          }),
          update: vi.fn().mockReturnValue({ eq: mockUpdateEq })
        } as any;
      }
      if (table === 'qc_inspection_answers') {
        return { upsert: mockUpsert } as any;
      }
      if (table === 'qc_drawing_annotations') {
        return { delete: vi.fn().mockReturnValue({ eq: vi.fn().mockResolvedValue({ error: null }) }) } as any;
      }
      return {} as any;
    });

    const result = await saveInspectionDraft({
      projectName: 'ไอลิน6',
      plotId: '80',
      taskTemplateId: 'task-ceiling',
      taskName: 'งานฝ้าเพดานบ้านทั้งหมดยกเว้นห้องน้ำ',
      roundNumber: 1,
      formTemplate: sampleTemplate,
      inspectorName: 'QC1',
      inspectorRole: 'QC',
      answers: sampleAnswers,
      annotations: []
    });

    expect(result.success).toBe(true);
    expect(result.inspectionId).toBe('raced-draft-80');
    expect(mockUpdateEq).toHaveBeenCalledWith('id', 'raced-draft-80');
  });

  it('refuses to overwrite a finalized (non-draft) round and returns a clear Thai message', async () => {
    const mockUpdate = vi.fn();

    vi.mocked(supabase.from).mockImplementation((table: string) => {
      if (table === 'qc_inspections') {
        return {
          select: vi.fn().mockReturnValue({
            eq: vi.fn().mockReturnValue({
              eq: vi.fn().mockReturnValue({
                eq: vi.fn().mockReturnValue({
                  maybeSingle: vi.fn().mockResolvedValue({
                    data: { id: 'finalized-round-1', document_status: 'approved' },
                    error: null
                  })
                })
              })
            })
          }),
          update: mockUpdate
        } as any;
      }
      return {} as any;
    });

    const result = await saveInspectionDraft({
      projectName: 'ไอลิน6',
      plotId: '80',
      taskTemplateId: 'task-ceiling',
      taskName: 'งานฝ้าเพดานบ้านทั้งหมดยกเว้นห้องน้ำ',
      roundNumber: 1,
      formTemplate: sampleTemplate,
      inspectorName: 'QC1',
      inspectorRole: 'QC',
      answers: sampleAnswers,
      annotations: []
    });

    expect(result.success).toBe(false);
    expect(result.error).toContain('ถูกส่งผลแล้ว');
    expect(mockUpdate).not.toHaveBeenCalled();
  });
});


