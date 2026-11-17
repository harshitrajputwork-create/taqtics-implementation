const assert = require('node:assert/strict')
const { loadTs } = require('./cof-regressions.cjs')
const { fillInValues, fillHtml, fillSubject, hasFillIns } = loadTs('src/lib/email-fillins.ts')
// loadTs transpiles without esModuleInterop, so hand the default import over by hand
const sanitize = require('sanitize-html')
const { sanitizeEmailHtml, extractInlineImages, htmlToPlainText } = loadTs('src/lib/email-html.ts', { 'sanitize-html': { default: sanitize } })
const { buildMime } = loadTs('src/lib/email-mime.ts')
const { seal, open } = loadTs('src/lib/secret-box.ts')
const { replyParent, replySubject, replyHeaders, replyAllRecipients, parseAddressList } = loadTs('src/lib/gmail-threads.ts')
let passed = 0
const pending = []
const pass = name => { console.log(`PASS ${name}`); passed++ }
// Checks run one after another, so a stubbed fetch or env var in one never leaks into another; any failure fails the run.
let last = Promise.resolve()
function test(name, fn) {
  last = last.catch(() => {}).then(fn).then(() => pass(name), e => { console.log(`FAIL ${name}: ${String(e.message).split('\n')[0]}`); throw e })
  pending.push(last)
}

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
const migration = fs.readFileSync('supabase/migrations/20261118130000_email_templates.sql', 'utf8')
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
  for (const bad of ['/\t/x', '/\n/x', '/\r/x', '//x', '/\\x', 'https://evil.example', '', null]) assert.equal(safeReturnPath(bad), '/templates', JSON.stringify(bad))
  for (const bad of ['/.//evil.example', '/a/..//evil.example', '/%2e//evil.example', '/%2F/evil.example']) assert.equal(safeReturnPath(bad), '/templates', bad)
  for (const x of ['/\t/x', '/\n/x', '//x', '/\\x', 'https://evil.example', '/.//evil.example', '/a/..//evil.example', '/%2e//evil.example', '/%2F/evil.example', '/clients/abc?v=1.5', '/a/../b', null])
    assert.equal(new URL(safeReturnPath(x), 'https://x.test').origin, 'https://x.test', String(x))
  assert.equal(safeReturnPath('/clients/abc?v=1.5'), '/clients/abc?v=1.5')
  assert.deepEqual({ ...unpackState(packState('abc123', '/clients/abc?v=1.5')) }, { state: 'abc123', ret: '/clients/abc?v=1.5' })
  assert.deepEqual({ ...unpackState(undefined) }, { state: '', ret: '/templates' })
})

