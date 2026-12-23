export type UUID = string;

export interface Organization {
  id: UUID;
  name: string;
  slug: string;
  country?: string | null;
  settings?: Record<string, unknown>;
  role?: string | null;
}

export interface Project {
  id: UUID;
  organization_id: UUID;
  name: string;
  code: string;
  description?: string | null;
  status: string;
  contract_value?: string | null;
  currency?: string;
  client_name?: string | null;
  location?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  target_completion?: string | null;
  contractor_name?: string | null;
  consultant_name?: string | null;
  contract_type?: string | null;
  retention_percent?: string | null;
  vat_percent?: string | null;
  created_at: string;
}

export interface User {
  id: UUID;
  email: string;
  full_name: string;
  title?: string | null;
  is_platform_admin: boolean;
  created_at: string;
}

export interface MeResponse {
  user: User;
  organizations: Organization[];
  platform?: Record<string, unknown>;
}

export interface Agent {
  id: UUID;
  project_id: UUID;
  kind: "personal" | "specialist";
  name: string;
  purpose?: string | null;
  status: string;
  state?: string;
  template_key?: string | null;
  owner_user_id?: UUID | null;
  specialty?: string | null;
  model?: string | null;
  created_at: string;
  stats?: Record<string, unknown>;
}

export interface AgentTemplate {
  id: UUID;
  key: string;
  name: string;
  description: string;
  category: string;
  capabilities?: string[];
}

export interface AgentTask {
  id: UUID;
  project_id: UUID;
  agent_id: UUID;
  type: string;
  status: string;
  priority: number;
  depth: number;
  parent_task_id?: UUID | null;
  error?: string | null;
  payload?: Record<string, unknown>;
  result_summary?: string;
  created_at: string;
  started_at?: string | null;
  finished_at?: string | null;
}

export interface Message {
  id: UUID;
  role: "user" | "assistant" | "system" | "tool";
  content: string;
  created_at: string;
  citations?: Citation[];
  mode?: string;
}

export interface Citation {
  document_id?: UUID;
  filename?: string;
  page_number?: number | null;
  snippet?: string;
  score?: number;
}

export interface DashboardResponse {
  project: Project;
  counts: Record<string, number>;
  money: Record<string, string>;
  agents: Agent[];
  my_tasks: AgentTask[];
  approvals: Record<string, unknown>;
  payments?: Record<string, unknown>;
  risks?: Record<string, unknown>[];
  recent_events?: TimelineEvent[];
}

export interface TimelineEvent {
  id: UUID;
  event_type: string;
  occurred_at: string;
  summary?: string;
  actor_user_id?: UUID | null;
  actor_agent_id?: UUID | null;
  record_type?: string | null;
  record_id?: string | null;
  approval_status?: string | null;
  metadata?: Record<string, unknown>;
  evidence?: unknown[];
}

export interface Notification {
  id: UUID;
  title: string;
  body?: string;
  type: string;
  read: boolean;
  project_id?: UUID | null;
  link?: string | null;
  created_at: string;
}

export interface BoqItem {
  id: UUID;
  item_code: string;
  description: string;
  unit: string;
  original_quantity: string;
  rate: string;
  revised_quantity?: string;
  amount?: string;
  category?: string | null;
  discipline?: string | null;
  revision?: number;
  pending_adjustments?: number;
}

export interface ApprovalRequest {
  id: UUID;
  request_type: string;
  title: string;
  description?: string;
  status: string;
  current_step: number;
  current_step_name?: string | null;
  requester_user_id?: UUID | null;
  can_review: boolean;
  record_version: number;
  created_at: string;
  chain?: { step_order: number; name: string; role_required: string }[];
  decisions?: {
    step_order: number;
    reviewer_user_id: UUID;
    reviewer_role: string;
    outcome: string;
    comment?: string;
    decided_at: string;
  }[];
  proposed_values?: Record<string, unknown>;
  previous_values?: Record<string, unknown>;
  evidence?: unknown[];
}

export interface DocumentRecord {
  id: UUID;
  filename: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  category: string;
  status: string;
  current_version: number;
  capability_notes?: string | null;
  created_at: string;
  uploaded_by?: UUID;
  duplicate_of?: UUID | null;
}

export interface SearchHit {
  document_id: UUID;
  filename?: string;
  page_number?: number | null;
  snippet?: string;
  score?: number;
  chunk_id?: UUID;
  category?: string;
}

export interface OfficeState {
  project: Pick<Project, "id" | "name" | "code">;
  agents: Agent[];
  stats?: Record<string, unknown>;
  generated_at: string;
}
