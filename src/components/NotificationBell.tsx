'use client'

import { useCallback, useEffect, useRef, useState, useTransition } from 'react'
import AnchoredPopover from './AnchoredPopover'
import { actionErrorMessage } from '@/lib/action-error'
import { useRouter, usePathname } from 'next/navigation'
import { AtSign, CalendarClock, MailCheck, X } from 'lucide-react'
import { NotificationsIcon } from './icons'
import {
  markNotificationReadAction, markAllNotificationsReadAction, getNotificationsDataAction,
} from '@/app/(app)/notifications-actions'
import { formatDateTime, formatDate } from '@/lib/utils'
import { safeReturnPath } from '@/lib/validation'
import type { AppNotification, UpcomingReminder } from '@/lib/types'

interface Props {
  expanded: boolean
}

const POLL_MS = 60_000

export default function NotificationBell({ expanded }: Props) {
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  const [unreadCount, setUnreadCount] = useState(0)
  const [upcoming, setUpcoming] = useState<UpcomingReminder[]>([])
  const [open, setOpen] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const requestId = useRef(0)
  const [isPending, start] = useTransition()
  const btnRef = useRef<HTMLButtonElement>(null)
  const router = useRouter()
  const pathname = usePathname()

  const load = useCallback(async () => {
    const request = ++requestId.current
    try {
      const data = await getNotificationsDataAction()
      if (request !== requestId.current) return
      setNotifications(data.notifications)
      setUnreadCount(data.unreadCount)
      setUpcoming(data.upcoming)
      setError('')
    } catch (reason) {
      if (request === requestId.current) setError(actionErrorMessage(reason, 'Could not load notifications. Try again.'))
    } finally { if (request === requestId.current) setLoading(false) }
  }, [])

  useEffect(() => {
    setOpen(false)
    void load()
    const interval = setInterval(() => { if (!document.hidden) void load() }, POLL_MS)
    return () => { clearInterval(interval); requestId.current++ }
  }, [pathname, load])

  function toggleOpen() {
    setOpen((v) => !v)
  }

  function openNotification(n: AppNotification) {
    start(async () => {
      try {
        if (!n.is_read) {
          await markNotificationReadAction(n.id)
          setNotifications(prev => prev.map(x => x.id === n.id ? { ...x, is_read: true } : x))
          setUnreadCount(count => Math.max(0, count - 1))
        }
        setOpen(false)
        const target = n.link_path.replace(/(\/clients\/[^?#]+)#(note-|notes)/, '$1?tab=notes#$2')
        router.push(safeReturnPath(target))
      } catch (reason) { setError(actionErrorMessage(reason, 'Could not open this notification. Try again.')) }
    })
  }

  function openReminder(r: UpcomingReminder) {
    setOpen(false)
    router.push(r.linkPath)
  }

  function markAllRead() {
    start(async () => {
      try {
        await markAllNotificationsReadAction()
        setNotifications(prev => prev.map(n => ({ ...n, is_read: true })))
        setUnreadCount(0)
        setError('')
      } catch (reason) { setError(actionErrorMessage(reason, 'Could not mark notifications as read. Try again.')) }
    })
  }

  const totalBadge = unreadCount + upcoming.filter((u) => u.overdue).length

  return (
    <>
      <button
        ref={btnRef}
        onClick={toggleOpen}
        title="Notifications" aria-label="Notifications" aria-expanded={open}
        data-tour="notif-bell"
        className={`relative flex items-center gap-3 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-50 transition-colors ${
          expanded ? 'px-3 py-2 w-full' : 'px-2 py-2 justify-center w-full'
        }`}
      >
        <NotificationsIcon aria-hidden="true" className="w-4 h-4 flex-shrink-0" />
        {expanded && <span className="text-sm font-medium flex-1 text-left">Notifications</span>}
        {totalBadge > 0 && expanded && (
          <span className="text-xs bg-red-600 text-white rounded-full px-1.5 py-0.5 font-semibold leading-none">
            {totalBadge}
          </span>
        )}
        {totalBadge > 0 && !expanded && (
          <span className="absolute top-1 right-1 w-2 h-2 bg-red-500 rounded-full" />
        )}
      </button>

      {open && <AnchoredPopover anchor={btnRef} onClose={() => setOpen(false)} label="Notifications" width={340} placement="right" className="bg-white border border-gray-200 rounded-xl shadow-xl">
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-100">
            <h3 className="text-sm font-semibold text-gray-800">Notifications</h3>
            {unreadCount > 0 && (
              <button
                onClick={markAllRead}
                disabled={isPending}
                className="flex items-center gap-1 text-xs text-blue-600 hover:text-blue-700 font-medium"
              >
                <MailCheck aria-hidden="true" className="w-3 h-3" /> Mark all read
              </button>
            )}
            <button type="button" aria-label="Close notifications" onClick={() => { setOpen(false); btnRef.current?.focus() }} className="p-2 -mr-2 text-slate-500"><X className="w-4 h-4" /></button>
          </div>

          {error && <div className="px-4 py-3 bg-red-50 text-xs text-red-700" role="alert">{error}<button type="button" onClick={() => { setLoading(true); void load() }} className="block mt-2 font-medium underline">Retry</button></div>}
          {loading && <p role="status" className="p-4 text-xs text-slate-500">Loading notifications…</p>}

          <div className="max-h-96 overflow-y-auto">
            {upcoming.length > 0 && (
              <div className="border-b border-gray-100">
                <p className="px-4 pt-2.5 pb-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wide">Upcoming due dates</p>
                {upcoming.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => openReminder(r)}
                    className="flex items-start gap-2.5 w-full px-4 py-2 text-left hover:bg-gray-50 transition-colors"
                  >
                    <CalendarClock className={`w-3.5 h-3.5 mt-0.5 flex-shrink-0 ${r.overdue ? 'text-red-500' : 'text-amber-500'}`} />
                    <div className="min-w-0">
                      <p className="text-xs text-gray-700 truncate">{r.label}</p>
                      <p className={`text-[11px] mt-0.5 ${r.overdue ? 'text-red-500 font-medium' : 'text-gray-400'}`}>
                        {r.clientName ? `${r.clientName} · ` : ''}{r.overdue ? 'Overdue' : 'Due'} {formatDate(r.deadline)}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}

            {!loading && !error && notifications.length === 0 && upcoming.length === 0 && (
              <p className="text-xs text-gray-400 text-center py-8">No notifications.</p>
            )}

            {notifications.length > 0 && (
              <div>
                {upcoming.length > 0 && (
                  <p className="px-4 pt-2.5 pb-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wide">Notifications</p>
                )}
                {notifications.map((n) => {
                  const isTrialNotif = !!n.trial_account_id
                  return (
                  <button
                    key={n.id}
                    disabled={isPending}
                    onClick={() => openNotification(n)}
                    className={`flex items-start gap-2.5 w-full px-4 py-2.5 text-left hover:bg-gray-50 transition-colors border-l-2 ${
                      isTrialNotif ? 'border-l-purple-400' : 'border-l-blue-400'
                    } ${!n.is_read ? 'bg-blue-50/50' : ''}`}
                  >
                    {n.type === 'reminder'
                      ? <CalendarClock className="w-3.5 h-3.5 mt-0.5 flex-shrink-0 text-amber-500" />
                      : <AtSign className={`w-3.5 h-3.5 mt-0.5 flex-shrink-0 ${isTrialNotif ? 'text-purple-500' : 'text-blue-500'}`} />}
                    <div className="min-w-0 flex-1">
                      {n.type === 'reminder' ? <>
                        <p className="text-xs font-semibold text-gray-700">{n.client_name ?? 'Client'}</p>
                        {n.preview && <p className="text-xs text-gray-600 mt-0.5">{n.preview}</p>}
                      </> : <>
                        <p className="text-xs text-gray-700">
                          <span className="font-semibold">{n.actor_name ?? 'Someone'}</span> mentioned you
                          {n.client_name && <> in <span className="font-medium">{n.client_name}</span></>}
                        </p>
                        {n.preview && <p className="text-xs text-gray-500 truncate mt-0.5">{n.preview}</p>}
                      </>}
                      <p className="text-[10px] text-gray-400 mt-0.5">{formatDateTime(n.created_at)}</p>
                    </div>
                    {!n.is_read && <span className="w-1.5 h-1.5 rounded-full bg-blue-600 flex-shrink-0 mt-1.5" />}
                  </button>
                  )
                })}
              </div>
            )}
          </div>
        </AnchoredPopover>}
    </>
  )
}


