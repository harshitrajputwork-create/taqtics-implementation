'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { CalendarRange } from 'lucide-react'
import { dayRange } from '@/lib/validation'
import { popoverHost, usePopoverPosition } from './popover'

/**
 * Picks a range of onboarding days (Day 1 to `total`). Plans are made before
 * the fee receipt fixes Day 1, so this chooses days rather than dates.
 * The value stays in the plan's "D5" or "D5–D14" form.
 */
export default function DayRangeInput({ value, onChange, total, id, className = '', 'aria-label': ariaLabel }: {
  value: string
  onChange: (value: string) => void
  total: number
  id?: string
  className?: string
  'aria-label'?: string
}) {
  const parsed = dayRange(value)
  const [open, setOpen] = useState(false)
  const [start, setStart] = useState<number | null>(null)
  const [hover, setHover] = useState<number | null>(null)
  const [focusDay, setFocusDay] = useState(1)
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const dialogId = useId()
  const position = usePopoverPosition(open, trigger, panel, 300, 420)
  const placed = position.style.visibility !== 'hidden'

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!trigger.current?.contains(target) && !panel.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  useLayoutEffect(() => {
    if (open && placed) grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({ preventScroll: true })
  }, [open, placed, focusDay])

  function show() {
    setStart(null)
    setHover(null)
    setFocusDay(Math.min(parsed?.startDay ?? 1, total))
    setOpen(true)
  }

  function close() {
    setOpen(false)
    trigger.current?.focus()
  }

  function commit(from: number, to: number) {
    const [a, b] = from <= to ? [from, to] : [to, from]
    onChange(a === b ? `D${a}` : `D${a}–D${b}`)
    close()
  }

  // First pick sets the start; the second sets the end, in either order.
  function pick(day: number) {
    if (start === null) { setStart(day); setHover(day) } else commit(start, day)
  }

  function onKey(event: KeyboardEvent) {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
    if (moves[event.key] !== undefined) {
      event.preventDefault()
      const next = Math.min(total, Math.max(1, focusDay + moves[event.key]))
      setFocusDay(next)
      if (start !== null) setHover(next)
    } else if (event.key === 'Home' || event.key === 'End') {
      event.preventDefault()
      setFocusDay(event.key === 'Home' ? 1 : total)
    } else if (event.key === 'Escape') {
      event.preventDefault(); event.stopPropagation(); close()
    }
  }

  const low = start !== null ? Math.min(start, hover ?? start) : parsed?.startDay ?? 0
  const high = start !== null ? Math.max(start, hover ?? start) : parsed?.endDay ?? 0
  const outOfPeriod = parsed ? parsed.endDay > total : false
  const label = parsed ? (parsed.startDay === parsed.endDay ? `Day ${parsed.startDay}` : `Day ${parsed.startDay} – Day ${parsed.endDay}`) : 'Choose days'

  return (
    <span className={`ui-select ${/\bw-full\b/.test(className) ? 'ui-select-block' : ''}`}>
      <button ref={trigger} id={id} type="button" aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? dialogId : undefined}
        aria-label={ariaLabel ? `${ariaLabel}: ${label}` : undefined} aria-invalid={!parsed || outOfPeriod || undefined}
        onClick={() => open ? setOpen(false) : show()} className={`ui-select-trigger ${className}`}>
        <CalendarRange aria-hidden="true" className="ui-date-icon" />
        <span className={`ui-select-value ${parsed ? '' : 'ui-select-placeholder'}`}>{label}</span>
      </button>
      {open && createPortal(
        <div ref={panel} id={dialogId} role="dialog" aria-label={ariaLabel ?? 'Choose days'} className="ui-menu ui-calendar ui-day-range" style={position.style}
          onKeyDown={onKey} onClick={event => event.stopPropagation()}
          onBlur={event => { const next = event.relatedTarget as Node | null; if (next && !panel.current?.contains(next) && next !== trigger.current) setOpen(false) }}>
          <p className="ui-calendar-title" aria-live="polite">{start === null ? 'Choose the first day' : `From day ${start}. Choose the last day.`}</p>
          <p className="ui-day-range-hint">Onboarding days 1–{total}. Day 1 is the fee receipt date.</p>
          <div ref={grid} role="group" aria-label="Onboarding days" className="ui-day-range-grid">
            {Array.from({ length: total }, (_, i) => i + 1).map(day => {
              const inRange = day >= low && day <= high
              return <button key={day} type="button" tabIndex={day === focusDay ? 0 : -1} aria-label={`Day ${day}`}
                aria-pressed={inRange} data-edge={(day === low || day === high) && inRange || undefined} data-range={inRange || undefined}
                className="ui-calendar-day" onClick={() => pick(day)} onMouseEnter={() => { if (start !== null) setHover(day) }}
                onFocus={() => setFocusDay(day)}>{day}</button>
            })}
          </div>
          <div className="ui-calendar-foot">
            {start !== null
              ? <button type="button" onClick={() => commit(start, start)}>Only day {start}</button>
              : <button type="button" onClick={() => commit(1, total)}>Whole period</button>}
            <button type="button" onClick={close}>Cancel</button>
          </div>
        </div>, popoverHost(trigger.current))}
    </span>
  )
}
