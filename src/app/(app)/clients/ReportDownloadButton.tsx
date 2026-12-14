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

/** 174 mm (the A4 text area) at 96 dpi. */
const TEXT_AREA_PX = 658
const PX_PER_MM = 8

/** The G1 signature gradient (Action Blue → Brand Magenta, 90°) as a thin strip for the top edge of each page. */
function gradientStrip(): string {
  const canvas = document.createElement('canvas')
  canvas.width = 840
  canvas.height = 6
  const context = canvas.getContext('2d')!
  const gradient = context.createLinearGradient(0, 0, canvas.width, 0)
  gradient.addColorStop(0, '#0056A5')
  gradient.addColorStop(1, '#A74091')
  context.fillStyle = gradient
  context.fillRect(0, 0, canvas.width, canvas.height)
  return canvas.toDataURL('image/png')
}

/** The page footer in Poppins (drawn on a canvas, since the PDF has no Poppins): taqtics.co in Action Blue, the document, page x of y. */
function footerLine(font: string, label: string, pageText: string, widthMm: number): string {
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(widthMm * PX_PER_MM)
  canvas.height = 5 * PX_PER_MM
  const context = canvas.getContext('2d')!
  const size = Math.round(2.65 * PX_PER_MM) // 7.5 pt
  context.textBaseline = 'middle'
  const y = canvas.height / 2
  context.font = `600 ${size}px ${font}`
  context.fillStyle = '#0056A5'
  context.fillText('taqtics.co', 0, y)
  const linkWidth = context.measureText('taqtics.co').width
  context.font = `400 ${size}px ${font}`
  context.fillStyle = '#667085'
  context.fillText(`  ·  ${label}`, linkWidth, y)
  context.textAlign = 'right'
  context.fillText(pageText, canvas.width, y)
  return canvas.toDataURL('image/png')
}

export default function ReportDownloadButton({ clientName, report }: { clientName: string; report: 'client-update' | 'go-live-report' | 'go-live-confirmation' | 'trial-summary' }) {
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
          // Edit buttons and hints are for the screen only, as when printing. The G1 strip is drawn on every page instead.
          reportElement.querySelectorAll('.no-print, .tq-strip').forEach(element => element.remove())
          // The A4 text area (174 mm at 96 dpi), the same on a phone: 14 px body type prints at 10.5 pt.
          reportElement.style.width = `${TEXT_AREA_PX}px`
          reportElement.style.maxWidth = 'none'
          reportElement.style.padding = '0'
          reportElement.style.margin = '0'
          reportElement.style.borderRadius = '0'
          reportElement.style.boxShadow = 'none'
          reportElement.querySelectorAll<HTMLElement>('.tq-body-wrap').forEach(wrap => { wrap.style.padding = '0' })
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

      // Brand Guidelines A4 document system: 18 mm sides, 20 mm top, 22 mm bottom.
      const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
      const pageWidth = pdf.internal.pageSize.getWidth()
      const pageHeight = pdf.internal.pageSize.getHeight()
      const side = 18, top = 20, bottom = 22
      const contentWidth = pageWidth - side * 2
      const contentHeight = pageHeight - top - bottom
      const pagePixels = Math.floor(canvas.width * contentHeight / contentWidth)
      // Keep the captured bottom padding: canvas text can extend beyond the
      // DOM line box, so trimming to element bounds can cut off the footer.
      const pages = reportPageSlices(canvas.height, pagePixels, blocks)
      const font = getComputedStyle(element).fontFamily
      const label = element.dataset.docLabel ?? clientName
      const strip = gradientStrip()
      for (const [page, { top: from, bottom: to }] of pages.entries()) {
        const slice = document.createElement('canvas')
        slice.width = canvas.width
        slice.height = to - from
        const context = slice.getContext('2d')
        if (!context) throw new Error('Your browser could not prepare the PDF. Try again.')
        context.drawImage(canvas, 0, from, canvas.width, slice.height, 0, 0, canvas.width, slice.height)
        if (page > 0) pdf.addPage()
        pdf.addImage(strip, 'PNG', 0, 0, pageWidth, 1.6, undefined, 'FAST')
        pdf.addImage(slice.toDataURL('image/png'), 'PNG', side, top, contentWidth, slice.height * contentWidth / canvas.width, undefined, 'FAST')
        pdf.setDrawColor(228, 231, 236)
        pdf.setLineWidth(0.35)
        pdf.line(side, pageHeight - 15, pageWidth - side, pageHeight - 15)
        pdf.addImage(footerLine(font, label, `Page ${page + 1} of ${pages.length}`, contentWidth), 'PNG', side, pageHeight - 13.5, contentWidth, 5, undefined, 'FAST')
      }
      // Production naming: lowercase, hyphens inside fields, underscores between them.
      const safeName = clientName.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'client'
      pdf.save(`taqtics_${report}_${safeName}_${new Date().toISOString().slice(0, 10).replaceAll('-', '')}.pdf`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not generate the PDF. Try again.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="flex flex-col items-start gap-2">
      <button onClick={download} disabled={loading} className="tq-btn-primary disabled:opacity-60">
        {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <FileDown className="w-4 h-4" />}
        {loading ? 'Generating PDF…' : 'Download PDF'}
      </button>
      {error && <p role="alert" className="text-xs text-[#FECDCA] max-w-xs">{error}</p>}
    </div>
  )
}
