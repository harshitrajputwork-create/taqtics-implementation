// India-time note times, store counts pinned to the 1st/15th, the weekly API key check, Slack's two
// Taqtics email domains, Quiet trials, and the Health page.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { loadTs } = require('./cof-regressions.cjs')

const root = path.resolve(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')
let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }

;(async () => {
  const ist = loadTs('src/lib/ist.ts')
  assert.equal(ist.istTime('2026-12-10T17:11:00Z'), '22:41')
  assert.equal(ist.istDateTime('2026-12-10T17:11:00Z'), '10 Dec 2026, 10:41 pm')
  assert.equal(ist.istDateTime('2026-12-10T19:00:00Z'), '11 Dec 2026, 12:30 am')
  assert.equal(ist.istDay('2026-12-10T19:00:00Z'), '2026-12-11', 'a note after midnight IST belongs to the next day')
  assert.equal(ist.istMonth('2026-11-30T20:00:00Z'), '2026-12')
  for (const f of ['src/app/(app)/trial/[id]/TrialNotes.tsx', 'src/app/(app)/clients/[id]/AccountActivity.tsx']) {
    assert.doesNotMatch(read(f), /format\(parseISO\(note\.created_at\)/, `${f} shows note times in India time`)
  }
  pass('note times and days are India time whether drawn on the server or in the browser')

  const sc = require('../scripts/store-counts.cjs')
  assert.equal(sc.scheduledSnapshotDate(new Date('2026-12-01T16:21:00Z')), '2026-12-01', 'the 12:00 run starting at 21:51 IST is still the 1st')
  assert.equal(sc.scheduledSnapshotDate(new Date('2026-12-02T03:21:00Z')), '2026-12-01', 'and so is one starting the next morning')
  assert.equal(sc.scheduledSnapshotDate(new Date('2026-12-15T00:30:00Z')), '2026-12-15')
  assert.equal(sc.scheduledSnapshotDate(new Date('2026-12-14T19:00:00Z')), '2026-12-15', 'India date, not UTC')
  const wf = read('.github/workflows/store-counts.yml')
  assert.match(wf, /SCHEDULED: \$\{\{ github\.event_name == 'schedule' \}\}/)
  assert.match(wf, /cron: '30 1 \* \* 1'/)
  assert.match(wf, /--check-keys/)
  const script = read('scripts/store-counts.cjs')
  assert.match(script, /process\.env\.SCHEDULED === 'true' \? scheduledSnapshotDate\(\) : todayIst\(\)/, 'a manual run without a date still records today')
  assert.match(script, /recordRun\(db, 'store-counts'/)
  assert.match(script, /recordRun\(db, 'api-key-check'/)
  pass('a late scheduled run fills in the 1st or 15th; Mondays only check the API keys')

  process.env.SLACK_BOT_TOKEN = 'xoxb-test'
  const slack = loadTs('src/lib/slack.ts', { 'server-only': {} })
  assert.deepEqual(slack.emailAlternatives(' Riti.M@Taqtics.co '), ['riti.m@taqtics.co', 'riti.m@taqtics.in'])
  assert.deepEqual(slack.emailAlternatives('a@taqtics.in'), ['a@taqtics.in', 'a@taqtics.co'])
  assert.deepEqual(slack.emailAlternatives('ops@client.com'), ['ops@client.com'])
  const asked = []
  globalThis.fetch = async url => {
    const email = new URL(String(url)).searchParams.get('email'); asked.push(email)
    return new Response(JSON.stringify(email === 'riti.m@taqtics.in' ? { ok: true, user: { id: 'URITI' } } : { ok: false, error: 'users_not_found' }))
  }
  assert.equal(await slack.slackUserId('riti.m@taqtics.co'), 'URITI')
  assert.deepEqual(asked, ['riti.m@taqtics.co', 'riti.m@taqtics.in'])
  await assert.rejects(slack.slackUserId('nobody@taqtics.co'), /users_not_found/)
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, error: 'invalid_auth' }))
  await assert.rejects(slack.slackUserId('x@taqtics.co'), /invalid_auth/, 'other Slack errors are not retried')
  assert.match(read('src/app/api/slack/events/route.ts'), /\.in\('email', emailAlternatives\(person\.email\)\)/, 'a Slack reply finds its author on either domain')
  pass('someone who is name@taqtics.in in Slack and name@taqtics.co here is found both ways')

  const trials = loadTs('src/lib/trials.ts')
  const trial = { status: 'Active', trial_start_date: '2026-12-01', trial_end_date: null, trial_period_days: 14 }
  const now = new Date('2026-12-10T12:00:00Z')
  assert.equal(trials.quietDays(trial, '2026-12-08T12:00:00Z', now), null, '2 days without a submission is fine')
  assert.equal(trials.quietDays(trial, '2026-12-06T11:00:00Z', now), 4, 'more than 4 days is Quiet')
  assert.equal(trials.quietDays(trial, '2026-12-06T13:00:00Z', now), null, 'exactly under 4 days is not')
  assert.equal(trials.quietDays(trial, null, now), 9, 'never submitted: counted from the start')
  assert.equal(trials.quietDays({ ...trial, status: 'Completed' }, null, now), null, 'only running trials')
  const digest = loadTs('src/lib/slack-digest.ts').buildSlackDigest({ dateLabel: 'Thu 10 Dec', mentions: [], trials: [{ id: 't', name: 'Acme', today: 0, total: 3, lastAt: '2026-12-04T10:00:00Z', sales: null, impl: null, quiet: 6 }], appUrl: 'https://x', now })
  assert.match(JSON.stringify(digest.blocks), /Quiet 6 days/)
  assert.match(read('src/app/(app)/trial/TrialDashboardClient.tsx'), /key: 'quiet', label: 'Quiet'/)
  pass('a running trial with no client submission for more than 4 days is Quiet, on the list and in the digest')

  const health = read('src/app/(app)/settings/health/page.tsx')
  assert.match(health, /if \(me\?\.role !== 'admin'\) redirect/)
  for (const job of ['slack-digest', 'store-counts', 'api-key-check']) assert.match(health, new RegExp(`runs\\.get\\('${job}'\\)`))
  assert.doesNotMatch(health, /process\.env\[name\]\s*\}/, 'only whether a setting is present, never its value')
  assert.match(read('src/app/api/cron/slack-digest/route.ts'), /if \(!dry\) \{[\s\S]*system_runs/, 'a dry run is not recorded as sent')
  pass('Settings → Health shows the webhook, digest, store counts, key check, account URLs and app settings')

  console.log(`\n${passed} trial health checks passed.`)
})().catch(e => { console.error(e); process.exit(1) })
