import { notFound, redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/supabase/server'
import { gmailStatusAction } from '../email-actions'
import type { EmailTemplate, EmailTemplateFile } from '@/lib/types'
import TemplatesClient, { type TemplateRow } from './TemplatesClient'

export const metadata = { title: 'Templates' }

/** The Gmail callback lands here with ?gmail=connected or ?gmail=error&reason=<code>. */
function gmailNotice(gmail: string | undefined, reason: string | undefined, email: string) {
  if (gmail === 'connected') return { ok: true, text: 'Gmail connected.' }
  if (gmail !== 'error') return null
  if (reason === 'mismatch') return { ok: false, text: `Connect the Google account you sign in with (${email}).` }
  if (reason === 'not_configured') return { ok: false, text: "Gmail sending isn't set up yet." }
  return { ok: false, text: 'Could not connect Gmail. Try again.' }
}

export default async function TemplatesPage({ searchParams }: { searchParams: Promise<{ gmail?: string; reason?: string }> }) {
  const { supabase, user } = await getSessionUser()
  if (!user) redirect('/login')
  const { data: profile, error: profileError } = await supabase.from('profiles').select('role').eq('id', user.id).maybeSingle()
  if (profileError) throw new Error('Could not check access to templates. Try again.')
  if (!profile || profile.role === 'visitor') notFound()

  const [{ gmail, reason }, templatesRes, gmailStatus] = await Promise.all([
    searchParams,
    supabase.from('email_templates').select('*, editor:profiles!updated_by(full_name, email), files:email_template_files(*)').order('updated_at', { ascending: false }),
    gmailStatusAction(),
  ])
  if (templatesRes.error) throw new Error('Could not load templates. Try again.')
  const templates = (templatesRes.data ?? []) as (EmailTemplate & { editor: { full_name: string | null; email: string } | null; files: EmailTemplateFile[] })[]

  return (
    <div className="tracker-page p-3 sm:p-4 lg:p-6 w-full max-w-5xl">
      <TemplatesClient
        templates={templates.map((t): TemplateRow => ({ ...t, editorName: t.editor?.full_name ?? t.editor?.email ?? null }))}
        gmail={gmailStatus}
        notice={gmailNotice(gmail, reason, user.email ?? '')}
      />
    </div>
  )
}
