import { IS_DEV_BYPASS } from '@/lib/dev-mock'
import { requireMutation } from '@/lib/mutations'
import { parseCofFile } from '@/lib/cof-parser'
import { COF_UPLOAD_SIZE_ERROR, MAX_COF_UPLOAD_BYTES, validateCofUploadSize } from '@/lib/cof-upload'

export const runtime = 'nodejs'
export const maxDuration = 60

export async function POST(request: Request) {
  try {
    // Preview permits reading a user-selected document, but never database writes.
    if (!IS_DEV_BYPASS) await requireMutation()
    const origin = request.headers.get('origin')
    // Next's development URL can use localhost while the browser uses 127.0.0.1.
    // Compare the browser origin with the actual request Host, not the bind address.
    if (origin && new URL(origin).host !== (request.headers.get('host') || new URL(request.url).host)) return Response.json({ error: 'Open the import from this workspace.' }, { status: 403 })
    if (Number(request.headers.get('content-length') || 0) > MAX_COF_UPLOAD_BYTES + 100_000) return Response.json({ error: COF_UPLOAD_SIZE_ERROR }, { status: 413 })
    const form = await request.formData()
    const file = form.get('file')
    if (!(file instanceof File)) return Response.json({ error: 'Choose a COF file to upload.' }, { status: 400 })
    if (file.size > MAX_COF_UPLOAD_BYTES) return Response.json({ error: COF_UPLOAD_SIZE_ERROR }, { status: 413 })
    validateCofUploadSize(file)
    const result = await parseCofFile(file, form.get('origin') === 'proposal' ? 'proposal' : 'upload')
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'The COF could not be read. Try a fresh export.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }
}
