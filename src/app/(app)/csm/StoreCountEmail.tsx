'use client'

import { useMemo, useState } from 'react'
import Select from '@/components/ui/Select'
import { CHANGE_WORDS, changeSummary, changesHeading, countRows, defaultEmail, emailLines, longDay, snapshotDays, summaryWords, type CountRow, type SentChange } from '@/lib/csm-counts'
import type { CsmActions, StoreCountData } from './types'
import PortalFetch from './PortalFetch'
import { card, chip, head, input, label, plural, primaryButton, secondaryButton, th, useSave } from './ui'

/**
 * The store-count email to finance for each 1st and 15th. Counts come from the operations portal (recorded by
 * the store-count job). Tick the accounts that go in the email, remove churned ones from the list in one click,
 * give an account the name finance knows it by, edit the email and send it.
 */
export default function StoreCountEmail({ data, actions, disabled }: { data: StoreCountData; actions: CsmActions; disabled: boolean }) {
  const days = useMemo(() => snapshotDays(data.counts), [data.counts])
  const [picked, setPicked] = useState<string | null>(null)
  const day = picked && days.includes(picked) ? picked : days[0]
  const fetch = <PortalFetch latest={days[0] ?? null} canFetch={data.canFetch} fetchNow={actions.fetchPortalNow} disabled={disabled} />
  if (!day) return (
    <div className={`${card} px-4 py-6 text-xs text-gray-600 space-y-2`}>
      <p className="font-medium text-gray-900">No store counts yet.</p>
      <p>They appear here after the store-count job reads the operations portal on the 1st and 15th (and fills in anything missing on the 2nd and 16th), or after Fetch now.</p>
      {fetch}
    </div>
  )
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <Select aria-label="Counts for" value={day} onChange={e => setPicked(e.target.value)} className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 bg-white">
          {days.map(d => <option key={d} value={d}>Counts for {longDay(d)}{data.emails.find(e => e.snapshot_date === d)?.sent_at ? ' (sent)' : ''}</option>)}
        </Select>
        <span className="text-xs text-gray-600">From the operations portal (operation1, 2 and 5).</span>
        <div className="ml-auto">{fetch}</div>
      </div>
      <DayPanel key={day} day={day} data={data} actions={actions} disabled={disabled} />
    </div>
  )
}