// git may check files out with CRLF; the checks below match LF
const actionBodies = () => fs.readFileSync('src/app/(app)/templates/actions.ts', 'utf8').replace(/\r\n/g, '\n').split('export async function ').slice(1)
test('the Templates page is refused to visitors', () => {
  assert.match(fs.readFileSync('src/app/(app)/templates/page.tsx', 'utf8'), /role === 'visitor'\) notFound\(\)/)
})
test("every template action starts with requireMutation('member'), and the body is sanitised before saving", () => {
  const bodies = actionBodies()
  assert.deepEqual(bodies.map(b => b.split('(')[0]).sort(), ['addTemplateFileAction', 'deleteTemplateAction', 'removeTemplateFileAction', 'saveTemplateAction', 'templateUploadUrlAction'])
  for (const b of bodies) assert.match(b, /^[^\n]*\{\n  try \{\n    const \{[^}]*\} = await requireMutation\('member'\)\n/, b.split('(')[0])
  const save = bodies.find(b => b.startsWith('saveTemplateAction'))
  assert.ok(save.indexOf('sanitizeEmailHtml(') > 0 && save.indexOf('sanitizeEmailHtml(') < save.indexOf(".from('email_templates')"))
})
test('template file paths are checked against their template before they are stored or deleted', () => {
  for (const name of ['addTemplateFileAction', 'removeTemplateFileAction', 'deleteTemplateAction']) {
    const b = actionBodies().find(x => x.startsWith(name))
    assert.ok(b.includes('ownsPath('), name)
  }
  const add = actionBodies().find(x => x.startsWith('addTemplateFileAction'))
  assert.ok(add.indexOf('ownsPath(') < add.indexOf('.insert('))
  assert.ok(add.indexOf('.info(') < add.indexOf('.insert('), 'the stored size is read from Storage, not taken from the browser')
})
// A chainable stand-in for the Supabase client. `results[table]` answers single()/maybeSingle() and `results[table + '[]']` a plain
// await; a `table:op` key (op = select, insert, update or delete) wins over `table`, and a function result is called each time.
// Every write is recorded in `writes`.
function fakeDb(results, writes, payloads = []) {
  let table, op
  const answer = suffix => { const r = results[`${table}:${op}${suffix}`] ?? results[table + suffix]; return typeof r === 'function' ? r() : r }
  const q = new Proxy({}, { get(_, k) {
    if (k === 'then') return resolve => resolve(answer('[]') ?? { data: [], error: null })
    if (k === 'single' || k === 'maybeSingle') return async () => answer('') ?? { data: null, error: null }
    return (...a) => {
      if (k === 'from') { table = a[0]; op = 'select' }
      else if (['insert', 'update', 'delete', 'upsert'].includes(k)) { op = k; writes.push([table, k]); payloads.push([table, k, a[0]]) }
      return q
    }
  } })
  return q
}
async function templateActions(results, storedSize = 1) {
  const calls = [], writes = []
  const storage = { info: async p => { calls.push(['info', p]); return { data: { size: storedSize, contentType: 'application/pdf' }, error: null } }, remove: async ps => { calls.push(['remove', ps]); return { error: null } } }
  const mutations = loadTs('src/lib/mutations.ts', { '@/lib/supabase/server': {} })
  const actions = loadTs('src/app/(app)/templates/actions.ts', {
    'next/cache': { revalidatePath() {} },
    '@/lib/email-html': { sanitizeEmailHtml: s => s },
    '@/lib/supabase/admin': { createAdminClient: () => ({ storage: { from: () => storage } }) },
    '@/lib/mutations': { ...mutations, requireMutation: async () => ({ supabase: fakeDb(results, writes), user: { id: 'u1' }, role: 'member' }) },
  })
  return { actions, calls, writes }
}
const T = '11111111-1111-4111-8111-111111111111', OTHER = '22222222-2222-4222-8222-222222222222', F = '33333333-3333-4333-8333-333333333333'
test('a template file outside its template folder is never stored or deleted', async () => {
  const { actions, calls } = await templateActions({ email_templates: { data: { id: T } } })
  for (const path of [`templates/${OTHER}/${F}-a.pdf`, `templates/${T}/../${OTHER}/${F}-a.pdf`, `templates/${T}/${F}-a.pdf/x`, `templates/${T}/..`])
    assert.deepEqual(await actions.addTemplateFileAction(T, { path, name: 'a.pdf', size: 1, contentType: 'application/pdf' }), { error: 'That file does not belong to this template.' }, path)
  assert.deepEqual(calls, [])
  const stray = await templateActions({ email_template_files: { data: { id: F, template_id: T, path: `templates/${OTHER}/${F}-a.pdf` } } })
  assert.deepEqual(await stray.actions.removeTemplateFileAction(F), {})
  assert.deepEqual(stray.calls, [])
})
test('template files over 25 MB in total are refused using the stored size, and the upload is removed', async () => {
  const path = `templates/${T}/${F}-plan.pdf`
  const { actions, calls } = await templateActions({ email_templates: { data: { id: T } }, 'email_template_files[]': { data: [{ size: 24 * 1024 * 1024 }], error: null } }, 2 * 1024 * 1024)
  assert.deepEqual(await actions.addTemplateFileAction(T, { path, name: 'plan.pdf', size: 1, contentType: 'application/pdf' }), { error: "Template files can't be over 25 MB in total." })
  assert.deepEqual(calls, [['info', path], ['remove', [path]]])
  assert.deepEqual(await actions.templateUploadUrlAction(T, 'big.pdf', 2 * 1024 * 1024, 'application/pdf'), { error: "Template files can't be over 25 MB in total." })
})
test('the same file cannot be attached to a template twice, and the second add stores nothing', async () => {
  const file = { path: `templates/${T}/${F}-plan.pdf`, name: 'plan.pdf', size: 1, contentType: 'application/pdf' }
  let row = null
  const { actions, calls, writes } = await templateActions({
    email_templates: { data: { id: T } },
    'email_template_files:select': () => ({ data: row, error: null }),
    'email_template_files:insert': () => { row = { id: F }; return { data: row, error: null } },
  })
  assert.deepEqual(await actions.addTemplateFileAction(T, file), {})
  assert.deepEqual(writes, [['email_template_files', 'insert']])
  calls.length = 0
  assert.deepEqual(await actions.addTemplateFileAction(T, file), { error: 'That file is already attached.' })
  assert.deepEqual(writes, [['email_template_files', 'insert']])
  assert.deepEqual(calls, [], 'the stored object is not read or removed')
})
test('inline images in one email are capped at 7 MB of data URLs, so Save stays under the 10 MB action limit', () => {
  const { imageFits, INLINE_IMAGES_MAX } = loadTs('src/lib/email-images.ts')
  assert.equal(INLINE_IMAGES_MAX, 7 * 1024 * 1024)
  const url = n => 'data:image/png;base64,' + 'A'.repeat(n - 22)
  const html = `<p>x</p><img src="${url(3 * 1024 * 1024)}"><img src="${url(3 * 1024 * 1024)}"><img src="cid:img-1"><img src="https://x.test/a.png">`
  assert.equal(imageFits(html, url(1024 * 1024)), true)
  assert.equal(imageFits(html, url(1024 * 1024 + 1)), false)
  assert.equal(imageFits('', url(INLINE_IMAGES_MAX + 1)), false)
})
test('the Templates link is shown only to members and admins', () => {
  assert.match(fs.readFileSync('src/components/Sidebar.tsx', 'utf8'), /user\.role !== 'visitor' && <NavLink href="\/templates" label="Templates" icon=\{Mail\} \/>/)
})

test('trial contact actions are member-only and scoped to the trial, like client contacts', () => {
  const src = fs.readFileSync('src/app/(app)/trial/actions.ts', 'utf8')
  for (const name of ['addTrialContactAction', 'updateTrialContactAction', 'deleteTrialContactAction']) {
    const body = src.split(`export async function ${name}`)[1]?.split('export async function')[0]
    assert.ok(body, name)
    assert.match(body, /requireMutation\('member'\)/, name)
    assert.match(body, /\.eq\('trial_account_id', trialId\)/, name)
    if (name !== 'deleteTrialContactAction') assert.match(body, /contactFields\(fields\)/, name)
  }
})

test('the contacts card says "Contacts" on trials and keeps "Client contacts" on client pages', () => {
  const src = fs.readFileSync('src/app/(app)/clients/[id]/ClientSpocs.tsx', 'utf8')
  assert.match(src, /\{trial \? 'Contacts' : 'Client contacts'\}/)
  assert.equal((src.match(/Client contacts/g) || []).length, 1, 'the only "Client contacts" text is the client branch')
})

const sendSrc = () => fs.readFileSync('src/app/(app)/email-actions.ts', 'utf8')
const sendBody = () => sendSrc().split('export async function sendEmailAction')[1].split('\nexport async function')[0]
test('sendEmailAction loads recipients from the account, and refuses strangers and oversized files before touching Gmail', () => {
  const src = sendSrc(), body = sendBody(), at = s => body.indexOf(s)
  assert.match(src, /from\('client_spocs'\)\.select\([^)]*\)\.eq\('client_id', accountId\)/)
  assert.match(src, /from\('trial_contacts'\)\.select\([^)]*\)\.eq\('trial_account_id', accountId\)/)
  assert.match(body, /contactsOf\(supabase, input\.kind, input\.accountId\)\.in\('id', ids\)/)
  const token = at('accessToken(')
  assert.ok(token > 0)
  assert.ok(at('NOT_ON_ACCOUNT') > 0 && at('NOT_ON_ACCOUNT') < token, 'the stranger refusal comes first')
  assert.match(src, /const NOT_ON_ACCOUNT = "That contact isn't on this account\."/)
  assert.ok(at('> ATTACHMENTS_MAX') > 0 && at('> ATTACHMENTS_MAX') < token, 'the 25 MB check comes first')
  assert.ok(at('.info(') > 0 && at('.info(') < at('> ATTACHMENTS_MAX'), 'upload sizes come from Storage')
  assert.ok(at("status: 'sending'") > 0 && at("status: 'sending'") < at('sendRaw('), 'the record is written before the send')
  assert.match(body, /instanceof GmailReconnect\) return \{ results: \[\], reconnect: true/)
})

