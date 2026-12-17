// Free trials list: quiet finished trials leave the default view, and the hover shows the newest note (here or HubSpot).
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { loadTs } = require('./cof-regressions.cjs')

const root = path.resolve(__dirname, '..')
const { QUIET_DAYS, isQuietFinished, newestTime } = loadTs('src/lib/trials.ts')
const { newestNote } = loadTs('src/lib/latest-note.ts')
let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }

const now = new Date('2026-12-09T12:00:00Z')
const daysAgo = d => new Date(now.getTime() - d * 86_400_000).toISOString()

assert.equal(QUIET_DAYS, 10)
for (const status of ['Completed', 'Lost', 'Closed - Lost', 'Stalled']) {
  assert.equal(isQuietFinished({ status }, daysAgo(11), now), true, `${status} untouched for 11 days is quiet`)
  assert.equal(isQuietFinished({ status }, daysAgo(10.5), now), true, `${status} untouched for over 10 days is quiet`)
  assert.equal(isQuietFinished({ status }, daysAgo(9), now), false, `${status} changed 9 days ago stays`)
}
for (const status of ['Active', 'Converted', 'Closed - Won']) assert.equal(isQuietFinished({ status }, daysAgo(60), now), false, `${status} is never hidden`)
assert.equal(isQuietFinished({ status: 'Lost' }, null, now), false, 'no known change time: not hidden')
pass('only Completed, Lost, Closed - Lost and Stalled trials with no change for over 10 days are quiet')

const { endedSummary } = loadTs('src/lib/trials.ts')
const ended = (trial_end_date, trial_start_date = '2026-11-30') => endedSummary({ status: 'Completed', trial_start_date, trial_end_date, trial_period_days: 5 })
assert.deepEqual(ended('2026-12-08'), { text: '3 days over', detail: 'Ended 8 Dec' })
assert.deepEqual(ended('2026-12-06'), { text: '1 day over', detail: 'Ended 6 Dec' })
assert.deepEqual(ended('2026-12-05'), { text: 'On time', detail: 'Ended 5 Dec' })
assert.deepEqual(ended('2026-12-03'), { text: '2 days early', detail: 'Ended 3 Dec' })
assert.deepEqual(ended('2026-12-08', null), { text: 'Ended 8 Dec' })
assert.deepEqual(ended(null), { text: 'No end date' })
pass('a finished trial says how it ended against its plan')

assert.equal(newestTime(['2026-11-01T10:00:00Z', null, '2026-12-01', undefined, '2026-11-30T23:00:00Z']), '2026-12-01')
assert.equal(newestTime([null, undefined, 'not a date']), null)
pass('the last change is the newest of edits, notes, milestones and creation')

const ours = { text: 'ours', at: '2026-12-01T10:00:00.000Z' }
const hubspotNewer = { text: 'sales', at: '2026-12-03T09:00:00.000Z', source: 'hubspot' }
const hubspotCopy = { text: 'copy', at: '2026-12-01T10:00:01.000Z', source: 'hubspot' }
assert.equal(newestNote(ours, hubspotNewer), hubspotNewer)
assert.equal(newestNote(ours, { ...hubspotNewer, at: '2026-11-20T09:00:00.000Z' }), ours)
assert.equal(newestNote(ours, hubspotCopy), ours, 'our own note copied to HubSpot (same time) shows as ours')
assert.equal(newestNote(null, hubspotNewer), hubspotNewer)
assert.equal(newestNote(ours, undefined), ours)
assert.equal(newestNote(undefined, undefined), null)
pass('the hover shows whichever note is newer: the team note or the HubSpot note')

const client = fs.readFileSync(path.join(root, 'src/app/(app)/trial/TrialDashboardClient.tsx'), 'utf8')
assert.match(client, /showQuiet \? initialTrials : initialTrials\.filter\(t => !quietIds\.has\(t\.id\)\)/, 'cards, filters and rows use the list without quiet trials')
assert.doesNotMatch(client, /initialTrials\.filter\(c\.test\)|CARDS\.map\(c => \[c\.key, initialTrials/, 'counts must not include hidden trials')
const actions = fs.readFileSync(path.join(root, 'src/app/(app)/hubspot-actions.ts'), 'utf8')
assert.match(actions, /export async function latestHubspotNotesAction[\s\S]*?requireMutation\('personal'\)/, 'HubSpot notes need a signed-in workspace member (visitors read too)')
pass('the list hides quiet trials everywhere and HubSpot notes are read only for signed-in members')

console.log(`\n${passed} trial list checks passed.`)
