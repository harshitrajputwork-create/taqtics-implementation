const assert = require('node:assert/strict')
const { loadTs } = require('./cof-regressions.cjs')
const { fillInValues, fillHtml, fillSubject, hasFillIns } = loadTs('src/lib/email-fillins.ts')
// loadTs transpiles without esModuleInterop, so hand the default import over by hand
const sanitize = require('sanitize-html')
const { sanitizeEmailHtml, extractInlineImages, htmlToPlainText } = loadTs('src/lib/email-html.ts', { 'sanitize-html': { default: sanitize } })
const { buildMime } = loadTs('src/lib/email-mime.ts')
const { seal, open } = loadTs('src/lib/secret-box.ts')
let passed = 0
function test(name, fn) { fn(); console.log(`PASS ${name}`); passed++ }

test('fill-ins come from the account, contact and sender', () => {
  const v = fillInValues({ kind: 'trial', accountName: 'A&B <Ltd>', salesSpoc: 'Riti', implSpoc: null, start: '2026-11-01', goLive: null, platformUrl: 'https://x.taqtics.co', contactName: 'Ananya Rao', senderName: 'Ritik Sharma' })
  assert.equal(v.contact_first_name, 'Ananya'); assert.equal(v.start_date, '1 Nov 2026'); assert.equal(v.go_live_date, null)
  const b = fillHtml('<p>Hi <span data-fill="contact_first_name">Contact first name</span>, <span data-fill="account_name">x</span> live <span data-fill="go_live_date">Go-live date</span></p>', v)
  assert.ok(b.html.includes('Hi Ananya, A&amp;B &lt;Ltd&gt; live')); assert.deepEqual(b.missing, ['go_live_date'])
  assert.deepEqual(fillSubject('Welcome {{account_name}}', v), { subject: 'Welcome A&B <Ltd>', missing: [] })
  assert.equal(hasFillIns(b.html, 'ok'), true)
})
test('sanitizing keeps formatting and drops scripts, handlers and unsafe links', () => {
  const out = sanitizeEmailHtml('<p style="color:red;position:fixed" onclick="x()"><strong>a</strong><script>bad()</script><a href="javascript:alert(1)">j</a><a href="https://t.co">ok</a></p>')
  assert.ok(out.includes('<strong>a</strong>') && out.includes('color:red') && out.includes('href="https://t.co"'))
  assert.ok(!/script|onclick|javascript:|position/.test(out))
})
test('sanitizing keeps fill spans and safe images only', () => {
  const out = sanitizeEmailHtml('<span data-fill="account_name">x</span><img src="data:image/png;base64,AAAA"><img src="https://evil/x.png"><img src="data:text/html;base64,AAAA">')
  assert.ok(out.includes('data-fill="account_name"')); assert.equal((out.match(/<img/g) || []).length, 1)
})
test('plain text keeps line breaks and decodes entities', () => {
  assert.equal(htmlToPlainText('<p>A &amp; B</p><p>Line<br>two</p>'), 'A & B\nLine\ntwo')
})
test('inline images become cid parts', () => {
  const r = extractInlineImages('<p><img src="data:image/png;base64,iVBORw0KGgo="></p>')
  assert.ok(r.html.includes('src="cid:img-1"')); assert.equal(r.inline[0].contentType, 'image/png')
})
test('the MIME message carries an encoded subject, both bodies and attachments', () => {
  const raw = buildMime({ from: 'r@taqtics.co', to: 'Ananya Rao <a@x.com>', subject: 'Kick-off — A&B', html: '<p>Hi</p>', text: 'Hi', inline: [], attachments: [{ name: 'plan.pdf', contentType: 'application/pdf', data: Buffer.from('%PDF') }] })
  assert.ok(raw.includes('Subject: =?UTF-8?B?')); assert.ok(raw.includes('multipart/alternative')); assert.ok(raw.includes('filename="plan.pdf"')); assert.ok(raw.includes('\r\n'))
})
test('MIME headers cannot be injected through the subject', () => {
  const raw = buildMime({ from: 'r@taqtics.co', to: 'a@x.com', subject: 'Hi\r\nBcc: evil@x.com', html: '', text: '', inline: [], attachments: [] })
  assert.ok(!/^Bcc:/m.test(raw))
})
test('From and To display names are encoded or quoted, bare addresses pass through', () => {
  const head = m => buildMime({ html: '', text: '', inline: [], attachments: [], subject: 's', ...m }).split('Content-Type: multipart/mixed')[0]
  const h = head({ from: 'r@taqtics.co', to: 'Zoë <z@x.com>' })
  assert.ok(!h.includes('ë')); assert.match(h, /^To: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?= <z@x\.com>/m); assert.match(h, /^From: r@taqtics\.co\r$/m)
  assert.match(head({ from: 'Ritik "R" S <r@taqtics.co>', to: 'a@x.com' }), /^From: "Ritik \\"R\\" S" <r@taqtics\.co>/m)
})
test('secrets round-trip and fail with the wrong key', () => {
  const k = Buffer.alloc(32, 7).toString('base64'); const s = seal('refresh-token', k)
  assert.equal(open(s, k), 'refresh-token'); assert.throws(() => open(s, Buffer.alloc(32, 8).toString('base64')))
})

