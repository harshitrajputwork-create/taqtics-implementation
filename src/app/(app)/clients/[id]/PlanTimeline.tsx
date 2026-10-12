'use client'

import { useState, useRef, useEffect } from 'react'
import type { PlanStep, StepStatus } from '@/lib/types'
import { cn } from '@/lib/utils'
import { actionErrorMessage } from '@/lib/action-error'
import { useClientMutation } from './useClientMutation'
import { localDateInput, parsePlanDayRange, dateDayDifference } from './plan-dates'
import { updateStepAction, updateStepNotesAction, updateStepConfigAction } from './actions'
import {
  Circle, CircleDashed, ChevronDown, ChevronUp, ListChecks,
  SquarePen, Save, X, ZoomOut, ZoomIn, Undo2, Loader2,
  Flag, Database, Settings2, ClipboardCheck, GraduationCap, Rocket,
  MessagesSquare, HeartPulse, ListTodo, FileCheck2, LockKeyhole,
} from 'lucide-react'
import { PlanIcon, CompleteIcon, GrowthIcon, HandoverIcon } from '@/components/icons'

// ── helpers ────────────────────────────────────────────────────────────────────

const today = localDateInput

function stepIcon(name: string) {
  if (/report/i.test(name)) return FileCheck2
  if (/kick[ -]?off/i.test(name)) return Flag
  if (/hand[ -]?over|\bkam\b/i.test(name)) return HandoverIcon
  if (/sign[ -]?off|approval/i.test(name)) return ClipboardCheck
  if (/train/i.test(name)) return GraduationCap
  if (/go[ -]?live|roll[ -]?out/i.test(name)) return Rocket
  if (/growth/i.test(name)) return GrowthIcon
  if (/health|open items/i.test(name)) return HeartPulse
  if (/office hour|support/i.test(name)) return MessagesSquare
  if (/config|setup/i.test(name)) return Settings2
  if (/data|import/i.test(name)) return Database
  return ListTodo
}

function parseDayRange(range: string): { startDay: number; endDay: number } {
  return parsePlanDayRange(range) ?? { startDay: 1, endDay: 1 }
}

function addDays(dateStr: string, days: number): Date {
  const d = new Date(dateStr + 'T00:00:00')
  d.setDate(d.getDate() + days)
  return d
}

function fmtShort(d: Date) {
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })
}

function stepDateRange(kickoff: string, range: string): string {
  if (!parsePlanDayRange(range)) return 'Schedule not set'
  const { startDay, endDay } = parseDayRange(range)
  const s = fmtShort(addDays(kickoff, startDay - 1))
  const e = fmtShort(addDays(kickoff, endDay - 1))
  return startDay === endDay ? s : `${s} – ${e}`
}

function calcDeviation(kickoff: string, range: string, realDate: string): number {
  const { endDay } = parseDayRange(range)
  return dateDayDifference(kickoff, realDate) - (endDay - 1)
}

// ── status config ─────────────────────────────────────────────────────────────

const STATUS_CFG: Record<StepStatus, { icon: React.ElementType; color: string; label: string }> = {
  not_started: { icon: Circle,       color: 'text-gray-500', label: 'Not started' },
  in_progress: { icon: CircleDashed, color: 'text-blue-500', label: 'In progress' },
  done:        { icon: CompleteIcon, color: 'text-green-500', label: 'Done' },
}

function DeviationBadge({ days }: { days: number }) {
  if (days === 0)  return <span className="text-xs font-medium px-1.5 py-0.5 rounded-full bg-green-100 text-green-700">On time</span>
  if (days > 0)    return <span className="text-xs font-medium px-1.5 py-0.5 rounded-full bg-red-100 text-red-700">+{days}d late</span>
  return              <span className="text-xs font-medium px-1.5 py-0.5 rounded-full bg-blue-100 text-blue-700">{Math.abs(days)}d early</span>
}

// ── step row (Steps view) ─────────────────────────────────────────────────────

