// Records each client's Functional / Non-Functional store count in public.store_counts.
// Run by .github/workflows/store-counts.yml on the 1st and 15th; can also be run by hand:
//   DB_URL=... TAQTICS_API_KEYS='{"subdomain":"key",...}' node scripts/store-counts.cjs
// Clients are read from the database (account_url must be https://{subdomain}.taqtics.co). Clients that
// already have today's snapshot are skipped, so a second run the same day only fills in failures.
// With SEND_FINANCE_EMAIL=true it then emails finance the day's list (needs SMTP_USER and SMTP_PASSWORD).
// Each account is read with its tenant API key (Operations Portal → Manage API Keys), which is swapped for a
// 15-minute token. The old master-password sign-in is retired. Keys come from the environment only and are
// never logged or stored.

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

/**
 * The snapshot a scheduled run belongs to: the 1st or the 15th, whichever most recently passed in India.
 * GitHub can start a scheduled run hours late (the 1 Dec 12:00 run started at 21:51 and again the next
 * morning), so a late run still fills in the 1st or 15th instead of starting a new date.
 */
function scheduledSnapshotDate(now = new Date()) {
  const today = todayIst(now)
  return `${today.slice(0, 8)}${Number(today.slice(8, 10)) >= 15 ? '15' : '01'}`
}

/** Tenant API keys from TAQTICS_API_KEYS: {"subdomain": "key"} or {"subdomain": {"key": "..."}}. */
function parseApiKeys(raw) {
  if (!raw || !raw.trim()) return {}
  let parsed
  try { parsed = JSON.parse(raw) } catch { throw new Error('TAQTICS_API_KEYS is not valid JSON.') }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('TAQTICS_API_KEYS must be a JSON object of subdomain to key.')
  const keys = {}
  for (const [sub, value] of Object.entries(parsed)) {
    const key = typeof value === 'string' ? value : value && typeof value.key === 'string' ? value.key : ''
    if (/^[a-z0-9-]{1,63}$/.test(sub.toLowerCase()) && key.trim()) keys[sub.toLowerCase()] = key.trim()
  }
  return keys
}

/** Plain-words reason an account could not be read, for the log and the finance email. */
class CountError extends Error {}

/** Swaps the tenant API key for a 15-minute token. */
async function apiToken(subdomain, key) {
  const res = await fetch(`https://${subdomain}.taqtics.co/api/v1/internal/auth/api-key/token`, {
    method: 'POST', headers: { 'X-API-Key': key, subdomain, 'Content-Type': 'application/json' },
    signal: AbortSignal.timeout(30000),
  })
  const body = await res.json().catch(() => null)
  if (res.ok && typeof body?.token === 'string' && body.token) return body.token
  if (res.status === 401) throw new CountError('API key rejected (expired, rotated or revoked)')
  throw new CountError(`API key sign-in HTTP ${res.status}`)
}

async function fetchCounts(subdomain, key) {
  if (!key) throw new CountError('no API key')
  const token = await apiToken(subdomain, key)
  const res = await fetch(`https://${subdomain}.taqtics.co/api/v1/internal/stores/csv/download`, {
    headers: { 'access-token': token, userId: 'service-user', subdomain },
    signal: AbortSignal.timeout(60000),
  })
  if (!res.ok) throw new CountError(`store list HTTP ${res.status}`)
  return countStores(await res.text(), subdomain)
}

