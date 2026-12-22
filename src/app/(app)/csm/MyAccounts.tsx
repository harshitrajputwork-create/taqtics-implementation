'use client'

import { useEffect, useMemo, useState } from 'react'
import { format, parseISO } from 'date-fns'
import { Plus, X } from 'lucide-react'
import Select from '@/components/ui/Select'
import { CURRENT_CSMS, CYCLE_LABEL, HEALTH_LABEL, MODULES, STATUS_LABEL, churnReasonLabel, monthOf, type CsmAccount, type RiskKey } from '@/lib/csm'
import { gridRows, type GridRow } from '@/lib/csm-billing'
import { downloadCsv } from '@/lib/utils'
import type { CsmActions } from './types'
import { card, day, plural, primaryButton, secondaryButton, th, useSave } from './ui'
import { AccountFormPanel, EMPTY_FORM, Sparkline, type TrackerOption } from './AccountDetail'
import { HealthBadge } from './AccountsMaster'

type TabKey = 'all' | 'needs' | 'count' | 'poor' | 'invoice' | 'renewal' | 'hold' | 'churned' | 'mistake'
type HealthFilter = 'all' | 'good' | 'fair' | 'poor' | 'none'
/** A list the person saved for themselves, kept in this browser only. */
type SavedView = { id: string; name: string; tab: TabKey; health: HealthFilter; query: string }
const VIEWS_KEY = 'csm-saved-views'

const hasRisk = (a: CsmAccount, key: RiskKey) => a.risks.some(r => r.key === key)
const notChurned = (a: CsmAccount) => !a.archived && a.status !== 'churned'
const TABS: { key: TabKey; label: (month: string) => string; test: (a: CsmAccount) => boolean }[] = [
  { key: 'all', label: () => 'All live', test: notChurned },
  { key: 'needs', label: () => 'Needs attention', test: a => notChurned(a) && a.risks.length > 0 },
  { key: 'count', label: m => `${m} count due`, test: a => notChurned(a) && a.countMissing > 0 },
  { key: 'poor', label: () => 'Poor health', test: a => notChurned(a) && a.row.health === 'poor' },
  { key: 'invoice', label: () => 'Invoice past due', test: a => notChurned(a) && hasRisk(a, 'overdue_invoice') },
  { key: 'renewal', label: () => 'Renewal in 60 days', test: a => notChurned(a) && hasRisk(a, 'renewal_soon') },
  { key: 'hold', label: () => 'On hold', test: a => !a.archived && a.status === 'hold' },
  { key: 'churned', label: () => 'Churned', test: a => !a.archived && a.status === 'churned' },
  { key: 'mistake', label: () => 'Entered by mistake', test: a => a.archived },
]
const lineName = (r: GridRow) => r.line.label || (r.line.billing_type === 'user' ? 'Users' : r.line.billing_type === 'fixed' ? 'Fixed fee' : 'Stores')

/** This month's count for one billing line: start of month and the 15th, saved when you leave the box. */
function CountCells({ row, month, saveCount, disabled }: { row: GridRow; month: string; saveCount: CsmActions['saveCount']; disabled: boolean }) {
  const e = row.entry
  const initial = { start: e?.start?.toString() ?? '', mid: e?.mid?.toString() ?? '' }
  const [f, setF] = useState(initial)
  const s = useSave()
  const save = () => {
    if (f.start === initial.start && f.mid === initial.mid) return
    // A changed count needs verifying again, so it is saved unverified; the note and invoiced mark stay as they were.
    s.run(() => saveCount({ lineId: row.line.id, month, start: f.start, mid: f.mid, note: e?.note ?? '', verified: false, invoiced: !!e?.invoiced }))
  }
  const box = 'w-14 text-xs text-right border border-gray-200 rounded-md px-1.5 py-1 bg-white'
  const name = `${row.accountName} ${lineName(row)}`
  return (
    <div className="flex items-center gap-1">
      <input aria-label={`${name} start of month`} title="Start of month" inputMode="numeric" value={f.start} disabled={disabled} placeholder="1st" onChange={ev => { setF(p => ({ ...p, start: ev.target.value })); s.setError('') }} onBlur={save} onKeyDown={ev => { if (ev.key === 'Enter') save() }} className={box} />
      <input aria-label={`${name} on the 15th`} title="On the 15th" inputMode="numeric" value={f.mid} disabled={disabled} placeholder="15th" onChange={ev => { setF(p => ({ ...p, mid: ev.target.value })); s.setError('') }} onBlur={save} onKeyDown={ev => { if (ev.key === 'Enter') save() }} className={box} />
      {s.pending && <span className="text-[10px] text-gray-500">Saving…</span>}
      {s.saved && !s.pending && !s.error && <span className="text-[10px] text-emerald-700">Saved</span>}
      {s.error && <span role="alert" className="text-[10px] text-red-700">{s.error}</span>}
    </div>
  )
}

