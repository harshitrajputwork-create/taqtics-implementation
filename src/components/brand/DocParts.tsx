/** Building blocks for branded client documents (see BrandDocument). Styles live under `.tq-doc` in globals.css. */

/** A numbered section: "01 · ACCOUNT" eyebrow above a Title Case heading. */
export function DocSection({ number, eyebrow, title, action, children }: {
  number?: number; eyebrow?: string; title: string; action?: React.ReactNode; children: React.ReactNode
}) {
  return (
    <section className="tq-section">
      <div data-pdf-block className="tq-section-head">
        <div>
          <p className="tq-eyebrow">{number !== undefined ? `${String(number).padStart(2, '0')} · ` : ''}{eyebrow ?? title}</p>
          <h2 className="tq-h2">{title}</h2>
        </div>
        {action && <div className="no-print shrink-0">{action}</div>}
      </div>
      {children}
    </section>
  )
}

export type BadgeTone = 'success' | 'warning' | 'error' | 'info' | 'neutral'

/** Status only: green done, amber at risk, red late or missing, blue in progress. Always with a label. */
export function StatusBadge({ tone, children }: { tone: BadgeTone; children: React.ReactNode }) {
  return <span className={`tq-badge tq-badge-${tone}`}>{children}</span>
}

export function KpiCard({ label, value, note }: { label: string; value: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="tq-kpi" data-pdf-block>
      <p className="tq-kpi-label">{label}</p>
      <p className="tq-kpi-value">{value}</p>
      {note && <p className="tq-kpi-note">{note}</p>}
    </div>
  )
}

/** A table in the brand style: navy header, 1 px rules. */
export function DocTable({ head, children, minWidth }: { head: React.ReactNode; children: React.ReactNode; minWidth?: number }) {
  return (
    <div className="tq-table-wrap">
      <table className="tq-table" style={minWidth ? { minWidth } : undefined}>
        <thead><tr>{head}</tr></thead>
        <tbody>{children}</tbody>
      </table>
    </div>
  )
}
