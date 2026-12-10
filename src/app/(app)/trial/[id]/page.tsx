import { getSessionUser } from '@/lib/supabase/server'
import { redirect, notFound } from 'next/navigation'
import Link from 'next/link'
import { after } from 'next/server'
import { pushPendingNotes } from '@/lib/hubspot-sync'
import { ArrowLeft } from 'lucide-react'
import ScrollToHashHighlight from '@/components/ScrollToHashHighlight'
import TrialDetailClient from './TrialDetailClient'
import { readDemoCredentials } from '@/lib/validation'
import type { SentEmailRow } from '@/components/email/SentEmails'
import type { TrialAccount, ClientNoteEntry, ConfigOption, Profile, TrialUseCase, TrialContact } from '@/lib/types'

import { recordTitle } from '@/lib/page-title'
import { gmailNotice } from '@/lib/gmail'
import { taqticsSubdomain } from '@/lib/submissions'
import { webhookUrl } from '@/lib/submission-webhook'
import type { LiveSubmissions, RecentSubmission, UnclaimedForm } from './TrialSubmissions'
import type { SubmissionStats } from '@/lib/types'
import type { SupabaseClient } from '@supabase/supabase-js'

/** Live submissions for the trial page. Empty (never an error) when the webhook tables can't be read. */
async function liveSubmissions(supabase: SupabaseClient, trialId: string, trialUrl: string | null, member: boolean): Promise<LiveSubmissions> {
  const subdomain = taqticsSubdomain(trialUrl)
  const empty: LiveSubmissions = { subdomain, sharedWith: 0, stats: null, recent: [], unclaimed: [], webhookUrl: null }
  if (!subdomain) return empty
  try {
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString()
    const [{ data: urls }, { data: stats }, { data: recent }, { data: forms }] = await Promise.all([
      supabase.from('trial_accounts').select('id, trial_url').ilike('trial_url', `%${subdomain}.taqtics.co%`),
      supabase.from('trial_submission_stats').select('*').eq('trial_account_id', trialId).maybeSingle(),
      supabase.from('trial_submissions').select('id, process_title, form_id, store_name, user_name, compliance, received_at, internal').eq('trial_account_id', trialId).order('received_at', { ascending: false }).limit(8),
      supabase.from('account_submission_forms').select('form_id, process_title, submissions, last_at').eq('subdomain', subdomain).eq('claimed', false).gte('last_at', since).order('last_at', { ascending: false }).limit(20),
    ])
    const sharedWith = ((urls ?? []) as { id: string; trial_url: string | null }[]).filter(t => t.id !== trialId && taqticsSubdomain(t.trial_url) === subdomain).length
    return {
      subdomain, sharedWith,
      stats: (stats as SubmissionStats | null) ?? null,
      recent: (recent ?? []) as RecentSubmission[],
      unclaimed: sharedWith ? (forms ?? []) as UnclaimedForm[] : [],
      webhookUrl: member ? webhookUrl(subdomain) : null,
    }
  } catch (e) {
    console.error('live submissions', e instanceof Error ? e.message : e)
    return empty
  }
}

export function generateMetadata({ params }: { params: Promise<{ id: string }> }) {
  return params.then(({ id }) => recordTitle('trial_accounts', id))
}

export default async function TrialDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ gmail?: string; reason?: string }> }) {
  const { id } = await params
  const { gmail, reason } = await searchParams
  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')

  const [{ data: trial, error: trialError }, { data: login, error: loginError }, { data: notesRows, error: notesError }, { data: opts, error: optionsError }, { data: members, error: membersError }, { data: me, error: profileError }, { data: uc, error: useCasesError }, { data: contacts, error: contactsError }, { data: sentRows, error: sentError }] = await Promise.all([
    supabase.from('trial_accounts').select('*, owner:profiles!owner_id(id, full_name, email, role), flagger:profiles!flagged_by(full_name, email), milestones:trial_milestones(trial_account_id, milestone, done_on, done_by, done_by_name)').eq('id', id).maybeSingle(),
    // Visitors get no row: demo passwords are readable only by members and admins.
    supabase.from('trial_credentials').select('credentials').eq('trial_account_id', id).maybeSingle(),
    supabase.from('client_notes').select('*').eq('trial_account_id', id).order('created_at', { ascending: false }),
    supabase.from('config_options').select('*').order('sort_order'),
    supabase.from('profiles').select('id, full_name, email, role').in('role', ['admin', 'member']).order('full_name'),
    supabase.from('profiles').select('role').eq('id', user.id).single(),
    supabase.from('trial_use_cases').select('*').eq('trial_account_id', id).order('position').order('created_at'),
    supabase.from('trial_contacts').select('*').eq('trial_account_id', id).order('sort_order'),
    // Visitors get no Emails tab. shortcut: the newest 50; bodies load when a row is opened.
    supabase.from('sent_emails').select('id, subject, to_name, to_email, cc_emails, gmail_thread_id, sender_email, attachment_names, status, error, hubspot_status, created_at, sent_at, sender:profiles!sender_id(full_name, email)').eq('trial_id', id).order('created_at', { ascending: false }).limit(50),
  ])
  // Until the email migration is applied, missing trial_contacts and sent_emails tables read as empty.
  if (trialError || loginError || notesError || optionsError || membersError || profileError || useCasesError
    || (contactsError && !['42P01', 'PGRST205'].includes(contactsError.code)) || (sentError && !['42P01', 'PGRST205'].includes(sentError.code))) throw new Error('Could not load this trial account. Try again.')

  if (!trial) notFound()
  // Retries any note HubSpot missed; visitors only read, so their views don't trigger sends.
  if (me?.role !== 'visitor' && trial.hubspot_deal_id) after(() => pushPendingNotes({ kind: 'trial', id }))

  const typedTrial = trial as TrialAccount
  const live = await liveSubmissions(supabase, id, typedTrial.trial_url, me?.role === 'admin' || me?.role === 'member')
  const notes = (notesRows ?? []) as ClientNoteEntry[]
  const configOptions = (opts ?? []) as ConfigOption[]
  const notice = gmailNotice(gmail, reason, user.email ?? '')

  return (
    <div className="tracker-page p-4 sm:p-6 lg:p-8 w-full">
      <ScrollToHashHighlight />
      <Link href="/trial" className="flex items-center gap-1 text-sm text-gray-500 hover:text-gray-700 mb-5 w-fit">
        <ArrowLeft aria-hidden="true" className="w-4 h-4" />
        Free trials
      </Link>
      {notice && <p role="status" className={`mb-4 text-sm ${notice.ok ? 'text-green-700' : 'text-red-600'}`}>{notice.text}</p>}

      <TrialDetailClient
        trial={typedTrial}
        credentials={me?.role === 'visitor' ? null : readDemoCredentials(login?.credentials)}
        notes={notes}
        useCases={(uc ?? []) as TrialUseCase[]}
        contacts={(contacts ?? []) as TrialContact[]}
        emails={me?.role === 'visitor' ? undefined : (sentRows ?? []) as unknown as SentEmailRow[]}
        currentUserId={user.id}
        configOptions={configOptions}
        members={(members ?? []) as Profile[]}
        isAdmin={me?.role === 'admin'}
        isVisitor={me?.role === 'visitor'}
        live={live}
      />
    </div>
  )
}
