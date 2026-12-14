'use client'

import { useState, useTransition } from 'react'
import { Copy, KeyRound } from 'lucide-react'
import { istDateTime } from '@/lib/ist'
import { createMcpTokenAction, revokeMcpTokenAction } from './actions'

export type TokenRow = { id: string; name: string; token_hint: string; created_at: string; last_used_at: string | null; revoked_at: string | null }

function CopyBlock({ label, text }: { label: string; text: string }) {
  const [copied, setCopied] = useState(false)
  return (
    <div>
      <div className="flex items-center justify-between text-xs text-gray-500 mb-1"><span>{label}</span>
        <button type="button" onClick={() => { navigator.clipboard.writeText(text); setCopied(true) }} className="inline-flex items-center gap-1 text-blue-700 hover:text-blue-800"><Copy className="w-3.5 h-3.5" aria-hidden="true" />{copied ? 'Copied' : 'Copy'}</button>
      </div>
      <pre className="text-xs bg-gray-900 text-gray-100 rounded-lg p-3 whitespace-pre-wrap break-all">{text}</pre>
    </div>
  )
}

export default function McpTokens({ tokens, endpoint }: { tokens: TokenRow[]; endpoint: string }) {
  const [name, setName] = useState('Claude Code')
  const [token, setToken] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, start] = useTransition()
  const live = tokens.filter(t => !t.revoked_at)

  return (
    <>
      <section className="bg-white border border-gray-200 rounded-xl p-4 space-y-3">
        <h2 className="text-sm font-semibold text-gray-900 flex items-center gap-2"><KeyRound className="w-4 h-4 text-gray-500" aria-hidden="true" />Make a token</h2>
        <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); setError(null); start(async () => { const r = await createMcpTokenAction(name); if (r.error) setError(r.error); else setToken(r.token ?? null) }) }}>
          <label className="sr-only" htmlFor="mcp-name">Token name</label>
          <input id="mcp-name" value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="Where you will use it, e.g. Claude Code" className="flex-1 min-w-48 text-sm border border-gray-200 rounded-lg px-3 py-2" />
          <button type="submit" disabled={pending} className="text-sm font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-60 text-white rounded-lg px-4 py-2">{pending ? 'Making…' : 'Make token'}</button>
        </form>
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        {token && (
          <div className="space-y-3 border-t border-gray-100 pt-3">
            <p className="text-sm text-amber-800 bg-amber-50 rounded-lg px-3 py-2">Copy it now. The tracker will not show this token again.</p>
            <CopyBlock label="Claude Code: run this in a terminal" text={`claude mcp add --transport http tracker ${endpoint} --header "Authorization: Bearer ${token}"`} />
            <CopyBlock label="Other MCP clients: server URL and header" text={`URL: ${endpoint}\nAuthorization: Bearer ${token}`} />
          </div>
        )}
      </section>

      <section className="bg-white border border-gray-200 rounded-xl p-4">
        <h2 className="text-sm font-semibold text-gray-900">Your tokens</h2>
        {!tokens.length ? <p className="text-sm text-gray-500 mt-2">No tokens yet.</p> : (
          <ul className="mt-2 divide-y divide-gray-100">
            {tokens.map(t => (
              <li key={t.id} className={`flex flex-wrap items-center justify-between gap-2 py-2 text-sm ${t.revoked_at ? 'text-gray-400' : 'text-gray-800'}`}>
                <span><span className="font-medium">{t.name}</span> <span className="text-xs text-gray-500">…{t.token_hint} · made {istDateTime(t.created_at)} · {t.revoked_at ? `revoked ${istDateTime(t.revoked_at)}` : t.last_used_at ? `last used ${istDateTime(t.last_used_at)}` : 'not used yet'}</span></span>
                {!t.revoked_at && <button type="button" disabled={pending} onClick={() => { if (confirm(`Revoke "${t.name}"? Claude will stop working with it.`)) start(async () => { const r = await revokeMcpTokenAction(t.id); if (r.error) setError(r.error) }) }} className="text-xs font-medium text-red-700 hover:text-red-800">Revoke</button>}
              </li>
            ))}
          </ul>
        )}
        {live.length > 0 && <p className="text-xs text-gray-500 mt-3">Try asking Claude: “Which trials are quiet?”, “Summarise the Adidas VN account”, “Store counts for 1 Dec”, or “Add an IMPL note on test: training done”.</p>}
      </section>
    </>
  )
}