function DayPanel({ day, data, actions, disabled }: { day: string; data: StoreCountData; actions: CsmActions; disabled: boolean }) {
  const rows = useMemo(() => countRows(data.counts, data.tenants, day, data.linked, data.changes), [data.counts, data.tenants, day, data.linked, data.changes])
  const [opened, setOpened] = useState<string | null>(null)
  const draft = data.emails.find(e => e.snapshot_date === day) ?? null
  const fallback = defaultEmail(day)
  const [leftOut, setLeftOut] = useState<Set<string>>(() => new Set(draft?.left_out ?? []))
  const [to, setTo] = useState(draft?.to_address ?? fallback.to)
  const [subject, setSubject] = useState(draft?.subject ?? fallback.subject)
  const [intro, setIntro] = useState(draft?.intro ?? fallback.intro)
  const [tab, setTab] = useState<'list' | 'removed'>('list')
  const [q, setQ] = useState('')
  const [confirmRemove, setConfirmRemove] = useState(false)
  const [confirmSend, setConfirmSend] = useState(false)
  const s = useSave(), send = useSave(), list = useSave()

  const listed = rows.filter(r => !r.removed), removed = rows.filter(r => r.removed)
  const shown = (tab === 'list' ? listed : removed).filter(r => !q.trim() || `${r.name} ${r.tenant}`.toLowerCase().includes(q.trim().toLowerCase()))
  const lines = emailLines(rows, [...leftOut])
  const unticked = listed.filter(r => leftOut.has(r.key))
  const total = lines.reduce((n, l) => n + l.functional, 0)
  const form = () => ({ day, to, subject, intro, leftOut: [...leftOut] })
  const tick = (keys: string[], on: boolean) => setLeftOut(prev => { const next = new Set(prev); for (const k of keys) if (on) next.delete(k); else next.add(k); return next })

  if (draft?.sent_at) return <SentEmail draft={draft} />

  return (
    <div className="space-y-3">
      <div className={card}>
        <div className={head}>
          <p className="text-sm font-semibold text-gray-900">Accounts</p>
          <span className="text-[11px] text-gray-500">Tick the accounts that go in this email. The portal keeps churned accounts, so remove them from the list; they stay removed for later emails and can be put back. Store changes: {changesHeading(day).replace(/^Stores added or deleted /, '')}; click one to see the stores.</span>
        </div>
        <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-gray-100">
          <div className="flex items-center gap-0.5 rounded-lg bg-gray-100 p-0.5">
            <button type="button" onClick={() => setTab('list')} className={chip(tab === 'list')}>In the list ({listed.length})</button>
            <button type="button" onClick={() => setTab('removed')} className={chip(tab === 'removed')}>Removed ({removed.length})</button>
          </div>
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search" aria-label="Search accounts" className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 w-44" />
          {tab === 'list' && <>
            <button type="button" onClick={() => tick(shown.map(r => r.key), true)} className={secondaryButton}>Tick all shown</button>
            <button type="button" onClick={() => tick(shown.map(r => r.key), false)} className={secondaryButton}>Untick all shown</button>
            {unticked.length > 0 && !confirmRemove && <button type="button" disabled={disabled} onClick={() => setConfirmRemove(true)} className="rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs text-red-700 hover:bg-red-50 disabled:opacity-50">Remove the {plural(unticked.length, 'unticked account')} from the list</button>}
          </>}
          {list.error && <span role="alert" className="text-[11px] text-red-700">{list.error}</span>}
        </div>
        {confirmRemove && (
          <div className="flex flex-wrap items-center gap-2 border-b border-red-100 bg-red-50 px-4 py-2 text-xs text-red-900">
            <span>Remove {unticked.map(r => r.name).slice(0, 6).join(', ')}{unticked.length > 6 ? ` and ${unticked.length - 6} more` : ''} from the list? They won&apos;t appear in later emails. You can put them back under Removed.</span>
            <button type="button" disabled={list.pending} onClick={() => list.run(() => actions.saveTenants({ keys: unticked.map(r => r.key), removed: true }), () => { setConfirmRemove(false); tick(unticked.map(r => r.key), true) })} className="rounded-lg bg-red-600 px-3 py-1.5 text-xs font-medium text-white disabled:opacity-50">{list.pending ? 'Removing…' : 'Remove'}</button>
            <button type="button" onClick={() => setConfirmRemove(false)} className={secondaryButton}>Cancel</button>
          </div>
        )}
        <div className="overflow-x-auto max-h-[60vh] overflow-y-auto"><table className="w-full text-xs">
          <thead className="bg-gray-50 sticky top-0"><tr>
            {tab === 'list' && <th className={th}><span className="sr-only">In this email</span></th>}
            <th className={th}>Name in the email</th><th className={th}>Portal account</th>
            <th className={`${th} text-right`}>Functional</th><th className={`${th} text-right`}>Non-functional</th><th className={`${th} text-right`}>Total</th><th className={`${th} text-right`}>Functional last time</th><th className={th}>Store changes</th>
            {tab === 'removed' && <th className={th}></th>}
          </tr></thead>
          <tbody>{shown.map(r => (
            <tr key={r.key} className={`border-t border-gray-100 ${tab === 'list' && leftOut.has(r.key) ? 'text-gray-400' : ''}`}>
              {tab === 'list' && <td className="px-3 py-1"><input type="checkbox" aria-label={`Put ${r.name} in this email`} checked={!leftOut.has(r.key)} onChange={e => tick([r.key], e.target.checked)} /></td>}
              <td className="px-3 py-1"><NameCell r={r} actions={actions} disabled={disabled} /></td>
              <td className="px-3 py-1 text-gray-500 whitespace-nowrap">{r.tenant} · {r.cluster}
                {!r.accounts.length
                  ? <span className="ml-1.5 rounded border border-dashed border-gray-300 px-1 text-[10px] text-gray-500" title="No account in the CSM book is linked to this URL. Link it from the account's page, under Portal URLs.">Not linked</span>
                  : r.accounts.every(x => x.status === 'churned') && <span className="ml-1.5 rounded border border-red-200 bg-red-50 px-1 text-[10px] text-red-700" title={`Churned in the book: ${r.accounts.map(x => x.name).join(', ')}`}>Churned in the book</span>}
                {r.accounts.length > 1 && <span className="block text-[10px] text-indigo-700">{r.accounts.length} accounts: {r.accounts.map(x => x.name).join(', ')}</span>}
              </td>
              <td className="px-3 py-1 text-right font-medium">{r.functional.toLocaleString('en-IN')}</td>
              <td className="px-3 py-1 text-right">{r.non_functional.toLocaleString('en-IN')}</td>
              <td className="px-3 py-1 text-right">{r.total.toLocaleString('en-IN')}</td>
              <td className="px-3 py-1 text-right text-gray-500">{r.previous === null ? '—' : r.previous.toLocaleString('en-IN')}</td>
              <td className="px-3 py-1 whitespace-nowrap">{r.changes.length
                ? <>
                  <button type="button" aria-expanded={opened === r.key} onClick={() => setOpened(o => o === r.key ? null : r.key)} className="text-blue-700 hover:underline">{summaryWords(changeSummary(r.changes))}</button>
                  {opened === r.key && <div className="mt-1 whitespace-normal min-w-64"><ChangeList changes={r.changes.map(c => ({ date: c.change_date, name: c.store_name, change: c.change, stores: c.stores }))} /></div>}
                </>
                : <span className="text-gray-400">No changes</span>}</td>
              {tab === 'removed' && <td className="px-3 py-1 text-right"><button type="button" disabled={disabled || list.pending} onClick={() => list.run(() => actions.saveTenants({ keys: [r.key], removed: false }))} className="text-blue-700 hover:underline disabled:opacity-50">Put back</button></td>}
            </tr>
          ))}</tbody>
        </table></div>
        {!shown.length && <p className="px-4 py-4 text-xs text-gray-500">{tab === 'removed' ? 'No account removed.' : 'No account matches.'}</p>}
      </div>

      <form className={card} onSubmit={e => { e.preventDefault(); s.run(() => actions.saveCountEmail(form())) }}>
        <div className={head}><p className="text-sm font-semibold text-gray-900">Email to finance</p>
          <span className="text-[11px] text-gray-500">{plural(lines.length, 'account')}, {total.toLocaleString('en-IN')} functional stores</span>
          {draft && <span className="ml-auto text-[11px] text-gray-500">Draft saved{draft.updated_by_name ? ` by ${draft.updated_by_name}` : ''}</span>}
        </div>
        <div className="space-y-2 px-4 py-3">
          <label className="block"><span className={label}>To</span><input value={to} onChange={e => setTo(e.target.value)} disabled={disabled} className={`${input} mt-1`} /></label>
          <label className="block"><span className={label}>Subject</span><input value={subject} onChange={e => setSubject(e.target.value)} disabled={disabled} className={`${input} mt-1`} /></label>
          <label className="block"><span className={label}>Message</span><textarea value={intro} onChange={e => setIntro(e.target.value)} disabled={disabled} rows={6} className={`${input} mt-1`} /></label>
          <p className="text-[11px] text-gray-500">The ticked accounts follow the message as a table with their functional, non-functional and total stores, and the total. Then each account&apos;s stores added, deleted or switched from {changesHeading(day).replace(/^Stores added or deleted from /, '')}, by name and date. {data.sender ? `Sent from ${data.sender}; replies come to you.` : 'Sending needs the app’s email settings.'}</p>
          <div className="flex flex-wrap items-center gap-2">
            <button type="submit" disabled={disabled || s.pending} className={secondaryButton}>{s.pending ? 'Saving…' : 'Save draft'}</button>
            {!confirmSend
              ? <button type="button" disabled={disabled || !lines.length || !data.sender} onClick={() => setConfirmSend(true)} className={primaryButton}>Send to finance…</button>
              : <span className="flex flex-wrap items-center gap-2 rounded-lg bg-blue-50 px-2 py-1 text-xs text-blue-900">
                Send to {to} now: {plural(lines.length, 'account')}, {total.toLocaleString('en-IN')} functional stores?
                <button type="button" disabled={send.pending} onClick={() => send.run(() => actions.sendCountEmail(form()), () => setConfirmSend(false))} className={primaryButton}>{send.pending ? 'Sending…' : 'Send'}</button>
                <button type="button" onClick={() => setConfirmSend(false)} className={secondaryButton}>Cancel</button>
              </span>}
            {s.saved && !s.error && <span className="text-[11px] text-emerald-700">Saved</span>}
            {(s.error || send.error) && <span role="alert" className="text-[11px] text-red-700">{s.error || send.error}</span>}
          </div>
        </div>
      </form>
    </div>
  )
}

