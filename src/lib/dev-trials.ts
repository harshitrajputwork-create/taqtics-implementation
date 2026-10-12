import { MOCK_PROFILE } from './dev-mock'
import type { ClientNoteEntry, TrialAccount } from './types'

// Shared sample records for the local design preview. They are never persisted.
export const MOCK_TRIALS: TrialAccount[] = [{
  id: 'demo-trial-1',
  name: 'Sample trial account',
  trial_url: null,
  sales_spoc: 'Ritik',
  country: 'India',
  company_size: 'Medium',
  modules: ['Tasks & Checklists'],
  use_case_notes: 'Review the store opening checklist and assign follow-up tasks to the store manager.',
  demo_credentials: [],
  demo_credential_columns: [],
  status: 'Active',
  trial_start_date: '2026-10-05',
  trial_end_date: '2026-10-19',
  owner_id: MOCK_PROFILE.id,
  owner: MOCK_PROFILE,
  converted_client_id: null,
  created_by: MOCK_PROFILE.id,
  created_at: '2026-10-05T09:00:00Z',
}]

export const MOCK_TRIAL_NOTES: ClientNoteEntry[] = [{
  id: 'demo-trial-note-1', client_id: null, trial_account_id: 'demo-trial-1',
  author_id: MOCK_PROFILE.id, author_name: MOCK_PROFILE.full_name,
  content: 'The sample checklist is ready for review. Confirm the trial scope at the next team check-in.',
  is_personal: false, deadline: '2026-10-15', deadline_done: false,
  mentioned_ids: [], spoke_with: null, created_at: '2026-10-08T10:00:00Z',
}]
