// The Onboarding workspace: who can see and change a client's link, what the client's page may do with only its token,
// and that two people on one link cannot overwrite each other.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { PGlite } = require('@electric-sql/pglite')
const { loadTs } = require('./cof-regressions.cjs')

const root = path.resolve(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8').replace(/\r\n/g, '\n')
let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }

const o = loadTs('src/lib/onboarding.ts')
const form = (extra = {}) => ({ company: ' New   Client ', clientId: null, trialId: null, sentTo: '', modules: ['tickets', 'processes', 'nonsense'], ...extra })
assert.deepEqual(o.parseNewLink(form()), { company: 'New Client', client_id: null, trial_id: null, sent_to: null, modules: ['processes', 'tickets'] })
assert.deepEqual(o.parseNewLink(form({ company: '  ' })), { error: 'Enter the company name.' })
const both = o.parseNewLink(form({ clientId: 'c', trialId: 't' }))
assert.deepEqual([both.client_id, both.trial_id], ['c', null], 'implementation wins over an old trial')
assert.match(o.newLinkToken(), /^[0-9a-f]{32}$/)
assert.notEqual(o.newLinkToken(), o.newLinkToken())
assert.equal(o.onboardingStatus({ closed_at: null, submitted_at: null, opened_at: null }), 'not_opened')
assert.equal(o.onboardingStatus({ closed_at: null, submitted_at: 'x', opened_at: 'x' }), 'submitted')
assert.equal(o.onboardingStatus({ closed_at: 'x', submitted_at: 'x', opened_at: 'x' }), 'closed')
assert.equal(o.toFix({ lists: { company: { rows: 6, to_fix: 8 }, stores: { rows: 1, to_fix: 7 } } }), 15, 'company details count too')
pass('any company name makes a link; its token is 128 random bits; status follows what the client did')

const c = loadTs('src/lib/onboarding-client.ts', { 'server-only': {}, '@/lib/supabase/admin': { createAdminClient() { throw new Error('not in this test') } } })
assert.equal(c.fileError('Outlets.xlsx', 10), null)
for (const [name, size] of [['page.html', 10], ['run.exe', 10], ['x.svg', 10], ['a.xlsx.html', 10], ['', 10], ['a.csv', 0], ['a.csv', 1.5], ['a.pdf', 25 * 1024 * 1024 + 1], [null, 10]]) assert.ok(c.fileError(name, size), String(name))
assert.deepEqual(c.cleanLists({ users: { rows: 3, to_fix: 0 }, stores: { rows: -1, to_fix: 0 }, hack: { rows: 1, to_fix: 1 }, tickets: { rows: '<b>', to_fix: 1 } }), { users: { rows: 3, to_fix: 0 } })
assert.deepEqual(c.cleanLists('x'), {})
assert.equal(c.isAnswers(require('node:zlib').gzipSync('{}').toString('base64')), true)
for (const bad of [null, '', '{"v":1}', 'H4sI<script>']) assert.equal(c.isAnswers(bad), false)
for (const bad of ['', 'f'.repeat(31), 'F'.repeat(32), `${'f'.repeat(32)}'`]) assert.equal(c.isToken(bad), false)
pass('the client page may send only known lists, gzipped answers and allowed file types up to 25 MB')

