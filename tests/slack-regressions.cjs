// Slack mention DMs: off without a token, direct message to the person by email, escaped text, never fails a save.
const assert = require('node:assert/strict')
const { loadTs } = require('./cof-regressions.cjs')

let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }
const quiet = console.error
const load = () => loadTs('src/lib/slack.ts', { 'server-only': {} })
const mention = { email: 'Riti.M@taqtics.co', actorName: 'Harshit <Rajput>', accountName: 'A&B Retail', context: 'Team note', preview: 'Please check   the\nscope <today>', url: 'https://implementation.taqtics.in/clients/1#note-2' }

;(async () => {
  delete process.env.SLACK_BOT_TOKEN
  let calls = 0
  globalThis.fetch = async () => { calls++ }
  assert.equal(await load().sendSlackMention(mention), false)
  assert.equal(calls, 0)
  pass('without SLACK_BOT_TOKEN nothing is sent')

  process.env.SLACK_BOT_TOKEN = 'xoxb-test'
  const sent = []
  globalThis.fetch = async (url, init) => {
    sent.push({ url: String(url), init })
    if (String(url).includes('users.lookupByEmail')) return new Response(JSON.stringify({ ok: true, user: { id: 'U123' } }))
    return new Response(JSON.stringify({ ok: true }))
  }
  const slack = load()
  assert.equal(await slack.sendSlackMention(mention), true)
  assert.match(sent[0].url, /users\.lookupByEmail\?email=riti\.m%40taqtics\.co$/)
  assert.equal(sent[0].init.headers.Authorization, 'Bearer xoxb-test')
  assert.match(sent[1].url, /chat\.postMessage$/)
  const body = JSON.parse(sent[1].init.body)
  assert.equal(body.channel, 'U123', 'the message goes to the person directly')
  const section = body.blocks[0].text.text
  assert.match(section, /\*Harshit &lt;Rajput&gt;\* mentioned you in team note on \*<https:\/\/implementation\.taqtics\.in\/clients\/1#note-2\|A&amp;B Retail>\*/)
  assert.match(section, /\n>Please check the scope &lt;today&gt;$/)
  assert.equal(body.blocks[1].elements[0].url, mention.url)
  await slack.sendSlackMention(mention)
  assert.equal(sent.filter(s => s.url.includes('lookupByEmail')).length, 1, 'the Slack user id is remembered')
  pass('the mentioned person gets a direct message with the note and an Open in tracker button')

  const logged = []
  console.error = (...a) => logged.push(a.join(' '))
  globalThis.fetch = async () => new Response(JSON.stringify({ ok: false, error: 'users_not_found' }))
  assert.equal(await load().sendSlackMention({ ...mention, email: 'new@taqtics.co' }), false)
  globalThis.fetch = async () => { throw new Error('network down') }
  assert.equal(await load().sendSlackMention(mention), false)
  console.error = quiet
  assert.ok(logged.some(l => l.includes('users_not_found')))
  assert.ok(logged.every(l => !l.includes('xoxb-test')), 'the token is never logged')
  pass('a person not in Slack, or Slack being down, is logged and never throws')

  {
    globalThis.fetch = async (url, init) => { sent.push({ url: String(url), init }); return new Response(JSON.stringify({ ok: true })) }
    const slack = load()
    const base = { trialName: 'A&B <Retail>', url: 'https://x.test/trial/t1', processTitle: 'Opening Checklist', storeName: 'Store 12', userName: 'Ahmed', compliance: '85.4', nonCompliances: '2', actionPoints: 1 }
    const first = slack.threadSubmissionMessage({ ...base, number: 1 }).blocks[0].text.text
    assert.equal(first, '*First submission on <https://x.test/trial/t1|A&amp;B &lt;Retail&gt;>*\n*Opening Checklist* · Store 12 · by Ahmed\nCompliance 85% · 2 non-compliances · 1 action point', 'text numbers from the database are read as numbers')
    assert.match(slack.threadSubmissionMessage({ ...base, number: 3 }).blocks[0].text.text, /^\*New submission on <[^>]+>\* · 3rd so far\n/)
    assert.match(slack.threadSubmissionMessage({ ...base, number: 12 }).blocks[0].text.text, /12th so far/)
    const bare = slack.threadSubmissionMessage({ ...base, number: 2, storeName: null, userName: null, compliance: null, nonCompliances: 0, actionPoints: null }).blocks[0].text.text
    assert.equal(bare, '*New submission on <https://x.test/trial/t1|A&amp;B &lt;Retail&gt;>* · 2nd so far\n*Opening Checklist*', 'missing details are left out')

    const lib = loadTs('src/lib/submission-slack.ts', { 'server-only': {}, '@/lib/email': { APP_URL: 'https://x.test' }, '@/lib/slack': slack })
    const thread = 'https://taqticsindia.slack.com/archives/C0CQY8WLJ23/p1796920450127179'
    const rows = { trial_submissions: [], trial_accounts: [] }
    const db = { from: table => {
      const filters = []
      const q = { select: (_c, opts) => { q.head = opts?.head; return q }, eq: (k, v) => { filters.push([k, v]); return q }, maybeSingle: async () => ({ data: run()[0] ?? null }),
        then: (res, rej) => Promise.resolve(q.head ? { count: run().length } : { data: run() }).then(res, rej) }
      const run = () => rows[table].filter(r => filters.every(([k, v]) => (k === 'id' && table === 'trial_submissions' ? r.sid : r[k]) === v))
      return q
    } }
    const sub = (sid, trial, extra = {}) => ({ sid, trial_account_id: trial, process_title: 'Opening Checklist', store_name: 'Store 1', user_name: 'Ahmed', compliance: 90, non_compliances: 0, action_points: 0, internal: false, ...extra })
    rows.trial_accounts.push({ id: 't1', name: 'Petromin', status: 'Active', slack_thread_url: thread }, { id: 't2', name: 'No thread', status: 'Active', slack_thread_url: null }, { id: 't3', name: 'Converted', status: 'Converted', slack_thread_url: thread })
    rows.trial_submissions.push(sub('s0', 't1', { internal: true }), sub('s1', 't1'), sub('s2', 't1'), sub('s3', 't2'), sub('s4', 't3'), sub('s5', 't1', { internal: true, user_name: 'Me' }))
    sent.length = 0
    assert.equal(await lib.postSubmissionToThreads(db, 's2'), 1)
    const body = JSON.parse(sent.at(-1).init.body)
    assert.equal(body.channel, 'C0CQY8WLJ23'); assert.equal(body.thread_ts, '1796920450.127179', 'a reply in the trial\'s thread')
    assert.match(body.blocks[0].text.text, /^\*New submission on <https:\/\/x\.test\/trial\/t1\|Petromin>\* · 2nd so far/, '@taqtics.co submissions are not counted')
    assert.equal(await lib.postSubmissionToThreads(db, 's3'), 0, 'no linked thread, no post')
    assert.equal(await lib.postSubmissionToThreads(db, 's4'), 0, 'a trial that is no longer Active (e.g. converted) posts nothing')
    assert.equal(await lib.postSubmissionToThreads(db, 's5'), 0, 'a submission by anyone@taqtics.co posts nothing')
    assert.equal(sent.filter(s => s.url.includes('chat.postMessage')).length, 1)
    pass('each client submission on an active trial is posted in its Slack thread, numbered, and nothing else is')
  }

  console.log(`\n${passed} Slack checks passed.`)
})().catch(e => { console.error = quiet; console.error('FAIL', e.message); process.exit(1) })
