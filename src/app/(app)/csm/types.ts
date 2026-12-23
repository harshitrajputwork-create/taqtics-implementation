import type { AccountForm, BulkForm, IcuStepForm, SavePlanForm } from '@/lib/csm'
import type { AdjustmentForm, CountForm, InvoiceForm, LineForm } from '@/lib/csm-billing'
import type { PlatformUpload } from '@/lib/csm-platform'
import type { CountEmailForm, CountEmailRow, CsmTenantRow, OpsStoreChange, OpsTenantCount, PortalAccount, PortalLinkForm, PortalStore, StoreListForm, TenantForm } from '@/lib/csm-counts'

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
  savePortalLinks: (input: PortalLinkForm) => Promise<CsmResult>
  fetchPortalNow: () => Promise<CsmResult>
  /** Reads a portal URL's store names on a count day (nothing is changed). */
  loadStoreList: (input: StoreListForm) => Promise<{ stores?: PortalStore[]; error?: string }>
}

/** Store counts from the operations portal and the emails to finance built from them. */
export type StoreCountData = {
  counts: OpsTenantCount[]
  tenants: CsmTenantRow[]
  emails: CountEmailRow[]
  /** The mailbox the email is sent from; null when the app's email settings are missing. */
  sender: string | null
  /** The book's accounts linked to each portal URL. */
  linked: PortalAccount[]
  /** Whether "Fetch now" is set up (the app can start the store-count job). */
  canFetch: boolean
  /** Stores added, deleted or switched on the portal, by day. */
  changes: OpsStoreChange[]
}
