export interface CofConditions {
  version: 1
  feeBeforeKickoff: boolean
  startOnFeeReceipt: boolean
  dependencies: { id: string; label: string }[]
  /** 'not_in_cof': the COF (November 2026 template) has no late-inputs rule, so nothing moves to Professional Support. */
  lateSubmissionPolicy: 'professional_support_no_extension' | 'not_in_cof' | 'review_required'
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

/** The four headings of the "Modules, Features & Add-ons in Scope" table. */
export type ScopeGroup = 'general' | 'modules' | 'product_addons' | 'platform_addons'

/** One row of the scope table. Quantity is blank when the COF shows a dash. */
export interface ScopeItem {
  id: string
  group: ScopeGroup
  label: string
  included: boolean
  quantity: string
}

export interface CofScope {
  version: 2
  reference: string
  client: { name: string; country: string; accountUrl: string; salesSpoc: string }
  implementationDays: number | null
  contacts: { clientSpoc: string; projectManager: string }
  items: ScopeItem[]
  conditions: CofConditions
}

export interface CofAgreement {
  status: 'signed'
  /** Recorded on clients created before the upload itself served as the signed copy. */
  signedOn?: string
  signerName?: string
  documentUrl?: string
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

/** The client's contact person as read from the COF, for the Client Contacts list. */
export interface CofContact {
  name: string
  department: string
  email: string
  phone: string
}

export interface CofImportResult {
  scope: CofScope
  source: CofSource
  warnings: string[]
  plan: CofPlanStep[]
  contact?: CofContact | null
}

export interface ClientScopeRecord {
  client_id: string
  source: CofSource
  scope: CofScope
  warnings: string[]
  imported_by: string
  imported_at: string
}