function StepRow({
  step, clientId, canEdit, kickoffDate, blockedReason, signedDays,
}: {
  step: PlanStep; clientId: string; canEdit: boolean; kickoffDate: string | null
  blockedReason?: string | null; signedDays?: number
}) {
  const TaskIcon = stepIcon(step.step_name)
  const { isPending, error, setError, start: startTransition } = useClientMutation()
  const [showMarkDone, setShowMarkDone] = useState(false)
  const [expanded, setExpanded]         = useState(false)
  const [editing, setEditing]           = useState(false)
  const [dateInput, setDateInput] = useState(step.real_date_completed ?? today())
  const [notesInput, setNotesInput] = useState(step.notes ?? '')
  const [saveState, setSaveState]   = useState<'idle' | 'saving' | 'saved'>('idle')
  const [clientVisibleNote, setClientVisibleNote] = useState(step.notes_client_visible ?? false)
  // editable config
  const [editName, setEditName]   = useState(step.step_name)
  const [editRange, setEditRange] = useState(step.ideated_day_range)
  useEffect(() => {
    if (!editing) { setEditName(step.step_name); setEditRange(step.ideated_day_range) }
  }, [editing, step.step_name, step.ideated_day_range])

  const cfg  = STATUS_CFG[step.status]
  const Icon = cfg.icon

  const dateLabel = kickoffDate ? stepDateRange(kickoffDate, step.ideated_day_range) : null
  const deviation =
    step.status === 'done' && step.real_date_completed && kickoffDate && parsePlanDayRange(step.ideated_day_range)
      ? calcDeviation(kickoffDate, step.ideated_day_range, step.real_date_completed)
      : null

  function cycleStatus() {
    if (!canEdit || blockedReason || isPending) return
    const next: Record<StepStatus, StepStatus> = {
      not_started: 'in_progress', in_progress: 'done', done: 'not_started',
    }
    startTransition(async () => {
      await updateStepAction(step.id, clientId, next[step.status], next[step.status] === 'done' ? dateInput : undefined)
    })
  }

  function confirmMarkDone() {
    if (!dateInput || isPending || blockedReason) return
    startTransition(async () => { await updateStepAction(step.id, clientId, 'done', dateInput); setShowMarkDone(false) })
  }

  function undoDone() {
    if (blockedReason || isPending) return
    startTransition(async () => { await updateStepAction(step.id, clientId, 'not_started') })
  }

  async function saveNotes() {
    setSaveState('saving')
    setError(null)
    try {
      await updateStepNotesAction(step.id, clientId, notesInput, clientVisibleNote)
      setSaveState('saved')
    } catch (cause) {
      setError(actionErrorMessage(cause, 'Could not save the notes. Please try again.'))
      setSaveState('idle')
    }
  }

  function saveConfig() {
    if (!editName.trim()) { setError('Enter a step name.'); return }
    if (!parsePlanDayRange(editRange)) { setError('Use a day range such as D1 or D2–D5. The end day must follow the start day.'); return }
    if (signedDays && parsePlanDayRange(editRange)!.endDay > signedDays) { setError(`Keep this step within the signed ${signedDays}-day period.`); return }
    startTransition(async () => { await updateStepConfigAction(step.id, clientId, editName, editRange); setEditing(false) })
  }

  return (
    <div className={cn(
      'border-b border-gray-100 last:border-b-0 transition-colors',
      step.status === 'done'        && 'bg-green-50/40',
      step.status === 'in_progress' && 'bg-blue-50/40',
    )}>
      {error && <p role="alert" className="px-5 pt-3 text-xs text-red-600">{error}</p>}
      {/* main row */}
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-3 px-4 sm:px-5 py-4">
        <button
          onClick={cycleStatus}
          disabled={!canEdit || isPending || Boolean(blockedReason)}
          title={blockedReason || (canEdit ? 'Click to cycle status' : cfg.label)}
          aria-label={`${step.step_name}: ${cfg.label}${blockedReason ? `, ${blockedReason}` : canEdit ? ', change status' : ''}`}
          className={cn('flex-shrink-0 transition-opacity', canEdit && !blockedReason ? 'cursor-pointer hover:opacity-70' : 'cursor-default', isPending && 'opacity-40')}
        >
          <Icon className={cn('w-5 h-5', cfg.color)} />
        </button>

        <div className="flex-1 min-w-0 basis-[calc(100%-3rem)] sm:basis-auto">
          {editing ? (
            <div className="flex items-center gap-2 flex-wrap">
              <input
                disabled={isPending}
                aria-label="Step name"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="text-sm border border-blue-300 rounded-md px-2 py-1 text-gray-800 focus:outline-none focus:ring-1 focus:ring-blue-400 w-48"
                placeholder="Step name"
              />
              <input
                disabled={isPending}
                aria-label="Step day range"
                value={editRange}
                onChange={(e) => setEditRange(e.target.value)}
                className="text-xs border border-blue-300 rounded-md px-2 py-1 text-gray-600 font-mono w-24 focus:outline-none focus:ring-1 focus:ring-blue-400"
                placeholder="D1 or D2-D5"
              />
              <button aria-label="Save step details" onClick={saveConfig} disabled={isPending} className="text-green-600 hover:text-green-700">
                <Save className="w-4 h-4" />
              </button>
              <button aria-label="Cancel step edit" onClick={() => { setEditing(false); setEditName(step.step_name); setEditRange(step.ideated_day_range) }} className="text-gray-400 hover:text-gray-600">
                <X className="w-4 h-4" />
              </button>
            </div>
          ) : (
            <div className="flex items-baseline gap-2 flex-wrap">
              <span className={cn('font-medium text-sm inline-flex items-center gap-1.5', step.status === 'done' ? 'text-gray-400 line-through' : 'text-gray-900')}>
                <TaskIcon className="w-4 h-4 flex-shrink-0" />{step.step_name}
              </span>
              <span className="text-xs font-mono text-gray-400">{step.ideated_day_range}</span>
              {dateLabel && <span className="text-xs text-gray-400">· {dateLabel}</span>}
            </div>
          )}
          {step.status === 'done' && step.real_date_completed && !editing && (
            <div className="flex items-center gap-2 mt-0.5 flex-wrap">
              <span className="text-xs text-green-600">Done {fmtShort(new Date(step.real_date_completed + 'T00:00:00'))}</span>
              {deviation !== null && <DeviationBadge days={deviation} />}
            </div>
          )}
          {step.status === 'in_progress' && !editing && (
            <p className="text-xs text-blue-600 mt-0.5 font-medium">In progress</p>
          )}
          {blockedReason && !editing && <p className="mt-2 flex items-start gap-1.5 text-xs leading-relaxed text-amber-800"><LockKeyhole className="mt-0.5 h-3.5 w-3.5 shrink-0" />{blockedReason}</p>}
        </div>

        {/* edit config (admin only) */}
        {canEdit && !editing && !showMarkDone && (
          <button aria-label={`Edit ${step.step_name}`} onClick={() => { setEditing(true); setExpanded(false); setShowMarkDone(false) }} title="Edit step name / day range" className="text-gray-500 hover:text-blue-600 flex-shrink-0">
            <SquarePen className="w-3.5 h-3.5" />
          </button>
        )}

        {/* Mark done CTA */}
        {canEdit && step.status !== 'done' && !showMarkDone && !editing && (
          <button
            onClick={() => { setDateInput(today()); setShowMarkDone(true); setExpanded(false) }}
            disabled={isPending || Boolean(blockedReason)}
            title={blockedReason || undefined}
            className="inline-flex items-center gap-1.5 flex-shrink-0 px-3 py-1.5 bg-gray-900 text-white rounded-lg text-xs font-semibold hover:bg-gray-700 transition-colors disabled:opacity-40"
          >
            <CompleteIcon className="w-3.5 h-3.5" />Mark done
          </button>
        )}

        {canEdit && step.status === 'done' && !editing && (
          <button onClick={undoDone} disabled={isPending || Boolean(blockedReason)} title={blockedReason || undefined} className="inline-flex items-center gap-1.5 flex-shrink-0 text-xs text-gray-400 hover:text-gray-600 disabled:opacity-40">
            <Undo2 className="w-3.5 h-3.5" />Undo
          </button>
        )}

        {!editing && (
          <button aria-label={`${expanded ? 'Hide' : 'Show'} notes for ${step.step_name}`} aria-expanded={expanded} onClick={() => { setExpanded((v) => !v); setShowMarkDone(false) }} className="text-gray-400 hover:text-gray-600 flex-shrink-0" title="Notes">
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        )}
      </div>

      {/* Mark done panel */}
      {showMarkDone && canEdit && !blockedReason && (
        <div className="px-4 sm:px-14 pb-4 flex items-center gap-3 flex-wrap">
          <label className="text-xs text-gray-500 font-medium">Completion date</label>
          <input
            type="date"
            aria-label="Step completion date"
            max={today()}
            value={dateInput}
            onChange={(e) => setDateInput(e.target.value)}
            className="text-xs border border-gray-200 rounded-lg px-2 py-1.5 text-gray-700 focus:outline-none focus:ring-1 focus:ring-gray-900"
          />
          <button onClick={confirmMarkDone} disabled={isPending || !dateInput} className="px-4 py-1.5 bg-green-600 text-white rounded-lg text-xs font-semibold hover:bg-green-700 transition-colors disabled:opacity-40">
            Confirm done
          </button>
          <button onClick={() => setShowMarkDone(false)} className="text-xs text-gray-400 hover:text-gray-600">Cancel</button>
        </div>
      )}

      {/* Notes panel */}
      {expanded && (
        <div className="px-4 sm:px-14 pb-4 space-y-3">
          {step.description && (
            <p className="text-sm text-gray-500 leading-relaxed">{step.description}</p>
          )}
          {canEdit ? (
            <div>
              <label className="text-xs font-medium text-gray-500 mb-1 block">Notes</label>
              <div className="flex gap-2">
                <textarea
                  disabled={saveState === 'saving'}
                  aria-label={`Notes for ${step.step_name}`}
                  value={notesInput}
                  onChange={(e) => { setNotesInput(e.target.value); setSaveState('idle') }}
                  rows={2}
                  placeholder="Add a note about this step"
                  className="flex-1 text-sm border border-gray-200 rounded-lg px-3 py-2 text-gray-700 placeholder-gray-400 focus:outline-none focus:ring-1 focus:ring-blue-500 resize-none"
                />
                <button
                  onClick={saveNotes}
                  disabled={saveState === 'saving'}
                  className={cn(
                    'inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors self-end',
                    saveState === 'saved' ? 'bg-green-100 text-green-700' : 'bg-gray-100 text-gray-700 hover:bg-gray-200',
                  )}
                >
                  {saveState === 'saving' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : saveState === 'saved' ? <CompleteIcon className="w-3.5 h-3.5" /> : <Save className="w-3.5 h-3.5" />}
                  {saveState === 'saving' ? 'Saving…' : saveState === 'saved' ? 'Saved' : 'Save'}
                </button>
              </div>
              <label className="flex items-center gap-1.5 text-xs text-gray-500 cursor-pointer mt-1">
                <input
                  type="checkbox"
                  disabled={saveState === 'saving'}
                  checked={clientVisibleNote}
                  onChange={(e) => { setClientVisibleNote(e.target.checked); setSaveState('idle') }}
                  className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                />
                Show in Client Update export
              </label>
            </div>
          ) : (
            step.notes && (
              <p className="text-sm text-gray-600 bg-gray-50 rounded-lg px-3 py-2">{step.notes}</p>
            )
          )}
        </div>
      )}
    </div>
  )
}