/** Change one thing on every selected account. */
function BulkBar({ ids, actions, disabled, onDone }: { ids: string[]; actions: CsmActions; disabled: boolean; onDone: () => void }) {
  const [field, setField] = useState<'health' | 'module' | 'accountManager'>('health')
  const [value, setValue] = useState('')
  const [module, setModule] = useState<string>(MODULES[0].key)
  const s = useSave()
  const apply = () => {
    if (field === 'accountManager' && !value) { s.setError('Choose the CSM to move them to.'); return }
    s.run(() => actions.bulkUpdateAccounts({ ids, field, value, module }), onDone)
  }
  const small = 'text-xs border border-gray-200 rounded-lg px-2 py-1 bg-white'
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
      <b className="font-semibold">{plural(ids.length, 'account')} selected</b>
      <Select aria-label="What to change" value={field} onChange={e => { setField(e.target.value as typeof field); setValue(''); s.setError('') }} className={small}>
        <option value="health">Set health</option><option value="module">Set a module</option><option value="accountManager">Move to another CSM</option>
      </Select>
      {field === 'health' && <Select aria-label="Health" value={value} onChange={e => setValue(e.target.value)} className={small}>
        <option value="">Not entered</option>{Object.entries(HEALTH_LABEL).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
      </Select>}
      {field === 'module' && <>
        <Select aria-label="Module" value={module} onChange={e => setModule(e.target.value)} className={small}>{MODULES.map(m => <option key={m.key} value={m.key}>{m.label}</option>)}</Select>
        <Select aria-label="In use" value={value} onChange={e => setValue(e.target.value)} className={small}><option value="">Not entered</option><option value="yes">Yes</option><option value="no">No</option></Select>
      </>}
      {field === 'accountManager' && <Select aria-label="CSM" value={value} onChange={e => { setValue(e.target.value); s.setError('') }} className={small}>
        <option value="">Choose…</option>{CURRENT_CSMS.map(c => <option key={c} value={c}>{c}</option>)}
      </Select>}
      <button type="button" onClick={apply} disabled={disabled || s.pending} className={primaryButton}>{s.pending ? 'Saving…' : `Apply to ${plural(ids.length, 'account')}`}</button>
      <button type="button" onClick={onDone} className="text-blue-800 hover:underline">Clear selection</button>
      {s.error && <span role="alert" className="text-red-700">{s.error}</span>}
    </div>
  )
}

