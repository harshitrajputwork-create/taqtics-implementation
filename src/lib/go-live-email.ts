/** Escapes text for the email HTML (same rules as lib/email, which is server-only). */
function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string)
}

/** The body of a go-live email to finance: an intro line, a two-column table and a link back to the account. */
export function goLiveMessage({ intro, rows, link, linkLabel }: { intro: string; rows: [string, string][]; link: string; linkLabel: string }): { text: string; html: string } {
  return {
    text: [intro, '', ...rows.map(([k, v]) => `${k}: ${v}`), '', link].join('\n'),
    html: `<p>${esc(intro)}</p>`
      + `<table cellpadding="6" style="border-collapse:collapse;font-family:sans-serif;font-size:14px">${rows.map(([k, v]) => `<tr><td style="color:#555;border-bottom:1px solid #eee">${esc(k)}</td><td style="border-bottom:1px solid #eee"><b>${esc(v)}</b></td></tr>`).join('')}</table>`
      + `<p><a href="${esc(link)}">${esc(linkLabel)}</a></p>`,
  }
}
