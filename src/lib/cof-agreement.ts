import type { CofAgreement, CofScope } from './cof-types'
import { dateOnly, requiredText } from './validation'
import { assertCofConditionsReady } from './cof-conditions'

/** Records an internal check of the signed COF, not electronic signature verification. */
export function validateSignedCofAgreement(formData: FormData, userId: string, now = new Date()): CofAgreement {
  if (formData.get('cof_origin') !== 'upload') throw new Error('Upload the signed COF before creating the client. A COF generated in Proposal is a draft until signed.')
  if (formData.get('cof_signed_confirmed') !== 'true') throw new Error('Confirm that you have checked the signed COF and that its scope was agreed with the client.')
  const signedOn = dateOnly(formData.get('cof_signed_on'), 'COF signing date', false)!
  if (signedOn > now.toISOString().slice(0, 10)) throw new Error('The COF signing date cannot be in the future.')
  const signerName = requiredText(formData.get('cof_signer_name'), 'Client signer name', 200)
  const rawUrl = requiredText(formData.get('cof_signed_document_url'), 'Signed COF link', 2048)
  let url: URL
  try { url = new URL(rawUrl) } catch { throw new Error('The signed COF link must be a valid HTTPS address.') }
  if (url.protocol !== 'https:' || url.username || url.password || /[\\\u0000-\u0020]/.test(rawUrl)) throw new Error('The signed COF link must use HTTPS and must not contain login credentials or spaces.')
  return { status: 'signed', signedOn, signerName, documentUrl: url.toString(), confirmedBy: userId, confirmedAt: now.toISOString(), method: 'internal_review' }
}

export function validateAgreedScope(scope: CofScope): void {
  if (!scope.reference.trim()) throw new Error('Enter the reference shown on the signed COF.')
  if (!scope.implementationDays) throw new Error('Enter the onboarding period from the signed COF before creating the client.')
  if (!scope.items.some(item => item.included)) throw new Error('Mark at least one row In scope, as in the signed COF.')
  assertCofConditionsReady(scope.conditions)
}