const fs = require('node:fs')
const migration = fs.readFileSync('supabase/migrations/20261118120000_email_templates.sql', 'utf8')
const tableSql = name => (migration.match(new RegExp('CREATE TABLE public\\.' + name + ' \\([\\s\\S]*?\\n\\);')) || [''])[0]
test('the email tables exist and gmail_connections is closed to signed-in users', () => {
  for (const t of ['email_templates', 'email_template_files', 'trial_contacts', 'sent_emails', 'gmail_connections']) assert.ok(tableSql(t), t)
  assert.match(migration, /REVOKE ALL ON public\.gmail_connections FROM PUBLIC, anon, authenticated/)
  assert.ok(!/(GRANT|POLICY)[^;]*public\.gmail_connections/.test(migration))
})
test('sent_emails belongs to exactly one of client or trial and is read-only for signed-in users', () => {
  assert.match(tableSql('sent_emails'), /CHECK \(\(client_id IS NULL\) <> \(trial_id IS NULL\)\)/)
  assert.deepEqual(migration.match(/GRANT [^;]*ON public\.sent_emails TO authenticated;/g), ['GRANT SELECT ON public.sent_emails TO authenticated;'])
})
test('the email-files bucket is private', () => {
  assert.match(migration, /VALUES \('email-files', 'email-files', false, 26214400/)
})

const stubs = { 'server-only': {}, '@/lib/supabase/admin': {}, '@/lib/email': { APP_URL: 'https://x.test' } }
test('a Google account matches the signed-in user ignoring case', () => {
  const { connectionMatches } = loadTs('src/lib/gmail.ts', stubs)
  assert.equal(connectionMatches('Ritik@Taqtics.co', 'ritik@taqtics.co'), true)
  assert.equal(connectionMatches('other@gmail.com', 'ritik@taqtics.co'), false)
})
test('the Gmail callback checks state before exchanging the code, and the account before saving', () => {
  const src = fs.readFileSync('src/app/api/gmail/callback/route.ts', 'utf8'), at = s => src.indexOf(s)
  const stateCheck = at("state !== req.nextUrl.searchParams.get('state')")
  assert.ok(stateCheck > 0)
  assert.ok(stateCheck < at('exchangeCode(code)'))
  assert.ok(at("requireMutation('member')") < at('exchangeCode(code)'))
  assert.ok(at('connectionMatches(') < at('.upsert('))
  assert.ok(at('cookies.delete') > 0)
})
test('the Gmail connect route is members only and sets an httpOnly state cookie', () => {
  const src = fs.readFileSync('src/app/api/gmail/connect/route.ts', 'utf8')
  assert.ok(src.indexOf("requireMutation('member')") < src.indexOf('authUrl(state'))
  assert.match(src, /httpOnly: true, sameSite: 'lax'/)
})
test('the Gmail return path stays on this site and survives the state cookie', () => {
  const { safeReturnPath, packState, unpackState } = loadTs('src/lib/gmail.ts', stubs)
  for (const bad of ['/\t/x', '/\n/x', '/\r/x', '//x', '/\\x', 'https://evil.example', '', null]) assert.equal(safeReturnPath(bad), '/settings', JSON.stringify(bad))
  for (const bad of ['/.//evil.example', '/a/..//evil.example', '/%2e//evil.example', '/%2F/evil.example']) assert.equal(safeReturnPath(bad), '/settings', bad)
  for (const x of ['/\t/x', '/\n/x', '//x', '/\\x', 'https://evil.example', '/.//evil.example', '/a/..//evil.example', '/%2e//evil.example', '/%2F/evil.example', '/clients/abc?v=1.5', '/a/../b', null])
    assert.equal(new URL(safeReturnPath(x), 'https://x.test').origin, 'https://x.test', String(x))
  assert.equal(safeReturnPath('/clients/abc?v=1.5'), '/clients/abc?v=1.5')
  assert.deepEqual({ ...unpackState(packState('abc123', '/clients/abc?v=1.5')) }, { state: 'abc123', ret: '/clients/abc?v=1.5' })
  assert.deepEqual({ ...unpackState(undefined) }, { state: '', ret: '/settings' })
})

console.log(`\n${passed} email checks passed.`)
