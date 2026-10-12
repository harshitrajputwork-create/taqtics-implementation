'use server'

import { requireMutation, requireClientOwner, requireSaved } from '@/lib/mutations'
import { requiredText, httpUrl } from '@/lib/validation'
import { revalidatePath } from 'next/cache'
import type { UseCaseExampleAccount } from '@/lib/types'

export async function createUseCaseAction(formData: FormData) {
  const { supabase, user } = await requireMutation('admin')

  requireSaved(await supabase.from('use_cases').insert({
    title:        requiredText(formData.get('title'), 'Use case title', 200),
    description:  (formData.get('description') as string | null)?.trim() || null,
    industry_tag: (formData.get('industry_tag') as string | null) || null,
    link:         httpUrl(formData.get('link'), 'Reference URL'),
    created_by:   user.id,
  }).select('id').single(), 'add the use case')

  revalidatePath('/library')
}

export async function deleteUseCaseAction(id: string) {
  const { supabase, user } = await requireMutation('admin')

  requireSaved(await supabase.from('use_cases').delete().eq('id', id).select('id').single(), 'delete the use case')
  revalidatePath('/library')
}

// Live example accounts (name + account URL) that implementers can point to
// when demoing this use case — shown both in the library and on a matching
// client's Growth tab.
export async function addExampleAccountAction(
  useCaseId: string,
  name: string,
  url: string,
  checklistTitle?: string,
  formId?: string,
) {
  const { supabase } = await requireMutation('admin')
  const accountName = requiredText(name, 'Account name', 200)
  const accountUrl = httpUrl(requiredText(url, 'Account URL'), 'Account URL')!

  const uc = requireSaved<{ example_accounts: UseCaseExampleAccount[] | null }>(await supabase.from('use_cases').select('example_accounts').eq('id', useCaseId).single(), 'load the use case')
  const existing = (uc?.example_accounts as UseCaseExampleAccount[] | null) ?? []
  const entry: UseCaseExampleAccount = { name: accountName, url: accountUrl }
  if (checklistTitle?.trim()) entry.checklistTitle = checklistTitle.trim()
  if (formId?.trim()) entry.formId = formId.trim()
  const next = [...existing.filter((a) => a.name !== name.trim()), entry]

  let update = supabase.from('use_cases').update({ example_accounts: next }).eq('id', useCaseId)
  update = uc.example_accounts === null ? update.is('example_accounts', null) : update.eq('example_accounts', JSON.stringify(uc.example_accounts))
  requireSaved(await update.select('id').single(), 'save the example accounts; refresh if another person changed them')
  revalidatePath('/library')
}

export async function removeExampleAccountAction(useCaseId: string, name: string) {
  const { supabase, user } = await requireMutation('admin')

  const uc = requireSaved<{ example_accounts: UseCaseExampleAccount[] | null }>(await supabase.from('use_cases').select('example_accounts').eq('id', useCaseId).single(), 'load the use case')
  const existing = (uc?.example_accounts as UseCaseExampleAccount[] | null) ?? []
  const next = existing.filter((a) => a.name !== name)

  let update = supabase.from('use_cases').update({ example_accounts: next }).eq('id', useCaseId)
  update = uc.example_accounts === null ? update.is('example_accounts', null) : update.eq('example_accounts', JSON.stringify(uc.example_accounts))
  requireSaved(await update.select('id').single(), 'save the example accounts; refresh if another person changed them')
  revalidatePath('/library')
}

export async function toggleClientUseCaseAction(
  clientId: string,
  useCaseId: string,
  isUsing: boolean
) {
  const session = await requireMutation()
  await requireClientOwner(session, clientId)
  const { supabase } = session

  requireSaved(await supabase.from('client_use_cases').upsert(
    { client_id: clientId, use_case_id: useCaseId, is_using: isUsing, updated_at: new Date().toISOString() },
    { onConflict: 'client_id,use_case_id' }
  ).select('id').single(), 'save the use case selection')

  revalidatePath(`/clients/${clientId}`)
}
