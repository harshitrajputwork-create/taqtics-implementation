'use client'

import { Suspense, useState } from 'react'
import { useSearchParams } from 'next/navigation'
import { ArrowLeft, Check, Copy, ExternalLink, Plus } from 'lucide-react'
import { matchAccounts } from '@/lib/search'
import { istDay } from '@/lib/ist'
import {
  LINK_BASE, ONBOARDING_MODULES, ONBOARDING_STATUS, companyStage, knownCompany, lastActivity, linkMessage, listsFor, onboardingStatus, openLinkFor, parseNewLink, quietDays, toFix,
  type KnownCompany, type NewLinkForm, type OnboardingLink, type OnboardingModule, type OnboardingStatus,
} from '@/lib/onboarding'
import { Field, Kpi, card, day, head, input, plural, primaryButton, secondaryButton, th } from '../csm/ui'

export type OnboardingActions = {
  createLink: (form: NewLinkForm) => Promise<{ error: string } | { id: string }>
  setClosed: (id: string, closed: boolean) => Promise<{ error?: string }>
}
type Props = { links: OnboardingLink[]; companies: KnownCompany[]; now: number; actions: OnboardingActions | null; notice?: string; /** Where client links open; the live address unless a preview says otherwise. */ linkBase?: string }

type View = 'all' | 'waiting' | 'submitted' | 'closed'
const VIEWS: { key: View; label: string; has: (s: OnboardingStatus) => boolean }[] = [
  { key: 'all', label: 'All open', has: s => s !== 'closed' },
  { key: 'waiting', label: 'Waiting for client', has: s => s === 'not_opened' || s === 'filling' },
  { key: 'submitted', label: 'Submitted', has: s => s === 'submitted' },
  { key: 'closed', label: 'Closed', has: s => s === 'closed' },
]
const TONE: Record<OnboardingStatus, string> = {
  not_opened: 'border-gray-200 bg-gray-50 text-gray-600', filling: 'border-amber-200 bg-amber-50 text-amber-800',
  submitted: 'border-emerald-200 bg-emerald-50 text-emerald-800', closed: 'border-gray-200 bg-white text-gray-500',
}
const Status = ({ s }: { s: OnboardingStatus }) => <span className={`inline-block rounded-md border px-1.5 py-0.5 text-[11px] font-medium whitespace-nowrap ${TONE[s]}`}>{ONBOARDING_STATUS[s]}</span>
const when = (iso: string | null) => (iso ? day(istDay(iso)) : '—')

