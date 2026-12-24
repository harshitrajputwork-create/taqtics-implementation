import { randomUUID } from 'node:crypto'
import type { NextRequest } from 'next/server'
import { ONBOARDING_BUCKET, ONBOARDING_MAX_FILES, fileError, openLink, readBody, reply } from '@/lib/onboarding-client'

/**
 * Keeps an original file. { name, size } gives a one-time address the browser sends the file to directly (it can be
 * far larger than a request here may be); { done: id } then lists it for the team, once it has really landed.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const found = await openLink((await params).token)
  if ('refused' in found) return found.refused
  const { link, db } = found
  const bucket = db.storage.from(ONBOARDING_BUCKET)
  const body = await readBody(request)
  if (typeof body?.done === 'string') {
    if (!/^[0-9a-f-]{36}$/.test(body.done)) return reply({ error: 'Add the file again.' }, 400)
    const { data: stored, error } = await bucket.list(link.id, { search: body.done, limit: 1 })
    if (error || !stored?.length) return reply({ error: 'The upload did not finish.' }, 503)
    const { data, error: saveError } = await db.from('onboarding_files').update({ stored: true }).eq('id', body.done).eq('link_id', link.id).select('id').maybeSingle()
    if (saveError || !data) return reply({ error: 'Try again.' }, 503)
    return reply({ ok: true })
  }
  const problem = fileError(body?.name, body?.size)
  if (problem) return reply({ error: problem }, 400)
  const { count, error: countError } = await db.from('onboarding_files').select('id', { count: 'exact', head: true }).eq('link_id', link.id)
  if (countError) return reply({ error: 'Try again.' }, 503)
  if ((count ?? 0) >= ONBOARDING_MAX_FILES) return reply({ error: 'This link has too many files. Send it to your Taqtics contact.' }, 400)
  const id = randomUUID()
  const { error } = await db.from('onboarding_files').insert({ id, link_id: link.id, name: body!.name, size: body!.size })
  const signed = error ? null : await bucket.createSignedUploadUrl(`${link.id}/${id}`)
  if (error || !signed?.data) { console.error('onboarding file', error?.message ?? signed?.error?.message); return reply({ error: 'Try again.' }, 503) }
  return reply({ id, url: signed.data.signedUrl })
}
