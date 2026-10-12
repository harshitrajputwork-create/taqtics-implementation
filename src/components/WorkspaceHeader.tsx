'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { ChevronRight, Search, X, ArrowRight, CirclePlus } from 'lucide-react'
import { OverviewIcon, PlannerIcon, TrialIcon, UseCasesIcon, SettingsIcon } from '@/components/icons'
import type { Profile } from '@/lib/types'
import { getInitials } from '@/lib/utils'

const titles: Record<string, string> = { dashboard: 'Overview', clients: 'Clients', trial: 'Free trials', planner: 'Planner', library: 'Use-case library', settings: 'Settings', config: 'Configuration', team: 'Team', changelog: 'What’s new' }
export default function WorkspaceHeader({ user, clients, preview }: { user: Profile; clients: { id: string; name: string }[]; preview: boolean }) {
  const pathname = usePathname()
  const router = useRouter()
  const path = pathname.split('/').filter(Boolean)
  const client = path[0] === 'clients' ? clients.find(item => item.id === path[1]) : null
  const detail = path[1] === 'new' ? 'New client' : client?.name
  const reportTitle = path[2] === 'client-update' ? 'Client update' : path[2] === 'journey-report' ? 'Journey report' : null
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const returnFocus = useRef<HTMLElement | null>(null)
  const destinations = [
    { name: 'Implementation overview', href: '/dashboard', icon: OverviewIcon },
    { name: 'Free trials', href: '/trial', icon: TrialIcon },
    { name: 'Planner & activity', href: '/planner', icon: PlannerIcon },
    ...(user.role !== 'visitor' ? [{ name: 'New client', href: '/clients/new', icon: CirclePlus }] : []),
    ...(user.role === 'admin' ? [{ name: 'Use-case library', href: '/library', icon: UseCasesIcon }, { name: 'Settings', href: '/settings', icon: SettingsIcon }] : []),
  ]
  const matches = clients.filter(c => c.name.toLowerCase().includes(query.trim().toLowerCase()))
  const pages = destinations.filter(p => p.name.toLowerCase().includes(query.trim().toLowerCase()))
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setOpen(value => !value) } }
    const onSearch = () => setOpen(true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('workspace:search', onSearch)
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('workspace:search', onSearch) }
  }, [])
  useEffect(() => { setOpen(false) }, [pathname])
  useEffect(() => {
    if (open) { returnFocus.current = document.activeElement as HTMLElement; setQuery(''); dialog.current?.showModal() }
    else if (dialog.current?.open) { dialog.current.close(); returnFocus.current?.focus() }
  }, [open])
  return <>
    <header className="workspace-header no-print">
      <nav aria-label="Breadcrumb" className="flex items-center gap-2 min-w-0 text-sm text-slate-500"><Link href="/dashboard" className="hover:text-blue-600">Workspace</Link><ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-300" />{detail ? <><Link href="/dashboard">Clients</Link><ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-300" /><span className="truncate text-slate-800 font-medium">{detail}</span>{reportTitle && <><ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-300" /><span className="truncate text-slate-800">{reportTitle}</span></>}</> : <span className="truncate text-slate-800 font-medium">{titles[path[0]] || 'Implementation'}</span>}</nav>
      <div className="flex items-center gap-4 shrink-0"><button ref={trigger} aria-label="Search workspace" aria-haspopup="dialog" onClick={() => setOpen(true)} className="workspace-search"><Search className="w-4 h-4" /><span>Find a client or page</span><kbd>Ctrl K</kbd></button>{preview && <span className="preview-indicator" title="Sample data; no live database connected">Preview</span>}<span className="workspace-avatar" title={user.full_name || user.email}>{getInitials(user.full_name || user.email)}</span></div>
    </header>
    <dialog ref={dialog} onClose={() => setOpen(false)} onClick={e => { if (e.target === dialog.current) setOpen(false) }} aria-labelledby="workspace-search-title" className="command-dialog" onKeyDown={event => {
        if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
        const results = Array.from(dialog.current?.querySelectorAll<HTMLAnchorElement>('.command-results a') ?? [])
        if (!results.length) return
        event.preventDefault()
        const current = results.indexOf(document.activeElement as HTMLAnchorElement)
        const next = event.key === 'ArrowDown' ? (current + 1) % results.length : current <= 0 ? results.length - 1 : current - 1
        results[next].focus()
      }}>
      <div className="command-search"><Search className="w-5 h-5 text-slate-400" /><h2 id="workspace-search-title" className="sr-only">Search workspace</h2><input autoFocus aria-label="Search workspace" placeholder="Find a client or page…" value={query} onChange={e => setQuery(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') { const href = matches[0] ? `/clients/${matches[0].id}` : pages[0]?.href; if (href) { setOpen(false); router.push(href) } } }} /><button aria-label="Close search" onClick={() => setOpen(false)}><X className="w-4 h-4" /></button></div>
      <div className="command-results">{matches.length > 0 && <><p className="command-group">Clients</p>{matches.map(c => <Link key={c.id} href={`/clients/${c.id}`} onClick={() => setOpen(false)}><span className="person-avatar">{getInitials(c.name)}</span><span>{c.name}</span><ArrowRight className="w-4 h-4 ml-auto text-slate-400" /></Link>)}</>}{pages.length > 0 && <><p className="command-group">Pages</p>{pages.map(p => <Link key={p.href} href={p.href} onClick={() => setOpen(false)}><p.icon className="w-4 h-4 text-slate-500" /><span>{p.name}</span></Link>)}</>}{!matches.length && !pages.length && <p className="py-10 text-center text-slate-500">No results for “{query}”.</p>}</div><div className="command-footer">Enter to open the first result <span>Esc to close</span></div>
    </dialog>
  </>
}

