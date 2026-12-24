import { redirect } from 'next/navigation'
import { getSessionUser } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { ONBOARDING_BUCKET } from '@/lib/onboarding-client'

/** Downloads a client's original file. The row is read as the signed-in user, so only members and admins get one. */
export async function GET(_: Request, { params }: { params: Promise<{ fileId: string }> }) {
  const { fileId } = await params
  const { supabase, user } = await getSessionUser()
  if (!user) return new Response('Sign in to open this file.', { status: 401 })
  const { data: file } = await supabase.from('onboarding_files').select('id, link_id, name').eq('id', fileId).eq('stored', true).maybeSingle()
  if (!file) return new Response('This file could not be found.', { status: 404 })
  // Always a download, never shown on our own address: the file comes from outside.
  const { data, error } = await createAdminClient().storage.from(ONBOARDING_BUCKET).createSignedUrl(`${file.link_id}/${file.id}`, 60, { download: file.name })
  if (error || !data) return new Response('This file could not be opened. Try again.', { status: 502 })
  redirect(data.signedUrl)
}
