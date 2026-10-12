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
import { CirclePlus, LogOut, ChevronDown, PanelLeftClose, PanelLeftOpen, ChevronRight, Menu, Search, X } from 'lucide-react'
import { OverviewIcon, ImplementationIcon, UseCasesIcon, ChangelogIcon, SettingsIcon, PlannerIcon, TrialIcon, TourIcon, ClientIcon } from '@/components/icons'

interface SidebarClient { id: string; name: string; status: string }
interface SidebarProps {
  user: Profile
  clients: SidebarClient[]
}

const STATUS_DOT: Record<string, string> = {
  on_track:  'bg-green-400',
  at_risk:   'bg-amber-400',
  blocked_on_client: 'bg-red-400',
  handed_over: 'bg-violet-400',
  delayed:   'bg-red-400',
  completed: 'bg-blue-400',
}

const recentCount = CHANGELOG.filter((e) => {
  const d = new Date(e.date)
  return (Date.now() - d.getTime()) < 7 * 24 * 60 * 60 * 1000
}).length

export default function Sidebar({ user, clients }: SidebarProps) {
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

  const accentBg = isTrial ? 'bg-purple-500' : 'bg-blue-600'
  const settingsHref = isTrial ? '/trial/settings' : '/settings'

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
          isActive ? (isTrial ? 'bg-purple-50 text-purple-700' : 'bg-blue-50 text-blue-700') : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100',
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

  return (
    <>
      {/* Mobile top bar — replaces the docked sidebar below md; zero effect at md and up */}
      <div className="no-print md:hidden fixed top-0 left-0 right-0 z-30 h-14 bg-white border-b border-slate-200 flex items-center gap-3 px-4">
        <button
          ref={menuButton}
          aria-label="Open navigation"
          aria-expanded={mobileOpen}
          onClick={() => setMobileOpen(true)}
          className="text-slate-600 hover:text-slate-900 p-1.5 -ml-1.5 rounded-lg hover:bg-slate-50 transition-colors"
        >
          <Menu className="w-5 h-5" />
        </button>
        <div className={cn('w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0', accentBg)}>
          {isTrial ? <TrialIcon className="w-3.5 h-3.5 text-white" /> : <ImplementationIcon className="w-3.5 h-3.5 text-white" />}
        </div>
        <p className="text-slate-900 font-semibold text-sm">{isTrial ? 'Free Trials' : 'Implementation'}</p>
        <button type="button" aria-label="Search workspace" onClick={() => window.dispatchEvent(new Event('workspace:search'))} className="ml-auto p-2 text-slate-500"><Search className="w-5 h-5" /></button>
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
          'tracker-sidebar flex-shrink-0 bg-slate-50 flex flex-col h-full border-r border-slate-200 transition-all duration-200 overflow-hidden',
          expanded ? 'w-64' : 'w-[52px]',
          mobileOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0',
        )}
        onMouseEnter={() => setHovered(true)}
        onMouseLeave={() => setHovered(false)}
      >
      {/* Brand */}
      <div className={cn('py-5 border-b border-slate-200 flex-shrink-0', expanded ? 'px-5' : 'px-[10px]')}>
        <div className="flex items-center gap-3">
          <div className={cn('w-8 h-8 rounded-lg flex items-center justify-center flex-shrink-0', accentBg)}>
            {isTrial ? <TrialIcon className="w-4 h-4 text-white" /> : <ImplementationIcon className="w-4 h-4 text-white" />}
          </div>
          {expanded && (
            <div className="min-w-0 overflow-hidden flex-1">
              <p className="text-slate-900 font-semibold text-sm leading-tight whitespace-nowrap">Taqtics</p>
              <p className="text-slate-500 text-[11px] tracking-wide">{isTrial ? 'Free trial workspace' : 'Implementation workspace'}</p>
            </div>
          )}
          {mobileOpen && (
            <button
              aria-label="Close navigation"
              onClick={() => { setMobileOpen(false); menuButton.current?.focus() }}
              className="md:hidden text-slate-500 hover:text-slate-900 p-1 rounded-lg hover:bg-slate-50 transition-colors flex-shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Implementation / Trial toggle */}
        {expanded ? (
          <div data-tour="mode-toggle" role="group" aria-label="Workspace" className="grid grid-cols-2 gap-1 bg-slate-50 rounded-lg p-0.5 mt-3">
            <Link
              href="/trial"
              aria-current={isTrial ? 'true' : undefined}
              className={cn(
                'flex min-w-0 items-center justify-center text-center text-xs font-medium leading-4 whitespace-nowrap px-1.5 py-2 rounded-md transition-colors',
                isTrial ? 'bg-purple-600 text-white' : 'text-slate-500 hover:text-slate-900',
              )}
            >
              Trial
            </Link>
            <Link
              href="/dashboard"
              aria-current={!isTrial ? 'true' : undefined}
              className={cn(
                'flex min-w-0 items-center justify-center text-center text-xs font-medium leading-4 whitespace-nowrap px-1.5 py-2 rounded-md transition-colors',
                !isTrial ? 'bg-blue-600 text-white' : 'text-slate-500 hover:text-slate-900',
              )}
            >
              Implementation
            </Link>
          </div>
        ) : (
          <Link
            href={isTrial ? '/dashboard' : '/trial'}
            title={isTrial ? 'Switch to Implementation' : 'Switch to Free Trial'}
            data-tour="mode-toggle"
            className="flex items-center justify-center mt-3 py-1.5 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
          >
            {isTrial ? <ImplementationIcon className="w-4 h-4" /> : <TrialIcon className="w-4 h-4" />}
          </Link>
        )}
      </div>

      {/* Main nav + client list — scrollable */}
      <nav className={cn('flex-1 py-3 flex flex-col overflow-hidden', expanded ? 'px-3' : 'px-2')}>
        {/* Top links */}
        <div className="space-y-0.5 flex-shrink-0">
          {isTrial ? (
            <NavLink href="/trial" label="Trial Dashboard" icon={TrialIcon} />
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
                  className="flex items-center gap-1.5 px-1 py-1 text-xs font-semibold text-slate-500 uppercase tracking-wider hover:text-slate-800 transition-colors w-full mb-1"
                >
                  {clientsOpen ? <ChevronDown className="w-3 h-3" /> : <ChevronRight className="w-3 h-3" />}
                  <ClientIcon className="w-3.5 h-3.5" aria-hidden="true" /> Clients
                  <span className="ml-auto text-slate-600 font-normal normal-case tracking-normal">
                    {clients.length}
                  </span>
                </button>
                {clientsOpen && (
                  <div className="flex-1 overflow-y-auto space-y-0.5 pr-0.5">
                    {clients.map((c) => {
                      const isActive = pathname.startsWith(`/clients/${c.id}`)
                      return (
                        <Link
                          key={c.id}
                          href={`/clients/${c.id}`}
                          className={cn(
                            'flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-colors',
                            isActive
                              ? (isTrial ? 'bg-purple-50 text-purple-700' : 'bg-blue-50 text-blue-700')
                              : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100',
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
                      'w-8 h-8 rounded-lg flex items-center justify-center transition-colors hover:bg-slate-50',
                      pathname.startsWith(`/clients/${c.id}`) ? 'bg-blue-50' : '',
                    )}
                  >
                    <span className={cn('w-2 h-2 rounded-full', STATUS_DOT[c.status] ?? 'bg-slate-500')} />
                  </Link>
                ))}
                {clients.length > 5 && (
                  <span className="text-[10px] text-slate-600">+{clients.length - 5}</span>
                )}
              </div>
            )}
          </div>
        )}
      </nav>

      {/* Sticky tools — Planner, Notifications, and (admin) Use cases/Settings,
          merged into one compact block so the Clients list above keeps more
          of the available height instead of being squeezed by several
          separately-bordered sections. */}
      <div className={cn('border-t border-slate-200 py-1.5 flex-shrink-0 space-y-0.5', expanded ? 'px-3' : 'px-2')}>
        <NavLink href="/planner" label="Planner" icon={PlannerIcon} />
        <NotificationBell expanded={expanded} />
        {isAdmin && <div data-tour="admin-links">{[
          { href: '/library',    label: 'Use cases', icon: UseCasesIcon },
          { href: settingsHref,  label: 'Settings',  icon: SettingsIcon },
        ].map(({ href, label, icon: Icon }) => {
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
                isActive ? (isTrial ? 'bg-purple-50 text-purple-700' : 'bg-blue-50 text-blue-700') : 'text-slate-600 hover:text-slate-900 hover:bg-slate-100',
              )}
            >
              <Icon className="w-4 h-4 flex-shrink-0" />
              {expanded && <span className="whitespace-nowrap overflow-hidden">{label}</span>}
            </Link>
          )
        })}</div>}
      </div>

      {/* Pin toggle */}
      <div className={cn('border-t border-slate-200 pt-1 pb-1 flex-shrink-0', expanded ? 'px-3' : 'px-2')}>
        <button
          onClick={togglePin}
          title={pinned ? 'Collapse sidebar' : 'Keep sidebar open'}
          className={cn(
            'flex items-center gap-2 rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors py-1.5',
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
      <div className={cn('border-t border-slate-200 py-2 flex-shrink-0', expanded ? 'px-3' : 'px-2')}>
        {signOutError && <p role="alert" className="text-xs text-red-700 p-2">{signOutError}</p>}
        {expanded ? (
          <>
            <div className="flex items-center gap-3 px-3 py-2 mb-1">
              <div className={cn('w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-semibold flex-shrink-0', accentBg)}>
                {getInitials(user.full_name ?? user.email)}
              </div>
              <div className="min-w-0 overflow-hidden flex-1">
                <p className="text-slate-900 text-sm font-medium truncate">
                  {user.full_name ?? user.email.split('@')[0]}
                </p>
                <p className="text-slate-500 text-xs capitalize">{user.role}</p>
              </div>
              <Link
                href="/changelog"
                title="What's new"
                className="relative p-1.5 text-slate-500 hover:text-amber-300 hover:bg-slate-50 rounded-lg transition-colors flex-shrink-0"
              >
                <ChangelogIcon className="w-3.5 h-3.5" />
                {recentCount > 0 && (
                  <span className="absolute top-0.5 right-0.5 w-1.5 h-1.5 bg-amber-400 rounded-full" />
                )}
              </Link>
            </div>
            <button
              onClick={() => window.dispatchEvent(new Event('onboarding:start'))}
              className="flex items-center gap-3 text-slate-500 hover:text-slate-900 text-sm w-full px-3 py-2 rounded-lg hover:bg-slate-50 transition-colors"
            >
              <TourIcon className="w-4 h-4 flex-shrink-0" />
              Replay tour
            </button>
            <button
              onClick={signOut}
              disabled={signingOut}
              className="flex items-center gap-3 text-slate-500 hover:text-slate-900 text-sm w-full px-3 py-2 rounded-lg hover:bg-slate-50 transition-colors"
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
              className="relative flex items-center justify-center py-1 w-full rounded-lg text-slate-500 hover:text-amber-300 hover:bg-slate-50 transition-colors"
            >
              <ChangelogIcon className="w-3.5 h-3.5" />
              {recentCount > 0 && (
                <span className="absolute top-0.5 right-2.5 w-1.5 h-1.5 bg-amber-400 rounded-full" />
              )}
            </Link>
            <button
              onClick={signOut}
              disabled={signingOut}
              title="Sign out"
              className="flex items-center justify-center py-1.5 w-full rounded-lg text-slate-600 hover:text-slate-900 hover:bg-slate-100 transition-colors"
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