test('createEmail logs an outgoing email on the deal (210), its companies (186) and each contact (198)', async () => {
  const { createEmail } = loadTs('src/lib/hubspot.ts', { react: { cache: fn => fn }, 'server-only': {} })
  process.env.HUBSPOT_ACCESS_TOKEN = 'test'; let sent
  const realFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => { sent = { url, body: JSON.parse(init.body) }; return new Response(JSON.stringify({ id: '77' }), { status: 201 }) }
  try {
    const id = await createEmail({ dealId: 'd1', companyIds: ['c1', 'c2'], contactIds: ['p1', 'p2'], subject: 'Hi', html: '<p>Hi</p>', text: 'Hi', fromEmail: 'r@taqtics.co', toEmail: 'a@x.com, b@x.com', at: '2026-11-17T10:00:00.000Z' })
    assert.equal(id, '77'); assert.match(sent.url, /\/crm\/v3\/objects\/emails$/)
    assert.equal(sent.body.properties.hs_email_direction, 'EMAIL'); assert.equal(sent.body.properties.hs_email_status, 'SENT')
    assert.deepEqual(JSON.parse(sent.body.properties.hs_email_headers).to, [{ email: 'a@x.com' }, { email: 'b@x.com' }])
    assert.deepEqual(sent.body.associations.map(a => [a.to.id, a.types[0].associationTypeId]), [['d1', 210], ['c1', 186], ['c2', 186], ['p1', 198], ['p2', 198]])
    await createEmail({ dealId: 'd1', companyIds: [], contactIds: [], subject: 'Hi', html: '', text: '', fromEmail: 'r@taqtics.co', toEmail: 'a@x.com', at: '2026-11-17T10:00:00.000Z' })
    assert.deepEqual(sent.body.associations.map(a => a.types[0].associationTypeId), [210])
  } finally { globalThis.fetch = realFetch; delete process.env.HUBSPOT_ACCESS_TOKEN }
})

