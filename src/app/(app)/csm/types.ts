import type { AccountForm, BulkForm, IcuStepForm, SavePlanForm } from '@/lib/csm'
import type { AdjustmentForm, CountForm, InvoiceForm, LineForm } from '@/lib/csm-billing'
import type { PlatformUpload } from '@/lib/csm-platform'
import type { CountEmailForm, CountEmailRow, CsmTenantRow, OpsTenantCount, TenantForm } from '@/lib/csm-counts'

export type CsmResult = { error?: string }
/** Every save the CSM workspace can make; the live page and the local preview each pass their own. */
export type CsmActions = {
  saveAccount: (input: AccountForm) => Promise<CsmResult>
  saveLine: (input: LineForm) => Promise<CsmResult>
  saveCount: (input: CountForm) => Promise<CsmResult>
  saveInvoice: (input: InvoiceForm) => Promise<CsmResult>
  saveAdjustment: (input: AdjustmentForm) => Promise<CsmResult>
  saveSavePlan: (input: SavePlanForm) => Promise<CsmResult>
  saveIcuStep: (input: IcuStepForm) => Promise<CsmResult>
  bulkUpdateAccounts: (input: BulkForm) => Promise<CsmResult>
  savePlatformDays: (input: PlatformUpload) => Promise<CsmResult>
  saveTenants: (input: TenantForm) => Promise<CsmResult>
  saveCountEmail: (input: CountEmailForm) => Promise<CsmResult>
  sendCountEmail: (input: CountEmailForm) => Promise<CsmResult>
}

/** Store counts from the operations portal and the emails to finance built from them. */
export type StoreCountData = {
  counts: OpsTenantCount[]
  tenants: CsmTenantRow[]
  emails: CountEmailRow[]
  /** The mailbox the email is sent from; null when the app's email settings are missing. */
  sender: string | null
}