function CopyButton({ text, label }: { text: string; label: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  async function copy() {
    try { await navigator.clipboard.writeText(text); setState('copied') } catch { setState('failed') }
    setTimeout(() => setState('idle'), 2000)
  }
  return (
    <button type="button" onClick={copy} className={`inline-flex items-center gap-1 whitespace-nowrap ${secondaryButton}`}>
      {state === 'copied' ? <Check className="w-3.5 h-3.5" aria-hidden="true" /> : <Copy className="w-3.5 h-3.5" aria-hidden="true" />}
      <span aria-live="polite">{state === 'copied' ? 'Copied' : state === 'failed' ? 'Could not copy' : label}</span>
    </button>
  )
}

/** A name is all it needs. A company the tracker knows is linked to its record; any other name works too. */
function NewLink({ links, companies, actions, onDone, onOpen, onCancel }: { links: OnboardingLink[]; companies: KnownCompany[]; actions: OnboardingActions; onDone: (id: string) => void; onOpen: (id: string) => void; onCancel: () => void }) {
  const [company, setCompany] = useState('')
  const [picked, setPicked] = useState<KnownCompany | null>(null)
  const [sentTo, setSentTo] = useState('')
  const [modules, setModules] = useState<OnboardingModule[]>(ONBOARDING_MODULES.map(m => m.key))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const typed = company.trim()
  const known = picked ?? knownCompany(typed, companies)
  const matches = typed && !known ? matchAccounts(companies, typed).slice(0, 5) : []
  const form: NewLinkForm = { company, clientId: known?.kind === 'client' ? known.id : null, trialId: known?.kind === 'trial' ? known.id : null, sentTo, modules }
  const existing = typed ? openLinkFor(form, links) : null

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const parsed = parseNewLink(form)
    if ('error' in parsed) { setError(parsed.error); return }
    setError(''); setSaving(true)
    try {
      const res = await actions.createLink(form)
      if ('error' in res) setError(res.error); else onDone(res.id)
    } catch { setError('Could not create the link. Try again.') } finally { setSaving(false) }
  }
  return (
    <form onSubmit={submit} className={`${card} px-4 py-4`}>
      <p className="mb-3 text-sm font-semibold text-gray-900">New client link</p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <Field text="Company"><input autoFocus value={company} maxLength={200} autoComplete="off" placeholder="Type any company name" onChange={e => { setCompany(e.target.value); setPicked(null); setError('') }} className={input} /></Field>
          {matches.length > 0 && <ul aria-label="Companies in the tracker" className="mt-1 rounded-lg border border-gray-200 divide-y divide-gray-100">
            {matches.map(m => <li key={`${m.kind}-${m.id}`}><button type="button" onClick={() => { setCompany(m.name); setPicked(m) }} className="flex w-full items-center gap-2 px-2.5 py-1.5 text-left text-xs text-gray-800 hover:bg-gray-50">
              <span className="truncate">{m.name}</span><span className="ml-auto shrink-0 text-[11px] text-gray-500">{m.kind === 'client' ? 'Implementation' : 'Free trial'}</span></button></li>)}
          </ul>}
          {typed && !existing && <p className="mt-1 text-[11px] text-gray-500">{known ? `Links to the ${known.kind === 'client' ? 'implementation account' : 'free trial'} in the tracker.` : matches.length ? 'Pick one, or keep your own name for a new company.' : 'Not in the tracker yet. That is fine, the link works the same.'}</p>}
        </div>
        <Field text="Who will fill it (optional)"><input value={sentTo} maxLength={200} placeholder="Name, email or phone" onChange={e => setSentTo(e.target.value)} className={input} /></Field>
      </div>
      <fieldset className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-gray-700">
        <legend className="mb-1 text-[11px] text-gray-600">Also ask for (stores, designations and users are always asked)</legend>
        {ONBOARDING_MODULES.map(m => <label key={m.key} className="inline-flex items-center gap-1.5"><input type="checkbox" checked={modules.includes(m.key)} onChange={() => setModules(v => (v.includes(m.key) ? v.filter(k => k !== m.key) : [...v, m.key]))} />{m.label}</label>)}
      </fieldset>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="submit" disabled={saving || !!existing} className={primaryButton}>{saving ? 'Creating…' : 'Create link'}</button>
        <button type="button" onClick={onCancel} className={secondaryButton}>Cancel</button>
        {existing && <span role="alert" className="text-[11px] text-amber-800">{existing.company} already has an open link. <button type="button" onClick={() => onOpen(existing.id)} className="font-medium text-blue-700 hover:underline">Open it</button></span>}
        {error && <span role="alert" className="text-[11px] text-red-700">{error}</span>}
      </div>
    </form>
  )
}

