'use client'

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'

/** Modal dialogs sit in the top layer, so their menus must render inside them. */
export function popoverHost(anchor: HTMLElement | null): HTMLElement {
  return anchor?.closest<HTMLElement>('dialog[open]') ?? document.body
}

/** Fixed position under the anchor, flipping above it when there is more room there. */
export function usePopoverPosition(open: boolean, anchor: RefObject<HTMLElement | null>, panel: RefObject<HTMLElement | null>, minWidth: number, maxHeight = 320) {
  const [style, setStyle] = useState<CSSProperties>({ position: 'fixed', visibility: 'hidden', top: 0, left: 0 })
  useLayoutEffect(() => {
    if (!open) { setStyle({ position: 'fixed', visibility: 'hidden', top: 0, left: 0 }); return }
    const update = () => {
      if (!anchor.current || !panel.current) return
      const rect = anchor.current.getBoundingClientRect()
      const width = Math.min(Math.max(rect.width, minWidth), window.innerWidth - 24)
      const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12))
      // scrollHeight leaves out the borders, which max-height includes.
      const natural = panel.current.scrollHeight + panel.current.offsetHeight - panel.current.clientHeight
      const below = window.innerHeight - rect.bottom - 18
      const above = rect.top - 18
      const downward = below >= Math.min(natural, maxHeight) || below >= above
      const height = Math.min(natural, maxHeight, Math.max(downward ? below : above, 120))
      setStyle({ position: 'fixed', zIndex: 120, left, width, maxHeight: height, top: downward ? rect.bottom + 6 : Math.max(12, rect.top - 6 - height) })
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
  }, [open, anchor, panel, minWidth, maxHeight])
  return { style }
}

/** Uncontrolled fields return to their default when their form is reset. */
export function useFormReset(field: RefObject<HTMLInputElement | null>, reset: () => void) {
  const latest = useRef(reset)
  latest.current = reset
  useEffect(() => {
    const form = field.current?.form
    if (!form) return
    const onReset = () => setTimeout(() => latest.current())
    form.addEventListener('reset', onReset)
    return () => form.removeEventListener('reset', onReset)
  }, [field])
}
