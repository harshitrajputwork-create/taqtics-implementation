import type { CofSource } from './cof-types'
import { createAdminClient } from '@/lib/supabase/admin'

// Signed COF files live in a private Storage bucket, one folder per client.
// The file name is the SHA-256 recorded on the client's COF scope, so the
// stored file is always the exact document the client was created from.
export const SIGNED_COF_BUCKET = 'signed-cofs'

export function signedCofExtension(source: Pick<CofSource, 'mimeType' | 'fileName'>): 'pdf' | 'docx' {
  return source.mimeType === 'application/pdf' || /\.pdf$/i.test(source.fileName) ? 'pdf' : 'docx'
}

export function signedCofPath(clientId: string, source: Pick<CofSource, 'sha256' | 'mimeType' | 'fileName'>): string {
  return `${clientId}/${source.sha256}.${signedCofExtension(source)}`
}

export const SIGNED_COF_CONTENT_TYPES = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
} as const

export async function sha256Hex(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer())
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * Stores the signed file under the client's folder. Users cannot write to the bucket, so
 * the stored bytes are always ones the server hashed against the client's recorded SHA-256.
 * The caller has already checked that the user may change this client.
 */
export async function storeSignedCof(clientId: string, source: Pick<CofSource, 'sha256' | 'mimeType' | 'fileName'>, file: Blob): Promise<void> {
  if (await sha256Hex(file) !== source.sha256) throw new Error(`This is not the COF this client was created from (${source.fileName}). Choose that exact file.`)
  const path = signedCofPath(clientId, source)
  if (!/^[0-9a-f-]{36}\/[0-9a-f]{64}\.(pdf|docx)$/.test(path)) throw new Error('Could not store the signed COF. Try again.')
  const { error } = await createAdminClient().storage.from(SIGNED_COF_BUCKET).upload(path, file, { contentType: SIGNED_COF_CONTENT_TYPES[signedCofExtension(source)], upsert: false })
  if (error && !/already exists|duplicate/i.test(error.message)) { console.error(error.message); throw new Error('Could not store the signed COF. Try again.') }
}
