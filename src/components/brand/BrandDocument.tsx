import { Poppins } from 'next/font/google'

/**
 * Client-facing documents follow the Taqtics Brand Guidelines 2026 (A4 document system):
 * Poppins only, a G1 strip on the top edge, the colour logo top-left, an Action Blue eyebrow,
 * Navy headings in Title Case, Ink body copy, navy table headers with 1 px #E4E7EC rules,
 * status colours only for status, and a footer with taqtics.co in Action Blue.
 * The tokens and classes live under `.tq-doc` in globals.css.
 */
const poppins = Poppins({ weight: ['400', '500', '600', '700'], subsets: ['latin'], display: 'swap' })

export const LOGO_SRC = '/brand/taqtics-logo-color.png'

/** The dark bar above a document: back link, view switches, download. Never part of the PDF. */
export function DocToolbar({ children }: { children: React.ReactNode }) {
  return <div className="tq-toolbar no-print">{children}</div>
}

export default function BrandDocument({ toolbar, label, eyebrow, title, subtitle, meta, footerNote, notice, children }: {
  toolbar?: React.ReactNode
  /** Short document label, top-right (e.g. "Go-Live Confirmation Report · Phase 2"). */
  label: string
  eyebrow: string
  title: string
  subtitle?: React.ReactNode
  /** Cover facts in the proposal style: label above value. */
  meta?: [string, React.ReactNode][]
  footerNote?: React.ReactNode
  /** Screen-only note under the title (left out of the PDF and print). */
  notice?: React.ReactNode
  children: React.ReactNode
}) {
  return (
    <div className={`report-page tq-doc min-h-screen ${poppins.className}`}>
      {toolbar && <DocToolbar>{toolbar}</DocToolbar>}
      <div id="report-content" data-doc-label={label} className="tq-page">
        <div className="tq-strip" aria-hidden="true" />
        <div className="tq-body-wrap">
          <header className="tq-head">
            {/* A plain img keeps the logo same-origin and sharp in the html2canvas PDF. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={LOGO_SRC} alt="Taqtics" width={120} height={35} className="tq-logo" />
            <p className="tq-label">{label}</p>
          </header>
          <div className="tq-cover">
            <p className="tq-eyebrow">{eyebrow}</p>
            <h1 className="tq-title">{title}</h1>
            {subtitle && <p className="tq-lead">{subtitle}</p>}
            {notice && <div className="no-print mt-4">{notice}</div>}
            {meta && meta.length > 0 && (
              <dl className="tq-meta">
                {meta.map(([k, v]) => <div key={k} data-pdf-block><dt>{k}</dt><dd>{v || '—'}</dd></div>)}
              </dl>
            )}
          </div>
          <div className="tq-sections">{children}</div>
          <footer className="tq-footer">
            <span className="tq-footer-link">taqtics.co</span>
            <span>{footerNote}</span>
          </footer>
        </div>
      </div>
    </div>
  )
}

export { DocSection, StatusBadge, KpiCard, DocTable, type BadgeTone } from './DocParts'
