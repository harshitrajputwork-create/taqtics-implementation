'use client'

import { Children, Fragment, isValidElement, useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { Check, ChevronDown, Search } from 'lucide-react'
import { popoverHost, useFormReset, usePopoverPosition } from './popover'

type Item = { value: string; label: ReactNode; text: string; disabled: boolean; group?: string }

export type SelectChange = { target: { value: string; name: string } }

export interface SelectProps {
  id?: string
  name?: string
  value?: string
  defaultValue?: string
  onChange?: (event: SelectChange) => void
  disabled?: boolean
  required?: boolean
  className?: string
  title?: string
  /** Adds a search box to the menu; on by default for lists longer than 12. */
  searchable?: boolean
  children: ReactNode
  'aria-label'?: string
  'aria-labelledby'?: string
  'aria-describedby'?: string
}

function textOf(node: ReactNode): string {
  if (node === null || node === undefined || typeof node === 'boolean') return ''
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (isValidElement<{ children?: ReactNode }>(node)) return textOf(node.props.children)
  return ''
}

/** Reads the same <option> and <optgroup> children a native select takes. */
function collect(children: ReactNode, group: string | undefined, items: Item[]) {
  Children.forEach(children, child => {
    if (!isValidElement<{ children?: ReactNode; value?: string | number; disabled?: boolean; label?: string }>(child)) return
    const { props } = child
    if (child.type === Fragment) collect(props.children, group, items)
    else if (child.type === 'optgroup') collect(props.children, props.label, items)
    else if (child.type === 'option') {
      const text = textOf(props.children)
      items.push({ value: props.value === undefined ? text : String(props.value), label: props.children, text, disabled: !!props.disabled, group })
    }
  })
  return items
}

/**
 * A designed replacement for <select>. It takes the same option children,
 * value/defaultValue, onChange(event.target.value), name and required props,
 * and submits through a hidden field so forms and server actions are unchanged.
 */
export default function Select({ id, name, value, defaultValue, onChange, disabled, required, className = '', title, searchable, children, ...aria }: SelectProps) {
  const items = collect(children, undefined, [])
  const withSearch = searchable ?? items.length > 12
  const [query, setQuery] = useState('')
  const search = useRef<HTMLInputElement>(null)
  const needle = query.trim().toLowerCase()
  const shown = items.map((item, index) => ({ item, index })).filter(({ item }) => !needle || item.text.toLowerCase().includes(needle))
  const navigable = shown.filter(({ item }) => !item.disabled).map(({ index }) => index)
  const [inner, setInner] = useState(defaultValue ?? items.find(item => !item.disabled)?.value ?? '')
  const current = value !== undefined ? value : inner
  const selectedIndex = Math.max(0, items.findIndex(item => item.value === current))
  const selected = items[selectedIndex] as Item | undefined
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(selectedIndex)
  const trigger = useRef<HTMLButtonElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const proxy = useRef<HTMLInputElement>(null)
  const typed = useRef({ text: '', at: 0 })
  const listId = useId()
  const optionId = (index: number) => `${listId}-${index}`
  const position = usePopoverPosition(open, trigger, list, 200)
  useFormReset(proxy, () => setInner(defaultValue ?? items.find(item => !item.disabled)?.value ?? ''))

  useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      const target = event.target as Node
      if (!trigger.current?.contains(target) && !list.current?.contains(target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const placed = position.style.visibility !== 'hidden'
  useLayoutEffect(() => {
    if (open && placed) document.getElementById(optionId(active))?.scrollIntoView({ block: 'nearest' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, active, placed])
  useLayoutEffect(() => {
    if (open && placed && withSearch) search.current?.focus({ preventScroll: true })
  }, [open, placed, withSearch])

  function close() {
    setOpen(false)
    if (list.current?.contains(document.activeElement)) trigger.current?.focus()
  }

  function choose(index: number) {
    const item = items[index]
    close()
    if (!item || item.disabled) return
    if (item.value !== current) {
      if (value === undefined) setInner(item.value)
      onChange?.({ target: { value: item.value, name: name ?? '' } })
    }
  }

  // Moves through the enabled options currently shown, clamped at both ends.
  function step(from: number, by: number) {
    if (!navigable.length) return from
    let position = navigable.indexOf(from)
    if (position < 0) position = by > 0 ? -1 : navigable.length
    return navigable[Math.min(navigable.length - 1, Math.max(0, position + by))]
  }

  function show(index = selectedIndex, initialQuery = '') {
    setQuery(initialQuery)
    setActive(index)
    setOpen(true)
  }

  function filter(next: string) {
    setQuery(next)
    const lower = next.trim().toLowerCase()
    const first = items.findIndex(item => !item.disabled && (!lower || item.text.toLowerCase().includes(lower)))
    const starts = items.findIndex(item => !item.disabled && lower && item.text.toLowerCase().startsWith(lower))
    setActive(starts >= 0 ? starts : first >= 0 ? first : selectedIndex)
  }

  function onSearchKey(event: KeyboardEvent<HTMLInputElement>) {
    const moves: Record<string, () => number> = {
      ArrowDown: () => step(active, 1), ArrowUp: () => step(active, -1),
      PageDown: () => step(active, 10), PageUp: () => step(active, -10),
    }
    if (moves[event.key]) { event.preventDefault(); setActive(moves[event.key]()) }
    else if (event.key === 'Enter') { event.preventDefault(); if (navigable.includes(active)) choose(active) }
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
    else if (event.key === 'Tab') { event.preventDefault(); close() }
  }

  function typeahead(key: string) {
    const now = Date.now()
    typed.current = { text: now - typed.current.at > 600 ? key : typed.current.text + key, at: now }
    const search = typed.current.text.toLowerCase()
    const start = open ? active : selectedIndex
    const ordered = [...items.slice(start + 1), ...items.slice(0, start + 1)]
    const match = ordered.find(item => !item.disabled && item.text.toLowerCase().startsWith(search))
      ?? ordered.find(item => !item.disabled && item.text.toLowerCase().includes(search))
    if (match) show(items.indexOf(match))
  }

  function onKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const { key } = event
    if (key.length === 1 && key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault()
      if (withSearch) { show(selectedIndex, key); filter(key) } else typeahead(key)
      return
    }
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(key)) { event.preventDefault(); show() }
      else if (key === 'Home') { event.preventDefault(); show(step(-1, 1)) }
      else if (key === 'End') { event.preventDefault(); show(step(items.length, -1)) }
      return
    }
    const moves: Record<string, () => number> = {
      ArrowDown: () => step(active, 1), ArrowUp: () => step(active, -1),
      PageDown: () => step(active, 10), PageUp: () => step(active, -10),
      Home: () => step(-1, 1), End: () => step(items.length, -1),
    }
    if (moves[key]) { event.preventDefault(); setActive(moves[key]()) }
    else if (key === 'Enter' || (key === ' ' && Date.now() - typed.current.at > 600)) { event.preventDefault(); choose(active) }
    else if (key === 'Escape') { event.preventDefault(); event.stopPropagation(); setOpen(false) }
    else if (key === 'Tab') setOpen(false)
  }

  const placeholder = !selected || selected.value === ''
  let lastGroup: string | undefined
  return (
    <span className={`ui-select ${/\bw-full\b/.test(className) ? 'ui-select-block' : ''}`}>
      <button ref={trigger} id={id} type="button" role="combobox" title={title} disabled={disabled}
        aria-haspopup="listbox" aria-expanded={open} aria-controls={open ? listId : undefined}
        aria-activedescendant={open ? optionId(active) : undefined} aria-required={required || undefined}
        aria-label={aria['aria-label']} aria-labelledby={aria['aria-labelledby']} aria-describedby={aria['aria-describedby']}
        onClick={() => open ? setOpen(false) : show()} onKeyDown={onKeyDown}
        className={`ui-select-trigger ${className}`}>
        <span className={`ui-select-value ${placeholder ? 'ui-select-placeholder' : ''}`}>{selected?.label ?? ''}</span>
        <ChevronDown aria-hidden="true" className="ui-select-chevron" />
      </button>
      {(name || required) && <input ref={proxy} tabIndex={-1} aria-hidden="true" className="ui-proxy-input" name={name} required={required} disabled={disabled}
        value={selected?.value ?? ''} onChange={() => {}} onFocus={() => trigger.current?.focus()} />}
      {open && createPortal(
        <div ref={list} className="ui-menu" style={position.style} onClick={event => event.stopPropagation()}
          onMouseDown={event => { if (event.target !== search.current) event.preventDefault() }}>
          {withSearch && <label className="ui-menu-search">
            <Search aria-hidden="true" />
            <input ref={search} value={query} onChange={event => filter(event.target.value)} onKeyDown={onSearchKey}
              role="combobox" aria-expanded="true" aria-controls={listId} aria-autocomplete="list" aria-activedescendant={navigable.includes(active) ? optionId(active) : undefined}
              aria-label="Search options" placeholder="Search…" autoComplete="off" spellCheck={false} />
          </label>}
          <div id={listId} role="listbox" aria-label={aria['aria-label']} aria-labelledby={aria['aria-label'] ? undefined : aria['aria-labelledby'] ?? id}>
          {shown.length === 0 && <p className="ui-menu-empty">No matches</p>}
          {shown.map(({ item, index }) => {
            const heading = item.group !== lastGroup && item.group ? <div role="presentation" className="ui-menu-group">{item.group}</div> : null
            lastGroup = item.group
            return <Fragment key={`${item.value}-${index}`}>{heading}
              <div id={optionId(index)} role="option" aria-selected={index === selectedIndex && !!selected} aria-disabled={item.disabled || undefined}
                data-active={index === active || undefined} className="ui-menu-option"
                onMouseMove={() => { if (!item.disabled && active !== index) setActive(index) }} onClick={() => choose(index)}>
                <span className={`ui-menu-label ${item.value === '' ? 'ui-select-placeholder' : ''}`}>{item.label}</span>
                {index === selectedIndex && selected && <Check aria-hidden="true" className="ui-menu-check" />}
              </div>
            </Fragment>
          })}
          </div>
        </div>, popoverHost(trigger.current))}
    </span>
  )
}
