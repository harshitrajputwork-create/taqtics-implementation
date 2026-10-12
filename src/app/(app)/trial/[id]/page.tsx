import { getSessionUser } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import { ArrowLeft } from 'lucide-react'
import ScrollToHashHighlight from '@/components/ScrollToHashHighlight'
import TrialDetailClient from './TrialDetailClient'
import { IS_DEV_BYPASS, MOCK_PROFILE, MOCK_MEMBERS } from '@/lib/dev-mock'
import { MOCK_TRIALS, MOCK_TRIAL_NOTES } from '@/lib/dev-trials'
import { MOCK_CONFIG_OPTIONS } from '@/lib/dev-config'
import type { TrialAccount, ClientNoteEntry, ConfigOption, Profile } from '@/lib/types'

export default async function TrialDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  if (IS_DEV_BYPASS) {
    const trial = MOCK_TRIALS.find(trial => trial.id === id)
    if (!trial) notFound()
    return (
      <div className="tracker-page tracker-page--7xl p-4 sm:p-6 lg:p-8 w-full">
        <ScrollToHashHighlight />
        <Link href="/trial" className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-5 w-fit"><ArrowLeft aria-hidden="true" className="w-4 h-4" />Free trials</Link>
        <TrialDetailClient trial={trial} notes={MOCK_TRIAL_NOTES.filter(note => note.trial_account_id === id)} currentUserId={MOCK_PROFILE.id} configOptions={MOCK_CONFIG_OPTIONS} members={MOCK_MEMBERS} isAdmin isVisitor={false} />
      </div>
    )
  }

  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')

  const [{ data: trial, error: trialError }, { data: notesRows, error: notesError }, { data: opts, error: optionsError }, { data: members, error: membersError }, { data: me, error: profileError }] = await Promise.all([
    supabase.from('trial_accounts').select('*, owner:profiles!owner_id(id, full_name, email, role)').eq('id', id).maybeSingle(),
    supabase.from('client_notes').select('*').eq('trial_account_id', id).order('created_at', { ascending: false }),
    supabase.from('config_options').select('*').order('sort_order'),
    supabase.from('profiles').select('id, full_name, email, role').in('role', ['admin', 'member']).order('full_name'),
    supabase.from('profiles').select('role').eq('id', user.id).single(),
  ])
  if (trialError || notesError || optionsError || membersError || profileError) throw new Error('Could not load this trial account. Try again.')

  if (!trial) notFound()

  const typedTrial = trial as TrialAccount
  const notes = (notesRows ?? []) as ClientNoteEntry[]
  const configOptions = (opts ?? []) as ConfigOption[]

  return (
    <div className="tracker-page tracker-page--7xl p-4 sm:p-6 lg:p-8 w-full">
      <ScrollToHashHighlight />
      <Link href="/trial" className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-5 w-fit">
        <ArrowLeft aria-hidden="true" className="w-4 h-4" />
        Free Trial
      </Link>

      <TrialDetailClient
        trial={typedTrial}
        notes={notes}
        currentUserId={user.id}
        configOptions={configOptions}
        members={(members ?? []) as Profile[]}
        isAdmin={me?.role === 'admin'}
        isVisitor={me?.role === 'visitor'}
      />
    </div>
  )
}
