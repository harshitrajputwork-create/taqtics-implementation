'use client'

import { useState, useRef, useId } from 'react'
import AnchoredPopover from './AnchoredPopover'
import { ChevronDown, ListFilter, X, CircleDot, Globe2, UserRound, ContactRound, Ruler, Tags, Handshake } from 'lucide-react'

const filterIcons = {
  Status: CircleDot,
  Country: Globe2,
  Owner: UserRound,
  'Sales SPOC': ContactRound,
  'Ticket size': Tags,
  Size: Ruler,
  KAM: Handshake,
  'Account manager': Handshake,
}

export function unique(arr: (string | null | undefined)[]): string[] {
  return [...new Set(arr.filter(Boolean))] as string[]
}

export default function MultiFilter({
  label,
  options,
  selected,
  onChange,
  accentColor = 'blue',
  compact = false,
}: {
  label: string
  options: string[]
  selected: string[]
  onChange: (v: string[]) => void
  accentColor?: 'blue' | 'purple'
  /** A small icon button for a table column header. */
  compact?: boolean
}) {
  const [open, setOpen] = useState(false)
  const FilterIcon = filterIcons[label as keyof typeof filterIcons] ?? ListFilter
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  function toggle(v: string) {
    onChange(selected.includes(v) ? selected.filter((s) => s !== v) : [...selected, v])
  }

  const active = selected.length > 0
  const activeCls = accentColor === 'purple'
    ? 'bg-purple-50 border-purple-300 text-purple-700 font-medium'
    : 'bg-blue-50 border-blue-300 text-blue-700 font-medium'
  const badgeCls = accentColor === 'purple' ? 'bg-purple-500' : 'bg-blue-600'
  const checkboxCls = accentColor === 'purple'
    ? 'rounded border-gray-300 text-purple-600 focus:ring-purple-500'
    : 'rounded border-gray-300 text-blue-600 focus:ring-blue-500'

  return (
    <div className={compact ? 'inline-flex align-middle' : 'relative'}>
      {compact ? (
        <button ref={trigger} type="button" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen((o) => !o)}
          aria-label={`Filter ${label}${active ? ` (${selected.length} selected)` : ''}`} title={`Filter ${label}`}
          className={`inline-flex items-center justify-center w-[22px] h-[22px] !min-h-0 !min-w-0 rounded ${active ? `${badgeCls} text-white` : 'text-gray-400 hover:text-gray-700 hover:bg-gray-200/70'}`}>
          <ListFilter className="w-3 h-3" aria-hidden="true" />
        </button>
      ) : <button
        ref={trigger}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((o) => !o)}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm border transition-colors ${
          active ? activeCls : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'
        }`}
      >
        <FilterIcon className="w-3.5 h-3.5" aria-hidden="true" />
        {label}
        {active && (
          <span className={`text-white text-xs rounded-full px-1.5 py-0.5 leading-none font-semibold ${badgeCls}`}>
            {selected.length}
          </span>
        )}
        <ChevronDown className="w-3 h-3 opacity-50" />
      </button>}

      {open && (
        <AnchoredPopover anchor={trigger} onClose={() => setOpen(false)} id={panelId} label={`${label} filters`} className="bg-white border border-gray-200 rounded-xl shadow-lg py-1">
          {options.length === 0 && (
            <p className="text-xs text-gray-400 px-3 py-2">No values</p>
          )}
          {options.map((opt) => (
            <label
              key={opt}
              className="flex items-center gap-2.5 px-3 py-2 min-h-11 hover:bg-gray-50 cursor-pointer"
            >
              <input
                type="checkbox"
                checked={selected.includes(opt)}
                onChange={() => toggle(opt)}
                className={checkboxCls}
              />
              <span className="text-sm text-gray-700">{opt}</span>
            </label>
          ))}
          {active && (
            <button
              onClick={() => onChange([])}
              className="flex items-center gap-1.5 w-full px-3 py-2 text-xs text-red-500 hover:bg-red-50 border-t border-gray-100 mt-1"
            >
              <X className="w-3 h-3" /> Clear
            </button>
          )}
        </AnchoredPopover>
      )}
    </div>
  )
}