function NameCell({ r, actions, disabled }: { r: CountRow; actions: CsmActions; disabled: boolean }) {
  const [v, setV] = useState(r.named ? r.name : '')
  const s = useSave()
  const save = () => { const next = v.trim(); if (next !== (r.named ? r.name : '')) s.run(() => actions.saveTenants({ keys: [r.key], name: next || null })) }
  return (
    <span className="flex items-center gap-1">
      <input value={v} onChange={e => setV(e.target.value)} onBlur={save} onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); save() } }}
        disabled={disabled} placeholder={r.name} title={r.named ? undefined : r.accounts.length === 1 ? 'The account’s name in the CSM book. Type to give finance a different name.' : 'The portal URL. Type the name finance knows it by.'} aria-label={`Name for ${r.tenant} in the email`} className="w-48 text-xs border border-transparent hover:border-gray-200 focus:border-gray-300 rounded px-1.5 py-0.5 bg-transparent" />
      {s.pending && <span className="text-[10px] text-gray-400">Saving…</span>}
      {s.error && <span role="alert" className="text-[10px] text-red-700">{s.error}</span>}
    </span>
  )
}

function SentEmail({ draft }: { draft: NonNullable<StoreCountData['emails'][number]> }) {
  const lines = draft.sent_lines ?? []
  return (
    <div className={card}>
      <div className={head}><p className="text-sm font-semibold text-gray-900">Sent</p>
        <span className="text-[11px] text-gray-600">To {draft.to_address} on {new Date(draft.sent_at!).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })} by {draft.sent_by_name ?? 'someone'}</span></div>
      <div className="px-4 py-3 space-y-2 text-xs">
        <p className="font-medium text-gray-900">{draft.subject}</p>
        <p className="whitespace-pre-line text-gray-700">{draft.intro}</p>
        <table className="w-full text-xs"><thead className="bg-gray-50"><tr><th className={th}>Account</th><th className={`${th} text-right`}>Functional</th><th className={`${th} text-right`}>Non-functional</th><th className={`${th} text-right`}>Total</th></tr></thead>
          <tbody>{lines.map(l => <tr key={`${l.cluster}/${l.tenant}`} className="border-t border-gray-100"><td className="px-3 py-1">{l.name}</td><td className="px-3 py-1 text-right font-medium">{l.functional}</td><td className="px-3 py-1 text-right">{l.non_functional}</td><td className="px-3 py-1 text-right">{l.total}</td></tr>)}</tbody>
        </table>
        <p className="text-gray-600">{plural(lines.length, 'account')}, {lines.reduce((n, l) => n + l.functional, 0).toLocaleString('en-IN')} functional stores.</p>
        {lines.some(l => l.changes) && <div className="space-y-2 pt-1">
          <p className="font-medium text-gray-900">{changesHeading(draft.snapshot_date)}</p>
          {lines.filter(l => l.changes?.length).map(l => <div key={`${l.cluster}/${l.tenant}`}><p className="text-gray-800">{l.name}: {summaryWords(changeSummary(l.changes!))}</p><ChangeList changes={l.changes!} /></div>)}
          {!lines.some(l => l.changes?.length) && <p className="text-gray-600">No store was added, deleted or switched in any account above.</p>}
        </div>}
      </div>
    </div>
  )
}

function ChangeList({ changes }: { changes: SentChange[] }) {
  return (
    <ul className="text-[11px] text-gray-700 space-y-0.5">
      {changes.map(c => <li key={`${c.date}/${c.name}/${c.change}`}><span className="text-gray-500">{longDay(c.date)}</span> · <span className={c.change === 'removed' ? 'text-red-700' : c.change.startsWith('added') ? 'text-emerald-700' : 'text-amber-700'}>{CHANGE_WORDS[c.change]}</span> · {c.name}{c.stores > 1 ? ` (${c.stores} stores)` : ''}</li>)}
    </ul>
  )
}
