// Morning digest of yesterday's live submissions (Taqtics webhook), emailed to config/submission-emails.json
// (everyone in the workspace when it lists no one).
// Run by .github/workflows/submission-digest.yml at 09:00 IST; by hand:
//   DB_URL=... SMTP_USER=... SMTP_PASSWORD=... [DIGEST_DATE=YYYY-MM-DD] [DRY_RUN=true] node scripts/submission-digest.cjs
// Nothing is sent on a day with no submissions.

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
const APP = 'https://implementation.taqtics.in'

/** Yesterday in India, as YYYY-MM-DD. */
function yesterdayIst(now = new Date()) {
  return new Date(now.getTime() + 330 * 60000 - 86_400_000).toISOString().slice(0, 10)
}

const dayLabel = iso => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' })
const avg = list => { const v = list.filter(n => n !== null && n !== undefined).map(Number); return v.length ? Math.round(v.reduce((a, b) => a + b, 0) / v.length * 10) / 10 : null }

/**
 * The digest from yesterday's rows. trialRows: one per trial-submission match ({trial_id, trial_name, sales_spoc,
 * owner_name, total_to_date, process_title, form_id, store_name, compliance}); unmatched: submissions no trial counts.
 */
function buildDigest(date, trialRows, unmatched) {
  const trials = new Map()
  for (const r of trialRows) {
    const t = trials.get(r.trial_id) ?? { name: r.trial_name, sales: r.sales_spoc, impl: r.owner_name, total: r.total_to_date, id: r.trial_id, rows: [] }
    t.rows.push(r); trials.set(r.trial_id, t)
  }
  const list = [...trials.values()].sort((a, b) => b.rows.length - a.rows.length || a.name.localeCompare(b.name))
  const count = trialRows.length + unmatched.length
  const subject = `[Internal] Submissions on ${dayLabel(date)}: ${list.length} ${list.length === 1 ? 'trial' : 'trials'}, ${count} ${count === 1 ? 'submission' : 'submissions'}`
  const forms = rows => [...new Set(rows.map(r => r.process_title || r.form_id || 'Untitled'))]
  const stores = rows => new Set(rows.map(r => r.store_name).filter(Boolean)).size
  const line = t => {
    const a = avg(t.rows.map(r => r.compliance))
    return `${t.name}: ${t.rows.length} yesterday (${t.total} to date) · ${forms(t.rows).join(', ')}${stores(t.rows) ? ` · ${stores(t.rows)} ${stores(t.rows) === 1 ? 'store' : 'stores'}` : ''}${a !== null ? ` · ${a}% avg compliance` : ''} · Sales ${t.sales || '—'}, Impl ${t.impl || '—'}`
  }
  const byForm = new Map()
  for (const u of unmatched) { const k = `${u.subdomain}|${u.process_title || u.form_id || 'Untitled'}`; byForm.set(k, (byForm.get(k) ?? 0) + 1) }
  const other = [...byForm].map(([k, n]) => { const [sub, form] = k.split('|'); return `${sub}: ${form} (${n})` })

  const intro = `Live checklist submissions received on ${dayLabel(date)} (India time), from the Taqtics webhook.`
  const otherNote = 'Not counted for any trial (on a shared account, add the form to the trial as a use case, or use "Count for this trial" on the trial page):'
  const text = [intro, '', ...list.map(line), ...(other.length ? ['', otherNote, ...other] : []), '', `${APP}/trial`].join('\n')
  const td = 'style="padding:6px 10px;border-bottom:1px solid #eee;vertical-align:top"', th = 'style="text-align:left;padding:6px 10px;border-bottom:2px solid #ddd"'
  const html = `<p>${esc(intro)}</p>`
    + (list.length ? `<table style="border-collapse:collapse;font-family:sans-serif;font-size:14px"><tr>${['Trial', 'Yesterday', 'To date', 'Forms', 'Stores', 'Avg compliance', 'Sales / Impl'].map(h => `<th ${th}>${h}</th>`).join('')}</tr>`
      + list.map(t => { const a = avg(t.rows.map(r => r.compliance)); return `<tr><td ${td}><a href="${APP}/trial/${esc(t.id)}">${esc(t.name)}</a></td><td ${td}><b>${t.rows.length}</b></td><td ${td}>${esc(t.total)}</td><td ${td}>${esc(forms(t.rows).join(', '))}</td><td ${td}>${stores(t.rows) || '—'}</td><td ${td}>${a !== null ? `${a}%` : '—'}</td><td ${td}>${esc(t.sales || '—')} / ${esc(t.impl || '—')}</td></tr>` }).join('')
      + '</table>' : '')
    + (other.length ? `<p style="color:#a15c00">${esc(otherNote)}</p><ul>${other.map(o => `<li>${esc(o)}</li>`).join('')}</ul>` : '')
    + `<p><a href="${APP}/trial">Open Free trials</a></p>`
  return { subject, text, html, count }
}

