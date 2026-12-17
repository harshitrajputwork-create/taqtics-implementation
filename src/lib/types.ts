export type Role = 'admin' | 'member' | 'visitor'
export type ClientStatus = 'on_track' | 'at_risk' | 'blocked_on_client' | 'handed_over'
export type StepStatus = 'not_started' | 'in_progress' | 'done'
export type DeviationCause = 'client_caused' | 'internal' | 'other'

export interface Profile {
  id: string
  email: string
  full_name: string | null
  avatar_url: string | null
  role: Role
  created_at: string
}

export interface Invitation {
  id: string
  email: string
  role: Role
  invited_by: string | null
  accepted: boolean
  created_at: string
}

export interface Client {
  id: string
  name: string
  industry: string | null
  company_size: string | null
  owner_id: string | null
  status: ClientStatus
  status_override: ClientStatus | null
  kickoff_date: string | null
  handover_date: string | null
  handed_over_to_kam: string | null
  is_handed_over: boolean
  notes: string | null
  last_activity_at: string | null
  created_at: string
  created_by: string | null
  ticket_size: string | null
  sales_spoc: string | null
  country: string | null
  modules: string[] | null
  account_url: string | null
  billing_type: string | null
  /** Which Taqtics operations group the account is in; picks the password the store-count job signs in with. */
  operations_group?: string | null
  stores_subscribed?: number | null
  mrr_usd?: number | null
  /** Onboarding period in days (30 unless set). */
  onboarding_period_days?: number | null
  /** The planned start; kickoff_date is the actual start (Day 1). */
  tentative_start?: string | null
  rollout?: 'single' | 'phased'
  /** Registered company name from the COF (Part A); finance knows the account by this. */
  business_name?: string | null
  cof_number?: string | null
  payment_reference?: string | null
  /** Customer Success Manager the account is handed to. */
  csm_name?: string | null
  /** Set by hand; otherwise the status follows the plan. */
  hold_status?: 'on_hold' | 'cancelled' | null
  markers?: ClientMarker[]
  phases?: ClientPhase[]
  /** A red flag raised for the morning scrum, with the blocker in a short comment. Anyone in the workspace can set or clear it. */
  flagged?: boolean
  flag_note?: string | null
  hubspot_deal_id?: string | null
  /** The account's Slack thread (a message link): mentions are posted there, replies come back as notes. */
  slack_thread_url?: string | null
  hubspot_auto_match?: boolean
  flagged_at?: string | null
  flagged_by?: string | null
  flagger?: { full_name: string | null; email: string } | null
  owner?: Profile | null
  plan_steps?: PlanStep[]
}

export type TrialStatus = 'Active' | 'Completed' | 'Stalled' | 'Converted' | 'Lost' | 'Closed - Won' | 'Closed - Lost'

export type TrialSentiment = 'happy' | 'neutral' | 'unhappy'

export type ClientMarkerKey = 'paid' | 'requested' | 'received' | 'configured' | 'approved' | 'trained' | 'adopted' | 'onboarded' | 'handed_over'

/** A ticked implementation marker. */
export interface ClientMarker {
  client_id: string
  /** Set on a phased account's phase markers; null for the account itself. */
  phase_id?: string | null
  marker: ClientMarkerKey
  done_on: string
  done_by: string | null
  done_by_name: string | null
}

/** One phase of a phased roll-out: its own stores, products, MRR, SPOC, dates and go-live. */
export interface ClientPhase {
  id: string
  client_id: string
  position: number
  name: string
  adds: 'stores' | 'products' | 'stores_products'
  scope_label: string | null
  additional_stores: number | null
  modules: string[]
  mrr_usd: number | null
  owner_id: string | null
  tentative_start: string | null
  actual_start: string | null
  onboarding_period_days: number
  go_live_date: string | null
  created_at: string
  owner?: { full_name: string | null; email: string } | null
}

export type ScopeRowType = 'locations' | 'user_ids' | 'checklists' | 'audits' | 'vm_audits' | 'forms' | 'workflows' | 'issue_types' | 'assets' | 'training' | 'noticeboard' | 'reports' | 'other'

/** One row of the agreed scope: what was agreed and what has been delivered. */
export interface ClientScopeRow {
  id: string
  client_id: string
  phase_id: string | null
  position: number
  label: string
  row_type: ScopeRowType
  agreed: number | null
  delivered: number | null
  status: 'planned' | 'in_progress' | 'delivered' | 'dropped'
  is_extra: boolean
  notes: string | null
}