function LinkPage({ l, address, now, actions, onBack }: { l: OnboardingLink; address: string; now: number; actions: OnboardingActions | null; onBack: () => void }) {
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const s = onboardingStatus(l), quiet = quietDays(l, now)
  async function toggle() {
    if (!actions) return
    setError(''); setSaving(true)
    try { const res = await actions.setClosed(l.id, !l.closed_at); if (res.error) setError(res.error) } catch { setError('Could not save. Try again.') } finally { setSaving(false) }
  }
  const steps = [{ label: 'Link created', at: l.created_at, by: l.created_by_name }, { label: 'Opened by client', at: l.opened_at }, { label: 'Last saved', at: l.saved_at }, { label: 'Submitted', at: l.submitted_at }]
  return (
    <div className="space-y-3">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1 text-xs text-gray-600 hover:text-gray-900"><ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />All links</button>
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-xl font-semibold text-gray-900">{l.company}</h2><Status s={s} />
        <span className="text-xs text-gray-500">{[companyStage(l), l.sent_to].filter(Boolean).join(' · ')}</span>
      </div>
      <div className={`${card} px-4 py-4`}>
        <p className="text-sm font-semibold text-gray-900">{l.company}&apos;s private link</p>
        <p className="mt-0.5 text-[11px] text-gray-500">{l.closed_at ? 'Closed. The client can no longer open it; what they gave is kept.' : 'Anyone with this link can open it, so send it only to this client.'}</p>
        <p className="mt-2 break-all rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 font-mono text-xs text-gray-800">{address}</p>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {!l.closed_at && <><a href={address} target="_blank" rel="noopener" className={`inline-flex items-center gap-1 ${primaryButton}`}><ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />Open client page</a><CopyButton text={address} label="Copy link" /><CopyButton text={linkMessage(l, address)} label="Copy message" /></>}
          {actions && <button type="button" onClick={toggle} disabled={saving} className={secondaryButton}>{l.closed_at ? 'Open again' : 'Close link'}</button>}
          {quiet > 0 && <span className="text-[11px] text-amber-800">No activity for {plural(quiet, 'day')}. A reminder may help.</span>}
          {error && <span role="alert" className="text-[11px] text-red-700">{error}</span>}
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-[3fr_2fr] gap-3 items-start">
        <div className={card}>
          <div className={head}><p className="text-sm font-semibold text-gray-900">What the client has given</p></div>
          <div className="overflow-x-auto"><table className="w-full text-xs">
            <thead className="bg-gray-50"><tr><th className={th}>List</th><th className={th}>Filled in</th><th className={th}>Still to fix</th></tr></thead>
            <tbody>{listsFor(l).map(x => { const v = l.lists[x.key]; return (
              <tr key={x.key} className="border-t border-gray-100"><td className="px-3 py-2 font-medium text-gray-900">{x.label}</td>
                <td className="px-3 py-2 text-gray-700">{v?.rows ? v.rows.toLocaleString('en-IN') : <span className="text-gray-400">Nothing yet</span>}</td>
                <td className="px-3 py-2">{!v?.rows ? <span className="text-gray-400">—</span> : v.to_fix ? <span className="text-amber-800">{v.to_fix.toLocaleString('en-IN')}</span> : <span className="text-emerald-700">All good</span>}</td></tr>
            ) })}</tbody>
          </table></div>
        </div>
        <div className="space-y-3">
          <div className={card}>
            <div className={head}><p className="text-sm font-semibold text-gray-900">Progress</p></div>
            <ol className="px-4 py-3 space-y-2 text-xs">{steps.map(x => <li key={x.label} className="flex items-center gap-2"><span className={`h-2 w-2 shrink-0 rounded-full ${x.at ? 'bg-emerald-500' : 'bg-gray-200'}`} /><span className={x.at ? 'text-gray-800' : 'text-gray-400'}>{x.label}{x.at && x.by ? ` by ${x.by}` : ''}</span><span className="ml-auto text-gray-500">{when(x.at)}</span></li>)}</ol>
          </div>
          <div className={card}>
            <div className={head}><p className="text-sm font-semibold text-gray-900">Files from the client</p></div>
            {l.files.length ? <ul className="px-4 py-3 space-y-1.5 text-xs">{l.files.map((f, i) => <li key={f.id ?? i} className="flex gap-2">{f.id ? <a href={`/onboarding/files/${f.id}`} className="break-all text-blue-700 hover:underline">{f.name}</a> : <span className="break-all text-gray-800">{f.name}</span>}<span className="ml-auto shrink-0 text-gray-500">{when(f.added_at)}</span></li>)}</ul> : <p className="px-4 py-4 text-xs text-gray-400">No files yet.</p>}
          </div>
        </div>
      </div>
    </div>
  )
}