// Yesterday's submissions with the trial each counts for, and those no trial counts. Submissions by
// anyone@taqtics.co (setup and testing) are left out of the email.
const TRIAL_ROWS_SQL = `
  SELECT ts.trial_account_id AS trial_id, t.name AS trial_name, t.sales_spoc, p.full_name AS owner_name,
    st.total AS total_to_date, ts.process_title, ts.form_id, ts.store_name, ts.compliance
  FROM public.trial_submissions ts
  JOIN public.trial_accounts t ON t.id = ts.trial_account_id
  LEFT JOIN public.profiles p ON p.id = t.owner_id
  LEFT JOIN public.trial_submission_stats st ON st.trial_account_id = ts.trial_account_id
  WHERE (ts.received_at AT TIME ZONE 'Asia/Kolkata')::date = $1::date AND NOT ts.internal`
const UNMATCHED_SQL = `
  SELECT s.subdomain, s.process_title, s.form_id FROM public.account_submissions s
  WHERE (s.received_at AT TIME ZONE 'Asia/Kolkata')::date = $1::date AND NOT s.internal
    AND NOT EXISTS (SELECT 1 FROM public.trial_submissions ts WHERE ts.id = s.id)`

async function main() {
  const { Client } = require('pg')
  if (!process.env.DB_URL) throw new Error('Set DB_URL.')
  const date = process.env.DIGEST_DATE || yesterdayIst()
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('DIGEST_DATE must be YYYY-MM-DD.')
  const db = new Client({ connectionString: process.env.DB_URL, ssl: { rejectUnauthorized: false } })
  await db.connect()
  let trialRows, unmatched
  try {
    trialRows = (await db.query(TRIAL_ROWS_SQL, [date])).rows
    unmatched = (await db.query(UNMATCHED_SQL, [date])).rows
  } catch (e) {
    // Before the live-submissions migration is applied there is nothing to report.
    if (e.code === '42P01') { console.log('Live submissions are not set up in the database yet.'); await db.end(); return }
    throw e
  }
  // config/submission-emails.json, else everyone with a tracker login.
  const listed = require('../config/submission-emails.json').to.map(e => e.trim()).filter(Boolean)
  const people = listed.length ? listed : (await db.query(`SELECT DISTINCT email FROM public.profiles WHERE email IS NOT NULL`)).rows.map(p => p.email)
  await db.end()

  const digest = buildDigest(date, trialRows, unmatched)
  if (!digest.count) { console.log(`${date}: no submissions, nothing sent.`); return }
  console.log(digest.subject)
  if (process.env.DRY_RUN === 'true') { console.log(digest.text); return }
  const { SMTP_USER: user, SMTP_PASSWORD: pass } = process.env
  if (!user || !pass) throw new Error('Set SMTP_USER and SMTP_PASSWORD.')
  const to = people.join(', ')
  const transport = require('nodemailer').createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } })
  await transport.sendMail({ from: `Taqtics Implementation <${user}>`, to, subject: digest.subject, text: digest.text, html: digest.html })
  console.log(`Digest sent to ${people.length} people.`)
}

module.exports = { buildDigest, yesterdayIst, TRIAL_ROWS_SQL, UNMATCHED_SQL }
if (require.main === module) main().catch(e => { console.error(e.message); process.exit(1) })
