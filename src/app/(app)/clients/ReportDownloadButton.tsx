'use client'

import { useState } from 'react'
import { FileDown, Loader2 } from 'lucide-react'

type ReportBlock = { top: number; bottom: number }

export function reportPageSlices(height: number, pageHeight: number, blocks: ReportBlock[]): ReportBlock[] {
  if (height <= 0 || pageHeight <= 0) return []
  const pages: ReportBlock[] = []
  let top = 0
  while (top < height) {
    let bottom = Math.min(top + pageHeight, height)
    // Moving a break above a card can expose another keep-together range,
    // such as its heading. Repeat until the break sits outside both.
    let previous: number
    do {
      previous = bottom
      const crossing = blocks.filter((block) => block.top > top && block.top < bottom && block.bottom > bottom && block.bottom - block.top <= pageHeight)
      if (crossing.length) bottom = Math.min(...crossing.map((block) => block.top))
    } while (bottom < previous)
    pages.push({ top, bottom })
    top = bottom
  }
  return pages
}

export default function ReportDownloadButton({ clientName, report }: { clientName: string; report: 'client-update' | 'go-live-report' | 'go-live-confirmation' }) {
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function download() {
    if (loading) return
    setLoading(true)
    setError(null)
    try {
      const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([import('html2canvas'), import('jspdf')])
      const element = document.getElementById('report-content')
      if (!element) throw new Error('The report is not ready. Reload and try again.')
      await document.fonts.ready

      const blocks: ReportBlock[] = []
      const canvas = await html2canvas(element, {
        scale: 2,
        windowWidth: 1120,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        onclone(document) {
          const reportElement = document.getElementById('report-content')!
          // Edit buttons and hints are for the screen only, as when printing.
          reportElement.querySelectorAll('.no-print').forEach(element => element.remove())
          // Use a consistent paper layout even when the report is exported on a phone.
          reportElement.style.width = '794px'
          reportElement.style.maxWidth = 'none'
          reportElement.style.padding = '24px'
          reportElement.style.margin = '0'
          const origin = reportElement.getBoundingClientRect().top
          const addBlock = (block: Element) => {
            const rect = block.getBoundingClientRect()
            blocks.push({ top: Math.floor((rect.top - origin) * 2), bottom: Math.ceil((rect.bottom - origin) * 2) })
          }
          reportElement.querySelectorAll('tr, h1, h2, h3, p, li, [data-pdf-block], div.rounded-xl').forEach(addBlock)
          if (reportElement.lastElementChild) addBlock(reportElement.lastElementChild)
          reportElement.querySelectorAll('h1, h2, h3').forEach((heading) => {
            const next = heading.nextElementSibling
            if (!next) return
            const firstContent = next.querySelector('tbody tr') ?? (next.matches('p, [data-pdf-block], .rounded-xl') ? next
              : next.querySelector('[data-pdf-block], .rounded-xl, p, li'))
            if (!firstContent) return
            blocks.push({ top: Math.floor((heading.getBoundingClientRect().top - origin) * 2), bottom: Math.ceil((firstContent.getBoundingClientRect().bottom - origin) * 2) })
          })
        },
      })

      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
      const margin = 14
      const contentWidth = pdf.internal.pageSize.getWidth() - margin * 2
      const contentHeight = pdf.internal.pageSize.getHeight() - margin * 2
      const pagePixels = Math.floor(canvas.width * contentHeight / contentWidth)
      // Keep the captured bottom padding: canvas text can extend beyond the
      // DOM line box, so trimming to element bounds can cut off the footer.
      const pages = reportPageSlices(canvas.height, pagePixels, blocks)
      for (const [page, { top, bottom }] of pages.entries()) {
        const slice = document.createElement('canvas')
        slice.width = canvas.width
        slice.height = bottom - top
        const context = slice.getContext('2d')
        if (!context) throw new Error('Your browser could not prepare the PDF. Try again.')
        context.drawImage(canvas, 0, top, canvas.width, slice.height, 0, 0, canvas.width, slice.height)
        if (page > 0) pdf.addPage()
        pdf.addImage(slice.toDataURL('image/png'), 'PNG', margin, margin, contentWidth, slice.height * contentWidth / canvas.width, undefined, 'FAST')
      }
      const safeName = clientName.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'client'
      pdf.save(`${safeName}-${report}.pdf`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not generate the PDF. Try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <button onClick={download} disabled={loading} className="inline-flex items-center gap-2 px-5 py-2 bg-blue-600 text-white rounded-lg text-sm font-semibold hover:bg-blue-700 transition-colors disabled:opacity-60">
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
        {loading ? 'Generating PDF…' : 'Download PDF'}
      </button>
      {error && <p role="alert" className="text-xs text-red-700 max-w-xs">{error}</p>}
    </div>
  )
}
