'use client'

import { useId, useRef, useState } from 'react'
import type { Profile } from '@/lib/types'
import { getInitials } from '@/lib/utils'
import FormatToolbar, { formatTextarea, handleFormatKey } from './FormatToolbar'

interface Props {
  value: string
  onChange: (value: string) => void
  members: Profile[]
  mentionedIds: string[]
  onMentionedIdsChange: (ids: string[]) => void
  placeholder?: string
  rows?: number
  className?: string
  autoFocus?: boolean
}

export default function MentionTextarea({
  value, onChange, members, mentionedIds, onMentionedIdsChange,
  placeholder, rows = 3, className, autoFocus,
}: Props) {
  const ref = useRef<HTMLTextAreaElement>(null)
  const listId = useId()
  const [query, setQuery]         = useState<string | null>(null)
  const [triggerAt, setTriggerAt] = useState(0)
  const [activeIdx, setActiveIdx] = useState(0)

  const matches = query === null
    ? []
    : members
        .filter((m) => {
          const name = (m.full_name ?? m.email).toLowerCase()
          return name.includes(query.toLowerCase())
        })
        .slice(0, 6)

  function detectTrigger(text: string, cursor: number) {
    const upToCursor = text.slice(0, cursor)
    const at = upToCursor.lastIndexOf('@')
    if (at === -1) { setQuery(null); return }
    const between = upToCursor.slice(at + 1)
    if (/\s/.test(between)) { setQuery(null); return }
    const charBefore = at > 0 ? text[at - 1] : ' '
    if (!/\s|^$/.test(charBefore)) { setQuery(null); return }
    setQuery(between)
    setTriggerAt(at)
    setActiveIdx(0)
  }

  function handleChange(e: React.ChangeEvent<HTMLTextAreaElement>) {
    const text = e.target.value
    onChange(text)
    const retained = mentionedIds.filter(id => {
      const member = members.find(item => item.id === id)
      return member ? text.includes(`@${member.full_name ?? member.email}`) : true
    })
    if (retained.length !== mentionedIds.length) onMentionedIdsChange(retained)
    detectTrigger(text, e.target.selectionStart ?? text.length)
  }

  function pick(member: Profile) {
    const name = member.full_name ?? member.email
    const cursor = ref.current?.selectionStart ?? value.length
    const before = value.slice(0, triggerAt)
    const after  = value.slice(cursor)
    const next = `${before}@${name} ${after}`
    onChange(next)
    if (!mentionedIds.includes(member.id)) {
      onMentionedIdsChange([...mentionedIds, member.id])
    }
    setQuery(null)
    requestAnimationFrame(() => {
      const pos = before.length + name.length + 2
      ref.current?.focus()
      ref.current?.setSelectionRange(pos, pos)
    })
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (handleFormatKey(e, ref, value, onChange)) return
    if (query === null || matches.length === 0) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setActiveIdx((i) => (i + 1) % matches.length) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActiveIdx((i) => (i - 1 + matches.length) % matches.length) }
    else if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pick(matches[Math.min(activeIdx, matches.length - 1)]) }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); setQuery(null) }
  }

  return (
    <div className="relative">
      <FormatToolbar onFormat={format => formatTextarea(ref, value, onChange, format)} />
      <textarea
        aria-label="Note content"
        aria-autocomplete="list"
        aria-controls={query !== null && matches.length > 0 ? listId : undefined}
        aria-activedescendant={query !== null && matches.length > 0 ? `${listId}-${Math.min(activeIdx, matches.length - 1)}` : undefined}
        ref={ref}
        value={value}
        onChange={handleChange}
        onKeyDown={handleKeyDown}
        onBlur={() => setTimeout(() => setQuery(null), 150)}
        placeholder={placeholder}
        rows={rows}
        autoFocus={autoFocus}
        className={className}
      />
      {query !== null && matches.length > 0 && (
        <div id={listId} role="listbox" aria-label="Mention a teammate" className="absolute z-20 left-0 right-0 mt-1 bg-white border border-gray-200 rounded-lg shadow-lg py-1 max-h-48 overflow-y-auto">
          {matches.map((m, i) => (
            <button
              key={m.id}
              id={`${listId}-${i}`}
              role="option"
              aria-selected={i === activeIdx}
              tabIndex={-1}
              type="button"
              onPointerDown={(e) => { e.preventDefault(); pick(m) }}
              className={`flex items-center gap-2 w-full px-3 py-1.5 text-left transition-colors ${
                i === activeIdx ? 'bg-blue-50' : 'hover:bg-gray-50'
              }`}
            >
              <span className="w-6 h-6 rounded-full bg-blue-100 text-blue-700 text-[10px] font-semibold flex items-center justify-center flex-shrink-0">
                {getInitials(m.full_name ?? m.email)}
              </span>
              <span className="text-sm text-gray-700 truncate">{m.full_name ?? m.email}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