const proxy = read('src/proxy.ts')
const open = new RegExp(proxy.match(/if \(\/(\^\\\/start.*?)\/\.test/)[1])
for (const p of ['/start/abc', '/start/abc/data', '/start-app/app.js']) assert.ok(open.test(p), p)
for (const p of ['/start', '/started/x', '/onboarding', '/onboarding/files/1', '/x/start/a']) assert.ok(!open.test(p), p)
const config = read('next.config.ts')
const policy = config.slice(config.indexOf('const clientPagePolicy'), config.indexOf('const nextConfig'))
assert.match(policy, /'sandbox allow-scripts/)
assert.doesNotMatch(policy, /allow-same-origin|unsafe-eval|script-src[^"]*unsafe-inline/, 'nothing a client uploads can act as a signed-in teammate')
for (const f of ['src/app/start/[token]/data/route.ts', 'src/app/start/[token]/files/route.ts']) {
  const s = read(f)
  for (const handler of s.split('export async function ').slice(1)) assert.ok(handler.indexOf('openLink(') > 0 && handler.indexOf('refused') < handler.search(/\bdb\.\w/), `${f}: the token is checked before anything is read`)
}
assert.match(read('src/app/(app)/onboarding/files/[fileId]/route.ts'), /supabase\.from\('onboarding_files'\)[\s\S]*download: file\.name/, 'a file is found as the signed-in user, and only ever downloaded')
for (const f of ['app.js', 'client.js', 'engine.js']) assert.doesNotMatch(read(`public/start-app/${f}`), /cdnjs|localStorage|indexedDB/, f)
pass('only /start is open without sign-in, its page is sandboxed, and every request checks the token first')

async function database() {
  const db = new PGlite()
  await db.exec(`CREATE ROLE authenticated; CREATE ROLE anon; CREATE ROLE service_role BYPASSRLS; CREATE SCHEMA auth;
    CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}', raw_app_meta_data jsonb DEFAULT '{"provider":"google"}', email_confirmed_at timestamptz DEFAULT now(), created_at timestamptz DEFAULT now(), last_sign_in_at timestamptz);
    CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('sub',auth.uid()) $$;
    GRANT USAGE ON SCHEMA auth TO authenticated, anon, service_role; GRANT USAGE ON SCHEMA public TO service_role;
    ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
    CREATE SCHEMA storage;
    CREATE TABLE storage.buckets(id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
    CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text REFERENCES storage.buckets(id), name text, UNIQUE(bucket_id, name));
    ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
    GRANT USAGE ON SCHEMA storage TO authenticated, anon; GRANT SELECT, INSERT, DELETE ON storage.objects TO authenticated;`)
  const dir = path.join(root, 'supabase/migrations')
  for (const f of fs.readdirSync(dir).filter(n => n.endsWith('.sql')).sort()) await db.exec(fs.readFileSync(path.join(dir, f), 'utf8'))
  const id = n => `10000000-0000-4000-8000-00000000000${n}`
  await db.exec(`INSERT INTO auth.users(id,email) VALUES ('${id(1)}','m@taqtics.co'),('${id(2)}','v@taqtics.co');
    INSERT INTO public.profiles(id,email,full_name,role) VALUES ('${id(1)}','m@taqtics.co','Mia','member'),('${id(2)}','v@taqtics.co','Vic','visitor')
      ON CONFLICT (id) DO UPDATE SET role=EXCLUDED.role, full_name=EXCLUDED.full_name;`)
  const as = async (role, user = '') => { await db.exec('RESET ROLE'); await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)", [user]); await db.exec(`SET ROLE ${role}`) }
  const token = n => String(n).repeat(32)
  const add = (t, company) => db.query('INSERT INTO public.onboarding_links(token, company) VALUES ($1,$2) RETURNING id', [t, company])
  const save = async (t, version, submit = false) => (await db.query(`SELECT public.save_onboarding_answers($1,$2,'H4sI','{"users":{"rows":3,"to_fix":1}}',$3) AS v`, [t, version, submit])).rows[0].v

  await as('authenticated', id(1))
  const link = (await add(token(1), 'New Client')).rows[0].id
  const row = (await db.query('SELECT created_by, created_by_name, version FROM public.onboarding_links')).rows[0]
  assert.deepEqual(row, { created_by: id(1), created_by_name: 'Mia', version: 0 })
  await assert.rejects(add(token(2), 'new client'), /onboarding_links_open_company/, 'one open link per company')
  await assert.rejects(add('short', 'Other'), /check/)
  await assert.rejects(db.query('UPDATE public.onboarding_links SET token = $1', [token(3)]), /permission denied/)
  await assert.rejects(db.query('SELECT * FROM public.onboarding_answers'), /permission denied/)
  await assert.rejects(save(token(1), 0), /permission denied/)
  await as('authenticated', id(2))
  assert.equal((await db.query('SELECT * FROM public.onboarding_links')).rows.length, 0, 'a visitor sees no links')
  await assert.rejects(add(token(4), 'By a visitor'), /row-level security/)
  await as('anon')
  for (const t of ['onboarding_links', 'onboarding_answers', 'onboarding_files']) await assert.rejects(db.query(`SELECT * FROM public.${t}`), /permission denied/)
  await assert.rejects(save(token(1), 0), /permission denied/)
  pass('members make and close links; visitors and the public see nothing, and nobody reads answers directly')

  await as('service_role')
  assert.equal(await save(token(1), 0), 1)
  assert.equal(await save(token(1), 0), null, 'a page loaded before the last save cannot overwrite it')
  assert.equal(await save(token(9), 0), null)
  assert.equal(await save(token(1), 1, true), 2)
  assert.equal(await save(token(1), 2), 3)
  const saved = (await db.query('SELECT submitted_at, saved_at, lists FROM public.onboarding_links WHERE id = $1', [link])).rows[0]
  assert.ok(saved.submitted_at && saved.saved_at, 'a later change keeps it submitted')
  assert.deepEqual(saved.lists, { users: { rows: 3, to_fix: 1 } })
  await as('authenticated', id(1))
  await db.query('UPDATE public.onboarding_links SET closed_at = now() WHERE id = $1', [link])
  await add(token(5), 'New Client')
  await assert.rejects(db.query('UPDATE public.onboarding_links SET closed_at = null WHERE id = $1', [link]), /onboarding_links_open/)
  await as('service_role')
  assert.equal(await save(token(1), 3), null, 'a closed link takes no more changes')
  await db.exec('RESET ROLE')
  const bucket = (await db.query("SELECT public, file_size_limit FROM storage.buckets WHERE id = 'onboarding-files'")).rows[0]
  assert.deepEqual([bucket.public, Number(bucket.file_size_limit)], [false, 26214400])
  pass('saves are all-or-nothing and in order; a closed link is read-only history; original files are private')
  await db.close()
}
database().then(() => console.log(`\n${passed} onboarding checks passed.`)).catch(error => { console.error(error); process.exit(1) })
