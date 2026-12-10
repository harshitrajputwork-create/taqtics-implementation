// Screenshots on notes: the private bucket, the image types it takes, and the path checks shared
// by the note box, the server actions and the image route.

export const NOTE_IMAGE_BUCKET = 'note-images'
export const NOTE_IMAGE_MAX_BYTES = 10 * 1024 * 1024
export const NOTE_IMAGE_MAX_COUNT = 6
export const NOTE_IMAGE_TOO_BIG = 'That image is over 10 MB. Paste a smaller screenshot.'
export const NOTE_IMAGE_WRONG_TYPE = 'Add a PNG, JPG, WebP or GIF image.'

export const NOTE_IMAGE_EXTENSIONS: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}
export const NOTE_IMAGE_ACCEPT = Object.keys(NOTE_IMAGE_EXTENSIONS).join(',')

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

/** Storage path: {account id}/{random id}.{ext}. Null for a type notes don't take. */
export function noteImagePath(accountId: string, uploadId: string, contentType: string): string | null {
  const ext = NOTE_IMAGE_EXTENSIONS[contentType]
  return ext ? `${accountId.toLowerCase()}/${uploadId.toLowerCase()}.${ext}` : null
}

/** True only for a path made by noteImagePath for this account (the database checks the same). */
export function isNoteImagePath(accountId: string, path: string): boolean {
  return new RegExp(`^${UUID}/${UUID}\\.(png|jpg|webp|gif)$`, 'i').test(path) && path.toLowerCase().startsWith(`${accountId.toLowerCase()}/`)
}

/** Where a note's image opens: the app route checks the note can be read, then sends a short-lived link. */
export const noteImageHref = (noteId: string, index: number) => `/notes/${noteId}/images/${index}`
