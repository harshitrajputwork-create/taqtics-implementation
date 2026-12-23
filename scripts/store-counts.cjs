// Records each client's Functional / Non-Functional store count in public.store_counts.
// Run by .github/workflows/store-counts.yml on the 1st and 15th (and again on the 2nd and 16th for anything the
// portal did not have yet); can also be run by hand:
//   DB_URL=... OPS_PORTAL_EMAIL=... OPS_PORTAL_PASSWORD=... node scripts/store-counts.cjs
// With the operations portal sign-in set, every client is read from its cluster (operation1/2/5); a client's own
// tenant API key (TAQTICS_API_KEYS) is only used when the portal cannot give its count.
// To see what the portal gives without touching the database: node scripts/store-counts.cjs --ops-preview
// Clients are read from the database (account_url must be https://{subdomain}.taqtics.co). Clients that
// already have today's snapshot are skipped, so a second run the same day only fills in failures.
// SEND_FINANCE_EMAIL=true (the noon run on the 1st and 15th) emails finance the Implementation accounts' counts.
// It also records every tenant on the portal for the CSM workspace, where the CSM team sends its own email.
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

// ---------------------------------------------------------------- operations portal
// One sign-in per cluster (operation1/2/5.taqtics.co) reads every tenant on it, so no per-account API key is
// needed. The email and password come only from OPS_PORTAL_EMAIL and OPS_PORTAL_PASSWORD (GitHub secrets, or
// the git-ignored ops-portal.local.env for a local preview) and are never logged, printed or stored.

