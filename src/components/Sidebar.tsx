'use client'

import Link from 'next/link'
import { usePathname, useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { actionErrorMessage } from '@/lib/action-error'
import { createClient } from '@/lib/supabase/client'
import type { Profile } from '@/lib/types'
import { cn, getInitials } from '@/lib/utils'
import { CHANGELOG } from '@/lib/changelog'
import NotificationBell from './NotificationBell'
import { CirclePlus, LogOut, ChevronDown, PanelLeftClose, PanelLeftOpen, ChevronRight, Menu, Moon, Search, Sun, X, BarChart3, Mail, HeartPulse } from 'lucide-react'
import { OverviewIcon, ImplementationIcon, UseCasesIcon, ChangelogIcon, SettingsIcon, PlannerIcon, TrialIcon, TourIcon, ClientIcon } from '@/components/icons'

interface SidebarClient { id: string; name: string; status: string }
interface SidebarProps {
  user: Profile
  clients: SidebarClient[]
  rail: Rail
  /** The CSM workspace: everyone, unless an admin limited it to people picked in Settings. */
  showCsm?: boolean
}

export type Rail = 'light' | 'dark'

const STATUS_DOT: Record<string, string> = {
  on_track:  'bg-green-400',
  at_risk:   'bg-amber-400',
  blocked_on_client: 'bg-red-400',
  handed_over: 'bg-violet-400',
  delayed:   'bg-red-400',
  completed: 'bg-blue-400',
}

// Each person picks a light or dark sidebar. The dark one uses fixed colours (not theme ramps) for the
// original tracker's navy look. The choice is the `rail` cookie, which the layout reads so pages load in it.
const RAIL = {
  light: { bar: 'bg-white border-slate-200', line: 'border-slate-200', item: 'text-slate-600 hover:text-slate-900 hover:bg-slate-100', pill: 'text-slate-500 hover:text-slate-900', strong: 'text-slate-900', muted: 'text-slate-500', hover: 'hover:bg-slate-50', track: 'bg-slate-50', current: 'bg-blue-50', news: 'hover:text-amber-600', error: 'text-red-700' },
  dark: { bar: 'bg-[#0f172a] border-[#1e293b]', line: 'border-[#1e293b]', item: 'text-[#94a3b8] hover:text-white hover:bg-[#1e293b]', pill: 'text-[#94a3b8] hover:text-white', strong: 'text-white', muted: 'text-[#94a3b8]', hover: 'hover:bg-[#1e293b]', track: 'bg-[#1e293b]', current: 'bg-[#334155]', news: 'hover:text-[#fcd34d]', error: 'text-[#fca5a5]' },
}
const MODE_COLOR = { impl: '#2563eb', trial: '#9333ea' }

const recentCount = CHANGELOG.filter((e) => {
  const d = new Date(e.date)
  return (Date.now() - d.getTime()) < 7 * 24 * 60 * 60 * 1000
}).length

export default function Sidebar({ user, clients: allClients, rail: initialRail, showCsm = false }: SidebarProps) {
  // The Clients list shows accounts still being onboarded; handed-over accounts stay findable in search.
  const clients = allClients.filter(c => c.status !== 'handed_over')
  const pathname = usePathname()
  const router   = useRouter()
  const supabase = createClient()

  const [pinned, setPinned]           = useState(true)
  const [hovered, setHovered]         = useState(false)
  const [clientsOpen, setClientsOpen] = useState(true)
  const [mobileOpen, setMobileOpen]   = useState(false)
  const [tourExpanded, setTourExpanded] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [signOutError, setSignOutError] = useState('')
  const [rail, setRail] = useState(initialRail)
  const R = RAIL[rail]
  const sidebar = useRef<HTMLDivElement>(null)
  const menuButton = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    try { setPinned(localStorage.getItem('sidebar_pinned') !== 'false') } catch {}
  }, [])

  // Close the mobile drawer whenever the route changes (link click, back/forward).
  useEffect(() => {
    setMobileOpen(false)
  }, [pathname])

  useEffect(() => {
    if (!mobileOpen) return
    const content = document.getElementById('workspace-content')
    if (content) content.inert = true
    const focusFrame = requestAnimationFrame(() => sidebar.current?.querySelector<HTMLElement>('button[aria-label="Close navigation"]')?.focus())
    const key = (event: KeyboardEvent) => {
      if (document.querySelector('.workspace-popover')) return
      if (event.key === 'Escape') { setMobileOpen(false); menuButton.current?.focus() }
      if (event.key !== 'Tab') return
      const nodes = Array.from(sidebar.current?.querySelectorAll<HTMLElement>('a[href],button:not(:disabled)') ?? []).filter(node => node.getClientRects().length > 0)
      const first = nodes[0], last = nodes[nodes.length - 1]
      if (!sidebar.current?.contains(document.activeElement)) { event.preventDefault(); first?.focus() }
      else if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last?.focus() }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus() }
    }
    const resize = () => { if (window.innerWidth >= 768) setMobileOpen(false) }
    document.addEventListener('keydown', key)
    window.addEventListener('resize', resize)
    return () => { cancelAnimationFrame(focusFrame); if (content) content.inert = false; document.removeEventListener('keydown', key); window.removeEventListener('resize', resize) }
  }, [mobileOpen])

  // The onboarding tour force-expands the sidebar while it's highlighting
  // something inside it (e.g. the mode toggle), so the text labels are
  // visible instead of just icons.
  useEffect(() => {
    function onTourSidebar(e: Event) {
      const show = !!(e as CustomEvent<{ expanded: boolean }>).detail?.expanded
      setTourExpanded(show)
      if (window.innerWidth < 768) setMobileOpen(show)
    }
    window.addEventListener('onboarding:sidebar', onTourSidebar)
    return () => window.removeEventListener('onboarding:sidebar', onTourSidebar)
  }, [])

  const expanded = pinned || hovered || mobileOpen || tourExpanded

  // Mode is derived from the route when the route is mode-defining (/trial/*,
  // /dashboard, /clients/*), and otherwise falls back to the last mode-defining
  // route visited (stored in localStorage) — so shared routes like /planner
  // stay in whichever mode the user was already in instead of resetting to
  // Implementation.
  const [storedMode, setStoredMode] = useState<'trial' | 'impl'>('impl')
  useEffect(() => {
    try { const m = localStorage.getItem('app_mode'); if (m === 'trial' || m === 'impl') setStoredMode(m) } catch {}
  }, [])

  const pathIsTrial = pathname.startsWith('/trial')
  const pathIsImpl  = pathname.startsWith('/dashboard') || pathname.startsWith('/clients')
  const isTrial = pathIsTrial ? true : pathIsImpl ? false : storedMode === 'trial'

  useEffect(() => {
    if (pathIsTrial && storedMode !== 'trial') {
      try { localStorage.setItem('app_mode', 'trial') } catch {}
      setStoredMode('trial')
    } else if (pathIsImpl && storedMode !== 'impl') {
      try { localStorage.setItem('app_mode', 'impl') } catch {}
      setStoredMode('impl')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname])

  const accentBg = rail === 'dark' ? (isTrial ? 'bg-[#9333ea]' : 'bg-[#2563eb]') : (isTrial ? 'bg-purple-600' : 'bg-blue-600')
  const activeItem = rail === 'dark' ? accentBg + ' text-white' : (isTrial ? 'bg-purple-50 text-purple-700' : 'bg-blue-50 text-blue-700')
  const ITEM = R.item

  function toggleRail() {
    const next: Rail = rail === 'dark' ? 'light' : 'dark'
    setRail(next)
    document.cookie = `rail=${next}; path=/; max-age=31536000; samesite=lax`
  }

  // The installed app's window frame takes the mode colour: blue for Implementation, purple for Free trials.
  useEffect(() => {
    const color = MODE_COLOR[isTrial ? 'trial' : 'impl']
    document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]').forEach(meta => { meta.content = color })
  }, [isTrial, pathname])

  function togglePin() {
    const next = !pinned
    setPinned(next)
    try { localStorage.setItem('sidebar_pinned', String(next)) } catch {}
  }

  async function signOut() {
    setSigningOut(true)
    setSignOutError('')
    try {
      const { error } = await supabase.auth.signOut()
      if (error) throw error
      router.push('/login')
      router.refresh()
    } catch (reason) { setSignOutError(actionErrorMessage(reason, 'Could not sign out. Try again.')) }
    finally { setSigningOut(false) }
  }

  const isAdmin = user.role === 'admin'

  function NavLink({ href, label, icon: Icon, badge }: {
    href: string; label: string; icon: React.ElementType; badge?: number
  }) {
    const isActive = pathname === href || (href !== '/dashboard' && pathname.startsWith(href))
    return (
      <Link
        href={href}
        aria-label={label}
        aria-current={isActive ? 'page' : undefined}
        title={!expanded ? label : undefined}
        className={cn(
          'flex items-center gap-3 rounded-lg text-sm font-medium transition-colors relative',
          expanded ? 'px-3 py-2.5' : 'px-2 py-2.5 justify-center',
          isActive ? activeItem : ITEM,
        )}
      >
        <Icon className="w-4 h-4 flex-shrink-0" />
        {expanded && <span className="whitespace-nowrap overflow-hidden text-ellipsis flex-1">{label}</span>}
        {badge !== undefined && badge > 0 && expanded && (
          <span className={cn('text-xs text-white rounded-full px-1.5 py-0.5 font-semibold leading-none', accentBg)}>
            {badge}
          </span>
        )}
        {badge !== undefined && badge > 0 && !expanded && (
          <span className={cn('absolute top-1 right-1 w-2 h-2 rounded-full', accentBg)} />
        )}
      </Link>
    )
  }

  const adminLinks = [
    { href: '/library',  label: 'Use cases', icon: UseCasesIcon },
    { href: '/settings', label: 'Settings',  icon: SettingsIcon },
  ]

  return (
    <>
      {/* Mobile top bar — replaces the docked sidebar below md; zero effect at md and up */}
      <div className={cn('no-print md:hidden fixed top-0 left-0 right-0 z-30 h-14 border-b flex items-center gap-3 px-4', R.bar)}>
        <button
          ref={menuButton}
          aria-label="Open navigation"
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen(true)}
          className={cn('p-1.5 -ml-1.5 rounded-lg transition-colors', R.item)}
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className={cn('w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0', accentBg)}>
          {isTrial ? <TrialIcon className="w-3.5 h-3.5 text-white" /> : <ImplementationIcon className="w-3.5 h-3.5 text-white" />}
        </div>
        <p className={cn('font-semibold text-sm', R.strong)}>{isTrial ? 'Free trials' : 'Implementation'}</p>
        <button type="button" aria-label="Search workspace" onClick={() => window.dispatchEvent(new Event('workspace:search'))} className={cn('ml-auto p-2', R.muted)}><Search className="w-5 h-5" /></button>
      </div>

      {/* Backdrop — mobile only, tap to close */}
      {mobileOpen && (
        <div
          className="no-print md:hidden fixed inset-0 bg-black/40 z-40"
          onClick={() => setMobileOpen(false)}
        />
      )}

      <div
        ref={sidebar}
        role={mobileOpen ? 'dialog' : undefined}
        aria-modal={mobileOpen || undefined}
        aria-label={mobileOpen ? 'Navigation' : undefined}
        className={cn(
          'fixed inset-y-0 left-0 z-50 md:static md:z-auto',
          'tracker-sidebar flex-shrink-0 flex flex-col h-full border-r transition-all duration-200 overflow-hidden',
          rail === 'dark' && 'rail-dark',
          expanded ? 'w-64' : 'w-[52px]',
          mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0',
        )}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
      {/* Brand */}
      <div className={cn('py-5 border-b flex-shrink-0', R.line, expanded ? 'px-5' : 'px-[10px]')}>
        <div className="flex items-center gap-3">
          <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0', accentBg)}>
            {isTrial ? <TrialIcon className="w-4 h-4 text-white" /> : <ImplementationIcon className="w-4 h-4 text-white" />}
          </div>
          {expanded && (
            <div className="min-w-0 overflow-hidden flex-1">
              <p className={cn('font-semibold text-sm leading-tight whitespace-nowrap', R.strong)}>{isTrial ? 'Free trials' : 'Implementation'}</p>
              <p className={cn('text-[11px] tracking-wide', R.muted)}>Taqtics</p>
            </div>
          )}
          {mobileOpen && (
            <button
              aria-label="Close navigation"
              onClick={() => { setMobileOpen(false); menuButton.current?.focus() }}
              className={cn('md:hidden p-1 rounded-lg transition-colors flex-shrink-0', R.item)}
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Implementation / Trial toggle */}
        {expanded ? (
          <div data-tour="mode-toggle" role="group" aria-label="Workspace" className={cn('grid grid-cols-2 gap-1 rounded-lg p-0.5 mt-3', R.track)}>
            <Link
              href="/trial"
              aria-current={isTrial ? 'true' : undefined}
              className={cn(
                'flex min-w-0 items-center justify-center text-center text-xs font-medium leading-4 whitespace-nowrap px-1.5 py-2 rounded-md transition-colors',
                isTrial ? accentBg + ' text-white' : R.pill,
              )}
            >
              Trial
            </Link>
            <Link
              href="/dashboard"
              aria-current={!isTrial ? 'true' : undefined}
              className={cn(
                'flex min-w-0 items-center justify-center text-center text-xs font-medium leading-4 whitespace-nowrap px-1.5 py-2 rounded-md transition-colors',
                !isTrial ? accentBg + ' text-white' : R.pill,
              )}
            >
              Implementation
            </Link>
          </div>
        ) : (
          <Link
            href={isTrial ? '/dashboard' : '/trial'}
            title={isTrial ? 'Switch to implementation' : 'Switch to free trials'}
            data-tour="mode-toggle"
            className={cn('flex items-center justify-center mt-3 py-1.5 rounded-lg transition-colors', ITEM)}
          >
            {isTrial ? <ImplementationIcon className="w-4 h-4" /> : <TrialIcon className="w-4 h-4" />}
          </Link>
        )}
      </div>

      {/* Main nav + client list — scrollable */}
      <nav className={cn('flex-1 py-3 flex flex-col overflow-hidden', expanded ? 'px-3' : 'px-2')}>
        {/* Top links: where the day's work starts */}
        <div className="space-y-0.5 flex-shrink-0">
          {isTrial ? (
            <NavLink href="/trial" label="Free trials" icon={TrialIcon} />
          ) : (
            <>
              <NavLink href="/dashboard" label="Overview" icon={OverviewIcon} />
              {user.role !== 'visitor' && (
                <NavLink href="/clients/new" label="New client" icon={CirclePlus} />
              )}
            </>
          )}
        </div>

        {/* Client list */}
        {!isTrial && clients.length > 0 && (
          <div className="mt-3 flex-1 min-h-0 flex flex-col">
            {expanded ? (
              <>
                <button
                  aria-expanded={clientsOpen}
                  onClick={() => setClientsOpen((v) => !v)}
                  className={cn('flex items-center gap-1.5 px-1 py-1 text-xs font-semibold uppercase tracking-wider transition-colors w-full mb-1', R.pill)}
                >
                  {clientsOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                  <ClientIcon className="w-3.5 h-3.5" aria-hidden="true" /> Clients
                  <span className={cn('ml-auto font-normal normal-case tracking-normal', R.muted)}>
                    {clients.length}
                  </span>
                </button>
                {clientsOpen && (
                  <div className="flex-1 overflow-y-auto space-y-0.5 pr-0.5 sleek-scroll">
                    {clients.map((c) => {
                      const isActive = pathname.startsWith(`/clients/${c.id}`)
                      return (
                        <Link
                          key={c.id}
                          href={`/clients/${c.id}`}
                          className={cn(
                            'flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors',
                            isActive ? activeItem : ITEM,
                          )}
                        >
                          <span className={cn('w-1.5 h-1.5 rounded-full flex-shrink-0', STATUS_DOT[c.status] ?? 'bg-slate-500')} />
                          <span className="truncate">{c.name}</span>
                        </Link>
                      )
                    })}
                  </div>
                )}
              </>
            ) : (
              /* Collapsed: show first few status dots as hint */
              <div className="flex flex-col items-center gap-1 mt-1">
                {clients.slice(0, 5).map((c) => (
                  <Link
                    key={c.id}
                    href={`/clients/${c.id}`}
                    title={c.name}
                    className={cn(
                      'w-8 h-8 rounded-lg flex items-center justify-center transition-colors', R.hover,
                      pathname.startsWith(`/clients/${c.id}`) ? R.current : '',
                    )}
                  >
                    <span className={cn('w-2 h-2 rounded-full', STATUS_DOT[c.status] ?? 'bg-slate-500')} />
                  </Link>
                ))}
                {clients.length > 5 && (
                  <span className={cn('text-[10px]', R.muted)}>+{clients.length - 5}</span>
                )}
              </div>
            )}
          </div>
        )}
      </nav>

      {/* Tools — Planner, Notifications and (admin) Use cases and Settings sit together at the bottom,
          so the client list above keeps the space. */}
      <div className={cn('border-t py-1.5 flex-shrink-0 space-y-0.5', R.line, expanded ? 'px-3' : 'px-2')}>
        <NavLink href="/planner" label="Planner" icon={PlannerIcon} />
        <NavLink href="/analytics" label="Analytics" icon={BarChart3} />
        {showCsm && <NavLink href="/csm" label="Customer success" icon={HeartPulse} />}
        {user.role !== 'visitor' && <NavLink href="/templates" label="Templates" icon={Mail} />}
        <NotificationBell expanded={expanded} itemClass={R.item} />
        {isAdmin && <div data-tour="admin-links" className="space-y-0.5">{adminLinks.map(({ href, label, icon: Icon }) => {
          const isActive = pathname.startsWith(href)
          return (
            <Link
              key={href}
              href={href}
              aria-label={label}
              aria-current={isActive ? 'page' : undefined}
              title={!expanded ? label : undefined}
              className={cn(
                'flex items-center gap-3 rounded-lg text-sm font-medium transition-colors',
                expanded ? 'px-3 py-1.5' : 'px-2 py-1.5 justify-center',
                isActive ? activeItem : ITEM,
              )}
            >
              <Icon className="w-4 h-4 flex-shrink-0" />
              {expanded && <span className="whitespace-nowrap overflow-hidden">{label}</span>}
            </Link>
          )
        })}</div>}
      </div>

      {/* Pin toggle */}
      <div className={cn('border-t pt-1 pb-1 flex-shrink-0', R.line, expanded ? 'px-3' : 'px-2')}>
        <button
          onClick={togglePin}
          title={pinned ? 'Collapse sidebar' : 'Keep sidebar open'}
          className={cn(
            'flex items-center gap-2 rounded-lg transition-colors py-1.5', R.item,
            expanded ? 'px-3 w-full' : 'px-2 justify-center w-full',
          )}
        >
          {pinned
            ? <PanelLeftClose className="w-4 h-4 flex-shrink-0" />
            : <PanelLeftOpen className="w-4 h-4 flex-shrink-0" />}
          {expanded && (
            <span className="text-xs whitespace-nowrap">{pinned ? 'Collapse' : 'Pin open'}</span>
          )}
        </button>
      </div>

      {/* User + sign out */}
      <div className={cn('border-t py-2 flex-shrink-0', R.line, expanded ? 'px-3' : 'px-2')}>
        {signOutError && <p role="alert" className={cn('text-xs p-2', R.error)}>{signOutError}</p>}
        {expanded ? (
          <>
            <div className="flex items-center gap-3 px-3 py-2 mb-1">
              <div className={cn('w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-semibold flex-shrink-0', accentBg)}>
                {getInitials(user.full_name ?? user.email)}
              </div>
              <div className="min-w-0 overflow-hidden flex-1">
                <p className={cn('text-sm font-medium truncate', R.strong)}>
                  {user.full_name ?? user.email.split('@')[0]}
                </p>
                <p className={cn('text-xs capitalize', R.muted)}>{user.role}</p>
              </div>
              <Link
                href="/changelog"
                title="What's new"
                className={cn('relative p-1.5 rounded-lg transition-colors flex-shrink-0', R.muted, R.news, R.hover)}
              >
                <ChangelogIcon className="w-3.5 h-3.5" />
                {recentCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 bg-amber-400 rounded-full" />
                )}
              </Link>
            </div>
            <button
              onClick={toggleRail}
              aria-pressed={rail === 'dark'}
              className={cn('flex items-center gap-3 text-sm w-full px-3 py-2 rounded-lg transition-colors', ITEM)}
            >
              {rail === 'dark' ? <Moon className="w-4 h-4 flex-shrink-0" /> : <Sun className="w-4 h-4 flex-shrink-0" />}
              Dark sidebar
            </button>
            <button
              onClick={() => window.dispatchEvent(new Event('onboarding:start'))}
              className={cn('flex items-center gap-3 text-sm w-full px-3 py-2 rounded-lg transition-colors', ITEM)}
            >
              <TourIcon className="w-4 h-4 flex-shrink-0" />
              Replay tour
            </button>
            <button
              onClick={signOut}
              disabled={signingOut}
              className={cn('flex items-center gap-3 text-sm w-full px-3 py-2 rounded-lg transition-colors', ITEM)}
            >
              <LogOut className="w-4 h-4 flex-shrink-0" />
              {signingOut ? 'Signing out…' : 'Sign out'}
            </button>
          </>
        ) : (
          <div className="flex flex-col items-center gap-1">
            <div
              className={cn('relative w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-semibold', accentBg)}
              title={user.full_name ?? user.email}
            >
              {getInitials(user.full_name ?? user.email)}
            </div>
            <Link
              href="/changelog"
              title="What's new"
              className={cn('relative flex items-center justify-center py-1 w-full rounded-lg transition-colors', R.muted, R.news, R.hover)}
            >
              <ChangelogIcon className="w-3.5 h-3.5" />
              {recentCount > 0 && (
                <span className="absolute top-0.5 right-2.5 w-1.5 h-1.5 bg-amber-400 rounded-full" />
              )}
            </Link>
            <button
              onClick={toggleRail}
              aria-pressed={rail === 'dark'}
              aria-label="Dark sidebar"
              title="Dark sidebar"
              className={cn('flex items-center justify-center py-1.5 w-full rounded-lg transition-colors', ITEM)}
            >
              {rail === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
            <button
              onClick={signOut}
              disabled={signingOut}
              title="Sign out"
              className={cn('flex items-center justify-center py-1.5 w-full rounded-lg transition-colors', ITEM)}
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        )}
      </div>
      </div>
    </>
  )
}
