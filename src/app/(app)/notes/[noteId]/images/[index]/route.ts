import type { NextRequest } from 'next/server'
import { getSessionUser } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { NOTE_IMAGE_BUCKET } from '@/lib/note-images'

/**
 * Opens a screenshot on a note. The note is read as the signed-in user, so the notes' own read
 * rule applies (a private note's images stay with its author); then the browser is sent to a
 * short-lived private link, which it may reuse for a few minutes.
 */
export async function GET(_request: NextRequest, { params }: { params: Promise<{ noteId: string; index: string }> }) {
  const { noteId, index } = await params
  const { supabase, user } = await getSessionUser()
  if (!user) return new Response('Sign in to view this image.', { status: 401 })
  const n = Number(index)
  if (!/^[0-9a-f-]{36}$/i.test(noteId) || !Number.isInteger(n) || n < 0 || n > 5) return new Response('This image could not be found.', { status: 404 })

  const { data: note } = await supabase.from('client_notes').select('image_paths').eq('id', noteId).maybeSingle()
  const path = (note?.image_paths as string[] | undefined)?.[n]
  if (!path) return new Response('This image could not be found.', { status: 404 })

  const { data, error } = await createAdminClient().storage.from(NOTE_IMAGE_BUCKET).createSignedUrl(path, 600)
  if (error || !data?.signedUrl) return new Response('The image could not be opened. Try again.', { status: 502 })
  return new Response(null, { status: 302, headers: { Location: data.signedUrl, 'Cache-Control': 'private, max-age=300' } })
}