/** Clusters by the tracker's "operations group"; OPS_PORTAL_CLUSTERS can narrow the list (e.g. "operation2"). */
const OPS_GROUPS = { 'Operation 1': 'operation1', 'Operation 2': 'operation2', 'Operation 5': 'operation5' }
function opsClusters(env = process.env) {
  const all = Object.values(OPS_GROUPS)
  const wanted = (env.OPS_PORTAL_CLUSTERS ?? '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean)
  const bad = wanted.find(c => !all.includes(c))
  if (bad) throw new Error(`OPS_PORTAL_CLUSTERS has "${bad}"; use ${all.join(', ')}.`)
  return wanted.length ? wanted : all
}
function opsCredentials(env = process.env) {
  const email = (env.OPS_PORTAL_EMAIL ?? '').trim(), password = env.OPS_PORTAL_PASSWORD ?? ''
  return email && password ? { email, password } : null
}

/** Reads KEY=VALUE lines from a local file into process.env, without overwriting what is already set. */
function loadLocalEnv(file, env = process.env) {
  const fs = require('node:fs')
  if (!fs.existsSync(file)) return false
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = /^\s*([A-Z_][A-Z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line)
    if (!m || line.trim().startsWith('#')) continue
    const value = m[2].replace(/^(['"])(.*)\1$/, '$2')
    if (value && env[m[1]] === undefined) env[m[1]] = value
  }
  return true
}

const isoDay = d => d.toISOString().slice(0, 10)
const shiftDay = (iso, days) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return isoDay(d) }

async function opsSignIn(cluster, creds) {
  const res = await fetch(`https://${cluster}.taqtics.co/api/v1/internal/operations/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify({ email: creds.email, password: creds.password }), signal: AbortSignal.timeout(30000),
  })
  const body = await res.json().catch(() => null)
  if (res.status === 401 || res.status === 403) throw new CountError(`${cluster} sign-in rejected (check OPS_PORTAL_EMAIL and OPS_PORTAL_PASSWORD)`)
  if (!res.ok) throw new CountError(`${cluster} sign-in HTTP ${res.status}`)
  if (typeof body?.token !== 'string' || !body.token) throw new CountError(`${cluster} sign-in needs a step the job cannot do (for example a one-time code)`)
  return { cluster, token: body.token, userId: body.user?._id ?? '', userName: body.user?.userName ?? '' }
}

async function opsGet(session, path, params, tenant = '') {
  const url = new URL(`https://${session.cluster}.taqtics.co/api/v1/internal/operations/${path}`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  const res = await fetch(url, {
    headers: { Accept: 'application/json', 'access-token': session.token, userId: session.userId, username: session.userName, ...(tenant ? { tenant } : {}) },
    signal: AbortSignal.timeout(120000),
  })
  if (res.status === 401) throw new CountError(`${session.cluster} session expired or was refused`)
  if (!res.ok) throw new CountError(`${session.cluster} ${path} HTTP ${res.status}`)
  const body = await res.json().catch(() => null)
  if (!Array.isArray(body?.data)) throw new CountError(`${session.cluster} ${path} returned an unexpected answer`)
  return body.data
}

/** The tenants on a cluster (Tenant statistics), as lower-case company ids. */
async function opsTenants(session, date) {
  const rows = await opsGet(session, 'tenant-stats', { startDate: date, endDate: date })
  return rows.map(r => String(r?.companyId ?? '').trim().toLowerCase()).filter(Boolean)
}

/**
 * Counts on one day from the portal's store status: [{ storeName, storeStatus: [{ date, status }] }]. A store
 * with no status that day did not exist (not yet added, or deleted). The "{subdomain}- Head Office" store is left
 * out, as in every other store count. Null when the portal has nothing for that day yet.
 */
function countStoreStatus(rows, subdomain, date) {
  const headOffice = new RegExp(`^${subdomain}\\s*-\\s*head office$`, 'i')
  let functional = 0, nonFunctional = 0, seen = false
  for (const store of rows) {
    const status = (store?.storeStatus ?? []).find(s => String(s?.date ?? '').slice(0, 10) === date)
    if (!status) continue
    seen = true
    if (headOffice.test(String(store?.storeName ?? '').trim())) continue
    const v = String(status.status ?? '').trim().toLowerCase()
    if (v === 'functional') functional++
    else if (v === 'non-functional' || v === 'non functional') nonFunctional++
  }
  return seen ? { total: functional + nonFunctional, functional, nonFunctional } : null
}

/**
 * Each store's status by day: Map(day -> Map(store name -> { functional, nonFunctional })). Two stores can share a
 * name, so each name holds how many of them had each status. The portal can list a store twice on one day; like
 * the counts, only its first status that day is read. The Head Office store is left out. Only days the portal has
 * filled for the tenant are in the map.
 */
function storeDays(rows, subdomain) {
  const headOffice = new RegExp(`^${subdomain}\\s*-\\s*head office$`, 'i')
  const days = new Map()
  for (const store of rows) {
    const name = String(store?.storeName ?? '').trim().slice(0, 300) || 'Store with no name'
    const read = new Set()
    for (const s of store?.storeStatus ?? []) {
      const day = String(s?.date ?? '').slice(0, 10)
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || read.has(day)) continue
      read.add(day)
      if (!days.has(day)) days.set(day, new Map())
      if (headOffice.test(name)) continue
      const v = String(s?.status ?? '').trim().toLowerCase()
      const kind = v === 'functional' ? 'functional' : v === 'non-functional' || v === 'non functional' ? 'nonFunctional' : null
      if (!kind) continue
      const byName = days.get(day)
      const n = byName.get(name) ?? { functional: 0, nonFunctional: 0 }
      n[kind]++
      byName.set(name, n)
    }
  }
  return days
}

/** The stores on one day, by name, with their status: [{ name, status: 'functional' | 'non_functional' }]. */
function storeList(rows, subdomain, date) {
  const byName = storeDays(rows, subdomain).get(date)
  if (!byName) return null
  const list = []
  for (const [name, n] of byName) {
    for (let i = 0; i < n.functional; i++) list.push({ name, status: 'functional' })
    for (let i = 0; i < n.nonFunctional; i++) list.push({ name, status: 'non_functional' })
  }
  return list.sort((a, b) => a.name.localeCompare(b.name) || a.status.localeCompare(b.status))
}

/**
 * What changed from one filled day to the next: a store that appears was added (as functional or non-functional),
 * one that is gone was deleted, and one whose status flipped was made functional or non-functional. Dated the
 * first day the portal shows the change. [{ date, name, change, stores }], stores being how many stores of that
 * name changed that way.
 */
function storeChanges(rows, subdomain) {
  const days = storeDays(rows, subdomain)
  const order = [...days.keys()].sort()
  const out = []
  for (let i = 1; i < order.length; i++) {
    const before = days.get(order[i - 1]), now = days.get(order[i]), date = order[i]
    for (const name of new Set([...before.keys(), ...now.keys()])) {
      const a = before.get(name) ?? { functional: 0, nonFunctional: 0 }, b = now.get(name) ?? { functional: 0, nonFunctional: 0 }
      const df = b.functional - a.functional, dn = b.nonFunctional - a.nonFunctional, dt = df + dn
      const add = (change, stores) => { if (stores > 0) out.push({ date, name, change, stores }) }
      if (dt > 0) {
        // More stores of this name: the new ones are the status that grew; any status that shrank flipped.
        if (df >= 0 && dn >= 0) { add('added_functional', df); add('added_non_functional', dn) }
        else if (dn < 0) { add('added_functional', dt); add('to_functional', -dn) }
        else { add('added_non_functional', dt); add('to_non_functional', -df) }
      } else if (dt < 0) {
        add('removed', -dt)
        if (df > 0) add('to_functional', df)
        if (dn > 0) add('to_non_functional', dn)
      } else if (df > 0) add('to_functional', df)
      else if (dn > 0) add('to_non_functional', dn)
    }
  }
  return out.sort((x, y) => x.date.localeCompare(y.date) || x.name.localeCompare(y.name) || x.change.localeCompare(y.change))
}

/** Days of store status read each time: enough to cover the gap since the last count, with room to spare. */
const STATUS_DAYS = 35
const statusCache = new Map()

/**
 * One tenant on one day: its counts, its stores by name, and every store change in the 35 days up to the day
 * (so a run every 1st and 15th, or a fetch in between, leaves no gap).
 */
async function opsCounts(session, subdomain, date) {
  const key = `${session.cluster}/${subdomain}/${date}`
  if (!statusCache.has(key)) statusCache.set(key, opsGet(session, 'tenant-store-status', { startDate: shiftDay(date, -(STATUS_DAYS - 1)), endDate: date, companyId: subdomain }, subdomain))
  let rows
  try { rows = await statusCache.get(key) } catch (e) { statusCache.delete(key); throw e }
  const n = countStoreStatus(rows, subdomain, date)
  if (!n) throw new CountError(`${session.cluster} has no store status for ${date} yet`)
  return { ...n, stores: storeList(rows, subdomain, date) ?? [], changes: storeChanges(rows, subdomain) }
}

/** Signs in to each cluster once and finds which one holds each tenant. */
function opsDirectory(creds, date, clusters = opsClusters()) {
  const sessions = new Map(), tenants = new Map()
  async function session(cluster) {
    if (!sessions.has(cluster)) sessions.set(cluster, opsSignIn(cluster, creds))
    return sessions.get(cluster)
  }
  async function tenantsOn(cluster) {
    if (!tenants.has(cluster)) tenants.set(cluster, session(cluster).then(s => opsTenants(s, date)).then(list => new Set(list)))
    return tenants.get(cluster)
  }
  return {
    session, tenantsOn,
    /** The cluster holding the tenant: the tracker's operations group first, then every cluster. */
    async find(subdomain, group) {
      const order = [OPS_GROUPS[group], ...clusters].filter((c, i, a) => c && clusters.includes(c) && a.indexOf(c) === i)
      const problems = []
      for (const cluster of order) {
        try { if ((await tenantsOn(cluster)).has(subdomain)) return cluster }
        catch (e) { problems.push(e instanceof CountError ? e.message : `${cluster} could not be reached`) }
      }
      if (problems.length === order.length) throw new CountError(problems.join('; '))
      return null
    },
  }
}

/** Local look at what the portal gives, without the database: node scripts/store-counts.cjs --ops-preview [YYYY-MM-DD] */
async function opsPreview() {
  loadLocalEnv(require('node:path').join(__dirname, '..', 'ops-portal.local.env'))
  const creds = opsCredentials()
  if (!creds) throw new Error('Put OPS_PORTAL_EMAIL and OPS_PORTAL_PASSWORD in ops-portal.local.env (see ops-portal.local.env.example).')
  const arg = process.argv.find(a => /^\d{4}-\d{2}-\d{2}$/.test(a))
  const date = arg || shiftDay(todayIst(), -1)
  const dir = opsDirectory(creds, date)
  const out = [['cluster', 'tenant', 'functional', 'non_functional', 'total', 'problem']]
  const details = {}
  for (const cluster of opsClusters()) {
    let list
    try { list = [...await dir.tenantsOn(cluster)].sort() } catch (e) { console.log(`FAIL  ${cluster}: ${e.message}`); continue }
    console.log(`${cluster}: ${list.length} tenants`)
    const session = await dir.session(cluster)
    for (const t of list) {
      try {
        const n = await opsCounts(session, t, date)
        details[`${cluster}/${t}`] = { stores: n.stores, changes: n.changes }
        out.push([cluster, t, n.functional, n.nonFunctional, n.total, ''])
        console.log(`ok    ${cluster} ${t}: ${n.functional} functional, ${n.nonFunctional} non-functional`)
      } catch (e) { out.push([cluster, t, '', '', '', e.message]); console.log(`FAIL  ${cluster} ${t}: ${e.message}`) }
    }
  }
  const file = require('node:path').join(__dirname, '..', `ops-store-counts-${date}.local.csv`)
  require('node:fs').writeFileSync(file, out.map(r => r.map(v => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n') + '\n')
  const more = require('node:path').join(__dirname, '..', `ops-store-details-${date}.local.json`)
  require('node:fs').writeFileSync(more, JSON.stringify({ date, tenants: details }))
  console.log(`${date}: ${out.length - 1} tenants. Saved to ${file} and the store names and changes to ${more}`)
}

async function main() {
  const { Client } = require('pg')
  const apiKeys = parseApiKeys(process.env.TAQTICS_API_KEYS)
  const ops = opsCredentials()
  if (!process.env.DB_URL) throw new Error('Set DB_URL.')
  console.log(`${Object.keys(apiKeys).length} tenant API keys loaded. Operations portal ${ops ? `on (${opsClusters().join(', ')})` : 'off'}.`)

  const db = new Client({ connectionString: process.env.DB_URL, ssl: { rejectUnauthorized: false } })
  await db.connect()
  if (process.argv.includes('--check-keys')) { await checkKeys(db, apiKeys); await db.end(); return }
  const date = process.env.SNAPSHOT_DATE || (process.env.SCHEDULED === 'true' ? scheduledSnapshotDate() : todayIst())
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00Z`))) throw new Error('SNAPSHOT_DATE must be YYYY-MM-DD.')
  const { rows: clients } = await db.query(`
    SELECT c.id, c.name, c.account_url, c.operations_group
    FROM public.clients c
    WHERE NOT EXISTS (SELECT 1 FROM public.store_counts s WHERE s.client_id = c.id AND s.snapshot_date = $1)
    ORDER BY c.name`, [date])

  let failed = 0
  const reasons = {} // client name -> why it was not recorded in this run
  const dir = ops ? opsDirectory(ops, date) : null
  for (const c of clients) {
    const subdomain = subdomainOf(c.account_url)
    if (!subdomain) { reasons[c.name] = 'no https://{subdomain}.taqtics.co account URL'; console.log(`skip  ${c.name}: ${reasons[c.name]}`); continue }
    try {
      const n = await readCounts(dir, c, subdomain, apiKeys[subdomain], date)
      await db.query(`INSERT INTO public.store_counts (client_id, snapshot_date, functional, non_functional, total, subdomain)
        VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (client_id, snapshot_date) DO NOTHING`,
        [c.id, date, n.functional, n.nonFunctional, n.total, subdomain])
      console.log(`ok    ${c.name} (${subdomain}, ${n.source}): ${n.functional} functional, ${n.nonFunctional} non-functional, ${n.total} total`)
    } catch (e) {
      failed++
      reasons[c.name] = `${subdomain}: ${e instanceof CountError ? e.message : 'could not be read'}`
      console.log(`FAIL  ${c.name} (${subdomain}): ${e.message}`)
    }
  }
  if (dir) { await recordAllTenants(db, dir, date); await fillMonthlyCounts(db, date) }
  if (process.env.SEND_FINANCE_EMAIL === 'true') await emailFinance(db, date, reasons)
  await recordRun(db, 'store-counts', !failed, `${date}: ${clients.length - Object.keys(reasons).length} of ${clients.length} recorded`, { snapshot_date: date, not_recorded: reasons })
  await db.end()
  console.log(`${date}: ${clients.length} clients to record, ${failed} failed.`)
  if (failed) process.exitCode = 1
}

/**
 * One client's counts: from the operations portal when it is set up and has the tenant, otherwise with the
 * client's own API key. Says which was used.
 */
async function readCounts(dir, client, subdomain, key, date) {
  let opsProblem = null
  if (dir) {
    try {
      const cluster = await dir.find(subdomain, client.operations_group)
      if (cluster) { const { total, functional, nonFunctional } = await opsCounts(await dir.session(cluster), subdomain, date); return { total, functional, nonFunctional, source: cluster } }
      opsProblem = 'not found on the operations portal'
    } catch (e) { opsProblem = e instanceof CountError ? e.message : 'operations portal could not be read' }
  }
  if (key || !opsProblem) return { ...await fetchCounts(subdomain, key), source: 'API key' }
  throw new CountError(`${opsProblem}, and no API key`)
}

/**
 * Every tenant on every cluster, for the CSM workspace's store-count email (public.ops_tenant_counts): the CSM
 * team picks which ones go to finance and edits the email there. With each count go the day's store names, and
 * every store added, deleted or switched in the last 35 days goes to public.ops_store_changes. A tenant the
 * portal has not updated for the day yet is filled in by the next run; only a cluster that cannot be read fails
 * the job.
 */
async function recordAllTenants(db, dir, date) {
  let done, detail = false
  try {
    const { rows } = await db.query('SELECT cluster, tenant FROM public.ops_tenant_counts WHERE snapshot_date = $1', [date])
    done = new Set(rows.map(r => `${r.cluster}/${r.tenant}`))
  } catch (e) { console.log(`Every-tenant counts skipped: ${e.message} (has the CSM workspace SQL been run?)`); return }
  try {
    const { rows } = await db.query("SELECT to_regclass('public.ops_store_changes') IS NOT NULL AS ok")
    detail = !!rows[0]?.ok
  } catch { detail = false }
  if (!detail) console.log('Store names and changes not saved: the store-changes SQL has not been run yet.')
  const notRecorded = {}
  let recorded = 0, total = 0
  for (const cluster of opsClusters()) {
    let list
    try { list = [...await dir.tenantsOn(cluster)].sort() }
    catch (e) { notRecorded[cluster] = e instanceof CountError ? e.message : 'could not be reached'; process.exitCode = 1; console.log(`FAIL  ${cluster}: ${notRecorded[cluster]}`); continue }
    const session = await dir.session(cluster)
    for (const tenant of list) {
      total++
      if (done.has(`${cluster}/${tenant}`)) { recorded++; continue }
      try {
        const n = await opsCounts(session, tenant, date)
        if (detail) {
          await db.query(`INSERT INTO public.ops_tenant_counts (cluster, tenant, snapshot_date, functional, non_functional, total, stores)
            VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb) ON CONFLICT (cluster, tenant, snapshot_date) DO NOTHING`, [cluster, tenant, date, n.functional, n.nonFunctional, n.total, JSON.stringify(n.stores)])
          if (n.changes.length) await db.query(`INSERT INTO public.ops_store_changes (cluster, tenant, change_date, store_name, change, stores)
            SELECT $1, $2, d, s, c, k FROM unnest($3::date[], $4::text[], $5::text[], $6::int[]) AS x(d, s, c, k)
            ON CONFLICT (cluster, tenant, change_date, store_name, change) DO NOTHING`,
          [cluster, tenant, n.changes.map(c => c.date), n.changes.map(c => c.name), n.changes.map(c => c.change), n.changes.map(c => c.stores)])
        } else {
          await db.query(`INSERT INTO public.ops_tenant_counts (cluster, tenant, snapshot_date, functional, non_functional, total)
            VALUES ($1, $2, $3, $4, $5, $6) ON CONFLICT (cluster, tenant, snapshot_date) DO NOTHING`, [cluster, tenant, date, n.functional, n.nonFunctional, n.total])
        }
        recorded++
      } catch (e) {
        notRecorded[`${cluster}/${tenant}`] = e instanceof CountError ? e.message : 'could not be read'
        console.log(`skip  ${cluster} ${tenant}: ${notRecorded[`${cluster}/${tenant}`]}`)
      }
    }
  }
  console.log(`${date}: ${recorded} of ${total} portal tenants recorded.`)
  await recordRun(db, 'ops-tenant-counts', !Object.keys(notRecorded).length, `${date}: ${recorded} of ${total} portal tenants recorded`, { snapshot_date: date, not_recorded: notRecorded })
}

/**
 * Fills the CSM workspace's monthly counts for the snapshot's month from the portal counts just recorded
 * (public.csm_fill_counts_from_portal: only accounts linked to their portal URL with one store line, and never a
 * count someone typed, verified or invoiced). Never fails the job.
 */
async function fillMonthlyCounts(db, date) {
  try {
    const { rows } = await db.query('SELECT public.csm_fill_counts_from_portal($1::date) AS n', [`${date.slice(0, 7)}-01`])
    console.log(`${date}: ${rows[0].n} monthly counts filled from the portal.`)
  } catch (e) { console.log(`Monthly counts not filled: ${e.message} (has the CSM portal-links SQL been run?)`) }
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
  const ops = opsCredentials()
  if (ops) {
    for (const cluster of opsClusters()) {
      let problem = null
      try { await opsSignIn(cluster, ops) } catch (e) { problem = e instanceof CountError ? e.message : 'could not be reached' }
      accounts.push({ name: `Operations portal ${cluster}`, subdomain: null, problem })
      console.log(`${problem ? 'FAIL' : 'ok  '}  operations portal ${cluster}${problem ? `: ${problem}` : ''}`)
    }
  }
  for (const c of clients) {
    const subdomain = subdomainOf(c.account_url)
    let problem = null
    if (!subdomain) problem = 'no https://{subdomain}.taqtics.co account URL'
    else if (!apiKeys[subdomain]) problem = ops ? null : 'no API key'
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

module.exports = { parseCsv, countStores, subdomainOf, todayIst, scheduledSnapshotDate, financeSummary, parseApiKeys, fetchCounts,
  opsClusters, opsCredentials, loadLocalEnv, opsSignIn, opsCounts, opsDirectory, countStoreStatus, storeList, storeChanges, readCounts, recordAllTenants, fillMonthlyCounts }
if (require.main === module) (process.argv.includes('--ops-preview') ? opsPreview() : main()).catch(e => { console.error(e.message); process.exit(1) })
