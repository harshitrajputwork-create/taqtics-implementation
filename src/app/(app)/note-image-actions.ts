'use server'

import { randomUUID } from 'node:crypto'
import { actionError, requireMutation } from '@/lib/mutations'
import { createAdminClient } from '@/lib/supabase/admin'
import { NOTE_IMAGE_BUCKET, NOTE_IMAGE_MAX_BYTES, NOTE_IMAGE_TOO_BIG, NOTE_IMAGE_WRONG_TYPE, noteImagePath } from '@/lib/note-images'

/**
 * Step 1 of adding a screenshot to a note: a one-time link the browser sends the image to
 * directly. The note's save checks the upload landed before it keeps the path.
 */
export async function noteImageUploadUrlAction(kind: 'client' | 'trial', accountId: string, contentType: string, size: number): Promise<{ path: string; token: string } | { error: string }> {
  try {
    const { supabase } = await requireMutation()
    if (kind !== 'client' && kind !== 'trial') throw new Error('Unknown account type.')
    if (!Number.isInteger(size) || size <= 0) throw new Error('That image is empty.')
    if (size > NOTE_IMAGE_MAX_BYTES) throw new Error(NOTE_IMAGE_TOO_BIG)
    const { data: account } = await supabase.from(kind === 'client' ? 'clients' : 'trial_accounts').select('id').eq('id', accountId).maybeSingle()
    if (!account) throw new Error('This account could not be found. Refresh and try again.')
    const path = noteImagePath(account.id, randomUUID(), contentType)
    if (!path) throw new Error(NOTE_IMAGE_WRONG_TYPE)
    const { data, error } = await createAdminClient().storage.from(NOTE_IMAGE_BUCKET).createSignedUploadUrl(path)
    if (error || !data) throw new Error('Could not start the upload. Try again.')
    return { path: data.path, token: data.token }
  } catch (error) { return actionError(error) }
}
