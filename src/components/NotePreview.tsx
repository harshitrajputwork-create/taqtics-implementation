'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import Link from 'next/link'
import { Pencil } from 'lucide-react'
import RichText from './RichText'
import { formatDate } from '@/lib/utils'
import type { NoteSummary } from '@/lib/latest-note'

export type { NoteSummary }

/**
 * A pencil in the list's Notes column. Hovering or focusing it shows the latest note (or the remark
 * that matters for the account's status); clicking opens the account's notes.
 */
export default function NotePreview({ href, heading, note, mentionClassName, children, className, label, external }: {
  href: string
  heading: string
  note: NoteSummary | null
  mentionClassName?: string
  /** What to hover, such as the account name; a pencil when left out. */
  children?: React.ReactNode
  className?: string
  label?: string
  /** Opens the link in a new tab, for the trial's own subdomain. */
  external?: boolean
}) {
  const anchor = useRef<HTMLAnchorElement>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const id = useId()
  const [box, setBox] = useState<{ top: number; left: number } | null>(null)

  const show = () => {
    if (timer.current) clearTimeout(timer.current)
    const rect = anchor.current?.getBoundingClientRect()
    if (!rect) return
    const width = Math.min(320, window.innerWidth - 24)
    // Under a name the card starts at its left edge; under the pencil it ends at its right edge.
    const left = Math.max(12, Math.min(children ? rect.left : rect.right - width, window.innerWidth - width - 12))
    const below = rect.bottom + 6
    // Opens upward near the bottom of the window.
    setBox({ top: below + 180 > window.innerHeight ? Math.max(12, rect.top - 6 - 180) : below, left })
  }
  const hide = () => { timer.current = setTimeout(() => setBox(null), 120) }
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])
  useEffect(() => {
    if (!box) return
    const close = () => setBox(null)
    window.addEventListener('scroll', close, true)
    return () => window.removeEventListener('scroll', close, true)
  }, [box])

  return (
    <>
      <Link
        ref={anchor}
        href={href}
        onClick={e => e.stopPropagation()}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onKeyDown={e => { if (e.key === 'Escape') setBox(null) }}
        aria-label={children ? label : note ? `${heading}: open notes` : 'No notes yet: open notes'}
        aria-describedby={box ? id : undefined}
        {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
        className={className ?? `inline-flex items-center justify-center rounded-md p-1.5 transition-colors ${note ? 'text-slate-600 hover:text-blue-600 hover:bg-blue-50' : 'text-slate-300 hover:text-slate-500'}`}
      >
        {children ?? <><Pencil className="w-4 h-4" aria-hidden="true" />{note && <span className="sr-only">{heading}</span>}</>}
      </Link>
      {box && createPortal(
        <div
          id={id}
          role="tooltip"
          onMouseEnter={() => timer.current && clearTimeout(timer.current)}
          onMouseLeave={hide}
          style={{ position: 'fixed', top: box.top, left: box.left, width: Math.min(320, window.innerWidth - 24), zIndex: 100 }}
          className="rounded-xl border border-gray-200 bg-white p-3 shadow-lg"
        >
          <p className="text-[10px] font-semibold uppercase tracking-wider text-gray-500">{heading}{note?.source === 'hubspot' && <span className="ml-1.5 rounded bg-orange-50 px-1.5 py-0.5 font-semibold normal-case tracking-normal text-orange-700">From HubSpot</span>}</p>
          {note ? (
            <>
              <RichText text={note.text} mentionClassName={mentionClassName} className="mt-1 max-h-40 overflow-hidden text-sm leading-relaxed text-gray-800" />
              {(note.author || note.at) && <p className="mt-2 text-[11px] text-gray-500">{[note.author, note.at && formatDate(note.at)].filter(Boolean).join(' · ')}</p>}
            </>
          ) : <p className="mt-1 text-sm text-gray-500">Nothing written yet.</p>}
        </div>,
        document.body,
      )}
    </>
  )
}
