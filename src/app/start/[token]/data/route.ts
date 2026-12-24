import type { NextRequest } from 'next/server'
import { ONBOARDING_MAX_ANSWERS, cleanLists, isAnswers, openLink, readBody, reply } from '@/lib/onboarding-client'

type Params = { params: Promise<{ token: string }> }

/** What the page needs to start: the company, its modules and the saved answers. */
export async function GET(request: NextRequest, { params }: Params) {
  const found = await openLink((await params).token)
  if ('refused' in found) return found.refused
  const { link, db } = found
  const { data, error } = await db.from('onboarding_answers').select('data').eq('link_id', link.id).maybeSingle()
  // Never start blank over answers that exist but could not be read.
  if (error) { console.error('onboarding answers', error.message); return reply({ error: 'Try again.' }, 500) }
  if (!link.opened_at && !request.nextUrl.searchParams.has('team')) {
    const { error: openError } = await db.from('onboarding_links').update({ opened_at: new Date().toISOString() }).eq('id', link.id).is('opened_at', null)
    if (openError) console.error('onboarding opened_at', openError.message)
  }
  return reply({ company: link.company, modules: link.modules, version: link.version, submitted_at: link.submitted_at, answers: data?.data ?? null })
}

/** Saves the whole page. 409 means someone else saved since this page loaded. */
export async function POST(request: NextRequest, { params }: Params) {
  const { token } = await params
  const found = await openLink(token)
  if ('refused' in found) return found.refused
  const body = await readBody(request)
  if (!body || !Number.isInteger(body.version) || !isAnswers(body.answers)) return reply({ error: 'The answers could not be read.' }, 400)
  if (body.answers.length > ONBOARDING_MAX_ANSWERS) return reply({ error: 'This is too much to save.' }, 413)
  const { data: version, error } = await found.db.rpc('save_onboarding_answers', {
    p_token: token, p_version: body.version, p_data: body.answers, p_lists: cleanLists(body.lists), p_submit: body.submit === true,
  })
  if (error) { console.error('onboarding save', error.message); return reply({ error: 'Try again.' }, 500) }
  return typeof version === 'number' ? reply({ version }) : reply({ error: 'Someone else changed this page.' }, 409)
}
