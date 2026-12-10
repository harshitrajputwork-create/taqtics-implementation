import { createAdminClient } from '@/lib/supabase/admin'
import { NOTE_IMAGE_BUCKET, NOTE_IMAGE_MAX_COUNT, isNoteImagePath } from '@/lib/note-images'

/** Checks screenshots the browser says it uploaded for a note: this account's own paths, no more than 6, each really in storage. */
export async function checkedNoteImages(accountId: string, paths: unknown): Promise<string[]> {
  if (paths == null) return []
  if (!Array.isArray(paths) || paths.some(p => typeof p !== 'string')) throw new Error('Add the screenshots again.')
  const unique = [...new Set(paths as string[])]
  if (unique.length > NOTE_IMAGE_MAX_COUNT) throw new Error(`Add up to ${NOTE_IMAGE_MAX_COUNT} screenshots to one note.`)
  if (!unique.length) return []
  if (unique.some(p => !isNoteImagePath(accountId, p))) throw new Error('Add the screenshots again.')
  const folder = accountId.toLowerCase()
  const bucket = createAdminClient().storage.from(NOTE_IMAGE_BUCKET)
  const found = await Promise.all(unique.map(async p => {
    const name = p.toLowerCase().slice(folder.length + 1)
    const { data, error } = await bucket.list(folder, { search: name, limit: 1 })
    if (error) throw new Error('Could not check the screenshots. Try again.')
    return data?.some(f => f.name === name) ?? false
  }))
  if (found.includes(false)) throw new Error('A screenshot did not finish uploading. Add it again.')
  return unique.map(p => p.toLowerCase())
}

/** Removes a deleted note's screenshots. The note is already gone, so a failure is only logged. */
export async function removeNoteImages(paths: string[] | null | undefined): Promise<void> {
  if (!paths?.length) return
  const { error } = await createAdminClient().storage.from(NOTE_IMAGE_BUCKET).remove(paths)
  if (error) console.error('note images not removed', error.message)
}
