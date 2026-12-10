// Slack threads on accounts: reading pasted links, mentions posted in the thread, thread replies saved
// as notes, Slack's request signature, and the evening digest DM.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { createHmac } = require('node:crypto')
const { loadTs } = require('./cof-regressions.cjs')

const root = path.resolve(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')
let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }

;(async () => {
  const t = loadTs('src/lib/slack-thread.ts')
  const link = 'https://taqtics.slack.com/archives/C0123ABCD/p1733312345678900'
  assert.deepEqual(t.parseSlackThread(link), { channel: 'C0123ABCD', ts: '1733312345.678900', url: link })
  assert.deepEqual(t.parseSlackThread(` ${link}?thread_ts=1733312000.000100&cid=C0123ABCD `), { channel: 'C0123ABCD', ts: '1733312000.000100', url: 'https://taqtics.slack.com/archives/C0123ABCD/p1733312000000100' }, "a reply's link goes to the top of its thread")
  assert.equal(t.parseSlackThread('https://taqtics.slack.com/archives/C0123ABCD'), null, 'a channel link is not a thread')
  assert.equal(t.parseSlackThread('https://evil.example/archives/C0123ABCD/p1733312345678900'), null)
  assert.equal(t.parseSlackThread('https://taqtics.slack.com.evil.example/archives/C0123ABCD/p1733312345678900'), null)
  assert.equal(t.parseSlackThread(''), null)
  const sql = read('supabase/migrations/20261212120000_slack_threads.sql')
  assert.match(t.parseSlackThread(link).url, new RegExp(/slack_thread_url ~ '([^']+)'/.exec(sql)[1]), 'the saved link passes the database check')
  pass("a pasted Slack message link is read into the thread's channel and timestamp")

  const n = loadTs('src/lib/slack-notes.ts')
  const names = new Map([['U1', 'Harshit Rajput']])
  assert.equal(n.slackTextToNote('<@U1> can you check &lt;store 4&gt; &amp; <https://x.example/a|the sheet>? <#C1|free_trials> <!here>', names), '@Harshit Rajput can you check <store 4> & the sheet (https://x.example/a)? #free_trials @here')
  assert.equal(n.slackTextToNote('<@U9> see <https://x.example>', names), '@someone see https://x.example')
  assert.deepEqual(n.mentionedSlackIds('<@U1> and <@U2|riti> and <@U1>'), ['U1', 'U2'])
  assert.equal(n.slackTsToIso('1733312345.678900'), '2024-12-04T11:39:05.679Z')
  assert.equal(n.threadLinkSuffix('C0123ABCD', '1733312345.678900'), '/archives/C0123ABCD/p1733312345678900')
  const reply = { type: 'message', channel: 'C0123ABCD', user: 'U1', text: 'Done', ts: '1733312400.000200', thread_ts: '1733312345.678900' }
  assert.deepEqual(n.slackNoteAction(reply), { kind: 'add', channel: 'C0123ABCD', threadTs: '1733312345.678900', ts: '1733312400.000200', user: 'U1', text: 'Done', hasFiles: false })
  assert.equal(n.slackNoteAction({ ...reply, bot_id: 'B1' }).kind, 'ignore', "the app's own posts (the mention replies) don't come back as notes")
  assert.equal(n.slackNoteAction({ ...reply, thread_ts: undefined }).kind, 'ignore', 'a message outside a thread is not a reply')
  assert.equal(n.slackNoteAction({ ...reply, ts: reply.thread_ts }).kind, 'ignore', "the thread's first message is not a reply")
  assert.equal(n.slackNoteAction({ ...reply, subtype: 'channel_join' }).kind, 'ignore')
  assert.equal(n.slackNoteAction({ ...reply, subtype: 'file_share', files: [{}] }).hasFiles, true)
  assert.deepEqual(n.slackNoteAction({ type: 'message', subtype: 'message_changed', channel: 'C0123ABCD', message: { ...reply, text: 'Done today' } }), { kind: 'edit', channel: 'C0123ABCD', ts: reply.ts, text: 'Done today' })
  assert.deepEqual(n.slackNoteAction({ type: 'message', subtype: 'message_deleted', channel: 'C0123ABCD', deleted_ts: reply.ts }), { kind: 'delete', channel: 'C0123ABCD', ts: reply.ts })
  pass('people\'s replies in a thread become notes (edits and deletes follow); the app\'s own posts and other messages are skipped')

  const slack = loadTs('src/lib/slack.ts', { 'server-only': {} })
  const body = '{"type":"event_callback"}', now = Date.UTC(2026, 11, 10, 12), ts = String(now / 1000)
  const sig = 'v0=' + createHmac('sha256', 'signing').update(`v0:${ts}:${body}`).digest('hex')
  assert.equal(slack.verifySlackRequest(body, ts, sig, 'signing', now), true)
  assert.equal(slack.verifySlackRequest(body + ' ', ts, sig, 'signing', now), false, 'a changed body fails')
  assert.equal(slack.verifySlackRequest(body, ts, sig, 'other', now), false)
  assert.equal(slack.verifySlackRequest(body, ts, sig, 'signing', now + 6 * 60_000), false, 'an old request cannot be replayed')
  assert.equal(slack.verifySlackRequest(body, ts, sig, undefined, now), false, 'nothing is accepted without the signing secret')
  const m = slack.threadMentionMessage({ actorName: 'Pavan', accountName: 'Family Food <Centre>', context: 'Team note', preview: 'why   is this\nlate?', url: 'https://app.example/clients/c1#note-n1', people: [{ name: 'Harshit', slackId: 'U1' }, { name: 'Riti', slackId: null }] })
  assert.match(m.blocks[0].text.text, /^\*Pavan\* mentioned <@U1>, \*Riti\* in team note on \*<https:\/\/app\.example\/clients\/c1#note-n1\|Family Food &lt;Centre&gt;>\*\n>why is this late\?$/)
  assert.match(m.blocks[1].elements[0].text, /Reply here and it is added to the account's notes/)
  pass('Slack requests must be signed and recent; a mention in the thread tags the people mentioned and links back')

  const route = read('src/app/api/slack/events/route.ts')
  assert.match(route, /verifySlackRequest\(body, request\.headers\.get\('x-slack-request-timestamp'\), request\.headers\.get\('x-slack-signature'\), process\.env\.SLACK_SIGNING_SECRET\)/)
  assert.match(route, /if \(payload\.type === 'url_verification'\) return Response\.json\(\{ challenge: payload\.challenge \}\)/)
  assert.match(route, /after\(\(\) => applySlackNote\(action\)/, 'Slack gets its answer before the note is saved')
  assert.match(route, /like\('slack_thread_url', `%\$\{suffix\}`\)/, 'only a thread an account links to is saved')
  assert.match(route, /error\.code !== '23505'/, 'a retried event is not an error')
  const notify = read('src/lib/notify.ts')
  assert.match(notify, /if \(await postThreadMention\(thread, \{ \.\.\.message, people: tagged \}\)\) return\n    \}\n    await Promise\.all\(emails\.map\(email => sendSlackMention/, 'with a thread the mention goes there; without one (or if posting fails) each person is DMed')
  const proxy = read('src/proxy.ts')
  assert.match(proxy, /pathname === '\/api\/slack\/events' \|\| request\.nextUrl\.pathname === '\/api\/cron\/slack-digest'/)
  pass('the events route checks the signature, answers at once and saves only linked threads; mentions go to the thread first')

  const d = loadTs('src/lib/slack-digest.ts')
  const key = d.digestKey('secret')
  assert.match(key, /^[0-9a-f]{40}$/); assert.notEqual(key, d.digestKey('other'))
  assert.equal(d.validDigestKey(key, 'secret'), true); assert.equal(d.validDigestKey(key, 'other'), false); assert.equal(d.validDigestKey(null, 'secret'), false); assert.equal(d.validDigestKey(key, null), false)
  const at = new Date('2026-12-10T13:30:00Z')
  const trials = [
    { id: 't2', name: 'Quiet trial', today: 0, total: 4, lastAt: '2026-12-08T10:00:00Z', sales: 'Riti', impl: null },
    { id: 't1', name: 'Petromin', today: 5, total: 23, lastAt: '2026-12-10T11:30:00Z', sales: 'Shivangee', impl: 'Lakshmi Sharma' },
  ]
  const mentions = [{ actor_name: 'CEO', client_name: 'Family Food Centre WLL', preview: 'why is this happening?', link_path: '/clients/c1#note-n1', context: 'Team note' }]
  const dm = d.buildSlackDigest({ dateLabel: 'Thu 10 Dec', mentions, trials, appUrl: 'https://app.example', now: at })
  const all = dm.blocks.map(b => b.text?.text ?? '').join('\n')
  assert.match(all, /\*Mentions \(1\)\*\n• \*CEO\* on <https:\/\/app\.example\/clients\/c1#note-n1\|Family Food Centre WLL>: why is this happening\?/)
  assert.match(all, /\*Running free trials: 5 submissions in the last 24 hours\*\n• <https:\/\/app\.example\/trial\/t1\|Petromin>: \*5 today\* · 23 so far · last 2 h ago · Sales Shivangee, Impl Lakshmi Sharma\n• <https:\/\/app\.example\/trial\/t2\|Quiet trial>: none today · 4 so far · last 2 days ago · Sales Riti/)
  assert.equal(dm.text, 'Your tracker digest · Thu 10 Dec · 1 mention · 5 submissions on 2 running trials')
  assert.equal(d.buildSlackDigest({ dateLabel: 'x', mentions: [], trials: [], appUrl: 'https://app.example' }), null, 'nothing to say, nothing sent')
  assert.ok(d.buildSlackDigest({ dateLabel: 'x', mentions, trials: [], appUrl: 'https://app.example' }), 'mentions alone still send a digest')
  const cron = read('src/app/api/cron/slack-digest/route.ts')
  assert.match(cron, /validDigestKey\(request\.headers\.get\('x-digest-key'\), webhookSecret\(\)\)/)
  assert.match(cron, /\.in\('role', \['admin', 'member'\]\)/, 'admins and members get it, visitors do not')
  assert.match(cron, /filter\(t => isRunning\(/, 'only running trials are listed')
  assert.match(cron, /\.eq\('internal', false\)/, 'submissions by @taqtics.co users are not counted')
  const wf = read('.github/workflows/slack-digest.yml')
  assert.match(wf, /cron: '30 13 \* \* \*'/); assert.match(wf, /x-digest-key: \$KEY/)
  assert.ok(!fs.existsSync(path.join(root, 'scripts/submission-digest.cjs')), 'the email digest is gone')
  assert.ok(!/alertFirstSubmission/.test(read('src/app/api/webhooks/taqtics/route.ts')), 'and so is the first-submission email')
  pass('the 19:00 IST digest DMs each admin and member their mentions and the running trials, busiest first')

  console.log(`\n${passed} Slack thread checks passed.`)
})().catch(e => { console.error('FAIL', e.message); process.exit(1) })