export default function MyAccounts({ accounts, showing, today, actions, inputsReady, trackerOptions, regions, onOpen }: {
  /** Every account in view for the person chosen, entered-by-mistake ones included. */
  accounts: CsmAccount[]; showing: string; today: string; actions: CsmActions; inputsReady: boolean
  trackerOptions: TrackerOption[]; regions: string[]; onOpen: (id: string) => void
}) {
  const month = monthOf(today)
  const monthName = format(parseISO(today), 'MMM')
  const [tab, setTab] = useState<TabKey>('all')
  const [health, setHealth] = useState<HealthFilter>('all')
  const [query, setQuery] = useState('')
  const [counting, setCounting] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [adding, setAdding] = useState(false)
  const [views, setViews] = useState<SavedView[]>([])
  const [activeView, setActiveView] = useState<string | null>(null)
  const [naming, setNaming] = useState<string | null>(null)

  useEffect(() => { try { setViews(JSON.parse(localStorage.getItem(VIEWS_KEY) ?? '[]')) } catch { /* nothing saved */ } }, [])
  const storeViews = (next: SavedView[]) => { setViews(next); try { localStorage.setItem(VIEWS_KEY, JSON.stringify(next)) } catch { /* private mode */ } }
  // A new list starts with nothing selected, so a change never lands on accounts you can no longer see.
  useEffect(() => { setSelected(new Set()) }, [tab, health, query, showing])

  const tabCounts = useMemo(() => Object.fromEntries(TABS.map(t => [t.key, accounts.filter(t.test).length])) as Record<TabKey, number>, [accounts])
  const q = query.trim().toLowerCase()
  const test = TABS.find(t => t.key === tab)!.test
  const shown = accounts.filter(a => test(a) && (health === 'all' || (a.row.health ?? 'none') === health) && (!q || a.name.toLowerCase().includes(q) || (a.linked?.name.toLowerCase().includes(q) ?? false)))
    .sort((x, y) => y.risks.length - x.risks.length || x.name.localeCompare(y.name))
  const rowsByAccount = useMemo(() => {
    const map = new Map<string, GridRow[]>()
    if (counting) for (const r of gridRows(accounts.filter(a => !a.archived), month)) map.set(r.accountId, [...(map.get(r.accountId) ?? []), r])
    return map
  }, [accounts, month, counting])
  const all = showing === 'all'
  const allSelected = shown.length > 0 && shown.every(a => selected.has(a.id))

  const pick = (t: TabKey, h: HealthFilter = 'all', text = '', viewId: string | null = null) => { setTab(t); setHealth(h); setQuery(text); setActiveView(viewId) }
  const todos: { key: TabKey; value: number; label: string }[] = [
    { key: 'count', value: tabCounts.count, label: `${monthName} count not entered` },
    { key: 'invoice', value: tabCounts.invoice, label: 'Invoice past due' },
    { key: 'poor', value: tabCounts.poor, label: 'Health rated Poor' },
    { key: 'renewal', value: tabCounts.renewal, label: 'Renewal in the next 60 days' },
  ]

  function exportCsv() {
    downloadCsv(`csm-accounts-${today}.csv`, ['Account', 'Account manager', 'Region', 'Size', 'Status', 'Billed stores', 'Billed users', 'Billing frequency', 'Live since', 'Renewal', 'Churned on', 'Churn reason', 'Billed till', 'Paid till', 'Tracker account', 'Health', 'CSM (Accounts Master)', 'Modules in use', 'No. of checklists', 'No. of audits', 'Level 1 contact', 'Level 2 contact', 'Level 3 contact', 'Remarks', 'Needs attention'],
      shown.map(a => [a.name, a.owner, a.region ?? '', a.size ?? '', STATUS_LABEL[a.status],
        a.billedStores === null ? '' : String(a.billedStores), a.billedUsers === null ? '' : String(a.billedUsers), a.row.billing_frequency ? CYCLE_LABEL[a.row.billing_frequency] : '',
        a.liveSince ?? '', a.renewal ?? '', a.churnDate ?? '', a.status === 'churned' && a.row.churn_reason ? churnReasonLabel(a.row.churn_reason) : '', a.row.billed_till ?? '', a.row.paid_till ?? '',
        a.linked?.name ?? '', a.row.health ? HEALTH_LABEL[a.row.health] : '', a.row.csm_name ?? '', MODULES.filter(m => a.row.modules?.[m.key]).map(m => m.label).join(', '),
        a.row.checklist_count?.toString() ?? '', a.row.audit_count?.toString() ?? '', a.row.spoc_level1 ?? '', a.row.spoc_level2 ?? '', a.row.spoc_level3 ?? '', a.row.csm_remarks ?? '',
        a.risks.map(r => `${r.label}: ${r.detail}`).join('; ')]))
  }

  const tabButton = (key: string, text: string, on: boolean, onClick: () => void, extra?: React.ReactNode) => (
    <span key={key} className={`-mb-px inline-flex items-center gap-1 border-b-2 ${on ? 'border-gray-900' : 'border-transparent'}`}>
      <button type="button" aria-pressed={on} onClick={onClick} className={`py-2 text-xs whitespace-nowrap ${on ? 'font-semibold text-gray-900' : 'text-gray-600 hover:text-gray-900'}`}>{text}</button>{extra}
    </span>
  )

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
        {todos.map(t => (
          <button key={t.key} type="button" onClick={() => pick(t.key)} className={`rounded-lg border px-3 py-2 text-left hover:border-gray-300 ${tab === t.key && !activeView ? 'border-gray-900 bg-white' : 'border-gray-200 bg-white'}`}>
            <p className="text-xl font-semibold text-gray-900">{t.value}</p>
            <p className="text-[11px] text-gray-700">{t.label}</p>
          </button>
        ))}
      </div>

      {adding && (
        <div className={`${card} px-4 py-3`}>
          <p className="mb-2 text-sm font-semibold text-gray-900">Add an account</p>
          <AccountFormPanel initial={{ ...EMPTY_FORM, accountManager: all ? '' : showing }} saveAccount={actions.saveAccount} trackerOptions={trackerOptions} owners={CURRENT_CSMS} regions={regions} today={today} disabled={!inputsReady} onDone={() => setAdding(false)} />
        </div>
      )}

      <div className={card}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-gray-200 px-4">
          {TABS.filter(t => t.key !== 'mistake' || tabCounts.mistake).map(t => tabButton(t.key, `${t.label(monthName)} (${tabCounts[t.key]})`, tab === t.key && !activeView, () => pick(t.key)))}
          {views.map(v => tabButton(v.id, v.name, activeView === v.id, () => pick(v.tab, v.health, v.query, v.id),
            <button type="button" aria-label={`Remove the saved list ${v.name}`} onClick={() => { storeViews(views.filter(x => x.id !== v.id)); if (activeView === v.id) pick('all') }} className="text-gray-400 hover:text-gray-700"><X className="w-3 h-3" /></button>))}
          {naming === null
            ? <button type="button" onClick={() => setNaming('')} className="py-2 text-xs text-blue-700 hover:underline">Save this list</button>
            : <form className="flex items-center gap-1 py-1" onSubmit={e => { e.preventDefault(); const name = naming.trim().slice(0, 40); if (!name) return; const v = { id: `${Date.now()}`, name, tab, health, query }; storeViews([...views, v]); setActiveView(v.id); setNaming(null) }}>
              <input autoFocus aria-label="Name for this list" value={naming} maxLength={40} placeholder="Name this list" onChange={e => setNaming(e.target.value)} className="w-32 text-xs border border-gray-200 rounded-md px-2 py-1" />
              <button type="submit" className="text-xs font-medium text-blue-700">Save</button>
              <button type="button" onClick={() => setNaming(null)} className="text-xs text-gray-500">Cancel</button>
            </form>}
        </div>

        <div className="flex flex-wrap items-center gap-2 px-4 py-2 border-b border-gray-100">
          <input aria-label="Search accounts" value={query} onChange={e => { setQuery(e.target.value); setActiveView(null) }} placeholder="Search" className="w-40 text-xs border border-gray-200 rounded-lg px-2 py-1 bg-white" />
          <Select aria-label="Health" value={health} onChange={e => { setHealth(e.target.value as HealthFilter); setActiveView(null) }} className="text-xs border border-gray-200 rounded-lg px-2 py-1 bg-white">
            <option value="all">Any health</option>{Object.entries(HEALTH_LABEL).map(([v, t]) => <option key={v} value={v}>Health: {t}</option>)}<option value="none">Health not entered</option>
          </Select>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button type="button" aria-pressed={counting} onClick={() => setCounting(v => !v)} className={counting ? primaryButton : secondaryButton}>{counting ? `Done entering ${monthName} counts` : `Enter ${monthName} counts`}</button>
            <button type="button" onClick={exportCsv} className={secondaryButton}>Download CSV</button>
            <button type="button" onClick={() => setAdding(v => !v)} disabled={!inputsReady} className={`inline-flex items-center gap-1 ${primaryButton}`}><Plus className="w-3.5 h-3.5" />Add account</button>
          </div>
        </div>
        {counting && <p className="px-4 py-1.5 text-[11px] text-gray-600 bg-gray-50 border-b border-gray-100">Type the count on the 1st and on the 15th for each billing line. Each box saves when you leave it (Tab or Enter). A changed count is saved unverified; verify it in Monthly counts.</p>}
        {selected.size > 0 && <div className="px-4 py-2 border-b border-gray-100"><BulkBar ids={[...selected]} actions={actions} disabled={!inputsReady} onDone={() => setSelected(new Set())} /></div>}

        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead className="bg-gray-50"><tr>
              <th className="w-8 px-3"><input type="checkbox" aria-label="Select every account in this list" checked={allSelected} disabled={tab === 'mistake' || !shown.length} onChange={() => setSelected(allSelected ? new Set() : new Set(shown.map(a => a.id)))} /></th>
              <th className={th}>Account</th>{all && <th className={th}>Account manager</th>}<th className={th}>Health</th><th className={th}>Billed</th>
              <th className={th}>{monthName} count</th><th className={th}>Renewal</th><th className={th}>Needs attention</th>
            </tr></thead>
            <tbody>
              {shown.map(a => {
                const rows = rowsByAccount.get(a.id) ?? []
                const thisMonth = a.lines.filter(l => l.status !== 'churned').map(l => l.months.find(m => m.month === month))
                const entered = thisMonth.filter(m => m && (m.start !== null || m.mid !== null || m.note)).length
                return (
                  <tr key={a.id} className={`border-t border-gray-100 align-top ${selected.has(a.id) ? 'bg-blue-50/50' : 'hover:bg-gray-50'}`}>
                    <td className="px-3 py-2"><input type="checkbox" aria-label={`Select ${a.name}`} disabled={a.archived} checked={selected.has(a.id)} onChange={() => setSelected(prev => { const next = new Set(prev); if (next.has(a.id)) next.delete(a.id); else next.add(a.id); return next })} /></td>
                    <td className="px-3 py-2">
                      <button type="button" onClick={() => onOpen(a.id)} className="text-left font-medium text-gray-900 hover:text-blue-700 hover:underline">{a.name}</button>
                      <span className="block text-[10px] text-gray-500">{[a.region, a.size, a.status !== 'active' && STATUS_LABEL[a.status], a.linked && 'In tracker'].filter(Boolean).join(' · ')}</span>
                    </td>
                    {all && <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{a.owner}</td>}
                    <td className="px-3 py-2" title={a.row.csm_remarks ?? undefined}><HealthBadge health={a.row.health} /></td>
                    <td className="px-3 py-2"><div className="flex items-center gap-2"><Sparkline name={a.unit === 'users' ? 'Billed users' : 'Billed stores'} series={a.billedSeries.slice(-12).map(m => ({ date: m.month, value: m[a.unit] }))} /><span className="text-gray-700 whitespace-nowrap">{a.unit === 'users' ? <>{a.billedUsers ?? '—'}<span className="text-gray-400"> users</span></> : a.billedStores ?? '—'}</span></div></td>
                    <td className="px-3 py-2">
                      {counting && rows.length ? (
                        <div className="space-y-1">{rows.map(r => (
                          <div key={r.line.id}>
                            {rows.length > 1 && <p className="text-[10px] text-gray-500">{lineName(r)}</p>}
                            <CountCells row={r} month={month} saveCount={actions.saveCount} disabled={!inputsReady} />
                          </div>
                        ))}</div>
                      ) : !thisMonth.length ? <span className="text-gray-400">No billing lines</span>
                        : a.status === 'churned' ? <span className="text-gray-400">—</span>
                        : entered === thisMonth.length ? <span className="text-gray-700">Entered</span>
                        : <span className="text-amber-700">{entered ? `${entered} of ${thisMonth.length} lines entered` : 'Not entered'}</span>}
                    </td>
                    <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{a.status === 'churned' ? <span className="text-gray-400">{a.churnDate ? `Churned ${day(a.churnDate)}` : 'Churned, date not entered'}</span> : a.renewal ? day(a.renewal) : <span className="text-gray-400">Not entered</span>}</td>
                    <td className="px-3 py-2"><div className="flex flex-wrap gap-1">{a.risks.slice(0, 3).map(r => <span key={r.key} title={r.detail} className="rounded border border-gray-200 bg-white px-1.5 py-0.5 text-[10px] text-gray-800 whitespace-nowrap">{r.label}</span>)}{a.risks.length > 3 && <span className="text-[10px] text-gray-500">+{a.risks.length - 3} more</span>}</div></td>
                  </tr>
                )
              })}
              {!shown.length && <tr><td colSpan={all ? 8 : 7} className="px-4 py-6 text-center text-xs text-gray-400">No accounts in this list.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-[11px] text-gray-500">Needs attention lists facts, each with its figures: Health rated Poor by the CSM, this month&apos;s count not entered, billed count lower than three months before, fewer stores working than billed (tracker accounts), no tracker note in 30 days, an invoice past its due date, on hold, flagged or blocked in the tracker, renewal in the next 60 days, or an account manager not in the current team. Saved lists are kept in this browser only.</p>
    </div>
  )
}
