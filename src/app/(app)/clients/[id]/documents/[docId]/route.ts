import type { NextRequest } from 'next/server'
import { getSessionUser } from '@/lib/supabase/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { DOCUMENT_BUCKET, opensInBrowser } from '@/lib/client-documents'

/**
 * Opens an uploaded signed document. The document is read as the signed-in user (so the
 * documents' own read rule applies), then the browser is sent to a one-minute private link.
 * PDFs and images open in the browser; other files, or ?download=1, download.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string; docId: string }> }) {
  const { id, docId } = await params
  const { supabase, user } = await getSessionUser()
  if (!user) return new Response('Sign in to view this file.', { status: 401 })

  const { data: doc } = await supabase.from('client_documents').select('file_path, file_name, file_type, url').eq('id', docId).eq('client_id', id).maybeSingle()
  if (!doc) return new Response('This document could not be found.', { status: 404 })
  if (!doc.file_path) return doc.url ? Response.redirect(doc.url, 302) : new Response('This document has no file.', { status: 404 })

  const download = !opensInBrowser(doc.file_type) || request.nextUrl.searchParams.has('download')
  const { data, error } = await createAdminClient().storage.from(DOCUMENT_BUCKET)
    .createSignedUrl(doc.file_path, 60, download ? { download: doc.file_name || true } : undefined)
  if (error || !data?.signedUrl) return new Response('The file could not be opened. Try again.', { status: 502 })
  return new Response(null, { status: 302, headers: { Location: data.signedUrl, 'Cache-Control': 'private, no-store' } })
}