export interface ClientDocument {
  id: string
  client_id: string
  phase_id?: string | null
  doc_type: string
  reference: string
  signed_on: string
  title: string | null
  /** A link, or null when the document is an uploaded file. */
  url: string | null
  /** The uploaded file in the client-documents bucket, when there is one. */
  file_path?: string | null
  file_name?: string | null
  file_size?: number | null
  file_type?: string | null
  created_by: string | null
  created_by_name: string | null
  created_at: string
}

export interface ClientDateChange {
  id: string
  client_id: string
  phase_id?: string | null
  field: 'go_live' | 'start' | 'tentative_start' | 'onboarding_period'
  old_value: string | null
  new_value: string | null
  reason: string
  changed_by_name: string | null
  changed_at: string
}

export type TrialMilestoneKey = 'configured' | 'trained' | 'used' | 'catch_up' | 'closure_call' | 'ended'

/** A ticked milestone box: when it was done and who ticked it. */
export interface TrialMilestone {
  trial_account_id: string
  milestone: TrialMilestoneKey
  done_on: string
  done_by: string | null
  done_by_name: string | null
}

export type UseCaseStatus = 'to_build' | 'configured' | 'shared' | 'in_use' | 'dropped'

export interface TrialUseCase {
  id: string
  trial_account_id: string
  position: number
  title: string
  module: string | null
  form_id: string | null
  assigned_to: string | null
  status: UseCaseStatus
  details: string | null
}

export interface DemoCredential {
  id: string
  password: string
  // Values for any custom columns added beyond ID + password, keyed by
  // column name — e.g. {"Store": "Angadi HQ"}.
  extra?: Record<string, string>
}

/** Live submissions counted for a trial (Taqtics webhook). Today is India time. */
export interface SubmissionStats {
  total: number
  today: number
  week: number
  last_at: string | null
  forms: number
  avg_compliance: number | null
}

export interface TrialAccount {
  /** Live submission counts, joined in by the page; absent until the webhook has sent any. */
  submissions?: SubmissionStats | null
  /** Use cases with a Form ID (list page only); null when it couldn't be read. */
  form_id_count?: number | null
  id: string
  name: string
  trial_url: string | null
  sales_spoc: string | null
  country: string | null
  company_size: string | null
  /** Sector, from the same list as clients' industry. */
  industry?: string | null
  modules: string[] | null
  use_case_notes: string | null
  /** The sales team's remark, mainly once the trial is Completed and the client is deciding. */
  sales_remark?: string | null
  /** Why the trial was lost, written when it is marked Lost. */
  lost_reason?: string | null
  /** How the client felt about the trial, picked when it is marked Completed. */
  client_sentiment?: TrialSentiment | null
  /** A red flag raised for the morning scrum, with the blocker in a short comment. Anyone in the workspace can set or clear it. */
  flagged?: boolean
  flag_note?: string | null
  slack_thread_url?: string | null
  hubspot_deal_id?: string | null
  hubspot_auto_match?: boolean
  flagged_at?: string | null
  flagged_by?: string | null
  flagger?: { full_name: string | null; email: string } | null
  demo_credential_columns: string[] | null
  stores_in_trial?: number | null
  total_stores?: number | null
  /** Expected monthly value in USD; the ticket size follows it. */
  mrr_usd?: number | null
  /** Planned length in days (5 unless set). The planned end is the start date plus this. */
  trial_period_days?: number | null
  milestones?: TrialMilestone[]
  status: TrialStatus
  trial_start_date: string | null
  trial_end_date: string | null
  owner_id: string | null
  converted_client_id: string | null
  created_by: string | null
  created_at: string
  owner?: Profile | null
}

export interface ConfigOption {
  id: string
  config_key: string
  label: string
  sort_order: number
  hubspot_owner_id?: string | null
  created_at: string
}

export interface PlanStep {
  id: string
  client_id: string
  step_name: string
  ideated_day_range: string
  step_order: number
  description: string | null
  scope_item_ids?: string[]
  status: StepStatus
  real_date_completed: string | null
  notes: string | null
  notes_client_visible: boolean
  created_at: string
}

export interface DeviationLogEntry {
  id: string
  client_id: string
  author_id: string | null
  note: string
  cause: DeviationCause | null
  client_visible: boolean
  created_at: string
  author?: Profile | null
}

export interface RolloutConfirmation {
  id: string
  client_id: string
  confirmed_date: string
  set_by: string | null
  notes: string | null
  created_at: string
  set_by_profile?: Profile | null
}

