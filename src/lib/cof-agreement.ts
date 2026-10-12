import type { CofAgreement, CofScope } from './cof-types'
import { isSpecified, isTrainingExcluded } from './cof-plan'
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
  if (!scope.implementationDays) throw new Error('The signed COF must state the implementation period before the client can be created.')
  const pending = scope.modules.filter(module => module.inScope === 'confirm' && (module.id !== 'other' || module.label !== 'Other Module / Product' || isAgreedValue(module.notes)))
  if (pending.length) throw new Error(`Resolve the agreed scope for ${pending.map(module => module.label).join(', ')} before creating the client.`)
  if (!scope.modules.some(module => module.inScope === 'yes')) throw new Error('Select at least one product included in the signed COF.')
  const requiredQuantities: Record<string, string> = { tasks: 'checklistTemplates', audits: 'auditTemplates', issues: 'issueCategories' }
  for (const module of scope.modules) {
    const key = requiredQuantities[module.id]
    if (!key) continue
    const quantity = scope.volumes.find(volume => volume.key === key)?.quantity ?? ''
    if (module.inScope === 'yes' && !isAgreedValue(quantity)) throw new Error(`Enter the agreed quantity for ${module.label} from the signed COF.`)
    if (module.inScope !== 'yes' && isAgreedValue(quantity)) throw new Error(`${module.label} has an agreed quantity but is not included. Correct the scope to match the signed COF.`)
  }
  const batches = scope.training.batches.trim()
  const excluded = isTrainingExcluded(batches)
  if (!excluded && !isAgreedValue(batches)) throw new Error('Enter the agreed number of training batches, or 0 if training is excluded.')
  if (!excluded && (!isAgreedValue(scope.training.audience) || !isAgreedValue(scope.training.languages))) throw new Error('Enter the agreed training audience and languages from the signed COF.')
  assertCofConditionsReady(scope.conditions)
}

function isAgreedValue(value: string): boolean {
  return isSpecified(value) && !/^(?:tbd|tbc|unknown|to confirm|pending|not specified|not stated)(?:\b.*)?$/i.test(value.trim())
}
