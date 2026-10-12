export type ScopeSelection = 'yes' | 'no' | 'confirm'

export interface CofConditions {
  version: 1
  feeBeforeKickoff: boolean
  startOnFeeReceipt: boolean
  dependencies: { id: string; label: string }[]
  lateSubmissionPolicy: 'professional_support_no_extension' | 'review_required'
  exclusions: string[]
  goLiveReportRequired: boolean
  clauses: {
    fee: string
    dependencies: string
    lateSubmissions: string
    exclusions: string
    goLiveReport: string
    changeControl: string
  }
}

export interface CofScope {
  version: 1
  reference: string
  client: { name: string; country: string; accountUrl: string; salesSpoc: string }
  implementationDays: number | null
  contacts: { clientSpoc: string; projectManager: string }
  modules: { id: string; label: string; inScope: ScopeSelection; notes: string }[]
  volumes: { key: string; label: string; quantity: string; notes: string }[]
  training: { audience: string; batches: string; languages: string; notes: string }
  /** Optional only for snapshots imported before workflow conditions were captured. */
  conditions?: CofConditions
}

export interface CofAgreement {
  status: 'signed'
  signedOn: string
  signerName: string
  documentUrl: string
  confirmedBy: string
  confirmedAt: string
  method: 'internal_review'
}

export interface CofSource {
  kind: 'upload' | 'proposal'
  fileName: string
  mimeType: string
  sha256: string
  annexure: string
  excerpt: string
  proposalId?: string
  agreement?: CofAgreement
}

export interface CofPlanStep {
  step_name: string
  description: string
  ideated_day_range: string
  step_order: number
  scope_item_ids: string[]
}

export interface CofImportResult {
  scope: CofScope
  source: CofSource
  warnings: string[]
  plan: CofPlanStep[]
}

export interface ClientScopeRecord {
  client_id: string
  source: CofSource
  scope: CofScope
  warnings: string[]
  imported_by: string
  imported_at: string
}
