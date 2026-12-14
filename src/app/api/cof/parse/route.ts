import { requireMutation } from '@/lib/mutations'
import { parseCofFile, readCofDetails, readInvoiceDetails } from '@/lib/cof-parser'
import { COF_UPLOAD_SIZE_ERROR, MAX_COF_UPLOAD_BYTES, validateCofUploadSize } from '@/lib/cof-upload'

export const runtime = 'nodejs'
export const maxDuration = 60

// Content-Length is optional (chunked uploads), so count the bytes actually received.
async function limitedFormData(request: Request, limit: number): Promise<FormData | null> {
  if (!request.body) return request.formData()
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let size = 0
  for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
    size += chunk.value.byteLength
    if (size > limit) {
      await reader.cancel()
      return null
    }
    chunks.push(chunk.value)
  }
  return new Response(new Blob(chunks as BlobPart[]), { headers: { 'content-type': request.headers.get('content-type') ?? '' } }).formData()
}

export async function POST(request: Request) {
  try {
    await requireMutation()
    const origin = request.headers.get('origin')
    // Next's development URL can use localhost while the browser uses 127.0.0.1.
    // Compare the browser origin with the actual request Host, not the bind address.
    if (origin && new URL(origin).host !== (request.headers.get('host') || new URL(request.url).host)) return Response.json({ error: 'Open the import from this workspace.' }, { status: 403 })
    if (Number(request.headers.get('content-length') || 0) > MAX_COF_UPLOAD_BYTES + 100_000) return Response.json({ error: COF_UPLOAD_SIZE_ERROR }, { status: 413 })
    const form = await limitedFormData(request, MAX_COF_UPLOAD_BYTES + 100_000)
    if (!form) return Response.json({ error: COF_UPLOAD_SIZE_ERROR }, { status: 413 })
    const file = form.get('file')
    if (!(file instanceof File)) return Response.json({ error: 'Choose a COF file to upload.' }, { status: 400 })
    if (file.size > MAX_COF_UPLOAD_BYTES) return Response.json({ error: COF_UPLOAD_SIZE_ERROR }, { status: 413 })
    validateCofUploadSize(file)
    // "Add an implementation" only prefills account details, so an older COF without a scope sheet still works.
    if (form.get('mode') === 'invoice') return Response.json(await readInvoiceDetails(file), { headers: { 'Cache-Control': 'no-store' } })
    if (form.get('mode') === 'details') return Response.json(await readCofDetails(file), { headers: { 'Cache-Control': 'no-store' } })
    const result = await parseCofFile(file, form.get('origin') === 'proposal' ? 'proposal' : 'upload')
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } })
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : 'The COF could not be read. Try a fresh export.' }, { status: 400, headers: { 'Cache-Control': 'no-store' } })
  }
}
