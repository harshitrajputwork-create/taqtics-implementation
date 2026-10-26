// Records each client's Functional / Non-Functional store count in public.store_counts.
// Run by .github/workflows/store-counts.yml on the 1st and 15th; can also be run by hand:
//   DB_URL=... TAQTICS_PASSWORD_OPERATION_1=... TAQTICS_PASSWORD_OPERATION_2=... TAQTICS_PASSWORD_OPERATION_5=... node scripts/store-counts.cjs
// Clients are read from the database (account_url must be https://{subdomain}.taqtics.co). Clients that
// already have today's snapshot are skipped, so a second run the same day only fills in failures.
// With SEND_FINANCE_EMAIL=true it then emails finance the day's list (needs SMTP_USER and SMTP_PASSWORD).
// Passwords come from the environment only and are never logged or stored.

/** Small RFC 4180 parser: quoted fields may contain commas, quotes and line breaks. */
function parseCsv(text) {
  const rows = []; let row = [], field = '', quoted = false
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++ }
      else if (ch === '"') quoted = false
      else field += ch
    } else if (ch === '"') quoted = true
    else if (ch === ',') { row.push(field); field = '' }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = '' }
    else field += ch
  }
  if (field || row.length) { row.push(field); rows.push(row) }
  return rows.filter(r => r.some(v => v.trim()))
}

/**
 * Counts from a Taqtics store CSV. The "{subdomain}- Head Office" store that is created with every
 * account is not a real store, so it is left out of all counts.
 */
function countStores(csv, subdomain) {
  const [header = [], ...all] = parseCsv(csv.replace(/^﻿/, ''))
  const col = header.findIndex(h => h.trim().toLowerCase() === 'store-status')
  const nameCol = header.findIndex(h => h.trim().toLowerCase() === 'storename')
  if (col < 0) throw new Error('the store list has no Store-Status column')
  const headOffice = new RegExp(`^${subdomain}\\s*-\\s*head office$`, 'i')
  const rows = all.filter(r => !(nameCol >= 0 && headOffice.test((r[nameCol] ?? '').trim())))
  const status = rows.map(r => (r[col] ?? '').trim().toLowerCase())
  return { total: rows.length, functional: status.filter(s => s === 'functional').length, nonFunctional: status.filter(s => s === 'non-functional').length }
}

/** The Taqtics subdomain from an account URL such as https://eatngoafrica.taqtics.co/, or null. */
function subdomainOf(url) {
  try { const host = new URL(url).hostname.toLowerCase(); return /^[a-z0-9-]{1,63}\.taqtics\.co$/.test(host) ? host.split('.')[0] : null }
  catch { return null }
}

/** Today's date in India, as YYYY-MM-DD. */
function todayIst(now = new Date()) {
  return new Date(now.getTime() + 330 * 60000).toISOString().slice(0, 10)
}

// The login response shape isn't documented; find the token and user id wherever they are.
function find(obj, keys) {
  if (!obj || typeof obj !== 'object') return null
  for (const k of keys) if (typeof obj[k] === 'string' && obj[k]) return obj[k]
  for (const v of Object.values(obj)) { const hit = find(v, keys); if (hit) return hit }
  return null
}

async function login(subdomain, groups, preferred) {
  // The client's group (or the one that worked last time) only; otherwise each group in turn, stopping if the account refuses (403),
  // because wrong-password attempts can lock a Taqtics account for a while.
  const ordered = preferred && groups.some(g => g.name === preferred) ? groups.filter(g => g.name === preferred) : groups
  const tried = []
  for (const g of ordered) {
    const res = await fetch(`https://${subdomain}.taqtics.co/api/v1/internal/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: `${subdomain}@taqtics.co`, password: g.password }),
      signal: AbortSignal.timeout(30000),
    })
    const body = await res.json().catch(() => null)
    const token = find(body, ['access-token', 'accessToken', 'token'])
    const userId = find(body, ['userId', 'user_id', '_id', 'id'])
    if (res.ok && token && userId) return { token, userId, group: g.name }
    tried.push(`${g.name}: HTTP ${res.status}`)
    if (res.status === 403) break
  }
  throw new Error(`sign-in failed (${tried.join(', ')})`)
}

async function fetchCounts(subdomain, groups, preferred) {
  const auth = await login(subdomain, groups, preferred)
  const res = await fetch(`https://${subdomain}.taqtics.co/api/v1/internal/stores/csv/download`, {
    headers: { 'access-token': auth.token, userId: auth.userId, subdomain },
    signal: AbortSignal.timeout(60000),
  })
  if (!res.ok) throw new Error(`store list HTTP ${res.status}`)
  return { ...countStores(await res.text(), subdomain), group: auth.group }
}

