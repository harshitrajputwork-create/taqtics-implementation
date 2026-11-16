'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { ChevronDown, Columns3 } from 'lucide-react'
import AnchoredPopover from './AnchoredPopover'

/**
 * Shows or hides a table's columns, remembered per browser.
 * `columns` lists every column in table order; null marks one that is always shown.
 * Hiding works through nth-child, so every row of `tableClass` must have one cell per column.
 */
export default function ColumnPicker({ tableClass, storageKey, columns, accentColor = 'blue' }: {
  tableClass: string
  storageKey: string
  columns: (string | null)[]
  accentColor?: 'blue' | 'purple'
}) {
  const [hidden, setHidden] = useState<string[]>([])
  const [open, setOpen] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const panelId = useId()

  useEffect(() => {
    try { setHidden(JSON.parse(localStorage.getItem(storageKey) ?? '[]')) } catch { /* private window: show everything */ }
  }, [storageKey])

  function save(next: string[]) {
    setHidden(next)
    try { localStorage.setItem(storageKey, JSON.stringify(next)) } catch { /* not remembered */ }
  }

  const css = columns.map((c, i) => c && hidden.includes(c) ? `.${tableClass} tr > :nth-child(${i + 1}){display:none}` : '').join('')
  const count = columns.filter(c => c && hidden.includes(c)).length
  const accent = accentColor === 'purple' ? 'bg-purple-50 border-purple-300 text-purple-700 font-medium' : 'bg-blue-50 border-blue-300 text-blue-700 font-medium'
  const check = accentColor === 'purple' ? 'rounded border-gray-300 text-purple-600 focus:ring-purple-500' : 'rounded border-gray-300 text-blue-600 focus:ring-blue-500'

  return (
    <div className="relative">
      {css && <style>{css}</style>}
      <button ref={trigger} type="button" aria-expanded={open} aria-controls={open ? panelId : undefined} onClick={() => setOpen(o => !o)}
        className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-sm border transition-colors ${count ? accent : 'bg-white border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
        <Columns3 className="w-3.5 h-3.5" aria-hidden="true" />
        Columns{count > 0 && <span className="text-xs">· {count} hidden</span>}
        <ChevronDown className="w-3 h-3 opacity-50" aria-hidden="true" />
      </button>
      {open && (
        <AnchoredPopover anchor={trigger} onClose={() => setOpen(false)} id={panelId} label="Columns shown" className="bg-white border border-gray-200 rounded-xl shadow-lg py-1">
          {columns.filter((c): c is string => !!c).map(c => (
            <label key={c} className="flex items-center gap-2.5 px-3 py-2 min-h-11 hover:bg-gray-50 cursor-pointer">
              <input type="checkbox" checked={!hidden.includes(c)} onChange={() => save(hidden.includes(c) ? hidden.filter(h => h !== c) : [...hidden, c])} className={check} />
              <span className="text-sm text-gray-700">{c}</span>
            </label>
          ))}
          {count > 0 && <button type="button" onClick={() => save([])} className="w-full px-3 py-2 text-left text-xs font-medium text-gray-600 hover:bg-gray-50 border-t border-gray-100 mt-1">Show all columns</button>}
        </AnchoredPopover>
      )}
    </div>
  )
}
