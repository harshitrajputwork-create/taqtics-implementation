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

  console.log(`\n${passed} Slack checks passed.`)
})().catch(e => { console.error = quiet; console.error('FAIL', e.message); process.exit(1) })
