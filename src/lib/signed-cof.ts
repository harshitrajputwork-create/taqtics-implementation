import type { CofSource } from './cof-types'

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

type StorageClient = { storage: { from(bucket: string): { upload(path: string, body: Blob, options: { contentType: string; upsert: boolean }): PromiseLike<{ error: { message: string } | null }> } } }

/** Stores the signed file under the client's folder. The caller has already checked its SHA-256. */
export async function storeSignedCof(supabase: StorageClient, clientId: string, source: Pick<CofSource, 'sha256' | 'mimeType' | 'fileName'>, file: Blob): Promise<void> {
  const { error } = await supabase.storage.from(SIGNED_COF_BUCKET).upload(signedCofPath(clientId, source), file, { contentType: SIGNED_COF_CONTENT_TYPES[signedCofExtension(source)], upsert: false })
  if (error && !/already exists|duplicate/i.test(error.message)) { console.error(error.message); throw new Error('Could not store the signed COF. Try again.') }
}
