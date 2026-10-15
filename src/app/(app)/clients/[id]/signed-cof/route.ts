import type { NextRequest } from 'next/server'
import { getSessionUser } from '@/lib/supabase/server'
import { IS_DEV_BYPASS } from '@/lib/dev-mock'
import type { ClientScopeRecord } from '@/lib/cof-types'
import { SIGNED_COF_BUCKET, SIGNED_COF_CONTENT_TYPES, signedCofExtension, signedCofPath } from '@/lib/signed-cof'

/**
 * Streams a client's signed COF through the app, so it opens inside the client
 * page without a public or pre-signed link. Storage and scope access rules
 * apply as the signed-in user. ?download=1 saves the file instead.
 */
export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  if (IS_DEV_BYPASS) return new Response('Signed COF files are not available in the sample preview.', { status: 404 })
  const { id } = await params
  const { supabase, user } = await getSessionUser()
  if (!user) return new Response('Sign in to view this file.', { status: 401 })

  const { data } = await supabase.from('client_scope').select('source').eq('client_id', id).maybeSingle()
  const source = (data as Pick<ClientScopeRecord, 'source'> | null)?.source
  if (!source?.sha256) return new Response('This client has no signed COF.', { status: 404 })

  const { data: file, error } = await supabase.storage.from(SIGNED_COF_BUCKET).download(signedCofPath(id, source))
  if (error || !file) return new Response('The signed COF has not been stored for this client.', { status: 404 })

  const extension = signedCofExtension(source)
  // Word files cannot be shown by the browser, so they always download.
  const disposition = extension === 'pdf' && !request.nextUrl.searchParams.has('download') ? 'inline' : 'attachment'
  const name = source.fileName || `signed-cof.${extension}`
  const asciiName = name.replace(/[^\x20-\x7e]|["\\]/g, '_')
  return new Response(file, {
    headers: {
      'Content-Type': SIGNED_COF_CONTENT_TYPES[extension],
      'Content-Disposition': `${disposition}; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(name)}`,
      'Cache-Control': 'private, no-store',
    },
  })
}