async function main() {
  const { Client } = require('pg')
  const apiKeys = parseApiKeys(process.env.TAQTICS_API_KEYS)
  if (!process.env.DB_URL) throw new Error('Set DB_URL.')
  console.log(`${Object.keys(apiKeys).length} tenant API keys loaded.`)

  const db = new Client({ connectionString: process.env.DB_URL, ssl: { rejectUnauthorized: false } })
  await db.connect()
  if (process.argv.includes('--check-keys')) { await checkKeys(db, apiKeys); await db.end(); return }
  const date = process.env.SNAPSHOT_DATE || (process.env.SCHEDULED === 'true' ? scheduledSnapshotDate() : todayIst())
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw new Error('SNAPSHOT_DATE must be YYYY-MM-DD.')
  const { rows: clients } = await db.query(`
    SELECT c.id, c.name, c.account_url
    FROM public.clients c
    WHERE NOT EXISTS (SELECT 1 FROM public.store_counts s WHERE s.client_id = c.id AND s.snapshot_date = $1)
    ORDER BY c.name`, [date])

  let failed = 0
  const reasons = {} // client name -> why it was not recorded in this run
  for (const c of clients) {
    const subdomain = subdomainOf(c.account_url)
    if (!subdomain) { reasons[c.name] = 'no https://{subdomain}.taqtics.co account URL'; console.log(`skip  ${c.name}: ${reasons[c.name]}`); continue }
    try {
      const n = await fetchCounts(subdomain, apiKeys[subdomain])
      await db.query(`INSERT INTO public.store_counts (client_id, snapshot_date, functional, non_functional, total, subdomain)
        VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (client_id, snapshot_date) DO NOTHING`,
        [c.id, date, n.functional, n.nonFunctional, n.total, subdomain])
      console.log(`ok    ${c.name} (${subdomain}): ${n.functional} functional, ${n.nonFunctional} non-functional, ${n.total} total`)
    } catch (e) {
      failed++
      reasons[c.name] = `${subdomain}: ${e instanceof CountError ? e.message : 'could not be read'}`
      console.log(`FAIL  ${c.name} (${subdomain}): ${e.message}`)
    }
  }
  if (process.env.SEND_FINANCE_EMAIL === 'true') await emailFinance(db, date, reasons)
  await recordRun(db, 'store-counts', !failed, `${date}: ${clients.length - Object.keys(reasons).length} of ${clients.length} recorded`, { snapshot_date: date, not_recorded: reasons })
  await db.end()
  console.log(`${date}: ${clients.length} clients to record, ${failed} failed.`)
  if (failed) process.exitCode = 1
}

/** Saves how a job went, for the Health card in Settings. Never fails the job itself. */
async function recordRun(db, job, ok, summary, details) {
  try {
    await db.query(`INSERT INTO public.system_runs (job, ran_at, ok, summary, details) VALUES ($1, now(), $2, $3, $4)
      ON CONFLICT (job) DO UPDATE SET ran_at = now(), ok = EXCLUDED.ok, summary = EXCLUDED.summary, details = EXCLUDED.details`, [job, ok, summary, JSON.stringify(details)])
  } catch (e) { console.log(`Could not record the ${job} run: ${e.message}`) }
}

/**
 * Weekly check that every account can still be read: a missing key, a key that was rotated or revoked,
 * or a broken account URL shows up days before the 1st or 15th instead of on it.
 */
async function checkKeys(db, apiKeys) {
  const { rows: clients } = await db.query('SELECT name, account_url FROM public.clients ORDER BY name')
  const accounts = []
  for (const c of clients) {
    const subdomain = subdomainOf(c.account_url)
    let problem = null
    if (!subdomain) problem = 'no https://{subdomain}.taqtics.co account URL'
    else if (!apiKeys[subdomain]) problem = 'no API key'
    else { try { await apiToken(subdomain, apiKeys[subdomain]) } catch (e) { problem = e instanceof CountError ? e.message : 'could not be reached' } }
    accounts.push({ name: c.name, subdomain, problem })
    console.log(`${problem ? 'FAIL' : 'ok  '}  ${c.name}${subdomain ? ` (${subdomain})` : ''}${problem ? `: ${problem}` : ''}`)
  }
  const bad = accounts.filter(a => a.problem)
  await recordRun(db, 'api-key-check', !bad.length, bad.length ? `${bad.length} of ${accounts.length} accounts cannot be read` : `All ${accounts.length} accounts can be read`, { accounts })
  if (bad.length) process.exitCode = 1
}

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const formatDate = iso => iso ? new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' }) : '—'

