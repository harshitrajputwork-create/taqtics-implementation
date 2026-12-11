import { after, NextResponse, type NextRequest } from 'next/server'
import { createAdminClient } from '@/lib/supabase/admin'
import { handleMcpMessage, hashMcpToken, TOKEN_PREFIX, type McpUser } from '@/lib/tracker-mcp'

export const dynamic = 'force-dynamic'
export const maxDuration = 30

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL || 'https://implementation.taqtics.in').replace(/\/$/, '')
const unauthorized = (message: string) => NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32001, message } }, { status: 401, headers: { 'WWW-Authenticate': 'Bearer realm="taqtics-tracker"' } })

/** The token's owner, if the token is live and they are still a member or admin. */
async function userFor(request: NextRequest): Promise<McpUser | null> {
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
  if (!token?.startsWith(TOKEN_PREFIX) || token.length > 200) return null
  const db = createAdminClient()
  const { data } = await db.from('mcp_tokens').select('id, revoked_at, profile:profiles!user_id(id, full_name, email, role)').eq('token_hash', hashMcpToken(token)).maybeSingle()
  const row = data as { id: string; revoked_at: string | null; profile: { id: string; full_name: string | null; email: string; role: string } | null } | null
  if (!row || row.revoked_at || !row.profile || !['admin', 'member'].includes(row.profile.role)) return null
  after(async () => { await db.from('mcp_tokens').update({ last_used_at: new Date().toISOString() }).eq('id', row.id) })
  return { id: row.profile.id, name: row.profile.full_name || row.profile.email, role: row.profile.role as McpUser['role'] }
}

/** MCP over HTTP (JSON replies, no streaming). Personal access tokens are made in Settings → Connect Claude. */
export async function POST(request: NextRequest) {
  let user: McpUser | null
  try { user = await userFor(request) } catch { return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32603, message: 'The tracker is not configured for MCP.' } }, { status: 500 }) }
  if (!user) return unauthorized('Missing, revoked or unknown tracker token. Make one in Settings → Connect Claude.')

  let body: unknown
  try { body = await request.json() } catch { return NextResponse.json({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }, { status: 400 }) }
  const ctx = { db: createAdminClient(), user, appUrl: appUrl() }
  const batch = Array.isArray(body)
  const messages: unknown[] = batch ? (body as unknown[]).slice(0, 20) : [body]
  const replies = (await Promise.all(messages.map(m => handleMcpMessage(m as never, ctx)))).filter(r => r !== null)
  if (!replies.length) return new NextResponse(null, { status: 202 })
  return NextResponse.json(batch ? replies : replies[0])
}

/** No server-to-client stream: clients fall back to plain request/response. */
export function GET() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } })
}
export function DELETE() {
  return new NextResponse(null, { status: 405, headers: { Allow: 'POST' } })
}