function Workspace({ links, companies, now, actions, notice, linkBase = LINK_BASE }: Props) {
  const params = useSearchParams()
  const view = VIEWS.find(v => v.key === params.get('view')) ?? VIEWS[0]
  const openId = params.get('link')
  const [adding, setAdding] = useState(false)
  const [query, setQuery] = useState('')
  const go = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params.toString())
    for (const [k, v] of Object.entries(patch)) if (v === null) next.delete(k); else next.set(k, v)
    window.history.pushState(null, '', `?${next.toString()}`)
    document.getElementById('workspace-content')?.scrollTo(0, 0)
  }
  const open = (id: string) => { setAdding(false); go({ link: id }) }
  const current = openId ? links.find(l => l.id === openId) : null
  const rows = links.map(l => ({ l, s: onboardingStatus(l), name: l.company }))
  const count = (has: (s: OnboardingStatus) => boolean) => rows.filter(r => has(r.s)).length
  const quiet = links.filter(l => quietDays(l, now)).length
  const shown = matchAccounts(rows.filter(r => view.has(r.s)), query).sort((a, b) => Date.parse(lastActivity(b.l)) - Date.parse(lastActivity(a.l)))
  return (
    <div className="csm-theme space-y-4">
      <header className="csm-hero">
        <div className="relative z-[1] flex flex-wrap items-end gap-4">
          <div className="min-w-0">
            <p className="csm-eyebrow">Onboarding</p>
            <h1 className="csm-display mt-1 text-2xl sm:text-[28px] font-semibold leading-tight text-white">Onboarding workspace</h1>
            <p className="mt-1.5 text-sm text-[#c9cdf0]">One private link per company to collect their stores, users and checklists.</p>
          </div>
          {actions && !current && !adding && <button type="button" onClick={() => { setAdding(true); if (openId) go({ link: null }) }} className={`ml-auto inline-flex items-center gap-1 ${primaryButton}`}><Plus className="w-3.5 h-3.5" aria-hidden="true" />New link</button>}
        </div>
      </header>
      {notice && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">{notice}</p>}
      {current ? <LinkPage key={current.id} l={current} address={linkBase + current.token} now={now} actions={actions} onBack={() => go({ link: null })} />
        : openId ? <div className={`${card} px-4 py-6 text-xs text-gray-500`}>This link is not in the list. <button type="button" onClick={() => go({ link: null })} className="text-blue-700 hover:underline">Back to all links</button></div>
        : <>
          {adding && actions && <NewLink links={links} companies={companies} actions={actions} onDone={open} onOpen={open} onCancel={() => setAdding(false)} />}
          <div className="grid grid-cols-2 xl:grid-cols-4 gap-2">
            <Kpi value={String(count(s => s === 'not_opened'))} label="Not opened" detail="The client has not opened the link" />
            <Kpi value={String(count(s => s === 'filling'))} label="Filling in" detail="Opened, not submitted yet" />
            <Kpi value={String(count(s => s === 'submitted'))} label="Submitted" detail="Ready for your team to check" />
            <Kpi value={String(quiet)} label="Need a reminder" detail="No activity for 3 days or more" />
          </div>
          <nav className="csm-nav" aria-label="Onboarding links">
            {VIEWS.map(v => <button key={v.key} type="button" aria-current={v.key === view.key ? 'page' : undefined} onClick={() => go({ view: v.key === 'all' ? null : v.key })}>{v.label} ({count(v.has)})</button>)}
          </nav>
          <div className={card}>
            <div className="flex items-center px-4 py-2 border-b border-gray-100"><input aria-label="Search companies" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search" className="w-48 text-xs border border-gray-200 rounded-lg px-2 py-1 bg-white" /></div>
            <div className="overflow-x-auto"><table className="w-full text-xs">
              <thead className="bg-gray-50"><tr><th className={th}>Company</th><th className={th}>Status</th><th className={th}>Stores</th><th className={th}>Users</th><th className={th}>Still to fix</th><th className={th}>Last activity</th><th className={th}>Link</th></tr></thead>
              <tbody>
                {shown.map(({ l, s }) => { const q = quietDays(l, now); return (
                  <tr key={l.id} className="border-t border-gray-100 align-top">
                    <td className="px-3 py-2"><button type="button" onClick={() => open(l.id)} className="text-left font-medium text-gray-900 hover:text-blue-700 hover:underline">{l.company}</button><span className="block text-[10px] text-gray-500">{[companyStage(l), l.sent_to].filter(Boolean).join(' · ')}</span></td>
                    <td className="px-3 py-2"><Status s={s} /></td>
                    <td className="px-3 py-2 text-gray-700">{l.lists.stores?.rows ?? '—'}</td>
                    <td className="px-3 py-2 text-gray-700">{l.lists.users?.rows ?? '—'}</td>
                    <td className="px-3 py-2 text-gray-700">{Object.keys(l.lists).length ? toFix(l) : '—'}</td>
                    <td className="px-3 py-2 text-gray-700 whitespace-nowrap">{when(lastActivity(l))}{q > 0 && <span className="block text-[10px] text-amber-800">{plural(q, 'day')} quiet</span>}</td>
                    <td className="px-3 py-1.5">{l.closed_at ? <span className="text-gray-400">Closed</span> : <span className="flex items-center gap-1.5"><a href={linkBase + l.token} target="_blank" rel="noopener" aria-label={`Open ${l.company}'s client page`} className={`inline-flex items-center gap-1 ${secondaryButton}`}><ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />Open</a><CopyButton text={linkBase + l.token} label="Copy" /></span>}</td>
                  </tr>
                ) })}
                {!shown.length && <tr><td colSpan={7} className="px-4 py-8 text-center text-xs text-gray-500">{links.length ? 'No companies in this list.' : 'No links yet.'}</td></tr>}
              </tbody>
            </table></div>
          </div>
        </>}
    </div>
  )
}

export default function OnboardingWorkspace(props: Props) {
  // The list and the open company live in the address, so Back and shared links work.
  return <Suspense fallback={null}><Workspace {...props} /></Suspense>
}