/** The billing list for finance: every client with its functional store count for this snapshot. */
function financeSummary(rows, date, reasons = {}) {
  const recorded = rows.filter(r => r.functional !== null)
  const missing = rows.filter(r => r.functional === null)
  const totalFunctional = recorded.reduce((sum, r) => sum + r.functional, 0)
  const subject = `Functional store counts as of ${formatDate(date)}: ${recorded.length} accounts, ${totalFunctional} functional stores`
  const head = ['Client', 'Status', 'Go-live date', 'Functional stores', 'Non-functional', 'Total stores']
  const cells = r => [r.name, r.is_handed_over ? 'Handed over' : 'In implementation', formatDate(r.go_live), r.functional ?? 'Not recorded', r.non_functional ?? '—', r.total ?? '—']
  const intro = `Store counts recorded on ${formatDate(date)} from each account's Taqtics store list. Bill each account for its functional stores. Each account's own Head Office store is not counted.`
  const note = missing.length ? `Not recorded: ${missing.map(r => reasons[r.name] ? `${r.name} (${reasons[r.name]})` : r.name).join(', ')}. Add or replace the account's API key, or fix its account URL in Taqtics Implementation.` : ''
  const text = [intro, '', head.join(' | '), ...rows.map(r => cells(r).join(' | ')), '', `Total functional stores: ${totalFunctional}`, note, '', 'https://implementation.taqtics.in/dashboard'].filter(l => l !== null).join('\n')
  const th = 'style="text-align:left;padding:6px 10px;border-bottom:2px solid #ddd"', td = 'style="padding:6px 10px;border-bottom:1px solid #eee"'
  const html = `<p>${esc(intro)}</p><table style="border-collapse:collapse;font-family:sans-serif;font-size:14px"><tr>${head.map(h => `<th ${th}>${esc(h)}</th>`).join('')}</tr>`
    + rows.map(r => `<tr>${cells(r).map((c, i) => `<td ${td}>${i === 3 ? `<b>${esc(c)}</b>` : esc(c)}</td>`).join('')}</tr>`).join('')
    + `<tr><td ${td} colspan="3"><b>Total</b></td><td ${td}><b>${totalFunctional}</b></td><td ${td}></td><td ${td}></td></tr></table>`
    + (note ? `<p style="color:#a15c00">${esc(note)}</p>` : '') + '<p><a href="https://implementation.taqtics.in/dashboard">Open Taqtics Implementation</a></p>'
  return { subject, text, html }
}

async function emailFinance(db, date, reasons) {
  const { rows } = await db.query(`
    SELECT c.name, c.is_handed_over, r.confirmed_date::text AS go_live, s.functional, s.non_functional, s.total
    FROM public.clients c
    LEFT JOIN public.store_counts s ON s.client_id = c.id AND s.snapshot_date = $1
    LEFT JOIN public.rollout_confirmations r ON r.client_id = c.id
    ORDER BY c.is_handed_over, c.name`, [date])
  const { SMTP_USER: user, SMTP_PASSWORD: pass, FINANCE_EMAIL: to = 'finance@taqtics.co' } = process.env
  if (!user || !pass) { console.log('Finance email not sent: set SMTP_USER and SMTP_PASSWORD.'); process.exitCode = 1; return }
  const mail = financeSummary(rows, date, reasons)
  const transport = require('nodemailer').createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } })
  await transport.sendMail({ from: `Taqtics Implementation <${user}>`, to, ...mail })
  console.log(`Finance email sent to ${to}: ${mail.subject}`)
}

module.exports = { parseCsv, countStores, subdomainOf, todayIst, scheduledSnapshotDate, financeSummary, parseApiKeys, fetchCounts }
if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1) })
