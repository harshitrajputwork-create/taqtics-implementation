export const AUDIT_ACTIONS = [
  { id: 'create', label: 'Added' },
  { id: 'update', label: 'Changed' },
  { id: 'delete', label: 'Deleted' },
  { id: 'sign_in', label: 'Sign-ins' },
] as const

// Areas match the first argument of each audit trigger in the database.
export const AUDIT_AREAS = [
  { id: 'clients', label: 'Clients' },
  { id: 'plan', label: 'Plan tasks' },
  { id: 'onboarding', label: 'Onboarding' },
  { id: 'notes', label: 'Notes' },
  { id: 'trials', label: 'Trials' },
  { id: 'team', label: 'Team' },
  { id: 'settings', label: 'Settings' },
] as const

const FIELD_LABELS: Record<string, string> = {
  owner_id: 'owner', kickoff_date: 'kickoff', ideated_day_range: 'days', step_name: 'name', real_date_completed: 'completed on',
  is_handed_over: 'handed over', status_override: 'status override', kam_name: 'account manager', fee_received_on: 'fee received on',
  deadline: 'due date', deadline_done: 'due date done', is_personal: 'personal', account_url: 'account URL', tz_offset: 'timezone',
}

export function fieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? key.replace(/_id$/, '').replace(/_/g, ' ')
}

export function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—'
  if (typeof value === 'boolean') return value ? 'yes' : 'no'
  if (Array.isArray(value)) return value.length ? value.join(', ') : '—'
  return String(value)
}
