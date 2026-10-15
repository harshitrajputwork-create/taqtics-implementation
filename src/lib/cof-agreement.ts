import type { CofAgreement, CofScope } from './cof-types'
import { assertCofConditionsReady } from './cof-conditions'

/**
 * The uploaded file is the signed COF; this records who confirmed that, and
 * when. It is an internal check, not electronic signature verification.
 */
export function validateSignedCofAgreement(formData: FormData, userId: string, now = new Date()): CofAgreement {
  if (formData.get('cof_origin') !== 'upload') throw new Error('Upload the signed COF before creating the client. A COF generated in Proposal is a draft until signed.')
  if (formData.get('cof_signed_confirmed') !== 'true') throw new Error('Confirm that the uploaded COF is the one signed by the client.')
  return { status: 'signed', confirmedBy: userId, confirmedAt: now.toISOString(), method: 'internal_review' }
}

export function validateAgreedScope(scope: CofScope): void {
  if (!scope.reference.trim()) throw new Error('Enter the reference shown on the signed COF.')
  if (!scope.implementationDays) throw new Error('Enter the onboarding period from the signed COF before creating the client.')
  if (!scope.items.some(item => item.included)) throw new Error('Mark at least one row In scope, as in the signed COF.')
  assertCofConditionsReady(scope.conditions)
}