// ── gantt chart ───────────────────────────────────────────────────────────────

const MIN_COL = 20
const MAX_COL = 64

function GanttChart({
  steps, kickoffDate, clientId, canEdit, signedDays, blockedSteps = {},
}: {
  steps: PlanStep[]; kickoffDate: string | null; clientId: string; canEdit: boolean
  signedDays?: number; blockedSteps?: Record<string, string | null>
}) {
  // A signed period stays fixed even when work completes after its cutoff.
  const plannedEnd = Math.max(30, ...steps.map((s) => parseDayRange(s.ideated_day_range).endDay))
  const actualEnd = kickoffDate ? Math.max(0, ...steps.filter((s) => s.real_date_completed).map((s) => dateDayDifference(kickoffDate, s.real_date_completed!) + 1)) : 0
  const planDays = signedDays ?? Math.ceil(Math.min(3650, Math.max(plannedEnd, actualEnd)) / 5) * 5

  const [colWidth, setColWidth]   = useState(24)
  const [fitCol, setFitCol]       = useState(24)
  const [activeId, setActiveId]   = useState<string | null>(null)
  const [doneDate, setDoneDate]   = useState(today())
  const { isPending, error, start: startTransition } = useClientMutation()
  const wrapperRef    = useRef<HTMLDivElement>(null)
  const userZoomedRef = useRef(false)
  const fitColRef     = useRef(24)

  useEffect(() => {
    const el = wrapperRef.current
    if (!el) return

    const observer = new ResizeObserver(([entry]) => {
      const available = entry.contentRect.width - 180 - 16
      const fit = Math.max(MIN_COL, Math.min(MAX_COL, Math.floor(available / planDays)))
      fitColRef.current = fit
      setFitCol(fit)
      if (!userZoomedRef.current) {
        setColWidth(fit)
      } else {
        setColWidth((w) => Math.max(fit, w))
      }
    })
    observer.observe(el)

    function onWheel(e: WheelEvent) {
      if (!e.ctrlKey) return
      e.preventDefault()
      setColWidth((w) => {
        const next = Math.max(fitColRef.current, Math.min(MAX_COL, w - Math.sign(e.deltaY) * 2))
        userZoomedRef.current = next > fitColRef.current
        return next
      })
    }
    el.addEventListener('wheel', onWheel, { passive: false })

    return () => {
      observer.disconnect()
      el.removeEventListener('wheel', onWheel)
    }
  }, [planDays])

  const sorted = [...steps].sort((a, b) => a.step_order - b.step_order)
  const totalW = planDays * colWidth

  // Today line position
  const todayOffset: number | null = kickoffDate ? (() => {
    const dayNum = dateDayDifference(kickoffDate, today())
    return dayNum >= 0 && dayNum < planDays ? dayNum * colWidth : null
  })() : null

  // Label density: every day when col >= 28px, else every 5
  const labelEvery = planDays > 180 ? 30 : planDays > 60 ? 7 : colWidth >= 28 ? 1 : 5

  function confirmMarkDone(step: PlanStep) {
    if (!doneDate || isPending || blockedSteps[step.id]) return
    startTransition(async () => { await updateStepAction(step.id, clientId, 'done', doneDate); setActiveId(null) })
  }

  return (
    <div ref={wrapperRef}>
      {error && <p role="alert" className="text-xs text-red-600 mb-3">{error}</p>}
      {/* Zoom controls */}
      <div className="flex items-center justify-end gap-1.5 mb-3">
        <span className="text-xs text-gray-400 mr-1">Zoom</span>
        <button
          onClick={() => { userZoomedRef.current = colWidth - 4 > fitCol; setColWidth((w) => Math.max(fitCol, w - 4)) }}
          aria-label="Zoom out timeline"
          disabled={colWidth <= fitCol}
          className="w-6 h-6 rounded border border-gray-200 text-gray-500 hover:bg-gray-100 disabled:opacity-30 flex items-center justify-center"
        >
          <ZoomOut className="w-3 h-3" />
        </button>
        <button
          onClick={() => { userZoomedRef.current = true; setColWidth((w) => Math.min(MAX_COL, w + 4)) }}
          aria-label="Zoom in timeline"
          disabled={colWidth >= MAX_COL}
          className="w-6 h-6 rounded border border-gray-200 text-gray-500 hover:bg-gray-100 disabled:opacity-30 flex items-center justify-center"
        >
          <ZoomIn className="w-3 h-3" />
        </button>
      </div>

      <div className="overflow-x-auto w-full">
        <div style={{ minWidth: 180 + totalW + 16, width: '100%' }}>

          {/* x-axis header */}
          <div className="flex mb-0">
            <div style={{ width: 180 }} className="flex-shrink-0" />
            <div className="relative" style={{ minWidth: totalW, height: 46 }}>
              {/* TODAY chip */}
              {todayOffset !== null && (
                <div className="absolute top-0 z-10" style={{ left: todayOffset, transform: 'translateX(-50%)' }}>
                  <div className="bg-blue-600 text-white text-[10px] font-semibold px-1.5 py-0.5 rounded whitespace-nowrap shadow-sm">
                    TODAY
                  </div>
                </div>
              )}
              {/* D-labels + calendar date */}
              {Array.from({ length: planDays }, (_, i) => i + 1)
                .filter((d) => d === 1 || (d - 1) % labelEvery === 0)
                .map((d) => {
                  const calDate = kickoffDate ? addDays(kickoffDate, d - 1) : null
                  return (
                    <div key={d} className="absolute" style={{ left: (d - 1) * colWidth, top: 12 }}>
                      <div className="text-[10px] font-semibold text-gray-500 leading-none">D{d}</div>
                      {calDate && (
                        <div className="text-[9px] text-gray-400 leading-none mt-0.5 whitespace-nowrap">
                          {calDate.getDate()} {calDate.toLocaleDateString('en-GB', { month: 'short' })}
                        </div>
                      )}
                    </div>
                  )
                })}
            </div>
          </div>

          {/* Step rows */}
          <div>
            {sorted.map((step, idx) => {
              const TaskIcon = stepIcon(step.step_name)
              const scheduled = !!parsePlanDayRange(step.ideated_day_range)
              const { startDay, endDay } = parseDayRange(step.ideated_day_range)
              const barLeft  = Math.min(planDays, startDay - 1) * colWidth
              const barWidth = Math.max(0, Math.min(endDay, planDays) - startDay + 1) * colWidth
              const isDone   = step.status === 'done'
              const isActive = activeId === step.id
              const blockedReason = blockedSteps[step.id]
              const canComplete = canEdit && !isDone && !blockedReason

              let actualBarWidth = 0
              let dev: number | null = null

              if (isDone && step.real_date_completed && kickoffDate) {
                const actualDay = dateDayDifference(kickoffDate, step.real_date_completed) + 1
                actualBarWidth = Math.max(0, Math.min(totalW - barLeft, Math.max((actualDay - startDay + 1) * colWidth, colWidth * 0.5)))
                dev = calcDeviation(kickoffDate, step.ideated_day_range, step.real_date_completed)
              } else if (step.status === 'in_progress') {
                actualBarWidth = barWidth * 0.5
              }

              const barColor =
                isDone
                  ? '#22c55e'
                  : step.status === 'in_progress'
                  ? '#60a5fa'
                  : '#d1d5db'

              return (
                <div key={step.id} className="mb-0">
                  {/* Row */}
                  <div className={`flex items-center ${idx % 2 === 0 ? 'bg-white' : 'bg-gray-50/60'}`} style={{ height: 40 }}>
                    {/* Label */}
                    <div style={{ width: 180 }} className="flex-shrink-0 pr-4 text-right" title={blockedReason || step.step_name}>
                      <div className="text-xs font-medium text-gray-700 flex items-center justify-end gap-1.5 leading-tight"><TaskIcon className="w-3.5 h-3.5 flex-shrink-0" /><span className="truncate">{step.step_name}</span></div>
                      <div className="text-[10px] text-gray-400">{blockedReason && <LockKeyhole className="mr-1 inline h-3 w-3 text-amber-600" />}{kickoffDate ? stepDateRange(kickoffDate, step.ideated_day_range) : step.ideated_day_range}</div>
                    </div>

                    {/* Track */}
                    <div
                      className={cn(
                        'relative flex-1 overflow-visible',
                        canComplete && 'cursor-pointer group',
                      )}
                      style={{ minWidth: totalW, height: 40 }}
                      role={canComplete ? 'button' : undefined}
                      tabIndex={canComplete ? 0 : undefined}
                      title={blockedReason || undefined}
                      aria-label={`${step.step_name}: ${STATUS_CFG[step.status].label}${blockedReason ? `, ${blockedReason}` : canComplete ? ', record completion' : ''}`}
                      aria-expanded={canComplete ? isActive : undefined}
                      aria-disabled={isPending || Boolean(blockedReason) || undefined}
                      onKeyDown={(event) => {
                        if (canComplete && !isPending && (event.key === 'Enter' || event.key === ' ')) {
                          event.preventDefault()
                          setActiveId(isActive ? null : step.id)
                          setDoneDate(today())
                        }
                      }}
                      onClick={() => {
                        if (!canComplete || isPending) return
                        setActiveId(isActive ? null : step.id)
                        setDoneDate(today())
                      }}
                    >
                      {/* Grid line for every day */}
                      {Array.from({ length: planDays + 1 }, (_, i) => i).map((i) => (
                        <div
                          key={i}
                          className="absolute top-0 bottom-0"
                          style={{
                            left: i * colWidth,
                            borderLeft: i % 5 === 0
                              ? '1px solid #d1d5db'
                              : '1px solid #f3f4f6',
                          }}
                        />
                      ))}

                      {/* Today vertical line */}
                      {todayOffset !== null && (
                        <div
                          className="absolute top-0 bottom-0 w-0.5 bg-blue-500 z-10"
                          style={{ left: todayOffset }}
                        />
                      )}

                      {/* Planned bar (faint) */}
                      {scheduled && <div
                        className="absolute top-[11px] h-[18px] rounded-full opacity-20"
                        style={{ left: barLeft, width: barWidth, backgroundColor: barColor }}
                      />}

                      {/* Actual / progress bar */}
                      {scheduled && actualBarWidth > 0 && (
                        <div
                          className="absolute top-[11px] h-[18px] rounded-full transition-all"
                          style={{ left: barLeft, width: actualBarWidth, backgroundColor: barColor }}
                        />
                      )}

                      {/* Hover hint */}
                      {canComplete && (
                        <div className="absolute inset-0 flex items-center justify-start pl-2 opacity-0 group-hover:opacity-100 transition-opacity pointer-events-none" style={{ paddingLeft: barLeft }}>
                          <span className="text-[10px] text-blue-600 font-medium bg-white/90 border border-blue-100 px-1.5 py-0.5 rounded shadow-sm whitespace-nowrap">
                            Click · pick date · mark done
                          </span>
                        </div>
                      )}

                      {/* Deviation label */}
                      {scheduled && dev !== null && (
                        <span
                          className={cn(
                            'absolute text-[10px] font-semibold whitespace-nowrap top-[12px]',
                            dev === 0 ? 'text-green-700' : dev > 0 ? 'text-red-600' : 'text-blue-600',
                          )}
                          style={{ left: barLeft + Math.max(barWidth, actualBarWidth) + 4 }}
                        >
                          {dev === 0 ? <><CompleteIcon className="w-3.5 h-3.5" /><span className="sr-only">On time</span></> : dev > 0 ? `+${dev}d` : `${dev}d`}
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Inline mark-done panel */}
                  {isActive && canComplete && (
                    <div
                      className="flex items-center gap-2 ml-[180px] px-4 py-2.5 bg-blue-50 border border-blue-200 rounded-lg mb-1 flex-wrap"
                      onClick={(e) => e.stopPropagation()}
                    >
                      <span className="text-xs font-semibold text-blue-700 truncate max-w-[140px]">
                        {step.step_name}
                      </span>
                      <label className="text-xs text-blue-600">Done on</label>
                      <input
                        type="date"
                        aria-label={`Completion date for ${step.step_name}`}
                        max={today()}
                        value={doneDate}
                        onChange={(e) => setDoneDate(e.target.value)}
                        className="text-xs border border-blue-200 rounded-md px-2 py-1 text-gray-700 bg-white focus:outline-none focus:ring-1 focus:ring-blue-400"
                      />
                      <button
                        onClick={() => confirmMarkDone(step)}
                        disabled={isPending || !doneDate}
                        className="px-3 py-1 bg-green-600 text-white rounded-md text-xs font-semibold hover:bg-green-700 transition-colors disabled:opacity-40"
                      >
                        {isPending ? '…' : 'Confirm'}
                      </button>
                      <button onClick={() => setActiveId(null)} className="text-xs text-blue-400 hover:text-blue-700">
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>

          {/* Legend */}
          <div className="flex items-center gap-5 mt-3 text-xs text-gray-400" style={{ paddingLeft: 180 }}>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-2 rounded-full bg-gray-300 opacity-40" /> Planned
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-2 rounded-full bg-blue-400" /> In progress
            </span>
            <span className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-2 rounded-full bg-green-500" /> Done
            </span>
            {canEdit && <span>· Click bar to mark done</span>}
          </div>
        </div>
      </div>
    </div>
  )
}

// ── main component ────────────────────────────────────────────────────────────

export default function PlanTimeline({
  steps, clientId, canEdit, kickoffDate, signedDays, blockedSteps = {},
}: {
  steps: PlanStep[]; clientId: string; canEdit: boolean; kickoffDate: string | null
  signedDays?: number; blockedSteps?: Record<string, string | null>
}) {
  const [view, setView] = useState<'gantt' | 'steps'>('gantt')
  useEffect(() => { if (window.matchMedia('(max-width: 767px)').matches) setView('steps') }, [])
  const sorted    = [...steps].sort((a, b) => a.step_order - b.step_order)
  const doneCount = sorted.filter((s) => s.status === 'done').length

  const planDays = signedDays ?? (sorted.length
    ? Math.ceil(Math.max(30, ...sorted.map((s) => parseDayRange(s.ideated_day_range).endDay)) / 5) * 5
    : 30)

  const dateRange = kickoffDate
    ? (() => {
        const s = fmtShort(new Date(kickoffDate + 'T00:00:00'))
        const e = fmtShort(addDays(kickoffDate, planDays - 1))
        return `${s} – ${e}`
      })()
    : null

  return (
    <div className="tracker-plan plan-panel">
      {/* header */}
      <div className="plan-panel-heading flex flex-wrap gap-3 items-center justify-between mb-3">
        <div>
          <div className="flex items-baseline gap-2">
            <h2 className="font-semibold text-gray-900 flex items-center gap-2"><PlanIcon className="w-4 h-4 text-gray-500" />{planDays}-day implementation plan</h2>
            <span className="text-xs font-semibold text-gray-400 bg-gray-100 px-1.5 py-0.5 rounded-full">
              {doneCount}/{sorted.length}
            </span>
          </div>
          {dateRange && (
            <p className="text-xs text-gray-500 mt-0.5">{dateRange}{signedDays ? ' · Signed period' : ''}</p>
          )}
          {signedDays && !kickoffDate && <p className="mt-1 text-xs text-gray-500">Dates start when fee receipt is recorded.</p>}
        </div>

        <div className="flex items-center gap-1 bg-gray-100 rounded-lg p-1">
          <button
            aria-pressed={view === 'gantt'}
            onClick={() => setView('gantt')}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors',
              view === 'gantt' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700',
            )}
          >
            <PlanIcon className="w-3.5 h-3.5" />
            Gantt
          </button>
          <button
            aria-pressed={view === 'steps'}
            onClick={() => setView('steps')}
            className={cn(
              'flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors',
              view === 'steps' ? 'bg-white text-gray-900 shadow-sm' : 'text-gray-500 hover:text-gray-700',
            )}
          >
            <ListChecks className="w-3.5 h-3.5" />
            Steps
          </button>
        </div>
      </div>

      {steps.length === 0 && <p className="text-sm text-gray-500 py-6">No plan steps have been added for this client.</p>}
      {steps.some((s) => !parsePlanDayRange(s.ideated_day_range)) && <p role="alert" className="text-xs text-amber-700 mb-3">Some steps have an invalid day range. Open Steps and edit their schedules.</p>}
      {signedDays && steps.some((s) => parseDayRange(s.ideated_day_range).endDay > signedDays) && <p role="alert" className="mb-3 text-xs text-amber-800">A step extends beyond the signed period. Edit its schedule or record the remaining work for Professional Support.</p>}
      {view === 'gantt' && Object.values(blockedSteps).some(Boolean) && <p className="mb-3 flex items-center gap-2 text-xs text-amber-800"><LockKeyhole className="h-3.5 w-3.5 shrink-0" />Some steps are locked by delivery conditions. Open Steps to see what is required.</p>}
      {/* progress bar */}
      <div className="h-1.5 bg-gray-200 rounded-full mb-4 overflow-hidden">
        <div
          className="h-full bg-green-500 rounded-full transition-all duration-500"
          style={{ width: `${(doneCount / (sorted.length || 1)) * 100}%` }}
        />
      </div>

      {view === 'gantt' ? (
        <div className="bg-white rounded-xl border border-gray-200 p-5">
          <GanttChart
            steps={sorted}
            kickoffDate={kickoffDate}
            clientId={clientId}
            canEdit={canEdit}
            signedDays={signedDays}
            blockedSteps={blockedSteps}
          />
        </div>
      ) : (
        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
          {sorted.map((step) => (
            <StepRow
              key={step.id}
              step={step}
              clientId={clientId}
              canEdit={canEdit}
              kickoffDate={kickoffDate}
              signedDays={signedDays}
              blockedReason={blockedSteps[step.id]}
            />
          ))}
        </div>
      )}

      {canEdit && view === 'steps' && (
        <p className="text-xs text-gray-400 mt-2">
          Select a status circle to update a step. Use “Mark done” to record a completion date, or edit to change the name and schedule.
        </p>
      )}
    </div>
  )
}