export interface UseCaseExampleAccount {
  name: string
  url: string
  // The exact checklist/audit inside that account demoing this use case —
  // opening the account URL still lands on its homepage (no deep-link URL
  // scheme is known), so these tell the implementer what to search for.
  checklistTitle?: string
  formId?: string
}

export interface UseCase {
  id: string
  title: string
  description: string | null
  industry_tag: string | null
  link: string | null
  example_accounts: UseCaseExampleAccount[] | null
  created_by: string | null
  created_at: string
}

export interface ClientUseCase {
  id: string
  client_id: string
  use_case_id: string
  is_using: boolean
  updated_at: string
  use_case?: UseCase
}

/** A client's store count on one snapshot date (the 1st or 15th), recorded by scripts/store-counts.cjs. */
export interface StoreCount {
  client_id: string
  snapshot_date: string
  functional: number
  non_functional: number
  total: number
}

export interface ClientSpoc {
  id: string
  client_id: string
  name: string
  email: string | null
  department: string | null
  phone?: string | null
  notes: string | null
  sort_order: number
  created_at: string
}

export interface PersonalNote {
  id: string
  client_id: string
  user_id: string
  content: string
  updated_at: string
}

export interface ActivityEntry {
  id: string
  client_id: string
  user_id: string | null
  user_name: string | null
  action: string
  detail: string | null
  created_at: string
}

export type NotificationType = 'mention' | 'reminder'

export interface AppNotification {
  id: string
  recipient_id: string
  actor_id: string | null
  actor_name: string | null
  type: NotificationType
  client_id: string | null
  trial_account_id: string | null
  client_name: string | null
  context: string | null
  preview: string | null
  link_path: string
  is_read: boolean
  created_at: string
}

export interface ClientNoteEntry {
  id: string
  client_id: string | null
  trial_account_id: string | null
  /** Null for a reply in Slack by someone without a tracker login. */
  author_id: string | null
  author_name: string | null
  content: string
  is_personal: boolean
  deadline: string | null
  deadline_done: boolean
  mentioned_ids: string[]
  spoke_with: string | null
  /** Who wrote it: the sales or the implementation team. */
  note_team?: 'sales' | 'impl' | null
  note_kind?: 'note' | 'meeting' | 'call' | 'email' | null
  /** A blocker note raised the account's flag; it is resolved when the flag is cleared. */
  is_blocker?: boolean
  blocker_resolved_at?: string | null
  hubspot_note_id?: string | null
  hubspot_sending_at?: string | null
  /** Screenshots on the note, opened through /notes/{id}/images/{n}. */
  image_paths?: string[]
  /** Set on a reply copied from the account's Slack thread ({channel}/{ts}) and its link. */
  slack_message?: string | null
  slack_url?: string | null
  created_at: string
}

export interface UpcomingReminder {
  id: string
  label: string
  clientName: string | null
  deadline: string
  linkPath: string
  overdue: boolean
}

export type TaskPriority = 'Low' | 'Medium' | 'High' | 'Urgent'
export type TaskStatus = 'open' | 'done'

export interface PlannerTask {
  id: string
  user_id: string
  team: string | null
  person: string | null
  client_id: string | null
  trial_account_id: string | null
  account_name: string | null
  task: string
  priority: TaskPriority
  deadline: string | null
  status: TaskStatus
  sort_order: number
  created_at: string
  client_name?: string | null
}

export interface EmailTemplate {
  id: string
  name: string
  subject: string
  body_html: string
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export interface EmailTemplateFile {
  id: string
  template_id: string
  name: string
  path: string
  size: number
  content_type: string
  created_at: string
}

export interface TrialContact {
  id: string
  trial_account_id: string
  name: string
  email: string | null
  department: string | null
  phone: string | null
  notes: string | null
  sort_order: number
  created_at: string
}

export interface SentEmail {
  id: string
  client_id: string | null
  trial_id: string | null
  sender_id: string | null
  sender_email: string
  to_name: string | null
  to_email: string
  subject: string
  body_html: string
  template_id: string | null
  template_name: string | null
  attachment_names: string[]
  cc_emails: string[]
  gmail_thread_id: string | null
  status: 'sending' | 'sent' | 'failed'
  error: string | null
  gmail_message_id: string | null
  hubspot_email_id: string | null
  hubspot_status: 'logged' | 'failed' | 'not_linked' | null
  created_at: string
  sent_at: string | null
}

export type GmailStatus = { configured: boolean; connected: boolean; email: string | null; canReadThreads: boolean }