async function main() {
  const { Client } = require('pg')
  const groups = Object.entries(process.env)
    .map(([k, v]) => [k.match(/^TAQTICS_PASSWORD_OPERATION_(\d+)$/)?.[1], v])
    .filter(([n, v]) => n && v)
    .map(([n, password]) => ({ name: `Operation ${n}`, password }))
  if (!process.env.DB_URL || !groups.length) throw new Error('Set DB_URL and at least one TAQTICS_PASSWORD_OPERATION_<n>.')

  const db = new Client({ connectionString: process.env.DB_URL, ssl: { rejectUnauthorized: false } })
  await db.connect()
  const date = process.env.SNAPSHOT_DATE || todayIst()
  const { rows: clients } = await db.query(`
    SELECT c.id, c.name, c.account_url,
      -- The group set on the client; else the one that worked last time.
      COALESCE(c.operations_group, (SELECT s.password_group FROM public.store_counts s WHERE s.client_id = c.id AND s.password_group IS NOT NULL ORDER BY s.snapshot_date DESC LIMIT 1)) AS password_group
    FROM public.clients c
    WHERE NOT EXISTS (SELECT 1 FROM public.store_counts s WHERE s.client_id = c.id AND s.snapshot_date = $1)
    ORDER BY c.name`, [date])

  let failed = 0
  for (const c of clients) {
    const subdomain = subdomainOf(c.account_url)
    if (!subdomain) { console.log(`skip  ${c.name}: no https://{subdomain}.taqtics.co account URL`); continue }
    try {
      const n = await fetchCounts(subdomain, groups, c.password_group)
      await db.query(`INSERT INTO public.store_counts (client_id, snapshot_date, functional, non_functional, total, subdomain, password_group)
        VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (client_id, snapshot_date) DO NOTHING`,
        [c.id, date, n.functional, n.nonFunctional, n.total, subdomain, n.group])
      console.log(`ok    ${c.name} (${subdomain}): ${n.functional} functional, ${n.nonFunctional} non-functional, ${n.total} total`)
    } catch (e) {
      failed++
      console.log(`FAIL  ${c.name} (${subdomain}): ${e.message}`)
    }
  }
  if (process.env.SEND_FINANCE_EMAIL === 'true') await emailFinance(db, date)
  await db.end()
  console.log(`${date}: ${clients.length} clients to record, ${failed} failed.`)
  if (failed) process.exitCode = 1
}

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const formatDate = iso => iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—'

/** The billing list for finance: every client with its functional store count for this snapshot. */
function financeSummary(rows, date) {
  const recorded = rows.filter(r => r.functional !== null)
  const missing = rows.filter(r => r.functional === null)
  const totalFunctional = recorded.reduce((sum, r) => sum + r.functional, 0)
  const subject = `Functional store counts as of ${formatDate(date)}: ${recorded.length} accounts, ${totalFunctional} functional stores`
  const head = ['Client', 'Status', 'Go-live date', 'Functional stores', 'Non-functional', 'Total stores']
  const cells = r => [r.name, r.is_handed_over ? 'Handed over' : 'In implementation', formatDate(r.go_live), r.functional ?? 'Not recorded', r.non_functional ?? '—', r.total ?? '—']
  const intro = `Store counts recorded on ${formatDate(date)} from each account's Taqtics store list. Bill each account for its functional stores. Each account's own Head Office store is not counted.`
  const note = missing.length ? `Not recorded: ${missing.map(r => r.name).join(', ')}. Check the account URL and Operations group in Taqtics Implementation.` : ''
  const text = [intro, '', head.join(' | '), ...rows.map(r => cells(r).join(' | ')), '', `Total functional stores: ${totalFunctional}`, note, '', 'https://implementation.taqtics.in/dashboard'].filter(l => l !== null).join('\n')
  const th = 'style="text-align:left;padding:6px 10px;border-bottom:2px solid #ddd"', td = 'style="padding:6px 10px;border-bottom:1px solid #eee"'
  const html = `<p>${esc(intro)}</p><table style="border-collapse:collapse;font-family:sans-serif;font-size:14px"><tr>${head.map(h => `<th ${th}>${esc(h)}</th>`).join('')}</tr>`
    + rows.map(r => `<tr>${cells(r).map((c, i) => `<td ${td}>${i === 3 ? `<b>${esc(c)}</b>` : esc(c)}</td>`).join('')}</tr>`).join('')
    + `<tr><td ${td} colspan="3"><b>Total</b></td><td ${td}><b>${totalFunctional}</b></td><td ${td}></td><td ${td}></td></tr></table>`
    + (note ? `<p style="color:#a15c00">${esc(note)}</p>` : '') + '<p><a href="https://implementation.taqtics.in/dashboard">Open Taqtics Implementation</a></p>'
  return { subject, text, html }
}

async function emailFinance(db, date) {
  const { rows } = await db.query(`
    SELECT c.name, c.is_handed_over, r.confirmed_date::text AS go_live, s.functional, s.non_functional, s.total
    FROM public.clients c
    LEFT JOIN public.store_counts s ON s.client_id = c.id AND s.snapshot_date = $1
    LEFT JOIN public.rollout_confirmations r ON r.client_id = c.id
    ORDER BY c.is_handed_over, c.name`, [date])
  const { SMTP_USER: user, SMTP_PASSWORD: pass, FINANCE_EMAIL: to = 'finance@taqtics.co' } = process.env
  if (!user || !pass) { console.log('Finance email not sent: set SMTP_USER and SMTP_PASSWORD.'); process.exitCode = 1; return }
  const mail = financeSummary(rows, date)
  const transport = require('nodemailer').createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } })
  await transport.sendMail({ from: `Taqtics Implementation <${user}>`, to, ...mail })
  console.log(`Finance email sent to ${to}: ${mail.subject}`)
}

module.exports = { parseCsv, countStores, subdomainOf, todayIst, financeSummary }
if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1) })
