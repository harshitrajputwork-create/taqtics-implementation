'use client'

import { useEffect } from 'react'
import { useRouter, useSearchParams } from 'next/navigation'

/** Follow notification anchors, including older links that used the wrong tab. */
export default function ScrollToHashHighlight() {
  const router = useRouter()
  const searchParams = useSearchParams()
  useEffect(() => {
    let reveal: ReturnType<typeof setTimeout> | undefined
    let cleanup: ReturnType<typeof setTimeout> | undefined
    let highlighted: HTMLElement | null = null
    const clear = () => {
      clearTimeout(reveal)
      clearTimeout(cleanup)
      highlighted?.classList.remove('breathe-highlight')
    }
    const follow = () => {
      clear()
      let hash: string
      try { hash = decodeURIComponent(window.location.hash.slice(1)) } catch { return }
      if (!hash) return
      const query = new URLSearchParams(window.location.search)
      const isClient = window.location.pathname.startsWith('/clients/')
      // Notes, deviations and activity all live on the plan tab.
      const tab = hash.startsWith('note-') || hash === 'notes' || hash.startsWith('dev-') || hash === 'deviation-log' || hash === 'activity' ? 'plan' : null
      if (isClient && tab && (query.get('tab') || 'plan') !== tab) {
        if (tab === 'plan') query.delete('tab'); else query.set('tab', tab)
        router.replace(`${window.location.pathname}${query.size ? `?${query}` : ''}#${encodeURIComponent(hash)}`)
        return
      }
      reveal = setTimeout(() => {
        highlighted = document.getElementById(hash)
        if (!highlighted) return
        highlighted.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'center' })
        highlighted.classList.add('breathe-highlight')
        cleanup = setTimeout(() => highlighted?.classList.remove('breathe-highlight'), 2400)
      }, 150)
    }
    follow()
    window.addEventListener('hashchange', follow)
    return () => { clear(); window.removeEventListener('hashchange', follow) }
  }, [router, searchParams])
  return null
}
