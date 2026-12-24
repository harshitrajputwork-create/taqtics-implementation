import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/supabase/server'
import type { KnownCompany, OnboardingLink } from '@/lib/onboarding'
import OnboardingWorkspace from './OnboardingWorkspace'
import { createLinkAction, setLinkClosedAction } from './actions'

export const metadata = { title: 'Onboarding workspace' }

type LinkRow = Omit<OnboardingLink, 'files'> & { onboarding_files: { id: string; name: string; added_at: string; stored: boolean }[] }

export default async function OnboardingPage() {
  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')
  const [profile, links, clients, trials] = await Promise.all([
    supabase.from('profiles').select('role').eq('id', user.id).maybeSingle(),
    supabase.from('onboarding_links').select('id, token, company, client_id, trial_id, sent_to, modules, created_by_name, created_at, opened_at, saved_at, submitted_at, closed_at, lists, onboarding_files(id, name, added_at, stored)').order('created_at', { ascending: false }).limit(1000),
    supabase.from('clients').select('id, name').order('name'),
    supabase.from('trial_accounts').select('id, name, converted_client_id').order('name'),
  ])
  for (const [name, res] of Object.entries({ links, clients, trials })) if (res.error) console.error('onboarding', name, res.error.message)
  // Clients' links give access by themselves, so visitors do not see them.
  const canEdit = profile.data?.role === 'admin' || profile.data?.role === 'member'
  const converted = new Map((trials.data ?? []).filter(t => t.converted_client_id).map(t => [t.id, t.converted_client_id as string]))
  const companies: KnownCompany[] = [
    ...(clients.data ?? []).map(c => ({ id: c.id, name: c.name, kind: 'client' as const })),
    ...(trials.data ?? []).filter(t => !t.converted_client_id).map(t => ({ id: t.id, name: t.name, kind: 'trial' as const })),
  ]
  const rows: OnboardingLink[] = ((links.data ?? []) as unknown as LinkRow[]).map(({ onboarding_files, ...l }) => ({
    ...l,
    // A trial that became a client since its link was made.
    ...(l.trial_id && converted.has(l.trial_id) ? { client_id: converted.get(l.trial_id)!, trial_id: null } : {}),
    files: onboarding_files.filter(f => f.stored).map(({ id, name, added_at }) => ({ id, name, added_at })).sort((a, b) => a.added_at.localeCompare(b.added_at)),
  }))
  const notice = !canEdit ? 'Only members and admins can see client links.' : links.error ? 'The links could not be loaded. Refresh the page; if this stays, the database update for this page has not been applied yet.' : undefined
  return (
    <div className="tracker-page p-3 sm:p-4 lg:p-6 w-full">
      <OnboardingWorkspace links={rows} companies={companies} now={Date.now()} actions={canEdit && !links.error ? { createLink: createLinkAction, setClosed: setLinkClosedAction } : null} notice={notice} />
    </div>
  )
}
