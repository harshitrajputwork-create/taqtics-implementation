'use client'

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react'
import { createPortal } from 'react-dom'

/** Portal popovers stay visible outside scrolling tables and narrow sidebars. */
export default function AnchoredPopover({ anchor, onClose, children, width = 240, placement = 'bottom', label, id, className = '' }: {
  anchor: RefObject<HTMLElement | null>
  onClose: () => void
  children: ReactNode
  width?: number
  placement?: 'bottom' | 'right'
  label: string
  id?: string
  className?: string
}) {
  const panel = useRef<HTMLDivElement>(null)
  const close = useRef(onClose)
  const focused = useRef(false)
  close.current = onClose
  const [position, setPosition] = useState<{ top: number; left: number; width: number } | null>(null)

  useLayoutEffect(() => {
    const update = () => {
      if (!anchor.current || !panel.current) return
      const rect = anchor.current.getBoundingClientRect()
      const availableWidth = Math.min(width, window.innerWidth - 24)
      const height = Math.min(panel.current.scrollHeight, window.innerHeight - 24)
      const toRight = placement === 'right' && rect.right + availableWidth + 20 <= window.innerWidth
      const left = Math.max(12, Math.min(toRight ? rect.right + 8 : rect.left, window.innerWidth - availableWidth - 12))
      const preferredTop = toRight ? rect.top : rect.bottom + 6
      const top = Math.max(12, Math.min(preferredTop, window.innerHeight - height - 12))
      setPosition({ top, left, width: availableWidth })
    }
    update()
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    const observer = new ResizeObserver(update)
    if (panel.current) observer.observe(panel.current)
    return () => {
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
      observer.disconnect()
    }
  }, [anchor, width, placement])

  useEffect(() => {
    const outside = (event: PointerEvent) => {
      if (!panel.current?.contains(event.target as Node) && !anchor.current?.contains(event.target as Node)) close.current()
    }
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        event.stopPropagation()
        close.current()
        anchor.current?.focus()
      }
    }
    document.addEventListener('pointerdown', outside)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('pointerdown', outside)
      document.removeEventListener('keydown', key)
    }
  }, [anchor])

  useEffect(() => {
    if (!position || focused.current) return
    focused.current = true
    panel.current?.querySelector<HTMLElement>('textarea,input,button,a[href]')?.focus()
  }, [position])

  return createPortal(<div ref={panel} id={id} role="dialog" aria-label={label}
    className={`workspace-popover ${className}`}
    style={{ position: 'fixed', zIndex: 100, width: position?.width ?? width, top: position?.top ?? 0, left: position?.left ?? 0, visibility: position ? 'visible' : 'hidden', maxHeight: 'calc(100dvh - 24px)', overflowY: 'auto' }}>
    {children}
  </div>, document.body)
}
