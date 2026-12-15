export interface Project {
  id: string;
  name: string;
  created_at: string;
  plotCount: number;
  progress: number;
}

export interface HouseType {
  id: string;
  type_name: string;
  memo?: string;
  floor_count?: number | null; // 1 = Single storey, 2 = Two storeys, null = Unspecified
  is_infrastructure?: boolean;
  visual_config?: Record<string, any>;
  created_at: string;
}

export interface TaskTemplate {
  id: string;
  house_type_id: string;
  task_name: string;
  task_order: number;
  cost: number;
  require_qc?: boolean;
  created_at: string;
}

export interface Plot {
  id: string;
  plot_name?: string;
  project_name: string;
  house_type_id: string;
  foreman_name?: string;
  foreman?: string;
  sale_status?: string;
  paused_for_sale_at?: string;
  is_completed: boolean;
  progress: number;
  has_customer: boolean;
  type?: string;
  overview_image_url?: string;
  created_at: string;
  house_types?: { type_name: string; floor_count?: number | null; is_infrastructure?: boolean };
  // Admin Document Updates
  permit_date?: string;
  registration_date?: string;
  water_meter_date?: string;
  electric_meter_date?: string;
  permit_status?: string;
  registration_status?: string;
  water_meter_status?: string;
  electric_meter_status?: string;
  water_meter_image_url?: string;
  water_meter_installed_date?: string;
  water_meter_meter_no?: string;
  electric_meter_image_url?: string;
  electric_meter_installed_date?: string;
  electric_meter_meter_no?: string;
  // Project Planner Baseline & Scoring
  baseline_planned_start?: string;
  baseline_planned_end?: string;
  baseline_locked_at?: string;
  baseline_locked_by?: string;
  schedule_delay_revisions?: number;
  schedule_planning_score?: number;
  handover_notes?: string;
  // Construction Foreman Tracking & Handoff
  foreman_assigned_at?: string;
  previous_foreman_name?: string;
  foreman_handoff_at?: string;
  foreman_handoff_reason?: string;
}

export interface PlotScheduleRevision {
  id: string;
  plot_id: string;
  revised_by: string;
  previous_planned_end: string;
  new_planned_end: string;
  diff_days: number;
  previous_score: number;
  new_score: number;
  reason?: string;
  is_exempted?: boolean;
  exempted_by?: string;
  exempted_at?: string;
  created_at: string;
}

export interface Contractor {
  id: string | number;
  name: string;
  phone?: string;
  is_legacy?: boolean;
  status?: 'pending_contract' | 'active' | 'inactive';
  primary_work_type_id?: string | null;
  current_employer_id?: string | null;
  notes?: string | null;
  created_at: string;
}

export interface User {
  id: string;
  username: string;
  role: string;
  last_seen_at?: string;
  created_at: string;
}

export interface PlotTaskAssignment {
  id: string;
  plot_id: string;
  task_template_id: string;
  task_name: string;
  contractor_name?: string;
  contractor_phone?: string;
  foreman_name?: string;
  current_progress: number;
  actual_start_date?: string;
  actual_end_date?: string;
  created_at: string;
}

export interface PlotForemanHandover {
  id: string;
  plot_id: string;
  from_foreman?: string;
  to_foreman: string;
  handoff_mode?: 'takeover' | 'reassign_all';
  reason?: string;
  completed_tasks_count?: number;
  transferred_tasks_count?: number;
  transferred_task_ids?: string[];
  frozen_task_ids?: string[];
  created_by?: string;
  created_at: string;
}

export interface PlotTaskSchedule {
  id: string;
  plot_id: string;
  task_template_id: string;
  planned_start: string;
  planned_end: string;
  created_at: string;
}

export interface TaskUpdate {
  id: string;
  plot_id: string;
  task_template_id: string;
  progress: number;
  action: string;
  role: string;
  user_name: string;
  text_content: string;
  created_at: string;
  updated_by?: string;
  images?: string[];
  [key: string]: any; // Allows dynamically accessing extra fields
}

export interface Defect {
  id: string;
  plot_id: string;
  task_id: string;
  description: string;
  status: string;
  reported_by: string;
  created_at: string;
  updated_at: string;
  image_url?: string;
  images?: string[];
  resolved_by?: string;
}

export interface Notification {
  id: string;
  target_user?: string;
  target_role?: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
  plot_id?: string;
  task_template_id?: string;
}

export interface MaterialRequest {
  id: string;
  plot_id: string;
  task_template_id: string;
  item_name: string;
  quantity: number;
  status: string;
  requested_by?: string;
  created_at: string;
}