class FakeReconnect extends Error {}
function sendHarness(results, { storedSize = 1, reconnect = false, gmail = {} } = {}) {
  const calls = [], writes = [], payloads = []
  const storage = { info: async p => { calls.push(['info', p]); return { data: { size: storedSize, contentType: 'application/pdf' }, error: null } }, download: async () => ({ data: new Blob(['x']), error: null }), remove: async ps => { calls.push(['remove', ps]); return { error: null } } }
  const db = fakeDb(results, writes, payloads)
  const mutations = loadTs('src/lib/mutations.ts', { '@/lib/supabase/server': {} })
  const actions = loadTs('src/app/(app)/email-actions.ts', {
    'next/cache': { revalidatePath() {} },
    '@/lib/supabase/server': { getSessionUser: async () => ({ user: { id: 'u1' } }) },
    '@/lib/supabase/admin': { createAdminClient: () => ({ from: (...a) => db.from(...a), storage: { from: () => storage } }) },
    '@/lib/mutations': { ...mutations, requireMutation: async () => ({ supabase: db, user: { id: 'u1' }, role: 'member' }), requireClientOwner: async () => {} },
    '@/lib/gmail': { GmailReconnect: FakeReconnect, gmailConfigured: () => true, accessToken: async () => { calls.push(['token']); if (reconnect) throw new FakeReconnect('Reconnect Gmail to send email.'); return 't' }, sendRaw: async (t, raw, threadId) => { calls.push(['send', raw, threadId]); return { id: 'g1' } }, ...gmail },
    '@/lib/secret-box': {},
    '@/lib/hubspot': {},
    '@/lib/email-html': { sanitizeEmailHtml: s => s, htmlToPlainText: s => s, extractInlineImages: html => ({ html, inline: [] }) },
  })
  return { actions, calls, writes, payloads }
}
const C = '44444444-4444-4444-8444-444444444444'
const account = { clients: { data: { id: 'a1', name: 'Acme', sales_spoc: null, account_url: null, markers: [], phases: [] } }, profiles: { data: { full_name: 'Ritik', email: 'r@taqtics.co' } } }
const sendInput = over => ({ kind: 'client', accountId: 'a1', contactIds: [C], templateId: null, subject: 'Hi', bodyHtml: '<p>Hi</p>', templateFileIds: [], uploads: [], ...over })
test('a contact id from another account is refused and nothing is sent or recorded', async () => {
  const { actions, calls, writes } = sendHarness({ ...account, 'client_spocs[]': { data: [], error: null } })
  assert.deepEqual(await actions.sendEmailAction(sendInput()), { results: [], error: "That contact isn't on this account." })
  assert.deepEqual(calls, []); assert.deepEqual(writes, [])
})
test('template files plus added files over 25 MB are refused using stored sizes, before any Gmail call', async () => {
  const T6 = '55555555-5555-4555-8555-555555555555'
  const { actions, calls, writes } = sendHarness({
    ...account, 'client_spocs[]': { data: [{ id: C, name: 'Ana Rao', email: 'a@x.com' }], error: null },
    email_templates: { data: { id: T6, name: 'Kick-off' } },
    'email_template_files[]': { data: [{ id: F, name: 'plan.pdf', path: `templates/${T6}/${F}-plan.pdf`, size: 20 * 1024 * 1024, content_type: 'application/pdf' }], error: null },
  }, { storedSize: 6 * 1024 * 1024 })
  const upload = { path: `uploads/u1/${F}-deck.pdf`, name: 'deck.pdf', size: 1, contentType: 'application/pdf' }
  assert.deepEqual(await actions.sendEmailAction(sendInput({ templateId: T6, templateFileIds: [F], uploads: [upload] })), { results: [], error: "Attachments are over Gmail's 25 MB limit." })
  assert.deepEqual(calls, [['info', upload.path]]); assert.deepEqual(writes, [])
})
test("another user's upload path is refused before Storage or Gmail is touched", async () => {
  const { actions, calls } = sendHarness({ ...account, 'client_spocs[]': { data: [{ id: C, name: 'Ana Rao', email: 'a@x.com' }], error: null } })
  for (const path of [`uploads/u2/${F}-a.pdf`, `uploads/u1/../u2/${F}-a.pdf`, `templates/${T}/${F}-a.pdf`]) {
    const r = await actions.sendEmailAction(sendInput({ uploads: [{ path, name: 'a.pdf', size: 1, contentType: 'application/pdf' }] }))
    assert.deepEqual(r.results, []); assert.ok(r.error, path)
  }
  assert.deepEqual(calls, [])
})
test('a refused Gmail permission asks to reconnect and records nothing', async () => {
  const { actions, calls, writes } = sendHarness({ ...account, 'client_spocs[]': { data: [{ id: C, name: 'Ana Rao', email: 'a@x.com' }], error: null } }, { reconnect: true })
  const r = await actions.sendEmailAction(sendInput())
  assert.equal(r.reconnect, true); assert.deepEqual(r.results, [])
  assert.deepEqual(calls, [['token']]); assert.deepEqual(writes, [])
})
test('an unfilled fill-in is refused and nothing is sent', async () => {
  const { actions, calls, writes } = sendHarness({ ...account, 'client_spocs[]': { data: [{ id: C, name: 'Ana Rao', email: 'a@x.com' }], error: null }, gmail_connections: { data: { google_email: 'r@taqtics.co' } } })
  const r = await actions.sendEmailAction(sendInput({ bodyHtml: '<p>Live on <span data-fill="go_live_date">Go-live date</span></p>' }))
  assert.deepEqual(r, { results: [], error: 'Fill in or remove the highlighted fields first.' })
  assert.ok(!calls.some(c => c[0] === 'send')); assert.deepEqual(writes, [])
})
test('each ticked contact gets their own email: recorded as sending, sent, then marked sent', async () => {
  const D = '66666666-6666-4666-8666-666666666666'
  const { actions, calls, writes } = sendHarness({
    ...account, 'client_spocs[]': { data: [{ id: C, name: 'Ana Rao', email: 'a@x.com' }, { id: D, name: 'Bo Li', email: 'b@x.com' }], error: null },
    gmail_connections: { data: { google_email: 'r@taqtics.co' } }, sent_emails: { data: { id: 's1' } },
  })
  const r = await actions.sendEmailAction(sendInput({ contactIds: [C, D], bodyHtml: '<p>Hi <span data-fill="contact_first_name">x</span></p>' }))
  assert.deepEqual(r, { results: [{ contactId: C, status: 'sent', hubspot: 'not_linked' }, { contactId: D, status: 'sent', hubspot: 'not_linked' }] })
  assert.deepEqual(calls.filter(c => c[0] === 'send').map(c => c[1].match(/^To: .*$/m)[0]), ['To: "Ana Rao" <a@x.com>', 'To: "Bo Li" <b@x.com>'])
  assert.deepEqual(writes.filter(w => w[0] === 'sent_emails').map(w => w[1]), ['insert', 'update', 'insert', 'update'])
})
test('the stored copy drops inline data: images, so a record stays small', async () => {
  const { actions, payloads } = sendHarness({
    ...account, 'client_spocs[]': { data: [{ id: C, name: 'Ana Rao', email: 'a@x.com' }], error: null },
    gmail_connections: { data: { google_email: 'r@taqtics.co' } }, sent_emails: { data: { id: 's1' } },
  })
  const r = await actions.sendEmailAction(sendInput({ bodyHtml: '<p>Hi</p><p><img src="data:image/png;base64,' + 'A'.repeat(5000) + '" alt="logo"></p>' }))
  assert.equal(r.results[0].status, 'sent')
  const row = payloads.find(p => p[0] === 'sent_emails' && p[1] === 'insert')[2]
  assert.ok(row.body_html.includes('<p>Hi</p>')); assert.ok(!/data:/.test(row.body_html), row.body_html.slice(0, 80))
})
test('account pages list sent emails without their bodies; a body loads on open, for members only', async () => {
  for (const page of ['src/app/(app)/clients/[id]/page.tsx', 'src/app/(app)/trial/[id]/page.tsx']) {
    const select = fs.readFileSync(page, 'utf8').match(/from\('sent_emails'\)\.select\('([^']*)'\)/)
    assert.ok(select, page); assert.ok(!/body_html|\*/.test(select[1]), `${page}: ${select[1]}`)
  }
  assert.match(fs.readFileSync('src/components/email/SentEmails.tsx', 'utf8'), /sentEmailBodyAction\(/)
  assert.match(sendSrc().split('export async function sentEmailBodyAction')[1] ?? '', /^[^\n]*\r?\n  try \{\r?\n    const \{ supabase \} = await requireMutation\('member'\)/)
  const { actions } = sendHarness({ sent_emails: { data: null } })
  assert.deepEqual(await actions.sentEmailBodyAction(C), { error: 'This email could not be found. Refresh and try again.' })
  const found = sendHarness({ sent_emails: { data: { body_html: '<p>Hi</p>' } } })
  assert.deepEqual(await found.actions.sentEmailBodyAction(C), { html: '<p>Hi</p>' })
})
test('a contact email that is not exactly one address is refused before anything is sent or recorded', async () => {
  for (const email of ['a@x.com, b@y.com', 'a@x.com;b@y.com', 'a@x.com b@y.com', 'a@@x.com', 'a@x', 'Ana <a@x.com>']) {
    const { actions, calls, writes } = sendHarness({ ...account, 'client_spocs[]': { data: [{ id: C, name: 'Ana Rao', email }], error: null } })
    assert.deepEqual(await actions.sendEmailAction(sendInput()), { results: [], error: "Ana Rao's email address isn't valid." }, email)
    assert.deepEqual(calls, [], email); assert.deepEqual(writes, [], email)
  }
  const { singleEmail } = loadTs('src/lib/contacts.ts')
  assert.equal(singleEmail('ana.rao+x@mail.example.co'), true)
  assert.match(fs.readFileSync('src/components/email/ComposeEmail.tsx', 'utf8'), /disabled=\{!usable\}/)
})

test('account pages read a missing sent_emails or trial_contacts table as empty, so they load before the migration', () => {
  const tolerant = v => `${v} && !['42P01', 'PGRST205'].includes(${v}.code)`
  const client = fs.readFileSync('src/app/(app)/clients/[id]/page.tsx', 'utf8'), trial = fs.readFileSync('src/app/(app)/trial/[id]/page.tsx', 'utf8')
  assert.ok(client.includes(tolerant('sentError')), 'client sent_emails')
  assert.ok(trial.includes(tolerant('sentError')), 'trial sent_emails')
  assert.ok(trial.includes(tolerant('contactsError')), 'trial contacts')
})
test('the Gmail notice after connecting maps each outcome, and account pages show the same notice as Templates', () => {
  const { gmailNotice } = loadTs('src/lib/gmail.ts', stubs)
  assert.deepEqual(gmailNotice('connected', undefined, 'r@taqtics.co'), { ok: true, text: 'Gmail connected.' })
  assert.deepEqual(gmailNotice('error', 'mismatch', 'r@taqtics.co'), { ok: false, text: 'Connect the Google account you sign in with (r@taqtics.co).' })
  assert.deepEqual(gmailNotice('error', 'not_configured', 'r@taqtics.co'), { ok: false, text: "Gmail sending isn't set up yet." })
  assert.deepEqual(gmailNotice('error', 'no_send_scope', 'r@taqtics.co'), { ok: false, text: 'Allow Gmail to send email for you to connect it.' })
  assert.deepEqual(gmailNotice('error', 'failed', 'r@taqtics.co'), { ok: false, text: 'Could not connect Gmail. Try again.' })
  assert.equal(gmailNotice(undefined, undefined, 'r@taqtics.co'), null)
  for (const page of ['src/app/(app)/templates/page.tsx', 'src/app/(app)/clients/[id]/page.tsx', 'src/app/(app)/trial/[id]/page.tsx']) {
    const src = fs.readFileSync(page, 'utf8')
    assert.match(src, /import \{[^}]*gmailNotice[^}]*\} from '@\/lib\/gmail'/, page)
    assert.ok(src.includes('gmailNotice(gmail, reason, user.email'), page)
    assert.ok(!src.includes('function gmailNotice'), page)
  }
})
test('Connect or Reconnect Gmail from the compose box asks before leaving a changed draft', () => {
  const src = fs.readFileSync('src/components/email/ComposeEmail.tsx', 'utf8')
  assert.match(src, /const dirty = touched \|\| ticked\.length > 0/)
  assert.match(src, /href=\{`\/api\/gmail\/connect\?return=[^`]*`\} onClick=\{e => \{ if \(dirty && !window\.confirm\('Leave this email\? Your changes will be lost\.'\)\) e\.preventDefault\(\) \}\}/)
})
test('a Google consent without gmail.send is refused and the callback stores nothing', async () => {
  const { grantsSend, exchangeCode, GmailNoSendScope } = loadTs('src/lib/gmail.ts', stubs)
  assert.equal(grantsSend('openid email https://www.googleapis.com/auth/gmail.send'), true)
  assert.equal(grantsSend('https://www.googleapis.com/auth/gmail.send openid'), true)
  for (const s of ['openid email', 'https://www.googleapis.com/auth/gmail.sendx', '', undefined]) assert.equal(grantsSend(s), false, String(s))
  const idToken = 'x.' + Buffer.from(JSON.stringify({ email: 'r@taqtics.co' })).toString('base64url') + '.y'
  const realFetch = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ refresh_token: 'rt', id_token: idToken, scope: 'openid email' }), { status: 200 })
    await assert.rejects(exchangeCode('c'), GmailNoSendScope)
    globalThis.fetch = async () => new Response(JSON.stringify({ refresh_token: 'rt', id_token: idToken, scope: 'openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly' }), { status: 200 })
    assert.deepEqual({ ...(await exchangeCode('c')) }, { refreshToken: 'rt', email: 'r@taqtics.co', scopes: 'openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly' })
  } finally { globalThis.fetch = realFetch }
  assert.match(fs.readFileSync('src/app/api/gmail/callback/route.ts', 'utf8'), /catch \(e\) \{ return done\(e instanceof GmailNoSendScope \? 'no_send_scope' : e instanceof GmailNoReadScope \? 'no_read_scope' : 'failed'\) \}/)
})
test('links need an explicit http, https or mailto scheme; relative and protocol-relative hrefs are dropped', () => {
  const out = sanitizeEmailHtml('<a href="//evil.example">a</a><a href="/settings">b</a><a href="settings">c</a><a href="mailto:a@x.com">d</a><a href="https://t.co">e</a>')
  assert.ok(!/evil|settings/.test(out), out)
  assert.ok(out.includes('<a>a</a>') && out.includes('<a>b</a>'), 'the link text stays')
  assert.ok(out.includes('href="mailto:a@x.com"') && out.includes('href="https://t.co"'))
})
test('a token sealed under an old GMAIL_TOKEN_KEY asks to reconnect instead of throwing a crypto error', async () => {
  const sealed = seal('rt', Buffer.alloc(32, 1).toString('base64'))
  const { accessToken, GmailReconnect } = loadTs('src/lib/gmail.ts', { ...stubs, '@/lib/supabase/admin': { createAdminClient: () => fakeDb({ gmail_connections: { data: { refresh_token_sealed: sealed } } }, []) } })
  const realFetch = globalThis.fetch, realKey = process.env.GMAIL_TOKEN_KEY
  process.env.GMAIL_TOKEN_KEY = Buffer.alloc(32, 2).toString('base64')
  globalThis.fetch = async () => { throw new Error('Google must not be called') }
  try { await assert.rejects(accessToken('u1'), GmailReconnect) }
  finally { globalThis.fetch = realFetch; if (realKey === undefined) delete process.env.GMAIL_TOKEN_KEY; else process.env.GMAIL_TOKEN_KEY = realKey }
})

test('reply subject adds Re: once', () => {
  assert.equal(replySubject('Kick-off'), 'Re: Kick-off'); assert.equal(replySubject('RE: Kick-off'), 'RE: Kick-off'); assert.equal(replySubject('re:Kick-off'), 're:Kick-off')
})
test('the reply follows the latest non-draft message and keeps the references chain', () => {
  const m = (id, date, extra = {}) => ({ id, labelIds: [], from: 'a@client.com', to: ['me@taqtics.co'], cc: [], subject: 'Kick-off', messageId: `<${id}@x>`, references: '', date, snippet: '', ...extra })
  const p = replyParent([m('1', '2026-11-01T10:00:00Z'), m('2', '2026-11-02T10:00:00Z', { references: '<1@x>' }), m('3', '2026-11-03T10:00:00Z', { labelIds: ['DRAFT'] })])
  assert.equal(p.id, '2'); assert.deepEqual(replyHeaders(p), { inReplyTo: '<2@x>', references: '<1@x> <2@x>' })
})
test('a trashed or spam message never becomes the reply parent', () => {
  const m = (id, date, labelIds = []) => ({ id, labelIds, from: 'a@client.com', to: ['me@taqtics.co'], cc: [], subject: 'Kick-off', messageId: `<${id}@x>`, references: '', date, snippet: '' })
  assert.equal(replyParent([m('1', '2026-11-01T10:00:00Z'), m('2', '2026-11-02T10:00:00Z', ['TRASH']), m('3', '2026-11-03T10:00:00Z', ['SPAM'])]).id, '1')
})
test('a very long References header is folded, in order, with no line over 998 characters', () => {
  const ids = Array.from({ length: 40 }, (_, i) => `<${String(i).padStart(2, '0')}-${'a'.repeat(20)}@mail.example.test>`)
  const head = buildMime({ from: 'r@t.co', to: 'a@x.com', subject: 's', html: '', text: '', inline: [], attachments: [], references: ids.join(' ') }).split('\r\n\r\n')[0]
  assert.ok(head.split('\r\n').every(l => l.length <= 998))
  const refs = head.match(/^References: [\s\S]*?(?=\r\n\S)/m)[0].replace(/\r\n /g, ' ').slice('References: '.length)
  assert.equal(refs, ids.join(' '))
  assert.ok(head.split('\r\n').every(l => l.length <= 76 + 1), 'folded near 76 characters')
})
test('the Templates page asks send-only connections to reconnect, and the compose box fixes the Reply all preview and Send', () => {
  const strip = fs.readFileSync('src/app/(app)/templates/TemplatesClient.tsx', 'utf8').replace(/\r\n/g, '\n')
  assert.ok(strip.includes('Reconnect Gmail to reply in threads'))
  assert.match(strip, /gmail\.connected \? <>[\s\S]*\{!gmail\.canReadThreads && <>/)
  assert.ok(strip.includes('/api/gmail/connect?return=/templates'))
  const src = fs.readFileSync('src/components/email/ComposeEmail.tsx', 'utf8').replace(/\r\n/g, '\n')
  assert.match(src, /if \(replyAll && !failed\.length\) setPicked\(null\)/)
  assert.match(src, /contact_first_name: labelOf\('contact_first_name'\)/)
  assert.ok(!src.includes('first contact on its To line'))
  assert.ok(src.includes('first account contact the reply goes to'))
})
test('reply all follows Gmail and never includes the sender', () => {
  const fromClient = { from: 'a@client.com', to: ['ritik.sharma@taqtics.co', 'b@client.com'], cc: ['c@client.com', 'A@client.com'] }
  assert.deepEqual(replyAllRecipients(fromClient, 'Ritik.Sharma@Taqtics.co'), { to: ['a@client.com', 'b@client.com'], cc: ['c@client.com'] })
  const fromMe = { from: 'ritik.sharma@taqtics.co', to: ['a@client.com'], cc: ['ritik.sharma@taqtics.co'] }
  assert.deepEqual(replyAllRecipients(fromMe, 'ritik.sharma@taqtics.co'), { to: ['a@client.com'], cc: [] })
})
test('address lists parse quoted names with commas', () => {
  assert.deepEqual(parseAddressList('"Rao, Ananya" <a@x.com>, b@y.com').map(a => a.email), ['a@x.com', 'b@y.com'])
})
test('MIME carries Cc and reply headers only when set, without line breaks', () => {
  const raw = buildMime({ from: 'r@t.co', to: 'a@x.com', cc: 'b@x.com, Zoë <z@x.com>', subject: 'Re: Hi', html: '<p>x</p>', text: 'x', inline: [], attachments: [], inReplyTo: '<1@x>\r\nBcc: e@vil', references: '<0@x> <1@x>' })
  const head = raw.split('\r\n\r\n')[0]
  assert.ok(/^Cc: b@x\.com, =\?UTF-8\?B\?/m.test(head)); assert.ok(/^In-Reply-To: <1@x> Bcc: e@vil$/m.test(head)); assert.ok(!/^Bcc:/m.test(head))
  assert.ok(!/^Cc:/m.test(buildMime({ from: 'r@t.co', to: 'a@x.com', subject: 's', html: '', text: '', inline: [], attachments: [] }).split('\r\n\r\n')[0]))
})

const SEND = 'https://www.googleapis.com/auth/gmail.send', READ = 'https://www.googleapis.com/auth/gmail.readonly'
test('Connect Gmail asks for read access, and a connection with no stored scopes cannot read', () => {
  const { grantsRead, readScopeGranted, authUrl } = loadTs('src/lib/gmail.ts', stubs)
  assert.deepEqual(new URL(authUrl('s', 'user@example.test')).searchParams.get('scope').split(' '), ['openid', 'email', SEND, READ])
  assert.equal(grantsRead(`openid email ${SEND} ${READ}`), true)
  for (const s of [`openid email ${SEND}`, READ + 'x', '', undefined, null]) assert.equal(grantsRead(s), false, String(s))
  assert.equal(readScopeGranted(null), false); assert.equal(readScopeGranted(`${SEND} ${READ}`), true)
})
test('a Google consent without gmail.readonly is refused with its own notice, and the callback stores the granted scopes', async () => {
  const { exchangeCode, GmailNoReadScope, gmailNotice } = loadTs('src/lib/gmail.ts', stubs)
  const idToken = 'x.' + Buffer.from(JSON.stringify({ email: 'me@example.test' })).toString('base64url') + '.y'
  const realFetch = globalThis.fetch
  try {
    globalThis.fetch = async () => new Response(JSON.stringify({ refresh_token: 'rt', id_token: idToken, scope: `openid email ${SEND}` }), { status: 200 })
    await assert.rejects(exchangeCode('c'), GmailNoReadScope)
  } finally { globalThis.fetch = realFetch }
  assert.deepEqual(gmailNotice('error', 'no_read_scope', 'me@example.test'), { ok: false, text: 'Allow Gmail to read your mail so you can reply in threads.' })
  assert.match(fs.readFileSync('src/app/api/gmail/callback/route.ts', 'utf8'), /\.upsert\(\{[^}]*scopes: google\.scopes/)
})
test('threads are read as metadata: dates from internalDate, bare addresses, Message-Id in any case; a 401 asks to reconnect', async () => {
  const { listThreads, getThread, GmailReconnect } = loadTs('src/lib/gmail.ts', stubs)
  const msg = (id, at, headers) => ({ id, labelIds: ['INBOX'], snippet: 'It&#39;s &quot;live&quot; &amp; ok', internalDate: String(Date.parse(at)), payload: { headers: Object.entries(headers).map(([name, value]) => ({ name, value })) } })
  const thread = { id: 't1', messages: [
    msg('m1', '2026-11-01T09:00:00Z', { From: '"Doe, Ana" <A@X.com>', To: 'me@example.test', Subject: 'Kick-off', 'Message-Id': '<1@x>', Date: 'not a date' }),
    msg('m2', '2026-11-02T09:00:00Z', { From: 'me@example.test', To: 'a@x.com, b@y.com', Cc: 'Cy <c@z.com>', Subject: 'Re: Kick-off', 'Message-ID': '<2@x>', References: '<1@x>' }),
  ] }
  const urls = [], realFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => {
    urls.push(String(url)); assert.equal(init.headers.Authorization, 'Bearer tok')
    return new Response(JSON.stringify(String(url).includes('/threads?') ? { threads: [{ id: 't1' }] } : thread), { status: 200 })
  }
  try {
    const [first, second] = await getThread('tok', 't1')
    assert.deepEqual({ ...first }, { id: 'm1', labelIds: ['INBOX'], from: 'a@x.com', to: ['me@example.test'], cc: [], subject: 'Kick-off', messageId: '<1@x>', references: '', date: '2026-11-01T09:00:00.000Z', snippet: 'It\'s "live" & ok' })
    assert.deepEqual([second.cc, second.messageId, second.references], [['c@z.com'], '<2@x>', '<1@x>'])
    const get = new URL(urls[0])
    assert.equal(get.searchParams.get('format'), 'metadata')
    assert.deepEqual(get.searchParams.getAll('metadataHeaders'), ['From', 'To', 'Cc', 'Subject', 'Message-ID', 'References', 'Date'])
    assert.deepEqual((await listThreads('tok', 'from:a@x.com', 5)).map(t => ({ ...t })), [{ id: 't1', subject: 'Kick-off', people: ['a@x.com', 'me@example.test', 'b@y.com', 'c@z.com'], lastDate: '2026-11-02T09:00:00.000Z', snippet: 'It\'s "live" & ok' }])
    const list = new URL(urls.find(u => u.includes('/threads?')))
    assert.deepEqual([list.searchParams.get('q'), list.searchParams.get('maxResults')], ['from:a@x.com', '5'])
    for (const status of [401, 403]) {
      globalThis.fetch = async () => new Response('{}', { status })
      await assert.rejects(getThread('tok', 't1'), GmailReconnect, String(status))
    }
  } finally { globalThis.fetch = realFetch }
})
test("thread search needs stored read access; the default list searches every contact's email over the last year", async () => {
  const { readScopeGranted } = loadTs('src/lib/gmail.ts', stubs)
  const queries = []
  const gmail = { readScopeGranted, listThreads: async (t, q) => { queries.push(q); return [] } }
  const contacts = { 'client_spocs[]': { data: [{ id: C, name: 'Ana', email: 'a@x.com' }, { id: 'c2', name: 'Bo', email: ' B@y.com ' }, { id: 'c3', name: 'No', email: null }], error: null } }
  const connected = scopes => ({ ...account, ...contacts, gmail_connections: { data: { google_email: 'me@example.test', scopes } } })
  for (const scopes of [`openid email ${SEND}`, null]) {
    const { actions, calls } = sendHarness(connected(scopes), { gmail })
    assert.deepEqual(await actions.searchThreadsAction('client', 'a1', null), { error: 'Reconnect Gmail to reply in threads.', reconnect: true }, String(scopes))
    assert.deepEqual(calls, []); assert.deepEqual(queries, [])
    assert.equal((await actions.gmailStatusAction()).canReadThreads, false)
  }
  const { actions } = sendHarness(connected(`openid email ${SEND} ${READ}`), { gmail })
  assert.deepEqual(await actions.gmailStatusAction(), { configured: true, connected: true, email: 'me@example.test', canReadThreads: true })
  assert.deepEqual(await actions.searchThreadsAction('client', 'a1', null), { threads: [] })
  for (const part of ['from:a@x.com', 'to:a@x.com', 'from:b@y.com', 'to:b@y.com', 'newer_than:1y']) assert.ok(queries[0].includes(part), queries[0])
  await actions.searchThreadsAction('client', 'a1', ' subject:kick-off ')
  assert.equal(queries[1], 'subject:kick-off')
  const expired = sendHarness(connected(`${SEND} ${READ}`), { gmail: { readScopeGranted, listThreads: async () => { throw new FakeReconnect() } } })
  assert.deepEqual(await expired.actions.searchThreadsAction('client', 'a1', 'x'), { error: 'Reconnect Gmail to reply in threads.', reconnect: true })
})
test('the thread-replies migration adds scopes, cc_emails and gmail_thread_id', () => {
  const sql = fs.readFileSync('supabase/migrations/20261118140000_gmail_thread_replies.sql', 'utf8')
  assert.match(sql, /ALTER TABLE public\.gmail_connections ADD COLUMN scopes text;/)
  assert.match(sql, /ADD COLUMN cc_emails text\[\] NOT NULL DEFAULT '\{\}'/)
  assert.match(sql, /ADD COLUMN gmail_thread_id text/)
})

test('a thread reply goes to Gmail as a multipart upload carrying the thread id; a new email is unchanged', async () => {
  const { sendRaw } = loadTs('src/lib/gmail.ts', stubs)
  const sent = [], realFetch = globalThis.fetch
  globalThis.fetch = async (url, init) => { sent.push({ url: String(url), type: init.headers['Content-Type'], body: init.body }); return new Response(JSON.stringify({ id: 'g1' }), { status: 200 }) }
  try {
    assert.deepEqual({ ...(await sendRaw('tok', 'RAW', 'T1')) }, { id: 'g1' })
    await sendRaw('tok', 'RAW')
  } finally { globalThis.fetch = realFetch }
  const [reply, plain] = sent
  assert.equal(reply.url, 'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=multipart')
  const b = reply.type.match(/^multipart\/related; boundary=(\S+)$/)[1]
  assert.equal(reply.body, `--${b}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n{"threadId":"T1"}\r\n--${b}\r\nContent-Type: message/rfc822\r\n\r\nRAW\r\n--${b}--`)
  assert.deepEqual(plain, { url: 'https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media', type: 'message/rfc822', body: 'RAW' })
})

const { readScopeGranted: canRead } = loadTs('src/lib/gmail.ts', stubs)
const D = '66666666-6666-4666-8666-666666666666'
const parentMsg = over => ({ id: 'm1', labelIds: ['INBOX'], from: 'a@x.com', to: ['r@taqtics.co', 'b@x.com'], cc: ['c@client.com'], subject: 'Kick-off', messageId: '<1@x>', references: '<0@x>', date: '2026-11-02T09:00:00.000Z', snippet: '', ...over })
const onThread = (messages, calls) => ({ readScopeGranted: canRead, getThread: async (t, id) => { calls.push(['thread', id]); return messages } })
const readable = (contacts, scopes = `openid email ${SEND} ${READ}`) => ({
  ...account, 'client_spocs[]': { data: contacts, error: null }, gmail_connections: { data: { google_email: 'r@taqtics.co', scopes } }, sent_emails: { data: { id: 's1' } },
})
const ana = { id: C, name: 'Ana Rao', email: 'a@x.com' }, bo = { id: D, name: 'Bo Li', email: 'B@x.com' }
const subjectLine = s => `Subject: =?UTF-8?B?${Buffer.from(s).toString('base64')}?=`
function threadHarness(results, messages, gmail = {}) {
  const shared = []
  const h = sendHarness(results, { gmail: { ...onThread(messages, shared), ...gmail } })
  h.threadCalls = shared
  return h
}
test('Reply all sends one email into the thread to everyone on it, and records one row with Cc and the thread id', async () => {
  const { actions, calls, writes, payloads, threadCalls } = threadHarness(readable([ana, bo, { id: 'c3', name: 'No email', email: null }]), [parentMsg()])
  const r = await actions.sendEmailAction(sendInput({ contactIds: [], subject: 'Template subject', bodyHtml: '<p>Hi <span data-fill="contact_first_name">x</span></p>', thread: { id: 'T1', mode: 'reply_all' } }))
  assert.deepEqual(r, { results: [{ contactId: C, status: 'sent', hubspot: 'not_linked' }] })
  assert.deepEqual(threadCalls, [['thread', 'T1']])
  const sends = calls.filter(c => c[0] === 'send')
  assert.equal(sends.length, 1); assert.equal(sends[0][2], 'T1')
  const head = sends[0][1].split('\r\n\r\n')[0]
  for (const h of ['To: a@x.com, b@x.com', 'Cc: c@client.com', 'In-Reply-To: <1@x>', 'References: <0@x> <1@x>', subjectLine('Re: Kick-off')]) assert.ok(head.split('\r\n').includes(h), h)
  assert.deepEqual(writes.filter(w => w[0] === 'sent_emails').map(w => w[1]), ['insert', 'update'])
  const row = payloads.find(p => p[0] === 'sent_emails' && p[1] === 'insert')[2]
  assert.deepEqual([row.to_name, row.to_email, row.cc_emails, row.gmail_thread_id, row.subject, row.body_html], [null, 'a@x.com, b@x.com', ['c@client.com'], 'T1', 'Re: Kick-off', '<p>Hi Ana</p>'])
})
test('Reply all refuses a thread with none of the account contacts on it, or no one to reply to, before sending or recording', async () => {
  for (const [msg, error] of [
    [parentMsg({ from: 'z@other.com', to: ['r@taqtics.co'], cc: [] }), "This thread has none of this account's contacts on it."],
    [parentMsg({ from: 'r@taqtics.co', to: ['R@Taqtics.co'], cc: ['a@x.com'] }), 'This thread has no one to reply to.'],
  ]) {
    const { actions, calls, writes } = threadHarness(readable([ana]), [msg])
    assert.deepEqual(await actions.sendEmailAction(sendInput({ contactIds: [], thread: { id: 'T1', mode: 'reply_all' } })), { results: [], error })
    assert.ok(!calls.some(c => c[0] === 'send')); assert.deepEqual(writes, [])
  }
})
test("a thread id Gmail answers 404 for is refused as not in your Gmail, and nothing is sent", async () => {
  const { getThread } = loadTs('src/lib/gmail.ts', stubs)
  const { actions, calls, writes } = sendHarness(readable([ana]), { gmail: { readScopeGranted: canRead, getThread } })
  const realFetch = globalThis.fetch
  globalThis.fetch = async () => new Response('{}', { status: 404 })
  try {
    assert.deepEqual(await actions.sendEmailAction(sendInput({ thread: { id: 'not-mine', mode: 'ticked' } })), { results: [], error: "That thread isn't in your Gmail." })
  } finally { globalThis.fetch = realFetch }
  assert.ok(!calls.some(c => c[0] === 'send')); assert.deepEqual(writes, [])
})
test('a send-only connection asks to reconnect in thread mode before any Gmail call', async () => {
  for (const scopes of [`openid email ${SEND}`, null]) {
    const { actions, calls, writes, threadCalls } = threadHarness(readable([ana], scopes), [parentMsg()])
    const r = await actions.sendEmailAction(sendInput({ thread: { id: 'T1', mode: 'reply_all' } }))
    assert.equal(r.reconnect, true, String(scopes)); assert.deepEqual(r.results, [])
    assert.deepEqual(calls, []); assert.deepEqual(threadCalls, []); assert.deepEqual(writes, [])
  }
})
test('Only ticked contacts sends one reply per contact, each in the same thread after the same message', async () => {
  const { actions, calls, payloads } = threadHarness(readable([ana, bo]), [parentMsg(), parentMsg({ id: 'm2', labelIds: ['DRAFT'], messageId: '<draft@x>', date: '2026-11-03T09:00:00.000Z' })])
  const r = await actions.sendEmailAction(sendInput({ contactIds: [C, D], thread: { id: 'T1', mode: 'ticked' } }))
  assert.deepEqual(r.results.map(x => x.status), ['sent', 'sent'])
  const sends = calls.filter(c => c[0] === 'send')
  assert.deepEqual(sends.map(s => s[2]), ['T1', 'T1'])
  assert.deepEqual(sends.map(s => s[1].match(/^To: .*$/m)[0]), ['To: "Ana Rao" <a@x.com>', 'To: "Bo Li" <B@x.com>'])
  for (const s of sends) { assert.match(s[1], /^In-Reply-To: <1@x>$/m); assert.ok(!/^Cc:/m.test(s[1].split('\r\n\r\n')[0])); assert.ok(s[1].includes(subjectLine('Re: Kick-off'))) }
  assert.deepEqual(payloads.filter(p => p[0] === 'sent_emails' && p[1] === 'insert').map(p => [p[2].to_email, p[2].gmail_thread_id, p[2].cc_emails]), [['a@x.com', 'T1', []], ['B@x.com', 'T1', []]])
})

Promise.all(pending).then(() => console.log(`\n${passed} email checks passed.`))
