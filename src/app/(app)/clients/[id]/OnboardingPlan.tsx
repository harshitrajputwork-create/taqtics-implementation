'use client'

import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns'
import { Check } from 'lucide-react'
import DateInput from '@/components/ui/DateInput'
import { MARKERS, periodOf, plannedOn } from '@/lib/implementations'
import { todayIso } from '@/lib/utils'
import { isInherited, useMarkers, type MarkerTarget } from '../MarkerBoxes'

const DAY = 864e5
const days = (a: string, b: string) => differenceInCalendarDays(parseISO(b), parseISO(a))

/** The nine markers against their planned dates: tick a box to mark it done, change its date to backdate. */
export default function OnboardingPlan({ target, canEdit, heading, extra, bare }: { target: MarkerTarget; canEdit: boolean; heading?: string; extra?: string; bare?: boolean }) {
  const client = target.plan
  const { map, set, error, pending } = useMarkers(target)
  const today = todayIso()
  const period = periodOf(client)
  const base = client.tentative_start ?? client.kickoff_date
  const rows = MARKERS.map((m, i) => ({ ...m, planned: plannedOn(client, m.key), done: map[m.key], prevPlanned: i ? plannedOn(client, MARKERS[i - 1].key) : null }))
  const doneCount = rows.filter(r => r.done).length

  // The chart runs from the earliest date to the latest of the plan, the work done and today.
  const dates = [base, today, ...rows.map(r => r.planned), ...rows.map(r => r.done?.done_on)].filter(Boolean) as string[]
  const from = dates.reduce((a, b) => (a < b ? a : b))
  const to = format(addDays(parseISO(dates.reduce((a, b) => (a > b ? a : b))), 2), 'yyyy-MM-dd')
  const span = Math.max(1, days(from, to))
  const pos = (date: string) => `${Math.min(100, Math.max(0, days(from, date) / span * 100))}%`
  const width = (a: string, b: string) => `${Math.max(1.2, Math.min(100, days(a, b) / span * 100))}%`
  const ticks = Array.from({ length: 8 }, (_, i) => format(new Date(parseISO(from).getTime() + span * DAY * i / 7), 'yyyy-MM-dd'))

  return (
    <div id={bare ? undefined : 'plan'} className={bare ? '' : 'bg-white border border-gray-200 rounded-xl overflow-hidden scroll-mt-24'}>
      <div className="flex items-center gap-2 px-4 py-2.5 border-b border-gray-100">
        <p className="text-sm font-semibold text-gray-900">{heading ?? `${period}-day onboarding plan`}</p>
        <span className="text-xs text-gray-500">{doneCount}/9 done{extra ? ` · ${extra}` : ''}</span>
        <span className="ml-auto text-[11px] text-gray-500">Click a box to tick it · change the date to backdate</span>
      </div>
      {error && <p role="alert" className="text-xs text-red-600 px-4 pt-2">{error}</p>}
      {!base && <p className="px-4 py-2 text-xs text-amber-700 bg-amber-50">Set a tentative or actual start date in Edit details to plan the markers.</p>}
      <div className="overflow-x-auto">
        <table className="w-full min-w-[860px] text-xs">
          <thead>
            <tr className="text-left text-[10px] font-semibold uppercase tracking-wider text-gray-500">
              <th className="pl-4 py-2 w-[230px]">Marker</th><th className="px-2 w-[60px]">Planned</th><th className="px-2 w-[130px]">Actual</th><th className="px-1 w-[64px]" />
              <th className="relative pr-4">
                <div className="relative h-4">{ticks.map(t => <span key={t} className="absolute -translate-x-1/2 whitespace-nowrap font-normal normal-case tracking-normal text-gray-400" style={{ left: pos(t) }}>{format(parseISO(t), 'd MMM')}</span>)}</div>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map(r => {
              const inherited = isInherited(target, r.key)
              const late = !r.done && !inherited && !!r.planned && r.planned < today
              const delta = r.done && r.planned ? days(r.planned, r.done.done_on) : null
              return (
                <tr key={r.key} className="border-t border-gray-50">
                  <td className="pl-4 py-1.5">
                    <span className="flex items-center gap-2">
                      <button type="button" disabled={!canEdit || pending || inherited} aria-pressed={!!r.done} aria-label={`${r.label}: ${inherited ? 'from the account' : r.done ? 'done, click to untick' : 'click to tick'}`}
                        onClick={() => { if (r.key === 'handed_over' && !r.done && !window.confirm(`Hand ${target.name} over to Customer Success?`)) return; set(r.key, !r.done) }}
                        className={`milestone-box shrink-0 rounded-md border flex items-center justify-center text-[10px] font-bold ${r.done ? 'bg-green-700 border-green-700 text-white' : late ? 'milestone-late bg-red-50 border-red-300 text-red-600' : 'bg-white border-gray-300'}`}>
                        {r.done ? <Check className="w-3.5 h-3.5" strokeWidth={3} aria-hidden="true" /> : late ? '!' : null}
                      </button>
                      <span className="text-gray-800 truncate" title={r.done?.done_by_name ? `${r.label} · ticked by ${r.done.done_by_name}` : r.label}>{r.label}</span>
                    </span>
                  </td>
                  <td className="px-2 text-gray-500 whitespace-nowrap">{r.planned ? format(parseISO(r.planned), 'd MMM') : '—'}</td>
                  <td className="px-2">
                    <DateInput aria-label={`${r.label} actual date`} value={r.done?.done_on ?? ''} disabled={!canEdit || pending || inherited} max={today}
                      onChange={e => { if (e.target.value) set(r.key, true, e.target.value) }} className="text-xs border border-gray-200 rounded-md px-1.5 py-0.5 w-[118px] bg-white" />
                  </td>
                  <td className="px-1 whitespace-nowrap">
                    {delta !== null ? <span className={`px-1.5 py-0.5 rounded text-[10px] font-semibold ${delta > 0 ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`}>{delta === 0 ? 'on time' : `${delta > 0 ? '+' : ''}${delta}d`}</span>
                      : late && r.planned ? <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-red-50 text-red-700">{days(r.planned, today)}d late</span> : null}
                  </td>
                  <td className="pr-4">
                    <div className="relative h-3">
                      {r.planned && <span className="absolute top-0.5 h-2 rounded-full bg-gray-100" style={{ left: pos(r.prevPlanned ?? base ?? r.planned), width: width(r.prevPlanned ?? base ?? r.planned, r.planned) }} />}
                      {r.done && <span className="absolute top-0 h-3 rounded-full bg-green-700" style={{ left: pos(r.planned && r.planned < r.done.done_on ? r.planned : r.done.done_on), width: width(r.planned && r.planned < r.done.done_on ? r.planned : r.done.done_on, r.done.done_on) }} />}
                      {late && r.planned && <span className="absolute top-0 h-3 rounded-full bg-red-300" style={{ left: pos(r.planned), width: width(r.planned, today) }} />}
                      <span className="absolute -top-1 bottom-[-4px] w-px bg-blue-600" style={{ left: pos(today) }} aria-hidden="true" />
                    </div>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-4 px-4 py-2 text-[11px] text-gray-500 border-t border-gray-50">
        <span className="flex items-center gap-1"><span className="w-3 h-2 rounded-full bg-gray-100" />Planned</span>
        <span className="flex items-center gap-1"><span className="w-3 h-2 rounded-full bg-green-700" />Done</span>
        <span className="flex items-center gap-1"><span className="w-3 h-2 rounded-full bg-red-300" />Late</span>
        <span className="flex items-center gap-1"><span className="w-px h-3 bg-blue-600" />Today</span>
        {client.tentative_start && client.kickoff_date && <span>Tentative start {format(parseISO(client.tentative_start), 'd MMM')} · actual {format(parseISO(client.kickoff_date), 'd MMM')} ({days(client.tentative_start, client.kickoff_date) >= 0 ? '+' : ''}{days(client.tentative_start, client.kickoff_date)}d)</span>}
      </div>
    </div>
  )
}
