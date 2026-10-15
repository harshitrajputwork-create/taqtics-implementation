'use client'

import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { addDays, addMonths, addYears, endOfWeek, format, isSameMonth, isValid, parse, startOfMonth, startOfWeek } from 'date-fns'
import { CalendarDays, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'
import { popoverHost, useFormReset, usePopoverPosition } from './popover'

export type DateChange = { target: { value: string; name: string } }

export interface DateInputProps {
  id?: string
  name?: string
  value?: string
  defaultValue?: string
  onChange?: (event: DateChange) => void
  min?: string
  max?: string
  disabled?: boolean
  required?: boolean
  placeholder?: string
  className?: string
  title?: string
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
}

const ISO = 'yyyy-MM-dd'
const WEEK = { weekStartsOn: 1 as const }
const DAY_NAMES = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su']

function toDate(value: string | undefined) {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const date = parse(value, ISO, new Date())
  return isValid(date) ? date : null
}

/**
 * A designed replacement for <input type="date">. Values stay yyyy-MM-dd,
 * onChange receives event.target.value, and name/required submit through a
 * hidden field, so existing forms and server actions are unchanged.
 */
export default function DateInput({ id, name, value, defaultValue, onChange, min, max, disabled, required, placeholder = 'Select a date', className = '', title, ...aria }: DateInputProps) {
  const [inner, setInner] = useState(defaultValue ?? '')
  const current = value !== undefined ? value : inner
  const selected = toDate(current)
  const [open, setOpen] = useState(false)
  const [focus, setFocus] = useState(() => selected ?? new Date())
  const trigger = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const grid = useRef<HTMLDivElement>(null)
  const proxy = useRef<HTMLInputElement>(null)
  const dialogId = useId()
  const titleId = `${dialogId}-title`
  const position = usePopoverPosition(open, trigger, panel, 296, 480)
  const placed = position.style.visibility !== 'hidden'
  const minDate = toDate(min), maxDate = toDate(max)
  const allowed = (day: Date) => (!minDate || format(day, ISO) >= format(minDate, ISO)) && (!maxDate || format(day, ISO) <= format(maxDate, ISO))
  useFormReset(proxy, () => setInner(defaultValue ?? ''))

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!trigger.current?.contains(target) && !panel.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  // Keep keyboard focus on the highlighted day while the calendar is open.
  useLayoutEffect(() => {
    if (!open || !placed) return
    const focused = document.activeElement
    if (!panel.current?.contains(focused) || grid.current?.contains(focused)) grid.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus({ preventScroll: true })
  }, [open, placed, focus])

  function show() {
    const today = new Date()
    setFocus(selected ?? (maxDate && format(today, ISO) > format(maxDate, ISO) ? maxDate : minDate && format(today, ISO) < format(minDate, ISO) ? minDate : today))
    setOpen(true)
  }

  function close(returnFocus = true) {
    setOpen(false)
    if (returnFocus) trigger.current?.focus()
  }

  function commit(next: string) {
    if (next !== current) {
      if (value === undefined) setInner(next)
      onChange?.({ target: { value: next, name: name ?? '' } })
    }
    close()
  }

  function onGridKey(event: KeyboardEvent) {
    const moves: Record<string, (day: Date) => Date> = {
      ArrowLeft: day => addDays(day, -1), ArrowRight: day => addDays(day, 1),
      ArrowUp: day => addDays(day, -7), ArrowDown: day => addDays(day, 7),
      Home: day => startOfWeek(day, WEEK), End: day => endOfWeek(day, WEEK),
      PageUp: day => event.shiftKey ? addYears(day, -1) : addMonths(day, -1),
      PageDown: day => event.shiftKey ? addYears(day, 1) : addMonths(day, 1),
    }
    if (moves[event.key]) { event.preventDefault(); setFocus(moves[event.key](focus)) }
    else if ((event.key === 'Enter' || event.key === ' ') && allowed(focus)) { event.preventDefault(); commit(format(focus, ISO)) }
  }

  function onPanelKey(event: KeyboardEvent) {
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
  }

  const monthStart = startOfMonth(focus)
  const first = startOfWeek(monthStart, WEEK)
  const days = Array.from({ length: 42 }, (_, i) => addDays(first, i))
  const todayIso = format(new Date(), ISO)
  const navButton = 'ui-calendar-nav'

  return (
    <span className={`ui-select ${/\bw-full\b/.test(className) ? 'ui-select-block' : ''}`}>
      <button ref={trigger} id={id} type="button" title={title} disabled={disabled}
        aria-haspopup="dialog" aria-expanded={open} aria-controls={open ? dialogId : undefined} aria-required={required || undefined}
        aria-label={aria['aria-label'] ? `${aria['aria-label']}${selected ? `, ${format(selected, 'd MMMM yyyy')}` : ''}` : undefined}
        aria-labelledby={aria['aria-labelledby']} aria-describedby={aria['aria-describedby']}
        onClick={() => open ? setOpen(false) : show()}
        onKeyDown={event => { if (event.key === 'ArrowDown' && event.altKey) { event.preventDefault(); show() } }}
        className={`ui-select-trigger ${className}`}>
        <CalendarDays aria-hidden="true" className="ui-date-icon" />
        <span className={`ui-select-value ${selected ? '' : 'ui-select-placeholder'}`}>{selected ? format(selected, 'd MMM yyyy') : placeholder}</span>
      </button>
      {(name || required) && <input ref={proxy} tabIndex={-1} aria-hidden="true" className="ui-proxy-input" name={name} required={required} disabled={disabled}
        value={current} onChange={() => {}} onFocus={() => trigger.current?.focus()} />}
      {open && createPortal(
        <div ref={panel} id={dialogId} role="dialog" aria-modal="false" aria-labelledby={titleId} className="ui-menu ui-calendar" style={position.style}
          onKeyDown={onPanelKey} onClick={event => event.stopPropagation()}
          onBlur={event => { const next = event.relatedTarget as Node | null; if (next && !panel.current?.contains(next) && next !== trigger.current) close(false) }}>
          <div className="ui-calendar-head">
            <button type="button" className={navButton} aria-label="Previous year" onClick={() => setFocus(addYears(focus, -1))}><ChevronsLeft aria-hidden="true" /></button>
            <button type="button" className={navButton} aria-label="Previous month" onClick={() => setFocus(addMonths(focus, -1))}><ChevronLeft aria-hidden="true" /></button>
            <p id={titleId} aria-live="polite" className="ui-calendar-title">{format(focus, 'MMMM yyyy')}</p>
            <button type="button" className={navButton} aria-label="Next month" onClick={() => setFocus(addMonths(focus, 1))}><ChevronRight aria-hidden="true" /></button>
            <button type="button" className={navButton} aria-label="Next year" onClick={() => setFocus(addYears(focus, 1))}><ChevronsRight aria-hidden="true" /></button>
          </div>
          <div ref={grid} role="grid" aria-labelledby={titleId} onKeyDown={onGridKey}>
            <div role="row" className="ui-calendar-row">{DAY_NAMES.map(day => <span key={day} role="columnheader" className="ui-calendar-weekday">{day}</span>)}</div>
            {Array.from({ length: 6 }, (_, week) => <div key={week} role="row" className="ui-calendar-row">
              {days.slice(week * 7, week * 7 + 7).map(day => {
                const iso = format(day, ISO)
                const isFocus = iso === format(focus, ISO)
                return <span key={iso} role="gridcell" aria-selected={iso === current}>
                  <button type="button" tabIndex={isFocus ? 0 : -1} aria-disabled={!allowed(day) || undefined} aria-label={format(day, 'EEEE d MMMM yyyy')}
                    aria-current={iso === todayIso ? 'date' : undefined}
                    data-outside={!isSameMonth(day, monthStart) || undefined} data-selected={iso === current || undefined}
                    className="ui-calendar-day" onClick={() => { if (allowed(day)) commit(iso) }} onFocus={() => { if (!isFocus) setFocus(day) }}>
                    {format(day, 'd')}
                  </button>
                </span>
              })}
            </div>)}
          </div>
          <div className="ui-calendar-foot">
            <button type="button" disabled={!allowed(new Date())} onClick={() => commit(todayIso)}>Today</button>
            {!required && current && <button type="button" onClick={() => commit('')}>Clear</button>}
          </div>
        </div>, popoverHost(trigger.current))}
    </span>
  )
}
