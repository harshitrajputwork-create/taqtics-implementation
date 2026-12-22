const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { PGlite } = require('@electric-sql/pglite')
const root = path.resolve(__dirname, '..')
let passed = 0
function check(name, fn) { fn(); passed++; console.log(`PASS ${name}`) }
async function test(name, fn) { await fn(); passed++; console.log(`PASS ${name}`) }
function loadTs(relative, overrides = {}, cache = new Map()) {
  const file = path.resolve(root, relative)
  if (cache.has(file)) return cache.get(file).exports
  const module = { exports: {} }; cache.set(file, module)
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  const localRequire = (name) => {
    if (name in overrides) return overrides[name]
    if (name.startsWith('@/') || name.startsWith('.')) {
      let dep = name.startsWith('@/') ? path.join(root, 'src', name.slice(2)) : path.resolve(path.dirname(file), name)
      if (!path.extname(dep)) dep += '.ts'
      return loadTs(path.relative(root, dep), overrides, cache)
    }
    return require(name)
  }
  vm.runInThisContext(`(function(require,module,exports){${js}\n})`, { filename: file })(localRequire, module, module.exports)
  return module.exports
}

async function main() {
  const validation = loadTs('src/lib/validation.ts')
  const utils = loadTs('src/lib/utils.ts')
  check('note formatting toggles bold, italic and larger text, and reads back without markers', () => {
    const rich = loadTs('src/lib/rich-text.ts')
    // Bold wraps the selection (leaving a double-clicked trailing space outside) and a second press removes it.
    let r = rich.applyFormat('call the client today', 9, 16, 'bold')
    assert.deepEqual(r, { value: 'call the **client** today', start: 11, end: 17 })
    assert.equal(rich.applyFormat(r.value, r.start, r.end, 'bold').value, 'call the client today')
    // Italic inside bold does not treat the bold stars as its own.
    r = rich.applyFormat('**client**', 2, 8, 'italic')
    assert.equal(r.value, '***client***')
    assert.equal(rich.applyFormat(r.value, r.start, r.end, 'italic').value, '**client**')
    // Larger text toggles on every selected line.
    r = rich.applyFormat('one\ntwo\nthree', 1, 6, 'larger')
    assert.equal(r.value, '# one\n# two\nthree')
    assert.equal(rich.applyFormat(r.value, r.start, r.end, 'larger').value, 'one\ntwo\nthree')
    assert.deepEqual(rich.parseFormatted('# Blocked\nwaiting on **store list** from *Ali*'), [
      { larger: true, parts: [{ text: 'Blocked' }] },
      { larger: false, parts: [{ text: 'waiting on ' }, { text: 'store list', bold: true }, { text: ' from ' }, { text: 'Ali', italic: true }] },
    ])
    // Unpaired or spaced stars stay as typed: 2 * 3 is arithmetic, not italic.
    assert.equal(rich.plainText('2 * 3 * 4 and a **lonely star'), '2 * 3 * 4 and a **lonely star')
    assert.equal(rich.plainText('# Heading\n**bold** and *it*'), 'Heading\nbold and it')
    assert.deepEqual(rich.parseFormatted('***both***')[0].parts, [{ text: 'both', bold: true, italic: true }])
  })
  check('dates reject rolled-over calendar dates', () => {
    assert.throws(() => validation.dateOnly('2026-02-30', 'Date'), /valid date/)
    assert.equal(validation.dateOnly('2024-02-29', 'Date'), '2024-02-29')
  })
  check('day ranges accept real formats and reject backward/zero/malformed ranges', () => {
    assert.deepEqual(validation.dayRange('d2 — d5'), { startDay: 2, endDay: 5 })
    for (const input of ['D0', 'D5-D2', 'D2garbage', 'D1-D4-D8']) assert.equal(validation.dayRange(input), null)
  })
  check('hostile day ranges are rejected quickly by every day-range parser', () => {
    const planDates = loadTs('src/app/(app)/clients/[id]/plan-dates.ts')
    const started = Date.now()
    for (const input of [`1-${' '.repeat(200_000)}x`, `D1 -${' '.repeat(30)}D2`, 'D12345']) {
      assert.equal(validation.dayRange(input), null)
      assert.equal(planDates.parsePlanDayRange(input), null)
      assert.throws(() => validation.normalizedDayRange(input), /Day range/)
    }
    assert.ok(Date.now() - started < 100, `day ranges took ${Date.now() - started} ms`)
    assert.equal(validation.normalizedDayRange('D2 - D 5'), 'D2–D5')
    assert.deepEqual(planDates.parsePlanDayRange('D2–D5'), { startDay: 2, endDay: 5 })
  })
  check('demo logins are a bounded list of strings, and stored values render defensively', () => {
    const valid = [{ id: 'store1@client.example', password: 'Temp-123', extra: { Store: 'HQ' } }, { id: 'store2@client.example', password: '' }]
    assert.deepEqual(validation.demoCredentials(valid), [valid[0], { ...valid[1], extra: {} }])
    for (const bad of ['x', null, [null], [{ id: 'a' }], [{ id: 'a', password: 1 }], [{ id: 'a', password: 'b', extra: [] }], [{ id: 'a', password: 'b', extra: { Store: 1 } }], [{ id: 'x'.repeat(501), password: 'b' }], Array(501).fill({ id: 'a', password: 'b' })]) {
      assert.throws(() => validation.demoCredentials(bad), /demo login/, JSON.stringify(bad)?.slice(0, 80))
    }
    assert.deepEqual(validation.readDemoCredentials('x'), [])
    assert.deepEqual(validation.readDemoCredentials([null, 'row', { id: 7, extra: { Store: null } }]), [{ id: '7', password: '', extra: { Store: '' } }])
  })
  await test('session cookies are Secure in production and stay usable over local http in development', async () => {
    const env = process.env.NODE_ENV
    try {
      for (const [mode, secure] of [['production', true], ['development', false]]) {
        process.env.NODE_ENV = mode
        const seen = []
        const ssr = {
          createServerClient: (url, key, options) => { seen.push(options.cookieOptions); return { auth: { getUser: async () => ({ data: { user: null }, error: null }) } } },
          createBrowserClient: (url, key, options) => { seen.push(options.cookieOptions); return {} },
        }
        await loadTs('src/lib/supabase/server.ts', { '@supabase/ssr': ssr, 'next/headers': { cookies: async () => ({ getAll: () => [], set() {} }) } }).createClient()
        loadTs('src/lib/supabase/client.ts', { '@supabase/ssr': ssr }).createClient()
        const response = { cookies: { set() {}, getAll: () => [] } }
        await loadTs('src/proxy.ts', { '@supabase/ssr': ssr, 'next/server': { NextResponse: { next: () => response, redirect: () => response } } })
          .proxy({ nextUrl: new URL('http://localhost/login'), url: 'http://localhost/login', headers: new Headers(), cookies: { getAll: () => [], set() {} } })
        assert.deepEqual(seen, [{ secure }, { secure }, { secure }], mode)
      }
    } finally { process.env.NODE_ENV = env }
  })
  check('return URLs cannot escape the local origin', () => {
    for (const input of ['//evil.example', '/\\evil.example', 'https://evil.example', '/\n/evil.example']) assert.equal(validation.safeReturnPath(input), '/dashboard')
    assert.equal(validation.safeReturnPath('/clients/1?tab=plan'), '/clients/1?tab=plan')
  })
  check('account links reject script and data URL schemes', () => {
    assert.throws(() => validation.httpUrl('javascript:alert(1)', 'URL'))
    assert.throws(() => validation.httpUrl('data:text/html,test', 'URL'))
    assert.equal(validation.httpUrl('https://example.com', 'URL'), 'https://example.com/')
  })
  check('invalid dates and old malformed plan ranges do not poison overdue calculations', () => {
    assert.equal(utils.daysSince('not-a-date'), null)
    const steps = [{status:'done', ideated_day_range:'bad'}, {status:'not_started', ideated_day_range:'D2'}]
    assert.equal(utils.computeOverdueDays('2026-10-01', steps, new Date(2026,9,4)), 2)
    assert.equal(utils.computeOverdueDays('bad', steps), 0)
  })
  check('date-only kickoff remains on the same calendar day west of UTC', () => {
    const oldTz = process.env.TZ
    process.env.TZ = 'America/Los_Angeles'
    try { assert.equal(utils.computeOverdueDays('2026-10-01', [{status:'not_started', ideated_day_range:'D1'}], new Date(2026,9,2)), 1) }
    finally { if (oldTz === undefined) delete process.env.TZ; else process.env.TZ = oldTz }
  })
  check('CSV fields neutralize executable spreadsheet formulas and quote carriage returns', () => {
    assert.equal(utils.csvCell('=HYPERLINK("evil")'), '"\'=HYPERLINK(""evil"")"')
    assert.equal(utils.csvCell('normal\rrow'), '"normal\rrow"')
  })
  let sessionCalls = 0
  const mutation = loadTs('src/lib/mutations.ts', { '@/lib/supabase/server': { getSessionUser: async () => { sessionCalls++; return { user:null } } } })
  await test('writes without a session fail closed', async () => {
    await assert.rejects(mutation.requireMutation(), /session has ended/); assert.equal(sessionCalls, 1)
  })
  check('a zero-row or rejected mutation cannot report success', () => {
    assert.throws(() => mutation.requireSaved({data:null,error:null}, 'save'), /unavailable/)
    assert.throws(() => mutation.requireSaved({data:[],error:null}, 'save'), /unavailable/)
    assert.throws(() => mutation.requireSaved({data:null,error:{code:'P0001',message:'Recorded fee receipt cannot be changed.'}}, 'save'), /^Error: Could not save\. Recorded fee receipt cannot be changed\.$/)
    const logged = console.error; console.error = () => {}
    try {
      assert.throws(() => mutation.requireSaved({data:null,error:{code:'42501',message:'new row violates row-level security policy for table "clients"'}}, 'save'), /^Error: Could not save\. Try again\.$/)
      assert.throws(() => mutation.requireSaved({data:null,error:{code:'23505',message:'duplicate key value violates unique constraint "x"'}}, 'save'), /That already exists/)
    } finally { console.error = logged }
  })
  await test('a valid session without a workspace profile fails closed', async () => {
    const sb = {from:()=>({select(){return this},eq(){return this},single:async()=>({data:null,error:null})})}
    const guarded = loadTs('src/lib/mutations.ts', { '@/lib/supabase/server': {getSessionUser:async()=>({supabase:sb,user:{id:'removed'}})} })
    await assert.rejects(guarded.requireMutation(), /does not have workspace access/)
  })
  await test('an admin cannot accidentally update a step under a different client ID', async () => {
    const operations=[]
    const sb={from(table){
      const call={table,filters:[],op:'select'}; operations.push(call)
      return {select(){return this},update(){call.op='update';return this},eq(key,value){call.filters.push([key,value]);return this},async single(){
        if(table==='profiles') return {data:{role:'admin'},error:null}
        if(table==='clients') return {data:{id:'client-b',owner_id:'admin'},error:null}
        if(table==='plan_steps') return {data:call.filters.some(([key,value])=>key==='client_id'&&value==='client-b')?null:{step_name:'Wrong client step'},error:null}
        throw new Error(`Unexpected ${table}`)
      }}
    }}
    const action=loadTs('src/app/(app)/clients/[id]/actions.ts', {
      '@/lib/supabase/server':{getSessionUser:async()=>({supabase:sb,user:{id:'admin'}})},
      'next/cache':{revalidatePath:()=>{}}, 'next/navigation':{redirect:()=>{}}, 'next/server':{after:()=>{}}, '@/lib/hubspot-sync':{pushPendingNotes:async()=>({sent:0,failed:0}),deleteHubspotNoteCopy:async()=>true}, '@/lib/notify':{notifyMentions:()=>{}},
      '@/lib/email':{sendEmail:async()=>true,esc:String,FINANCE_EMAIL:'finance@example.test',APP_URL:'https://app.example.test'},
    })
    await assert.rejects(action.updateStepAction('step-a','client-b','done','2026-10-10'), /unavailable/)
    assert.equal(operations.some(op=>op.table==='activity_log'),false)
  })

  const db = new PGlite()
  try {
    await db.exec(`CREATE ROLE authenticated; CREATE ROLE anon; CREATE SCHEMA auth;
      CREATE TABLE auth.users(id uuid PRIMARY KEY, email text, raw_user_meta_data jsonb DEFAULT '{}', raw_app_meta_data jsonb DEFAULT '{"provider":"google"}', email_confirmed_at timestamptz DEFAULT now(), created_at timestamptz DEFAULT now(), last_sign_in_at timestamptz);
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT jsonb_build_object('sub',auth.uid()) $$;
      GRANT USAGE ON SCHEMA auth TO authenticated, anon;
      ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO authenticated;
      CREATE SCHEMA storage;
      CREATE TABLE storage.buckets(id text PRIMARY KEY, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
      CREATE TABLE storage.objects(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), bucket_id text REFERENCES storage.buckets(id), name text, UNIQUE(bucket_id, name));
      ALTER TABLE storage.objects ENABLE ROW LEVEL SECURITY;
      GRANT USAGE ON SCHEMA storage TO authenticated, anon;
      GRANT SELECT, INSERT, DELETE ON storage.objects TO authenticated;`)
    const migrations = fs.readdirSync(path.join(root,'supabase/migrations')).filter(n => n.endsWith('.sql')).sort()
    for(const file of migrations) {
      // Demo logins saved before they moved to trial_credentials must be copied, not lost.
      // Old target end dates of running trials become their trial period; completed ones get the Ended milestone.
      // Old plans carry over to the nine markers: done tasks keep their dates, handed-over accounts finish every marker.
      if (file === '20261113180000_implementation_tracker.sql') await db.exec(`
        INSERT INTO public.clients(id,name,kickoff_date,company_size) VALUES ('20000000-0000-4000-8000-000000000001','Old running','2026-10-01','12 locations');
        INSERT INTO public.plan_steps(client_id,step_name,ideated_day_range,step_order,status,real_date_completed) VALUES
          ('20000000-0000-4000-8000-000000000001','Client data collection','D2–D5',2,'done','2026-10-04'),
          ('20000000-0000-4000-8000-000000000001','Platform configuration','D6–D10',3,'done','2026-10-09'),
          ('20000000-0000-4000-8000-000000000001','Configuration sign-off','D11',4,'in_progress',NULL);
        INSERT INTO public.clients(id,name,kickoff_date,is_handed_over,handover_date,handed_over_to_kam) VALUES ('20000000-0000-4000-8000-000000000002','Old handed over','2026-09-01',true,'2026-10-15','Priya');`)
      if (file === '20261113120000_trial_tracker.sql') await db.exec(`INSERT INTO public.trial_accounts(name,status,trial_start_date,trial_end_date) VALUES ('Old running','Active','2026-11-01','2026-11-11'),('Old completed','Completed','2026-10-01','2026-10-08'),('Old unscheduled','Active',NULL,NULL)`)
      if (file === '20261016220000_security_hardening.sql') await db.exec(`INSERT INTO public.trial_accounts(name,demo_credentials) VALUES ('Legacy logins','[{"id":"legacy@client.example","password":"Old-1"}]'),('Malformed logins','"not a list"')`)
      try { await db.exec(fs.readFileSync(path.join(root,'supabase/migrations',file),'utf8')) }
      catch(error) { throw new Error(`${file}: ${error.message}`) }
    }
    passed++; console.log(`PASS all ${migrations.length} migrations execute on disposable PostgreSQL`)
    {
      // Uploaded documents: a file in the client's own folder or a link, never both or neither; the bucket is private.
      const cid = '20000000-0000-4000-8000-000000000001', other = '20000000-0000-4000-8000-000000000002'
      const file = name => `${cid}/30000000-0000-4000-8000-000000000001-${name}`
      const insert = (cols, vals) => db.query(`INSERT INTO public.client_documents(client_id,doc_type,reference,signed_on,${cols}) VALUES ($1,'cof','F-1','2026-12-01',${vals.map((_, i) => `$${i + 2}`).join(',')})`, [cid, ...vals])
      await insert('file_path,file_name,file_size,file_type', [file('COF_signed.pdf'), 'COF signed.pdf', 1000, 'application/pdf'])
      await insert('url', ['https://drive.google.com/file/d/x'])
      await assert.rejects(insert('url,file_path,file_name', ['https://x.example', file('a.pdf'), 'a.pdf']), /client_documents_link_or_file/)
      await assert.rejects(insert('title', ['nothing attached']), /client_documents_link_or_file/)
      await assert.rejects(insert('file_path,file_name', [`${other}/30000000-0000-4000-8000-000000000001-a.pdf`, 'a.pdf']), /client_documents_file_path/)
      await assert.rejects(insert('file_path,file_name', [`${cid}/../${other}/a.pdf`, 'a.pdf']), /client_documents_file_path/)
      await assert.rejects(insert('file_path', [file('b.pdf')]), /client_documents_file_named/)
      await assert.rejects(insert('file_path,file_name,file_size', [file('c.pdf'), 'c.pdf', 26214401]), /check/i)
      const bucket = (await db.query(`SELECT public, file_size_limit FROM storage.buckets WHERE id = 'client-documents'`)).rows[0]
      assert.deepEqual([bucket.public, Number(bucket.file_size_limit)], [false, 26214400])
      await db.exec(`DELETE FROM public.client_documents WHERE reference = 'F-1'`)
      passed++; console.log('PASS a document keeps either an uploaded file in its client\'s private folder or a link')
    }
    {
      // Note screenshots: up to 6, each {account id}/{uuid}.{png|jpg|webp|gif} in the note's own account folder; the bucket is private.
      const acct = '20000000-0000-4000-8000-000000000001', other = '20000000-0000-4000-8000-000000000002'
      const shot = (id = acct, n = 1, ext = 'png') => `${id}/30000000-0000-4000-8000-00000000000${n}.${ext}`
      const ok = async (paths, id = acct) => (await db.query('SELECT private.note_image_paths_ok($1::text[], $2::uuid) AS ok', [paths, id])).rows[0].ok
      assert.equal(await ok([]), true)
      assert.equal(await ok([shot(), shot(acct, 2, 'jpg'), shot(acct, 3, 'webp'), shot(acct, 4, 'gif')]), true)
      assert.equal(await ok([shot(other)]), false, "another account's folder")
      assert.equal(await ok([`${acct}/../${other}/x.png`]), false)
      assert.equal(await ok([shot(acct, 1, 'svg')]), false, 'no SVG or other types')
      assert.equal(await ok([shot(acct, 1, 'png') + '.html']), false)
      assert.equal(await ok([1, 2, 3, 4, 5, 6, 7].map(n => shot(acct, n))), false, 'at most 6')
      assert.equal(await ok([shot()], null), false, 'a note with no account takes no images')
      const con = (await db.query("SELECT pg_get_constraintdef(oid) AS def FROM pg_constraint WHERE conname = 'client_notes_image_paths'")).rows[0]
      assert.match(con.def, /note_image_paths_ok\(image_paths, COALESCE\(client_id, trial_account_id\)\)/)
      const bucket = (await db.query(`SELECT public, file_size_limit, allowed_mime_types FROM storage.buckets WHERE id = 'note-images'`)).rows[0]
      assert.deepEqual([bucket.public, Number(bucket.file_size_limit), bucket.allowed_mime_types], [false, 10485760, ['image/png', 'image/jpeg', 'image/webp', 'image/gif']])
      passed++; console.log("PASS note screenshots stay in their account's folder in a private bucket, up to 6 per note")
    }
    await db.exec('GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO authenticated;')
    const ids = {admin:'10000000-0000-4000-8000-000000000001', member:'10000000-0000-4000-8000-000000000002', other:'10000000-0000-4000-8000-000000000003', visitor:'10000000-0000-4000-8000-000000000004', revoked:'10000000-0000-4000-8000-000000000005'}
    for (const [name,id] of Object.entries(ids)) {
      await db.query('INSERT INTO auth.users(id,email) VALUES ($1,$2)',[id,`${name}@taqtics.co`])
      await db.query('UPDATE public.profiles SET role=$1 WHERE id=$2',[name==='admin'?'admin':name==='visitor'?'visitor':'member',id])
    }
    async function as(name) { await db.exec('RESET ROLE'); await db.query("SELECT set_config('request.jwt.claim.sub',$1,false)",[ids[name]||'']); await db.exec('SET ROLE authenticated') }
    async function scalar(sql,args=[]) { return Object.values((await db.query(sql,args)).rows[0])[0] }
    // Clients are created only inside the COF workflow RPC, which turns this flag on for its transaction.
    async function created(sql,args=[]) { return db.transaction(async tx => { await tx.query("SELECT set_config('app.cof_workflow_create','on',true)"); return Object.values((await tx.query(sql,args)).rows[0])[0] }) }
    await test('store counts are readable by the workspace and written only by the scheduled job',async()=>{
      await db.exec('RESET ROLE'); await db.query("SELECT set_config('request.jwt.claim.sub','',false)")
      const clientId=await created('INSERT INTO public.clients(name,owner_id,created_by,account_url,operations_group) VALUES ($1,$2,$2,$3,$4) RETURNING id',['Store count client',ids.admin,'https://storecount.taqtics.co/','Operation 5'])
      await db.query('INSERT INTO public.store_counts(client_id,snapshot_date,functional,non_functional,total,subdomain,password_group) VALUES ($1,$2,20,11,31,$3,$4)',[clientId,'2026-10-15','storecount','Operation 5'])
      await assert.rejects(db.query('INSERT INTO public.store_counts(client_id,snapshot_date,functional,non_functional,total,subdomain) VALUES ($1,$2,1,1,2,$3)',[clientId,'2026-10-15','storecount']), e => e.code === '23505')
      await assert.rejects(db.query("UPDATE public.clients SET operations_group='Operation 9' WHERE id=$1",[clientId]), e => e.code === '23514')
      for (const who of ['admin','member','visitor']) {
        await as(who)
        assert.equal(Number(await scalar('SELECT functional FROM public.store_counts WHERE client_id=$1',[clientId])),20)
        await assert.rejects(db.query('INSERT INTO public.store_counts(client_id,snapshot_date,functional,non_functional,total,subdomain) VALUES ($1,$2,1,1,2,$3)',[clientId,'2026-11-01','storecount']), e => e.code === '42501')
        await assert.rejects(db.query('UPDATE public.store_counts SET functional=0 WHERE client_id=$1',[clientId]), e => e.code === '42501')
      }
      await db.exec('RESET ROLE'); await db.query("SELECT set_config('request.jwt.claim.sub','',false)")
      await db.query('DELETE FROM public.clients WHERE id=$1',[clientId])
      assert.equal(Number(await scalar('SELECT count(*) FROM public.store_counts WHERE client_id=$1',[clientId])),0)
    })
    await test('auth trigger functions reject direct application-role execution',async()=>{
      for (const role of ['anon','authenticated']) {
        for (const fn of ['handle_new_user','accept_invitation_on_login','enforce_taqtics_domain']) {
          assert.equal(await scalar('SELECT has_function_privilege($1,$2,\'EXECUTE\')',[role,`public.${fn}()`]),false)
        }
      }
    })
    await test('restricted auth triggers still create profiles, accept invitations and reject outside domains',async()=>{
      const invitedId='10000000-0000-4000-8000-000000000006'
      await db.query('INSERT INTO public.invitations(email,role) VALUES ($1,$2)',['invited@taqtics.co','admin'])
      await db.query('INSERT INTO auth.users(id,email) VALUES ($1,$2)',[invitedId,'invited@taqtics.co'])
      assert.equal(await scalar('SELECT role FROM public.profiles WHERE id=$1',[invitedId]),'admin')
      assert.equal(await scalar('SELECT accepted FROM public.invitations WHERE email=$1',['invited@taqtics.co']),true)
      await assert.rejects(db.query('INSERT INTO auth.users(id,email) VALUES ($1,$2)',['10000000-0000-4000-8000-000000000007','outside@example.com']),/Access is restricted/)
      assert.equal(Number(await scalar('SELECT count(*) FROM auth.users WHERE email=$1',['outside@example.com'])),0)
    })
    await test('only confirmed Google sign-ins receive a profile or claim a pending invitation',async()=>{
      const emailUser='10000000-0000-4000-8000-000000000008', googleUser='10000000-0000-4000-8000-000000000009'
      await db.query('INSERT INTO public.invitations(email,role) VALUES ($1,$2)',['Pending.Admin@taqtics.co','admin'])
      await db.query(`INSERT INTO auth.users(id,email,raw_app_meta_data,email_confirmed_at) VALUES ($1,$2,'{"provider":"email"}',now())`,[emailUser,'pending.admin@taqtics.co'])
      assert.equal(Number(await scalar('SELECT count(*) FROM public.profiles WHERE id=$1',[emailUser])),0)
      assert.equal(await scalar('SELECT accepted FROM public.invitations WHERE lower(email)=$1',['pending.admin@taqtics.co']),false)
      await db.query(`INSERT INTO auth.users(id,email,raw_app_meta_data,email_confirmed_at) VALUES ($1,$2,'{"provider":"google"}',NULL)`,[googleUser,'pending.admin@taqtics.co'])
      assert.equal(Number(await scalar('SELECT count(*) FROM public.profiles WHERE id=$1',[googleUser])),0)
      await db.query('UPDATE auth.users SET email_confirmed_at=now() WHERE id=$1',[googleUser])
      assert.equal(await scalar('SELECT role FROM public.profiles WHERE id=$1',[googleUser]),'admin')
      assert.equal(await scalar('SELECT accepted FROM public.invitations WHERE lower(email)=$1',['pending.admin@taqtics.co']),true)
      await db.query('DELETE FROM public.profiles WHERE id=$1',[googleUser])
      await db.query('UPDATE auth.users SET last_sign_in_at=now() WHERE id=$1',[googleUser])
      assert.equal(Number(await scalar('SELECT count(*) FROM public.profiles WHERE id=$1',[googleUser])),0)
    })
    await test('existing users cannot move their account to an outside email domain',async()=>{
      await assert.rejects(db.query('UPDATE auth.users SET email=$1 WHERE id=$2',['member@gmail.com',ids.member]),/Access is restricted/)
      assert.equal(await scalar('SELECT email FROM auth.users WHERE id=$1',[ids.member]),'member@taqtics.co')
    })
    const createFields = {name:'Atomic client',owner_id:ids.member,kickoff_date:'2026-10-01',modules:[]}
    await as('visitor')
    await test('only admins can list pending invitations',async()=>{
      assert.equal(Number(await scalar('SELECT count(*) FROM public.invitations')),0)
      await as('member'); assert.equal(Number(await scalar('SELECT count(*) FROM public.invitations')),0)
      await as('admin'); assert.ok(Number(await scalar('SELECT count(*) FROM public.invitations'))>0)
      await as('visitor')
    })
    await test('visitor cannot promote their own profile', async () => {
      const res=await db.query("UPDATE public.profiles SET role='admin' WHERE id=$1 RETURNING id",[ids.visitor]); assert.equal(res.rows.length,0)
      assert.equal(await scalar('SELECT role FROM public.profiles WHERE id=$1',[ids.visitor]),'visitor')
    })
    await test('visitor cannot directly insert a client or alter the shared library',async()=>{
      await assert.rejects(db.query('INSERT INTO public.clients(name,owner_id,created_by) VALUES ($1,$2,$2)',['unauthorized',ids.visitor]), /row-level security/)
      // Even inside the creation path, RLS still refuses a visitor.
      await assert.rejects(created('INSERT INTO public.clients(name,owner_id,created_by) VALUES ($1,$2,$2) RETURNING id',['unauthorized',ids.visitor]), /row-level security/)
      const res=await db.query("UPDATE public.use_cases SET title='unauthorized' RETURNING id"); assert.equal(res.rows.length,0)
    })
    await as('member')
    const clientId=await created('SELECT private.create_implementation($1::jsonb,NULL,$2::jsonb)',[JSON.stringify(createFields),'[]'])
    await test('atomic creation inserts the complete configured plan',async()=>{
      assert.equal(Number(await scalar('SELECT count(*) FROM public.plan_steps WHERE client_id=$1',[clientId])),10)
    })
    await as('other')
    await test('another member cannot change client ownership or its plan steps',async()=>{
      assert.equal((await db.query('UPDATE public.clients SET name=$1 WHERE id=$2 RETURNING id',['wrong owner',clientId])).rows.length,0)
      assert.equal((await db.query("UPDATE public.plan_steps SET status='done' WHERE client_id=$1 RETURNING id",[clientId])).rows.length,0)
    })
    await test('private notes are permitted without ownership and stay private',async()=>{
      await db.query("INSERT INTO public.client_notes(client_id,author_id,content,is_personal) VALUES ($1,$2,'private',true)",[clientId,ids.other])
      await assert.rejects(db.query("UPDATE public.client_notes SET is_personal=false WHERE content='private'"), /permission denied/)
      await as('member'); assert.equal(Number(await scalar("SELECT count(*) FROM public.client_notes WHERE content='private'")),0)
    })
    await test('legacy personal notes fold into private client notes once, with no signed-in user',async()=>{
      await db.exec('RESET ROLE'); await db.query("SELECT set_config('request.jwt.claim.sub','',false)")
      await db.query("INSERT INTO public.personal_notes(client_id,user_id,content) VALUES ($1,$2,' legacy private '),($1,$3,'  ')",[clientId,ids.member,ids.other])
      const fold=fs.readFileSync(path.join(root,'supabase/migrations/20261016180000_fold_personal_notes.sql'),'utf8')
      await db.exec(fold); await db.exec(fold)
      const rows=(await db.query("SELECT author_id,author_name,content,is_personal FROM public.client_notes WHERE client_id=$1 AND content LIKE 'legacy%'",[clientId])).rows
      assert.deepEqual(rows,[{author_id:ids.member,author_name:'member@taqtics.co',content:'legacy private',is_personal:true}])
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_notes WHERE client_id=$1 AND author_id=$2',[clientId,ids.other])),1,'blank notes are not copied')
      await as('member')
    })
    await test('members cannot reassign their client to another member',async()=>{
      await assert.rejects(db.query('UPDATE public.clients SET owner_id=$1 WHERE id=$2',[ids.other,clientId]), /row-level security/)
    })
    await test('authors can complete their note deadline after client reassignment',async()=>{
      const noteId=await scalar("INSERT INTO public.client_notes(client_id,author_id,content,deadline) VALUES ($1,$2,'Follow up','2026-10-12') RETURNING id",[clientId,ids.member])
      await as('admin'); await db.query('UPDATE public.clients SET owner_id=$1 WHERE id=$2',[ids.other,clientId])
      await as('member'); await db.query('UPDATE public.client_notes SET deadline_done=true WHERE id=$1',[noteId])
      assert.equal(await scalar('SELECT deadline_done FROM public.client_notes WHERE id=$1',[noteId]),true)
      await assert.rejects(db.query('UPDATE public.client_notes SET author_id=$1 WHERE id=$2',[ids.other,noteId]),/permission denied/)
    })
    const trialId=await scalar("INSERT INTO public.trial_accounts(name,owner_id,created_by) VALUES ('Convert me',$1,$1) RETURNING id",[ids.member])
    await test('trial conversion links a complete plan and repeated conversion returns the same client',async()=>{
      const first=await created('SELECT private.create_implementation($1::jsonb,$2,$3::jsonb)',[JSON.stringify(createFields),trialId,'[]'])
      const second=await created('SELECT private.create_implementation($1::jsonb,$2,$3::jsonb)',[JSON.stringify(createFields),trialId,'[]'])
      assert.equal(first,second)
      assert.equal(await scalar('SELECT converted_client_id FROM public.trial_accounts WHERE id=$1',[trialId]),first)
      assert.equal(Number(await scalar('SELECT count(*) FROM public.plan_steps WHERE client_id=$1',[first])),10)
    })
    await test('only the trial owner or an admin can reassign a trial, and conversion fields stay RPC-only',async()=>{
      const shared=await scalar("INSERT INTO public.trial_accounts(name,owner_id,created_by) VALUES ('Shared trial',$1,$1) RETURNING id",[ids.member])
      await as('other')
      await db.query("UPDATE public.trial_accounts SET sales_spoc='Shared edit' WHERE id=$1",[shared])
      // Completed trials keep their end date, sector and the sales team's remark; unknown statuses are refused.
      await db.query("UPDATE public.trial_accounts SET status='Completed', trial_end_date='2026-10-20', sales_remark='Reviewing pricing', industry='Retail' WHERE id=$1",[shared])
      assert.equal(await scalar('SELECT status FROM public.trial_accounts WHERE id=$1',[shared]),'Completed')
      await assert.rejects(db.query("UPDATE public.trial_accounts SET status='Paused' WHERE id=$1",[shared]), e => e.code === '23514')
      await assert.rejects(db.query('UPDATE public.trial_accounts SET sales_remark=$1 WHERE id=$2',['x'.repeat(2001),shared]), e => e.code === '23514')
      await assert.rejects(db.query('UPDATE public.trial_accounts SET owner_id=$1 WHERE id=$2',[ids.other,shared]),/trial owner or an admin/)
      await assert.rejects(db.query('UPDATE public.trial_accounts SET created_by=$1 WHERE id=$2',[ids.other,shared]),/creator cannot be changed/)
      await assert.rejects(db.query("UPDATE public.trial_accounts SET status='Converted' WHERE id=$1",[shared]),/Convert to implementation/)
      await assert.rejects(db.query('UPDATE public.trial_accounts SET converted_client_id=$1 WHERE id=$2',[clientId,shared]),/Convert to implementation/)
      await assert.rejects(db.query('UPDATE public.trial_accounts SET converted_client_id=NULL WHERE id=$1',[trialId]),/Convert to implementation/)
      await as('member'); await db.query('UPDATE public.trial_accounts SET owner_id=$1 WHERE id=$2',[ids.other,shared])
      await as('admin'); await db.query('UPDATE public.trial_accounts SET owner_id=$1 WHERE id=$2',[ids.member,shared])
      assert.equal(await scalar('SELECT owner_id FROM public.trial_accounts WHERE id=$1',[shared]),ids.member)
      assert.equal(await scalar('SELECT sales_spoc FROM public.trial_accounts WHERE id=$1',[shared]),'Shared edit')
      await as('member')
    })
    await test('implementation tracker: carried-over markers, ticking, documents by link and dated changes with a reason',async()=>{
      await db.exec('RESET ROLE'); await db.query("SELECT set_config('request.jwt.claim.sub','',false)")
      const markers=async id=>Object.fromEntries((await db.query("SELECT marker,done_on::text AS d FROM public.client_markers WHERE client_id=$1",[id])).rows.map(r=>[r.marker,r.d]))
      assert.deepEqual(await markers('20000000-0000-4000-8000-000000000001'),{paid:'2026-10-01',requested:'2026-10-04',received:'2026-10-04',configured:'2026-10-09'})
      const handed=await markers('20000000-0000-4000-8000-000000000002')
      assert.equal(Object.keys(handed).length,9); assert.equal(handed.handed_over,'2026-10-15'); assert.equal(handed.paid,'2026-09-01')
      assert.deepEqual((await db.query("SELECT marker FROM public.client_markers WHERE client_id='20000000-0000-4000-8000-000000000002' AND done_by_name='Dated on the handover (carried over)' ORDER BY marker")).rows.map(r=>r.marker),['adopted','approved','configured','onboarded','received','requested','trained'],'filled dates are labelled; Paid and the handover itself are real')
      assert.equal(await scalar("SELECT stores_subscribed FROM public.clients WHERE id='20000000-0000-4000-8000-000000000001'"),12)
      assert.equal(await scalar("SELECT csm_name FROM public.clients WHERE id='20000000-0000-4000-8000-000000000002'"),'Priya')
      await db.query("DELETE FROM public.clients WHERE id IN ('20000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000002')")
      // A member creates an account with no COF and ticks its markers in any order.
      await as('member')
      const acct=await scalar("INSERT INTO public.clients(name,owner_id,created_by,stores_subscribed,mrr_usd,onboarding_period_days,tentative_start) VALUES ('Saffron Grill',$1,$1,12,280,15,'2026-10-03') RETURNING id",[ids.member])
      await db.query("INSERT INTO public.client_markers(client_id,marker,done_on,done_by) VALUES ($1,'trained','2026-10-13',$2)",[acct,ids.admin])
      const tick=(await db.query('SELECT done_by,done_by_name FROM public.client_markers WHERE client_id=$1',[acct])).rows[0]
      assert.equal(tick.done_by,ids.member); assert.equal(tick.done_by_name,'member@taqtics.co')
      await assert.rejects(db.query("INSERT INTO public.client_markers(client_id,marker) VALUES ($1,'launched')",[acct]), e => e.code === '23514')
      await db.query("UPDATE public.client_markers SET done_on='2026-10-14' WHERE client_id=$1",[acct])
      await db.query("UPDATE public.clients SET hold_status='on_hold', rollout='phased', cof_number='TQ-COF-1' WHERE id=$1",[acct])
      await assert.rejects(db.query("UPDATE public.clients SET hold_status='paused' WHERE id=$1",[acct]), e => e.code === '23514')
      // Documents are links; any member can add one, only the account's SPOC, an admin or the adder removes it.
      const doc=await scalar("INSERT INTO public.client_documents(client_id,doc_type,reference,signed_on,url,created_by) VALUES ($1,'cof','TQ-COF-1','2026-09-28','https://drive.example.com/cof',$2) RETURNING id",[acct,ids.admin])
      assert.equal(await scalar('SELECT created_by FROM public.client_documents WHERE id=$1',[doc]),ids.member)
      await assert.rejects(db.query("INSERT INTO public.client_documents(client_id,doc_type,reference,signed_on,url) VALUES ($1,'cof','X','2026-09-28','javascript:alert(1)')",[acct]), e => e.code === '23514')
      await assert.rejects(db.query("INSERT INTO public.client_documents(client_id,doc_type,reference,signed_on,url) VALUES ($1,'quotation','X','2026-09-28','https://x.example')",[acct]), e => e.code === '23514')
      // Date changes keep a reason and who made them.
      await db.query("INSERT INTO public.client_date_changes(client_id,field,old_value,new_value,reason) VALUES ($1,'go_live','2026-10-14','2026-10-21','Client asked for a week to retrain staff')",[acct])
      await assert.rejects(db.query("INSERT INTO public.client_date_changes(client_id,field,new_value,reason) VALUES ($1,'go_live','2026-10-22','  ')",[acct]), e => e.code === '23514')
      assert.equal(await scalar('SELECT changed_by_name FROM public.client_date_changes WHERE client_id=$1',[acct]),'member@taqtics.co')
      await assert.rejects(db.query('UPDATE public.client_date_changes SET reason=$1 WHERE client_id=$2',['edited',acct]),/permission denied/)
      // Another member reads everything but cannot tick markers or log changes on an account they do not own.
      await as('other')
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_markers WHERE client_id=$1',[acct])),1)
      await assert.rejects(db.query("INSERT INTO public.client_markers(client_id,marker) VALUES ($1,'paid')",[acct]),/row-level security/)
      await assert.rejects(db.query("INSERT INTO public.client_date_changes(client_id,field,new_value,reason) VALUES ($1,'start','2026-10-05','x')",[acct]),/row-level security/)
      await db.query("INSERT INTO public.client_documents(client_id,doc_type,reference,signed_on,url) VALUES ($1,'payment_receipt','PTPL-1','2026-10-01','https://x.example/r')",[acct])
      assert.equal((await db.query('DELETE FROM public.client_documents WHERE id=$1 RETURNING id',[doc])).rows.length,0,'another member cannot remove the document')
      await db.query("INSERT INTO public.client_notes(client_id,author_id,content,note_team,note_kind) VALUES ($1,$2,'Emailed their GM','sales','email')",[acct,ids.other])
      await as('visitor')
      await assert.rejects(db.query("INSERT INTO public.client_documents(client_id,doc_type,reference,signed_on,url) VALUES ($1,'nda','N','2026-10-01','https://x.example/n')",[acct]),/row-level security/)
      // Phases: each has its own markers, documents and go-live changes; a phase belongs to one account.
      await as('member')
      const phase=await scalar("INSERT INTO public.client_phases(client_id,position,name,additional_stores,modules,mrr_usd,tentative_start) VALUES ($1,1,'Phase 1',30,ARRAY['Checklists & Forms'],1050,'2026-10-03') RETURNING id",[acct])
      await db.query("INSERT INTO public.client_markers(client_id,phase_id,marker,done_on) VALUES ($1,$2,'trained','2026-10-20')",[acct,phase])
      await assert.rejects(db.query("INSERT INTO public.client_markers(client_id,phase_id,marker) VALUES ($1,$2,'trained')",[acct,phase]), e => e.code === '23505')
      await assert.rejects(db.query("INSERT INTO public.client_markers(client_id,marker) VALUES ($1,'trained')",[acct]), e => e.code === '23505', 'one account-level marker of each kind')
      await db.query("INSERT INTO public.client_documents(client_id,phase_id,doc_type,reference,signed_on,url) VALUES ($1,$2,'pao','TQ-PAO-1','2026-10-02','https://x.example/pao')",[acct,phase])
      await db.query("INSERT INTO public.client_date_changes(client_id,phase_id,field,old_value,new_value,reason) VALUES ($1,$2,'go_live','2026-11-01','2026-11-04','Pilot sign-off moved')",[acct,phase])
      const elsewhere=await scalar("INSERT INTO public.clients(name,owner_id,created_by) VALUES ('Elsewhere',$1,$1) RETURNING id",[ids.member])
      await assert.rejects(db.query("INSERT INTO public.client_markers(client_id,phase_id,marker) VALUES ($1,$2,'paid')",[elsewhere,phase]), e => e.code === '23503', 'a phase marker stays on its own account')
      await assert.rejects(db.query("UPDATE public.client_phases SET adds='everything' WHERE id=$1",[phase]), e => e.code === '23514')
      // Scope rows: edited freely by the SPOC; a COF scope sheet prefills them once.
      await db.query("INSERT INTO public.client_scope_rows(client_id,label,row_type,agreed,delivered) VALUES ($1,'Checklists','checklists',20,18)",[acct])
      await assert.rejects(db.query("INSERT INTO public.client_scope_rows(client_id,label,row_type) VALUES ($1,'x','spaceships')",[acct]), e => e.code === '23514')
      await db.exec('RESET ROLE')
      await db.query(`SELECT private.seed_scope_rows($1,'{"items":[{"label":"Locations","included":true,"quantity":"12"},{"label":"Checklists & Forms","included":true,"quantity":"Up to 30"},{"label":"Operational Audit","included":false,"quantity":""},{"label":"Location User IDs","included":true,"quantity":"1,200"}]}'::jsonb)`,[elsewhere])
      assert.deepEqual((await db.query('SELECT label,row_type,agreed FROM public.client_scope_rows WHERE client_id=$1 ORDER BY position',[elsewhere])).rows,
        [{label:'Locations',row_type:'locations',agreed:12},{label:'Checklists & Forms',row_type:'checklists',agreed:30},{label:'Location User IDs',row_type:'user_ids',agreed:1200}])
      await db.query(`SELECT private.seed_scope_rows($1,'{"items":[{"label":"Forms","included":true,"quantity":"5"}]}'::jsonb)`,[elsewhere])
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_scope_rows WHERE client_id=$1',[elsewhere])),3,'prefilled only once')
      await as('other')
      await assert.rejects(db.query("INSERT INTO public.client_phases(client_id,name) VALUES ($1,'Hijack')",[acct]),/row-level security/)
      assert.equal((await db.query("UPDATE public.client_scope_rows SET delivered=0 WHERE client_id=$1 RETURNING id",[acct])).rows.length,0)
      await as('admin'); await db.query('DELETE FROM public.client_phases WHERE id=$1',[phase])
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_markers WHERE phase_id=$1',[phase])),0,'phase markers go with the phase')
      assert.equal(await scalar("SELECT phase_id FROM public.client_documents WHERE reference='TQ-PAO-1'"),null,'its documents stay on the account')
      await db.query('DELETE FROM public.clients WHERE id IN ($1,$2)',[acct,elsewhere])
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_markers WHERE client_id=$1',[acct])),0)
      await as('member')
    })
    await test('go-live confirmation: one editable report per account and per phase, written by the SPOC or an admin',async()=>{
      await as('member')
      const acct=await scalar("INSERT INTO public.clients(name,owner_id,created_by) VALUES ('Report account',$1,$1) RETURNING id",[ids.member])
      const phase=await scalar("INSERT INTO public.client_phases(client_id,position,name) VALUES ($1,1,'Phase 1') RETURNING id",[acct])
      await db.query("INSERT INTO public.client_go_live_confirmations(client_id,summary,updated_by) VALUES ($1,'All 12 outlets live',$2)",[acct,ids.admin])
      assert.equal(await scalar('SELECT updated_by FROM public.client_go_live_confirmations WHERE client_id=$1 AND phase_id IS NULL',[acct]),ids.member,'the editor is stamped')
      await db.query("INSERT INTO public.client_go_live_confirmations(client_id,phase_id,summary) VALUES ($1,$2,'Dubai flagships live')",[acct,phase])
      await assert.rejects(db.query("INSERT INTO public.client_go_live_confirmations(client_id,summary) VALUES ($1,'second')",[acct]), e => e.code === '23505', 'one account report')
      await db.query("UPDATE public.client_go_live_confirmations SET outstanding='Two VM audits next week' WHERE client_id=$1 AND phase_id IS NULL",[acct])
      await assert.rejects(db.query("UPDATE public.client_go_live_confirmations SET updated_by=$1 WHERE client_id=$2",[ids.admin,acct]),/permission denied/)
      await assert.rejects(db.query("UPDATE public.client_go_live_confirmations SET summary=$1 WHERE client_id=$2 AND phase_id IS NULL",['x'.repeat(5001),acct]), e => e.code === '23514')
      await as('other')
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_go_live_confirmations WHERE client_id=$1',[acct])),2)
      assert.equal((await db.query("UPDATE public.client_go_live_confirmations SET notes='x' WHERE client_id=$1 RETURNING id",[acct])).rows.length,0,'another member cannot edit it')
      await as('admin'); await db.query('DELETE FROM public.client_phases WHERE id=$1',[phase])
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_go_live_confirmations WHERE client_id=$1',[acct])),1,'a phase report goes with its phase')
      await db.query('DELETE FROM public.clients WHERE id=$1',[acct])
      await as('member')
    })
    await test('trial tracker: period from old end dates, milestones, use cases, store counts and blocker notes',async()=>{
      await db.exec('RESET ROLE'); await db.query("SELECT set_config('request.jwt.claim.sub','',false)")
      const old=Object.fromEntries((await db.query("SELECT name,trial_period_days,trial_end_date FROM public.trial_accounts WHERE name LIKE 'Old %'")).rows.map(r=>[r.name,r]))
      assert.equal(old['Old running'].trial_period_days,10); assert.equal(old['Old running'].trial_end_date,null)
      assert.equal(old['Old completed'].trial_period_days,7); assert.ok(old['Old completed'].trial_end_date)
      assert.equal(old['Old unscheduled'].trial_period_days,5)
      assert.equal(await scalar("SELECT m.done_on::text FROM public.trial_milestones m JOIN public.trial_accounts t ON t.id=m.trial_account_id WHERE t.name='Old completed' AND m.milestone='ended'"),'2026-10-08')
      await db.query("DELETE FROM public.trial_accounts WHERE name LIKE 'Old %'")
      await as('member')
      const trial=await scalar("INSERT INTO public.trial_accounts(name,owner_id,created_by,stores_in_trial,total_stores,mrr_usd) VALUES ('Tracker',$1,$1,12,310,2400) RETURNING id",[ids.member])
      assert.equal(await scalar('SELECT trial_period_days FROM public.trial_accounts WHERE id=$1',[trial]),5,'trials run 5 days by default')
      await assert.rejects(db.query('UPDATE public.trial_accounts SET stores_in_trial=400 WHERE id=$1',[trial]), e => e.code === '23514')
      // Milestones are ticked in any order and record who ticked them, whatever is sent.
      await db.query("INSERT INTO public.trial_milestones(trial_account_id,milestone,done_on,done_by) VALUES ($1,'used','2026-11-10',$2)",[trial,ids.admin])
      const tick=(await db.query("SELECT done_by,done_by_name,done_on::text FROM public.trial_milestones WHERE trial_account_id=$1",[trial])).rows[0]
      assert.equal(tick.done_by,ids.member); assert.equal(tick.done_on,'2026-11-10'); assert.ok(tick.done_by_name)
      await db.query("INSERT INTO public.trial_milestones(trial_account_id,milestone) VALUES ($1,'catch_up')",[trial]); await db.query("DELETE FROM public.trial_milestones WHERE trial_account_id=$1 AND milestone='catch_up'",[trial])
      await assert.rejects(db.query("INSERT INTO public.trial_milestones(trial_account_id,milestone) VALUES ($1,'celebrated')",[trial]), e => e.code === '23514')
      await assert.rejects(db.query("INSERT INTO public.trial_milestones(trial_account_id,milestone) VALUES ($1,'used')",[trial]), e => e.code === '23505')
      await db.query("UPDATE public.trial_milestones SET done_on='2026-11-11' WHERE trial_account_id=$1",[trial])
      await assert.rejects(db.query("UPDATE public.trial_milestones SET done_by=$1 WHERE trial_account_id=$2",[ids.admin,trial]),/permission denied/)
      // The app must not tick with a PostgREST upsert: it also sets the key columns on conflict, which
      // members may not update, so every tick (even a first one) is refused. It updates the date, then inserts.
      await assert.rejects(db.query("INSERT INTO public.trial_milestones(trial_account_id,milestone,done_on) VALUES ($1,'trained','2026-11-12') ON CONFLICT (trial_account_id,milestone) DO UPDATE SET trial_account_id=EXCLUDED.trial_account_id, milestone=EXCLUDED.milestone, done_on=EXCLUDED.done_on",[trial]),/permission denied/)
      assert.equal((await db.query("UPDATE public.trial_milestones SET done_on='2026-11-12' WHERE trial_account_id=$1 AND milestone='trained' RETURNING milestone",[trial])).rowCount,0)
      await db.query("INSERT INTO public.trial_milestones(trial_account_id,milestone,done_on) VALUES ($1,'trained','2026-11-12')",[trial])
      assert.equal((await db.query("UPDATE public.trial_milestones SET done_on='2026-11-13' WHERE trial_account_id=$1 AND milestone='trained' RETURNING milestone",[trial])).rowCount,1)
      await db.query("DELETE FROM public.trial_milestones WHERE trial_account_id=$1 AND milestone='trained'",[trial])
      const useCase=await scalar("INSERT INTO public.trial_use_cases(trial_account_id,title,module,form_id,assigned_to) VALUES ($1,'Daily store opening checklist','Tasks & Checklists','IPLFORM001','Store managers') RETURNING id",[trial])
      await db.query("UPDATE public.trial_use_cases SET status='in_use' WHERE id=$1",[useCase])
      await assert.rejects(db.query("UPDATE public.trial_use_cases SET status='launched' WHERE id=$1",[useCase]), e => e.code === '23514')
      await assert.rejects(db.query("UPDATE public.trial_use_cases SET trial_account_id=$1 WHERE id=$2",[trial,useCase]),/permission denied/)
      // A blocker note raises the flag; clearing the flag resolves it.
      const blocker=await scalar("INSERT INTO public.client_notes(trial_account_id,author_id,content,note_team,note_kind,is_blocker) VALUES ($1,$2,'SSO pending from client IT','impl','note',true) RETURNING id",[trial,ids.member])
      await assert.rejects(db.query("INSERT INTO public.client_notes(trial_account_id,author_id,content,note_team) VALUES ($1,$2,'x','finance')",[trial,ids.member]), e => e.code === '23514')
      await db.query("SELECT public.set_account_flag('trial',$1,true,'SSO pending from client IT')",[trial])
      await as('other'); await db.query("SELECT public.set_account_flag('trial',$1,false,NULL)",[trial])
      assert.ok(await scalar('SELECT blocker_resolved_at FROM public.client_notes WHERE id=$1',[blocker]))
      assert.equal(await scalar('SELECT author_name FROM public.client_notes WHERE id=$1',[blocker]),'member@taqtics.co','resolving keeps the author')
      // HubSpot deal links: members link, unlinking stops auto-match, visitors cannot.
      await as('member'); await db.query("SELECT public.set_hubspot_deal('trial',$1,'12345678901')",[trial])
      assert.deepEqual((await db.query('SELECT hubspot_deal_id,hubspot_auto_match FROM public.trial_accounts WHERE id=$1',[trial])).rows[0],{hubspot_deal_id:'12345678901',hubspot_auto_match:true})
      await db.query("SELECT public.set_hubspot_deal('trial',$1,NULL)",[trial])
      assert.equal(await scalar('SELECT hubspot_auto_match FROM public.trial_accounts WHERE id=$1',[trial]),false)
      await assert.rejects(db.query("SELECT public.set_hubspot_deal('trial',$1,'abc')",[trial]), e => e.code === '23514')
      await assert.rejects(db.query("SELECT public.set_hubspot_deal('lead',$1,'1')",[trial]),/Unknown account type/)
      await as('visitor'); await assert.rejects(db.query("SELECT public.set_hubspot_deal('trial',$1,'1')",[trial]),/Only workspace members/)
      await as('member'); await assert.rejects(db.query("UPDATE public.client_notes SET hubspot_note_id='1' WHERE id=$1",[blocker]),/permission denied/)
      const planted=await scalar("INSERT INTO public.client_notes(trial_account_id,author_id,content,hubspot_note_id,hubspot_sending_at) VALUES ($1,$2,'planted','999',now()) RETURNING id",[trial,ids.member])
      assert.deepEqual((await db.query('SELECT hubspot_note_id,hubspot_sending_at FROM public.client_notes WHERE id=$1',[planted])).rows[0],{hubspot_note_id:null,hubspot_sending_at:null},'users cannot preset HubSpot sync markers')
      await as('visitor')
      assert.equal(Number(await scalar('SELECT count(*) FROM public.trial_milestones WHERE trial_account_id=$1',[trial])),1)
      await assert.rejects(db.query("INSERT INTO public.trial_milestones(trial_account_id,milestone) VALUES ($1,'trained')",[trial]),/row-level security/)
      await assert.rejects(db.query("INSERT INTO public.trial_use_cases(trial_account_id,title) VALUES ($1,'x')",[trial]),/row-level security/)
      await as('admin'); await db.query('DELETE FROM public.trial_accounts WHERE id=$1',[trial])
      assert.equal(Number(await scalar('SELECT count(*) FROM public.trial_milestones WHERE trial_account_id=$1',[trial])),0)
      await as('member')
    })
    await test('any workspace member can flag a client or trial for the scrum, visitors cannot, and outcomes are checked',async()=>{
      // clientId now belongs to another member; the flag still goes through for this member.
      await as('member')
      await db.query("SELECT public.set_account_flag('client',$1,true,'  Waiting on store list  ')",[clientId])
      const row=(await db.query('SELECT flagged,flag_note,flagged_by,flagged_at FROM public.clients WHERE id=$1',[clientId])).rows[0]
      assert.equal(row.flagged,true); assert.equal(row.flag_note,'Waiting on store list'); assert.equal(row.flagged_by,ids.member); assert.ok(row.flagged_at)
      await assert.rejects(db.query('UPDATE public.clients SET flagged=false WHERE id=$1 RETURNING id',[clientId]).then(r=>{ if(!r.rows.length) throw new Error('row-level security') }),/row-level security/)
      await db.query("SELECT public.set_account_flag('client',$1,false,'ignored')",[clientId])
      const cleared=(await db.query('SELECT flagged,flag_note,flagged_by,flagged_at FROM public.clients WHERE id=$1',[clientId])).rows[0]
      assert.deepEqual(cleared,{flagged:false,flag_note:null,flagged_by:null,flagged_at:null})
      const trial=await scalar("INSERT INTO public.trial_accounts(name,owner_id,created_by) VALUES ('Flag me',$1,$1) RETURNING id",[ids.member]); await as('other')
      await db.query("SELECT public.set_account_flag('trial',$1,true,'Demo blocked')",[trial])
      assert.equal(await scalar('SELECT flag_note FROM public.trial_accounts WHERE id=$1',[trial]),'Demo blocked')
      await assert.rejects(db.query("SELECT public.set_account_flag('trial',$1,true,$2)",[trial,'x'.repeat(1001)]),/1,000/)
      await assert.rejects(db.query("SELECT public.set_account_flag('vendor',$1,true,NULL)",[trial]),/Unknown account/)
      await assert.rejects(db.query("SELECT public.set_account_flag('trial',$1,true,NULL)",['10000000-0000-4000-8000-0000000000ff']),/not found/)
      await db.query("UPDATE public.trial_accounts SET status='Lost', lost_reason='Went with a competitor' WHERE id=$1",[trial])
      for (const status of ['Closed - Won','Closed - Lost']) await db.query('UPDATE public.trial_accounts SET status=$1 WHERE id=$2',[status,trial])
      await assert.rejects(db.query("UPDATE public.trial_accounts SET status='Closed' WHERE id=$1",[trial]), e => e.code === '23514')
      await db.query("UPDATE public.trial_accounts SET status='Completed', trial_end_date='2026-11-10', client_sentiment='happy' WHERE id=$1",[trial])
      await assert.rejects(db.query("UPDATE public.trial_accounts SET client_sentiment='ecstatic' WHERE id=$1",[trial]), e => e.code === '23514')
      await assert.rejects(db.query('UPDATE public.trial_accounts SET lost_reason=$1 WHERE id=$2',['x'.repeat(2001),trial]), e => e.code === '23514')
      // The lists show each account's newest team note; personal notes stay private to their author.
      // Distinct created_at: back-to-back inserts can share a timestamp, and the view has no tiebreak.
      for (const [content,ago] of [['First call','1 minute'],['**Second** call','0 seconds']]) await db.query('INSERT INTO public.client_notes(trial_account_id,author_id,content,created_at) VALUES ($1,$2,$3,now()-$4::interval)',[trial,ids.other,content,ago])
      for (const [content,personal] of [['Team update',false],['my private note',true]]) await db.query('INSERT INTO public.client_notes(client_id,author_id,content,is_personal) VALUES ($1,$2,$3,$4)',[clientId,ids.other,content,personal])
      assert.equal(await scalar("SELECT content FROM public.latest_account_notes WHERE kind='trial' AND account_id=$1",[trial]),'**Second** call')
      await as('member')
      assert.equal(await scalar("SELECT content FROM public.latest_account_notes WHERE kind='client' AND account_id=$1",[clientId]),'Team update')
      await as('visitor')
      await assert.rejects(db.query("SELECT public.set_account_flag('trial',$1,true,'nope')",[trial]),/workspace members/)
      await as('admin'); await db.query('DELETE FROM public.trial_accounts WHERE id=$1',[trial])
      await as('member')
    })
    await test('mention notifications use the real sender and record, and cannot link elsewhere',async()=>{
      const own=await scalar('SELECT converted_client_id FROM public.trial_accounts WHERE id=$1',[trialId])
      const mention=(link,{client=null,trial=null}={})=>db.query('INSERT INTO public.notifications(recipient_id,actor_id,actor_name,client_id,trial_account_id,client_name,link_path,preview) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)',[ids.admin,ids.member,'Someone else',client,trial,'Fake title',link,'hello'])
      await mention(`/clients/${own}?tab=notes#note-${own}`,{client:own})
      await mention(`/trial/${trialId}#note-`,{trial:trialId})
      for (const link of ['/\\evil.example/login', `/clients/${own}/../../evil`, `/clients/${clientId}?tab=notes`, 'https://evil.example']) await assert.rejects(mention(link,{client:own}),/must point/)
      await assert.rejects(mention(`/trial/${trialId}#note-`),/exactly one/)
      await as('admin')
      const rows=(await db.query('SELECT actor_name,client_name FROM public.notifications WHERE actor_id=$1 ORDER BY link_path',[ids.member])).rows
      assert.deepEqual(rows,[{actor_name:'member@taqtics.co',client_name:createFields.name},{actor_name:'member@taqtics.co',client_name:'Convert me'}])
      await as('member')
    })
    await test('members and admins create accounts without a COF; the SPOC must be a member; converted trials stay RPC-only',async()=>{
      for (const who of ['member','admin']) {
        await as(who)
        const id=await scalar('INSERT INTO public.clients(name,owner_id,created_by) VALUES ($1,$2,$3) RETURNING id',[`Direct client ${who}`,ids.other,ids[who]])
        assert.equal(await scalar('SELECT onboarding_period_days FROM public.clients WHERE id=$1',[id]),30)
        await assert.rejects(db.query('INSERT INTO public.clients(name,owner_id,created_by) VALUES ($1,$2,$3)',['Visitor SPOC',ids.visitor,ids[who]]),/row-level security/)
        await assert.rejects(db.query('INSERT INTO public.clients(name,owner_id,created_by) VALUES ($1,$2,$3)',['Forged creator',ids[who],ids.other]),/row-level security/)
        await as('admin'); await db.query('DELETE FROM public.clients WHERE id=$1',[id])
      }
      await as('member')
      const linked=await scalar('SELECT converted_client_id FROM public.trial_accounts WHERE id=$1',[trialId])
      await assert.rejects(db.query("INSERT INTO public.trial_accounts(name,owner_id,created_by,converted_client_id) VALUES ('Forged',$1,$1,$2)",[ids.member,linked]),/Convert to implementation/)
      await assert.rejects(db.query("INSERT INTO public.trial_accounts(name,owner_id,created_by,status) VALUES ('Forged',$1,$1,'Converted')",[ids.member]),/Convert to implementation/)
      // Sales name the implementation SPOC when they request a trial; it must be a member or admin.
      await assert.rejects(db.query("INSERT INTO public.trial_accounts(name,owner_id,created_by) VALUES ('Forged',$1,$2)",[ids.visitor,ids.member]),/implementation SPOC/)
      const requested=await scalar("INSERT INTO public.trial_accounts(name,owner_id,created_by) VALUES ('Requested by sales',$1,$2) RETURNING id",[ids.other,ids.member])
      assert.equal(await scalar('SELECT owner_id FROM public.trial_accounts WHERE id=$1',[requested]),ids.other)
      await assert.rejects(db.query('UPDATE public.trial_accounts SET owner_id=$1 WHERE id=$2',[ids.member,requested]),/trial owner or an admin/)
      await as('admin'); await db.query("INSERT INTO public.trial_accounts(name,owner_id,created_by) VALUES ('Assigned by an admin',$1,$2)",[ids.member,ids.admin])
      await as('member'); assert.equal(Number(await scalar("SELECT count(*) FROM public.trial_accounts WHERE name='Forged'")),0)
    })
    await test('notes, deviation entries and Activity store the signed-in author and time, not the ones sent',async()=>{
      const own=await created('SELECT private.create_implementation($1::jsonb,NULL,$2::jsonb)',[JSON.stringify({...createFields,name:'Authorship client'}),'[]'])
      const recent=value=>assert.ok(Date.now()-new Date(value).getTime()<60000,`${value} is not now`)
      for (const [column,value] of [['client_id',own],['trial_account_id',trialId]]) {
        const note=(await db.query(`INSERT INTO public.client_notes(${column},author_id,author_name,content,created_at) VALUES ($1,$2,'Admin Name','Approved by leadership','2020-01-01') RETURNING author_id,author_name,created_at`,[value,ids.admin])).rows[0]
        assert.equal(note.author_id,ids.member); assert.equal(note.author_name,'member@taqtics.co'); recent(note.created_at)
      }
      const activity=(await db.query("INSERT INTO public.activity_log(client_id,user_id,user_name,action,created_at) VALUES ($1,$2,'Admin Name','approved the signed COF','2020-01-01') RETURNING user_id,user_name,created_at",[own,ids.admin])).rows[0]
      assert.equal(activity.user_id,ids.member); assert.equal(activity.user_name,'member@taqtics.co'); recent(activity.created_at)
      const entry=(await db.query("INSERT INTO public.deviation_log(client_id,author_id,note) VALUES ($1,$2,'Delay is client-caused') RETURNING id,author_id",[own,ids.admin])).rows[0]
      assert.equal(entry.author_id,ids.member)
      // Owners manage their own entries; only an admin changes someone else's.
      await as('admin'); const adminEntry=await scalar("INSERT INTO public.deviation_log(client_id,note) VALUES ($1,'Admin entry') RETURNING id",[own]); await as('member')
      assert.equal((await db.query("UPDATE public.deviation_log SET note='Edited' WHERE id=$1 RETURNING id",[adminEntry])).rows.length,0)
      assert.equal((await db.query('DELETE FROM public.deviation_log WHERE id=$1 RETURNING id',[adminEntry])).rows.length,0)
      assert.equal((await db.query("UPDATE public.deviation_log SET note='Edited' WHERE id=$1 RETURNING id",[entry.id])).rows.length,1)
      await assert.rejects(db.query('UPDATE public.deviation_log SET author_id=$1 WHERE id=$2',[ids.admin,entry.id]),/row-level security/)
      assert.equal((await db.query('DELETE FROM public.deviation_log WHERE id=$1 RETURNING id',[entry.id])).rows.length,1)
      await as('admin'); assert.equal((await db.query("UPDATE public.deviation_log SET note='Admin edit' WHERE id=$1 RETURNING id",[adminEntry])).rows.length,1); await as('member')
    })
    await test('tasks cannot move between clients and stored day ranges stay short',async()=>{
      const [from,to]=[await created('SELECT private.create_implementation($1::jsonb,NULL,$2::jsonb)',[JSON.stringify({...createFields,name:'Move from'}),'[]']), await created('SELECT private.create_implementation($1::jsonb,NULL,$2::jsonb)',[JSON.stringify({...createFields,name:'Move to'}),'[]'])]
      await assert.rejects(db.query('UPDATE public.plan_steps SET client_id=$1 WHERE client_id=$2 AND step_order=1',[to,from]),/cannot be moved to another client/)
      await assert.rejects(db.query("INSERT INTO public.plan_steps(client_id,step_name,ideated_day_range,step_order) VALUES ($1,'Long range',$2,99)",[from,`1-${' '.repeat(40)}x`]),/plan_steps_day_range_length/)
      await assert.rejects(db.query('UPDATE public.plan_steps SET ideated_day_range=$1 WHERE client_id=$2 AND step_order=1',[`1-${' '.repeat(200000)}x`,from]),/plan_steps_day_range_length/)
    })
    await test('demo tenant passwords are readable and writable only by members and admins',async()=>{
      assert.equal(Number(await scalar("SELECT count(*) FROM information_schema.columns WHERE table_name='trial_accounts' AND column_name='demo_credentials'")),0,'the old trial column is gone')
      const legacy=await scalar("SELECT c.credentials FROM public.trial_credentials c JOIN public.trial_accounts t ON t.id=c.trial_account_id WHERE t.name='Legacy logins'")
      assert.deepEqual(legacy,[{id:'legacy@client.example',password:'Old-1'}],'existing logins were copied')
      assert.deepEqual(await scalar("SELECT c.credentials FROM public.trial_credentials c JOIN public.trial_accounts t ON t.id=c.trial_account_id WHERE t.name='Malformed logins'"),['not a list'],'a malformed old value is kept')
      const trial=await scalar("INSERT INTO public.trial_accounts(name,owner_id,created_by) VALUES ('Demo logins',$1,$1) RETURNING id",[ids.member])
      await db.query('INSERT INTO public.trial_credentials(trial_account_id,credentials) VALUES ($1,$2)',[trial,JSON.stringify([{id:'store1@client.example',password:'Temp-123',extra:{}}])])
      await as('other'); assert.equal((await scalar('SELECT credentials FROM public.trial_credentials WHERE trial_account_id=$1',[trial]))[0].password,'Temp-123')
      await as('visitor')
      assert.equal(Number(await scalar('SELECT count(*) FROM public.trial_credentials')),0)
      assert.equal(Number(await scalar('SELECT count(*) FROM public.trial_accounts WHERE id=$1',[trial])),1,'visitors still see the trial itself')
      await assert.rejects(db.query('INSERT INTO public.trial_credentials(trial_account_id) VALUES ($1)',[trialId]),/row-level security/)
      assert.equal((await db.query("UPDATE public.trial_credentials SET credentials='[]' RETURNING trial_account_id")).rows.length,0)
      await as('member')
      await assert.rejects(db.query("UPDATE public.trial_credentials SET credentials='{}' WHERE trial_account_id=$1",[trial]),/check constraint/)
      await assert.rejects(db.query('DELETE FROM public.trial_credentials WHERE trial_account_id=$1',[trial]),/permission denied/)
      await as('admin'); await db.query('DELETE FROM public.trial_accounts WHERE id=$1',[trial]); await as('member')
      assert.equal(Number(await scalar('SELECT count(*) FROM public.trial_credentials WHERE trial_account_id=$1',[trial])),0,'deleting the trial removes its logins')
    })
    // The signed scope sheet's "How Onboarding Works" clauses, which every saved scope carries.
    const { parseCofConditions } = loadTs('src/lib/cof-conditions.ts')
    const scopeExcerpt = ['Start\tWorks begin on the day the onboarding fee is received', '4. How Onboarding Works',
      '1. The quantities above are the agreed scope. Additional items or quantities are handled through a Change Request (CRF) or Professional Services.',
      '2. The Client will share a SPOC, source material (SOPs, checklists, audit formats), user details, trainer nominations and device access when Taqtics asks for them.',
      "3. Taqtics configures everything the Client supplies. Anything not supplied by the end of the Onboarding Period is completed later under the Client's monthly Professional Support hours. This does not extend the Onboarding Period.",
      '4. Not included: on-site visits, custom development, integrations, writing SOP or checklist content from scratch, hardware or network setup, and languages not listed above.',
      '5. At the end of the Onboarding Period, Taqtics shares a Go-Live Report summarising what was configured. The Subscription Term starts as set out in the COF.',
      '6. This document records scope only. It does not change the COF, MSA or Terms.', '5. Signatures'].join('\n')
    const scopedFields = {
      ...createFields, name:'Scoped client', modules:['Wrong manual selection'],
      cof_scope: {
        source:{kind:'upload',fileName:'signed-cof.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',sha256:'a'.repeat(64),annexure:'Annexure II',excerpt:scopeExcerpt,agreement:{status:'signed',signedOn:'2026-10-01',signerName:'Client signer',documentUrl:'https://example.com/signed-cof.pdf',confirmedBy:ids.member,confirmedAt:new Date().toISOString(),method:'internal_review'}},
        scope:{version:2,reference:'COF-TEST-001',client:{name:'Scoped client',country:'India',accountUrl:'https://example.taqtics.co',salesSpoc:'Sales owner'},implementationDays:30,
          contacts:{clientSpoc:'Client lead',projectManager:'Internal lead'},
          items:[{id:'locations',group:'general',label:'Locations',included:true,quantity:'12'},{id:'tasks-and-checklists',group:'modules',label:'Tasks & Checklists',included:true,quantity:'Up to 5'},{id:'operational-audit',group:'modules',label:'Operational Audit',included:false,quantity:''}],
          conditions:parseCofConditions(scopeExcerpt)},
        warnings:['Confirm the final training date.'],
      },
      scoped_steps:[{step_name:'Configure Tasks & Checklists',description:'Configure 5 templates',ideated_day_range:'D1–D5',step_order:1,scope_item_ids:['item:tasks-and-checklists','item:locations']},{step_name:'Train admins',description:'Two batches',ideated_day_range:'D6',step_order:2,scope_item_ids:['training']}],
    }
    const scopedCreate = (fields, trial=null) => created('SELECT private.create_implementation_from_signed_cof($1::jsonb,$2,$3::jsonb)',[JSON.stringify(fields),trial,'[]'])
    await test('COF-specific endpoint fails closed without scope while legacy creation remains supported',async()=>{
      await assert.rejects(scopedCreate(createFields),/reviewed COF scope/)
    })
    let scopedId
    await test('COF creation saves reviewed scope, provenance and only scoped tasks atomically',async()=>{
      scopedId=await scopedCreate(scopedFields)
      const record=(await db.query('SELECT * FROM public.client_scope WHERE client_id=$1',[scopedId])).rows[0]
      assert.deepEqual(record.source,scopedFields.cof_scope.source)
      assert.deepEqual(record.scope,scopedFields.cof_scope.scope)
      assert.deepEqual(record.warnings,scopedFields.cof_scope.warnings)
      assert.equal(record.imported_by,ids.member); assert.ok(record.imported_at)
      assert.deepEqual(await scalar('SELECT modules FROM public.clients WHERE id=$1',[scopedId]),['Tasks & Checklists'])
      const tasks=(await db.query('SELECT step_name,description,ideated_day_range,step_order,scope_item_ids FROM public.plan_steps WHERE client_id=$1 ORDER BY step_order',[scopedId])).rows
      assert.deepEqual(tasks,scopedFields.scoped_steps)
    })
    await test('COF scopes are readable to members, hidden from visitors and revoked sessions',async()=>{
      await as('other'); assert.equal(Number(await scalar('SELECT count(*) FROM public.client_scope WHERE client_id=$1',[scopedId])),1)
      await as('visitor'); assert.equal(Number(await scalar('SELECT count(*) FROM public.client_scope')),0)
      await assert.rejects(scopedCreate(scopedFields),/Only members and admins/)
      await as('member')
    })
    await test('COF provenance is immutable and another member cannot attach or forge it',async()=>{
      await assert.rejects(db.query("UPDATE public.client_scope SET warnings='[]' WHERE client_id=$1",[scopedId]),/permission denied/)
      await assert.rejects(db.query('DELETE FROM public.client_scope WHERE client_id=$1',[scopedId]),/permission denied/)
      await assert.rejects(db.query('INSERT INTO public.client_scope(client_id,source,scope,imported_by) VALUES ($1,$2,$3,$4)',[clientId,JSON.stringify(scopedFields.cof_scope.source),JSON.stringify(scopedFields.cof_scope.scope),ids.other]),/row-level security|current user/)
      await assert.rejects(db.query('INSERT INTO public.client_scope(client_id,source,scope,imported_at) VALUES ($1,$2,$3,now())',[clientId,JSON.stringify(scopedFields.cof_scope.source),JSON.stringify(scopedFields.cof_scope.scope)]),/permission denied/)
      await as('admin'); assert.equal(Number(await scalar('SELECT count(*) FROM public.client_scope WHERE client_id=$1',[scopedId])),1)
      await assert.rejects(db.query("UPDATE public.client_scope SET scope='{}' WHERE client_id=$1",[scopedId]),/permission denied/)
      await as('member')
    })
    await test('duplicate COF bytes roll back the new client and do not reveal its identity',async()=>{
      const before=Number(await scalar('SELECT count(*) FROM public.clients'))
      const duplicate=structuredClone(scopedFields); duplicate.cof_scope.source.sha256='A'.repeat(64)
      await assert.rejects(scopedCreate(duplicate),error=>error.message==='This COF document has already been imported.')
      assert.equal(Number(await scalar('SELECT count(*) FROM public.clients')),before)
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_scope')),1)
    })
    const scopedTrial=await scalar("INSERT INTO public.trial_accounts(name,owner_id,created_by) VALUES ('Scoped conversion',$1,$1) RETURNING id",[ids.member])
    await test('scoped trial conversion is idempotent before duplicate detection and permits revised documents',async()=>{
      const revision=structuredClone(scopedFields); revision.cof_scope.source.sha256='b'.repeat(64)
      const first=await scopedCreate(revision,scopedTrial)
      assert.equal(await scopedCreate(revision,scopedTrial),first)
      assert.equal(await scalar('SELECT status FROM public.trial_accounts WHERE id=$1',[scopedTrial]),'Converted')
      assert.equal(Number(await scalar('SELECT count(*) FROM public.plan_steps WHERE client_id=$1',[first])),2)
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_scope')),2)
    })
    await test('direct RPC rejects malformed scope, selections, payload sizes and task ordering/ranges',async()=>{
      const invalid = [
        f=>{f.cof_scope=null}, f=>{f.cof_scope.scope.version=1}, f=>{f.cof_scope.source.sha256='invalid'},
        f=>{f.cof_scope.source.excerpt='x'.repeat(100001)}, f=>{f.cof_scope.source.kind='remote-url'},
        f=>{f.cof_scope.warnings=[{}]}, f=>{f.cof_scope.scope.client.name='Different client'},
        f=>{f.cof_scope.scope.contacts.clientSpoc=[]}, f=>{f.cof_scope.scope.items[0].included='yes'},
        f=>{f.cof_scope.scope.implementationDays=367}, f=>{f.cof_scope.scope.implementationDays=1.5},
        f=>{delete f.cof_scope.scope.implementationDays}, f=>{f.cof_scope.scope.client.accountUrl='javascript:alert(1)'},
        f=>{f.cof_scope.scope.items=[]}, f=>{f.cof_scope.scope.items.forEach(item=>{item.included=false})},
        f=>{f.cof_scope.scope.items[0].group='training'}, f=>{f.cof_scope.scope.items[0].id=''}, f=>{f.cof_scope.scope.items[0].id='Locations'},
        f=>{f.cof_scope.scope.items.push(f.cof_scope.scope.items[0])}, f=>{f.cof_scope.scope.items[0].quantity=12},
        f=>{delete f.cof_scope.scope.conditions}, f=>{f.cof_scope.scope.items=Array(61).fill(f.cof_scope.scope.items[0])},
        f=>{f.scoped_steps=[]}, f=>{f.scoped_steps=Array(101).fill(f.scoped_steps[0])},
        f=>{f.scoped_steps[0].step_name=' '}, f=>{f.scoped_steps[0].step_order=2},
        ...['D0','D5-D2','D3661','D1junk'].map(range=>f=>{f.scoped_steps[0].ideated_day_range=range}),
        f=>{f.scoped_steps[0].scope_item_ids=['']}, f=>{f.scoped_steps[0].scope_item_ids=[{}]},
        f=>{delete f.cof_scope}, f=>{f.notes='x'.repeat(1000000)},
      ]
      const before=Number(await scalar('SELECT count(*) FROM public.clients'))
      const trial=await scalar("INSERT INTO public.trial_accounts(name,owner_id,created_by) VALUES ('Invalid scope stays active',$1,$1) RETURNING id",[ids.member])
      for(const change of invalid) {
        const input=structuredClone(scopedFields); input.cof_scope.source.sha256='c'.repeat(64); change(input)
        await assert.rejects(scopedCreate(input,trial))
      }
      assert.equal(Number(await scalar('SELECT count(*) FROM public.clients')),before)
      assert.equal(await scalar('SELECT status FROM public.trial_accounts WHERE id=$1',[trial]),'Active')
      assert.equal(await scalar('SELECT converted_client_id FROM public.trial_accounts WHERE id=$1',[trial]),null)
    })
    await test('a plan write failure rolls back the client, saved scope and trial link together',async()=>{
      await db.exec("RESET ROLE; ALTER TABLE public.plan_steps ADD CONSTRAINT regression_rejected_task CHECK(step_name <> 'Force rejected task')")
      await as('member')
      const trial=await scalar("INSERT INTO public.trial_accounts(name,owner_id,created_by) VALUES ('Failed scoped plan',$1,$1) RETURNING id",[ids.member])
      const before=Number(await scalar('SELECT count(*) FROM public.clients')), scopesBefore=Number(await scalar('SELECT count(*) FROM public.client_scope'))
      const input=structuredClone(scopedFields); input.cof_scope.source.sha256='d'.repeat(64); input.scoped_steps[0].step_name='Force rejected task'
      await assert.rejects(scopedCreate(input,trial),/regression_rejected_task/)
      assert.equal(Number(await scalar('SELECT count(*) FROM public.clients')),before)
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_scope')),scopesBefore)
      assert.equal(await scalar('SELECT status FROM public.trial_accounts WHERE id=$1',[trial]),'Active')
      await db.exec('RESET ROLE; ALTER TABLE public.plan_steps DROP CONSTRAINT regression_rejected_task')
      await as('member')
    })
    await test('reviewed custom products require the agreed onboarding period',async()=>{
      const input=structuredClone(scopedFields); input.cof_scope.source.sha256='e'.repeat(64)
      input.cof_scope.scope.implementationDays=null; input.cof_scope.scope.items[1]={id:'agreed-custom-product',group:'modules',label:'Agreed custom product',included:true,quantity:''}
      input.scoped_steps[0].scope_item_ids=['item:agreed-custom-product','item:locations']
      await assert.rejects(scopedCreate(input), /onboarding period/)
      input.cof_scope.scope.implementationDays=60
      const id=await scopedCreate(input)
      assert.deepEqual(await scalar('SELECT modules FROM public.clients WHERE id=$1',[id]),['Agreed custom product'])
    })
    await test('signed-only RPC rejects draft imports, forged provenance and incomplete agreed scope atomically',async()=>{
      const before=Number(await scalar('SELECT count(*) FROM public.clients'))
      for (const corrupt of [
        f=>{delete f.cof_scope.source.agreement}, f=>{f.cof_scope.source.kind='proposal'},
        f=>{f.cof_scope.source.agreement.status='draft'}, f=>{f.cof_scope.source.agreement.method='verified'},
        f=>{f.cof_scope.source.agreement.confirmedBy=ids.other}, f=>{f.cof_scope.source.agreement.confirmedAt='2020-01-01T00:00:00.000Z'},
        f=>{f.cof_scope.source.agreement.confirmedAt='2099-01-01T00:00:00.000Z'}, f=>{f.cof_scope.source.agreement.signedOn='2099-01-01'},
        f=>{f.cof_scope.source.agreement.signedOn='2026-02-30'}, f=>{f.cof_scope.source.agreement.signerName=' '},
        f=>{f.cof_scope.source.agreement.signerName='x'.repeat(201)}, f=>{f.cof_scope.source.agreement.documentUrl='http://example.com/signed.pdf'},
        f=>{f.cof_scope.source.agreement.documentUrl='https://user:pass@example.com/signed.pdf'}, f=>{f.cof_scope.source.agreement.documentUrl='https://example.com/a b'},
        f=>{f.cof_scope.scope.reference=''}, f=>{f.cof_scope.scope.implementationDays=null},
        // The old task plan is no longer checked against the scope: accounts follow the nine markers.
      ]) {
        const input=structuredClone(scopedFields); input.cof_scope.source.sha256='9'.repeat(64); corrupt(input)
        await assert.rejects(scopedCreate(input))
      }
      assert.equal(Number(await scalar('SELECT count(*) FROM public.clients')),before)
    })
    await test('the uploaded file is the signed record: signer, date and link are optional',async()=>{
      const input=structuredClone(scopedFields); input.name='Upload-only client'; input.cof_scope.scope.client.name='Upload-only client'; input.cof_scope.source.sha256='8'.repeat(64)
      for (const key of ['signedOn','signerName','documentUrl']) delete input.cof_scope.source.agreement[key]
      const id=await scopedCreate(input)
      assert.ok(id)
      const bad=structuredClone(input); bad.cof_scope.source.sha256='7'.repeat(64); bad.cof_scope.source.agreement.signerName=42
      await assert.rejects(scopedCreate(bad))
    })
    await test('signed COF files: private bucket, only the server adds files, members read, admins remove',async()=>{
      await db.exec('RESET ROLE')
      assert.equal(await scalar("SELECT public FROM storage.buckets WHERE id='signed-cofs'"),false)
      const put=name=>db.query("INSERT INTO storage.objects(bucket_id,name) VALUES ('signed-cofs',$1)",[name])
      const recorded=`${scopedId}/${'a'.repeat(64)}.docx`
      // Even the client's owner cannot write the recorded name: the bytes would be unchecked.
      for (const who of ['other','member','admin']) { await as(who); await assert.rejects(put(recorded),/row-level security/,who) }
      await db.exec('RESET ROLE'); await put(recorded) // the app server, with the service-role key
      await as('other'); assert.equal(Number(await scalar("SELECT count(*) FROM storage.objects WHERE bucket_id='signed-cofs'")),1)
      assert.equal((await db.query("DELETE FROM storage.objects WHERE bucket_id='signed-cofs' RETURNING id")).rows.length,0)
      await as('visitor'); assert.equal(Number(await scalar("SELECT count(*) FROM storage.objects WHERE bucket_id='signed-cofs'")),0)
      await as('admin'); assert.equal((await db.query("DELETE FROM storage.objects WHERE bucket_id='signed-cofs' RETURNING id")).rows.length,1)
      await as('member')
    })
    await test('older COF RPC cannot bypass the signed agreement requirement',async()=>{
      const input=structuredClone(scopedFields); input.cof_scope.source.sha256='8'.repeat(64); delete input.cof_scope.source.agreement
      const before=Number(await scalar('SELECT count(*) FROM public.clients'))
      for (const fn of ['create_implementation_from_cof','create_implementation']) await assert.rejects(created(`SELECT private.${fn}($1::jsonb,NULL,'[]'::jsonb)`,[JSON.stringify(input)]), /signed COF agreement/)
      // Only the COF workflow entry point stays in the API-exposed schema.
      for (const fn of ['create_implementation','create_implementation_from_cof','create_implementation_from_signed_cof']) await assert.rejects(scalar(`SELECT public.${fn}($1::jsonb,NULL,'[]'::jsonb)`,[JSON.stringify(createFields)]), /does not exist/)
      assert.equal(Number(await scalar('SELECT count(*) FROM public.clients')),before)
    })
    await test('signed scope keeps rows that are not in scope and quantities exactly as written',async()=>{
      const input=structuredClone(scopedFields); input.cof_scope.source.sha256='7'.repeat(64)
      input.cof_scope.scope.items[1].quantity='Up to 5 per region'
      const id=await scopedCreate(input)
      const scope=await scalar('SELECT scope FROM public.client_scope WHERE client_id=$1',[id])
      assert.equal(scope.items[1].quantity,'Up to 5 per region'); assert.equal(scope.items[2].included,false)
      assert.deepEqual(await scalar('SELECT modules FROM public.clients WHERE id=$1',[id]),['Tasks & Checklists'])
    })
    await test('direct owner inserts cannot store malformed snapshots that would break the client page',async()=>{
      const directClient=await created('SELECT private.create_implementation($1::jsonb,NULL,$2::jsonb)',[JSON.stringify(createFields),'[]'])
      const base=structuredClone(scopedFields.cof_scope); base.source.sha256='f'.repeat(64)
      const directInsert=snapshot=>db.query('INSERT INTO public.client_scope(client_id,source,scope,warnings) VALUES ($1,$2,$3,$4)',[directClient,JSON.stringify(snapshot.source),JSON.stringify(snapshot.scope),JSON.stringify(snapshot.warnings)])
      for (const corrupt of [
        s=>{s.scope={}}, s=>{s.scope.items=null}, s=>{s.scope.items=[{}]},
        s=>{s.scope.items[0].included='yes'}, s=>{s.scope.items[0].label=[]},
        s=>{s.scope.items=[null]}, s=>{s.scope.items[0].quantity={}}, s=>{s.scope.items[0].quantity='x'.repeat(101)},
        s=>{delete s.scope.conditions}, s=>{s.scope.items[0].group='other'},
        s=>{s.scope.contacts.clientSpoc=null},
        s=>{s.scope.client.name={}}, s=>{s.scope.client.country='x'.repeat(101)},
        s=>{s.source={sha256:'f'.repeat(64)}}, s=>{s.source.fileName=[]},
        s=>{s.source.excerpt='x'.repeat(100001)}, s=>{s.warnings=[42]},
        s=>{delete s.source.agreement}, s=>{s.source.agreement.confirmedBy=ids.other},
        s=>{s.source.kind='proposal'}, s=>{s.scope.implementationDays=null},
        s=>{s.source.excerpt='Tasks & Checklists: Yes.'},
      ]) {
        const snapshot=structuredClone(base); corrupt(snapshot)
        await assert.rejects(directInsert(snapshot))
      }
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_scope WHERE client_id=$1',[directClient])),0)
      await directInsert(base)
      assert.equal(await scalar('SELECT scope FROM public.client_scope WHERE client_id=$1',[directClient]).then(scope=>scope.items[1].label),'Tasks & Checklists')
      assert.equal(await scalar("SELECT provolatile='i' AND NOT prosecdef FROM pg_proc WHERE oid='private.valid_cof_snapshot(jsonb,jsonb,jsonb)'::regprocedure"),true)
    })
    await as('admin')
    await test('an admin can actually change another member role',async()=>{
      assert.equal((await db.query("UPDATE public.profiles SET role='member' WHERE id=$1 RETURNING id",[ids.visitor])).rows.length,1)
    })
    const templateIds=(await db.query('SELECT id FROM public.step_templates ORDER BY step_order')).rows.map(r=>r.id)
    await test('template reordering is atomic and rejects stale or duplicate inputs',async()=>{
      await db.query('SELECT public.reorder_plan_templates($1::uuid[])',[[...templateIds].reverse()])
      assert.equal(await scalar('SELECT id FROM public.step_templates ORDER BY step_order LIMIT 1'),templateIds.at(-1))
      await assert.rejects(db.query('SELECT public.reorder_plan_templates($1::uuid[])',[[templateIds[0],templateIds[0]]]),/changed/)
      assert.equal(await scalar('SELECT id FROM public.step_templates ORDER BY step_order LIMIT 1'),templateIds.at(-1))
    })
    await db.query('DELETE FROM public.profiles WHERE id=$1',[ids.revoked])
    await as('revoked')
    await test('removed members cannot read data or recreate their own profile using a valid old session',async()=>{
      assert.equal(Number(await scalar('SELECT count(*) FROM public.clients')),0)
      assert.equal(Number(await scalar('SELECT count(*) FROM public.client_scope')),0)
      await assert.rejects(db.query("INSERT INTO public.profiles(id,email,role) VALUES ($1,'revoked@taqtics.co','admin')",[ids.revoked]), /row-level security/)
    })
    await db.exec('RESET ROLE; DELETE FROM public.step_templates;')
    await as('member')
    const failedTrial=await scalar("INSERT INTO public.trial_accounts(name,owner_id,created_by) VALUES ('Must stay active',$1,$1) RETURNING id",[ids.member])
    const before=Number(await scalar('SELECT count(*) FROM public.clients'))
    await test('missing or invalid plan steps roll back both client creation and trial conversion',async()=>{
      await assert.rejects(created('SELECT private.create_implementation($1::jsonb,$2,$3::jsonb)',[JSON.stringify(createFields),failedTrial,'[]']),/default plan is empty/)
      await assert.rejects(created('SELECT private.create_implementation($1::jsonb,$2,$3::jsonb)',[JSON.stringify(createFields),failedTrial,JSON.stringify([{step_name:null,ideated_day_range:'D1',step_order:1}])]),/null value/)
      assert.equal(Number(await scalar('SELECT count(*) FROM public.clients')),before)
      assert.equal(await scalar('SELECT status FROM public.trial_accounts WHERE id=$1',[failedTrial]),'Active')
      assert.equal(await scalar('SELECT converted_client_id FROM public.trial_accounts WHERE id=$1',[failedTrial]),null)
    })
    await test('fallback default plan creates all steps when no custom template exists',async()=>{
      const defaults=loadTs('src/lib/plan-template.ts').PLAN_TEMPLATE
      const id=await created('SELECT private.create_implementation($1::jsonb,NULL,$2::jsonb)',[JSON.stringify(createFields),JSON.stringify(defaults)])
      assert.equal(Number(await scalar('SELECT count(*) FROM public.plan_steps WHERE client_id=$1',[id])),10)
    })
    await test('audit log records adds, changes, deletes and sign-ins; only admins read it and nobody can edit it',async()=>{
      await as('admin')
      const defaults=loadTs('src/lib/plan-template.ts').PLAN_TEMPLATE
      const id=await created('SELECT private.create_implementation($1::jsonb,NULL,$2::jsonb)',[JSON.stringify({...createFields,name:'Audited client'}),JSON.stringify(defaults)])
      const entries=async()=>(await db.query('SELECT action,record_type,record_label,client_name,changes,actor_name FROM public.audit_log WHERE client_id=$1 ORDER BY id',[id])).rows
      let rows=await entries()
      assert.deepEqual(rows.map(r=>[r.action,r.record_type]),[['create','client']],'the new plan is part of the creation entry')
      assert.equal(rows[0].record_label,'Audited client'); assert.ok(rows[0].actor_name)
      await db.query("UPDATE public.clients SET name='Audited client 2' WHERE id=$1",[id])
      await db.query("UPDATE public.plan_steps SET step_name='Renamed task' WHERE client_id=$1 AND step_order=1",[id])
      await db.query("INSERT INTO public.client_notes(client_id,author_id,content,is_personal) VALUES ($1,$2,'secret note text',false)",[id,ids.admin])
      await db.query('UPDATE public.client_notes SET deadline_done=true WHERE client_id=$1',[id])
      // HubSpot sync markers are bookkeeping: marker-only updates (claim, save, release) write no audit row.
      await db.exec('RESET ROLE'); await db.query("UPDATE public.client_notes SET hubspot_sending_at=now() WHERE client_id=$1",[id]); await db.query("UPDATE public.client_notes SET hubspot_note_id='77', hubspot_sending_at=NULL WHERE client_id=$1",[id]); await as('admin')
      await db.query('DELETE FROM public.clients WHERE id=$1',[id])
      rows=await entries()
      assert.deepEqual(rows.map(r=>[r.action,r.record_type]),[['create','client'],['update','client'],['update','task'],['create','note'],['update','note'],['delete','client']],'cascaded deletes are not logged separately')
      assert.deepEqual(rows[1].changes.name,['Audited client','Audited client 2'])
      assert.equal(rows[2].record_label,'Renamed task')
      assert.deepEqual(rows[4].changes.deadline_done,[false,true])
      assert(!JSON.stringify(rows).includes('secret'),'note text never reaches the log')
      assert.equal(rows[5].client_name,'Audited client 2')
      await assert.rejects(db.query('DELETE FROM public.audit_log'),/permission denied/)
      await assert.rejects(db.query('UPDATE public.audit_log SET actor_name=NULL'),/permission denied/)
      await assert.rejects(db.query("INSERT INTO public.audit_log(action,area,record_type) VALUES ('create','x','y')"),/permission denied/)
      await as('member'); assert.equal(Number(await scalar('SELECT count(*) FROM public.audit_log')),0)
      await db.exec('RESET ROLE'); await db.query('UPDATE auth.users SET last_sign_in_at=now() WHERE id=$1',[ids.member])
      await as('admin'); assert.equal(await scalar("SELECT action FROM public.audit_log WHERE record_type='sign-in' AND actor_id=$1 ORDER BY id DESC LIMIT 1",[ids.member]),'sign_in')
    })
    await test('live submissions count for the trial on their subdomain; shared subdomains go by the trial use cases', async()=>{
      await db.exec('RESET ROLE'); await db.query("SELECT set_config('request.jwt.claim.sub','',false)")
      const trial=async(name,url)=>scalar('INSERT INTO public.trial_accounts(name,trial_url) VALUES ($1,$2) RETURNING id',[name,url])
      const solo=await trial('Solo trial','https://jfk.taqtics.co/'), a=await trial('Shared A','https://impl9.taqtics.co/'), b=await trial('Shared B','https://impl9.taqtics.co/dashboard')
      await db.query("INSERT INTO public.trial_use_cases(trial_account_id,title,form_id) VALUES ($1,'',' iplform680 '),($2,'Opening Checklist',NULL)",[a,b])
      const put=(sub,key,form,title,comp)=>db.query('INSERT INTO public.account_submissions(subdomain,dedupe_key,form_id,process_title,compliance) VALUES ($1,$2,$3,$4,$5)',[sub,key,form,title,comp])
      await put('jfk','k1','JFKFORM1','Anything',80); await put('jfk','k2','JFKFORM2','Other',90)
      await db.query("INSERT INTO public.account_submissions(subdomain,dedupe_key,form_id,process_title,user_email) VALUES ('jfk','k6','JFKFORM1','Anything',' Riti@Taqtics.co '),('jfk','k7','JFKFORM1','Anything','ops@taqtics.co.uk')")
      assert.deepEqual((await db.query("SELECT dedupe_key,internal FROM public.account_submissions WHERE dedupe_key IN ('k1','k6','k7') ORDER BY 1")).rows.map(r=>[r.dedupe_key,r.internal]),[['k1',false],['k6',true],['k7',false]],'only anyone@taqtics.co is internal')
      await db.query("DELETE FROM public.account_submissions WHERE dedupe_key='k7'")
      await put('impl9','k3','IPLFORM680','Ice cream',70); await put('impl9','k4','IPLFORM1','opening checklist',null); await put('impl9','k5','IPLFORM2','Nobody claims me',null)
      await assert.rejects(put('jfk','k1','x','y',1),/duplicate key/,'a repeat delivery is stored once')
      await assert.rejects(put('Bad Sub','k9',null,null,null),/account_submissions_subdomain_check/)
      const stats=Object.fromEntries((await db.query('SELECT trial_account_id,total,today,forms,avg_compliance::float AS avg FROM public.trial_submission_stats')).rows.map(r=>[r.trial_account_id,r]))
      assert.equal(stats[solo].total,2,'submissions by anyone@taqtics.co are not counted'); assert.equal(stats[solo].today,2); assert.equal(stats[solo].forms,2); assert.equal(stats[solo].avg,85)
      assert.equal(stats[a].total,1,'shared: only the form named by Form ID'); assert.equal(stats[b].total,1,'shared: only the form named by title')
      const forms=(await db.query("SELECT form_id,claimed FROM public.account_submission_forms WHERE subdomain='impl9' ORDER BY form_id")).rows
      assert.deepEqual(forms.map(f=>[f.form_id,f.claimed]),[['IPLFORM1',true],['IPLFORM2',false],['IPLFORM680',true]])
      assert.equal(await scalar("SELECT submissions FROM public.account_submission_forms WHERE subdomain='jfk' AND form_id='JFKFORM1'"),1,'form counts leave out anyone@taqtics.co too')
      await db.query("UPDATE public.trial_use_cases SET status='dropped' WHERE trial_account_id=$1",[a])
      assert.equal(await scalar('SELECT count(*)::int FROM public.trial_submissions WHERE trial_account_id=$1',[a]),0,'a dropped use case stops counting')
      assert.equal(await scalar('SELECT count(*)::int FROM public.trial_submissions WHERE trial_account_id=$1 AND NOT internal',[solo]),2,'the Slack digest counts the client submissions, leaving out anyone@taqtics.co')
      await as('visitor'); assert.equal(await scalar('SELECT count(*)::int FROM public.account_submissions'),6,'the workspace reads submissions')
      await assert.rejects(db.query("INSERT INTO public.account_submissions(subdomain,dedupe_key) VALUES ('jfk','k8')"),/permission denied/)
      await as('admin'); await assert.rejects(db.query("DELETE FROM public.account_submissions"),/permission denied/,'only the webhook writes')
      await db.exec('RESET ROLE')
    })
    await test('the first client submission ticks Use; accounts get live submissions; job health is read-only',async()=>{
      await db.exec('RESET ROLE'); await db.query("SELECT set_config('request.jwt.claim.sub','',false)")
      const t=await scalar("INSERT INTO public.trial_accounts(name,trial_url) VALUES ('Health trial','https://impl8.taqtics.co/') RETURNING id")
      await scalar("INSERT INTO public.trial_accounts(name,trial_url) VALUES ('Health trial 2','https://impl8.taqtics.co/') RETURNING id")
      const used=async()=>(await db.query("SELECT done_on::text,done_by,done_by_name FROM public.trial_milestones WHERE trial_account_id=$1 AND milestone='used'",[t])).rows[0]
      await db.query("INSERT INTO public.account_submissions(subdomain,dedupe_key,form_id,user_email,received_at) VALUES ('impl8','h1','IPLFORM900','me@taqtics.co','2026-12-10T19:00:00Z'),('impl8','h2','IPLFORM900','ops@client.com','2026-12-10T19:30:00Z')")
      assert.equal(await used(),undefined,'nothing counts for the trial until a use case names the form')
      await as('member'); await db.query("INSERT INTO public.trial_use_cases(trial_account_id,title,form_id) VALUES ($1,'Opening','IPLFORM900')",[t])
      assert.deepEqual(await used(),{done_on:'2026-12-11',done_by:null,done_by_name:'Live submissions'},'ticked by the client submission, dated in India time, signed Live submissions even when a member\'s edit set it off')
      await db.exec('RESET ROLE')
      const t3=await scalar("INSERT INTO public.trial_accounts(name,trial_url) VALUES ('Solo health','https://impl7.taqtics.co/') RETURNING id")
      await db.query("INSERT INTO public.account_submissions(subdomain,dedupe_key,user_email) VALUES ('impl7','h3','riti@taqtics.co')")
      assert.equal(await scalar("SELECT count(*)::int FROM public.trial_milestones WHERE trial_account_id=$1",[t3]),0,'a Taqtics team submission never ticks Use')
      await db.query("INSERT INTO public.account_submissions(subdomain,dedupe_key,user_email) VALUES ('impl7','h4','store@client.com')")
      assert.equal(await scalar("SELECT done_by_name FROM public.trial_milestones WHERE trial_account_id=$1 AND milestone='used'",[t3]),'Live submissions','a new client submission ticks it')
      const c=await scalar("INSERT INTO public.clients(name,account_url) VALUES ('Live account','https://liveacct.taqtics.co/') RETURNING id")
      await db.query("INSERT INTO public.account_submissions(subdomain,dedupe_key,form_id,user_email,compliance) VALUES ('liveacct','c1','LAFORM1','a@client.com',80),('liveacct','c2','LAFORM2','b@client.com',100),('liveacct','c3','LAFORM1','me@taqtics.co',10)")
      const cs=(await db.query('SELECT total,forms,avg_compliance::float AS avg FROM public.client_submission_stats WHERE client_id=$1',[c])).rows[0]
      assert.deepEqual(cs,{total:2,forms:2,avg:90},'an account counts its own subdomain, leaving out anyone@taqtics.co')
      assert.equal(await scalar('SELECT count(*)::int FROM public.client_submissions WHERE client_id=$1',[c]),3,'the list still shows the team submission')
      await db.query("INSERT INTO public.system_runs(job,ok,summary) VALUES ('store-counts',true,'ok')")
      await as('member'); assert.equal(await scalar('SELECT count(*)::int FROM public.system_runs'),1)
      await assert.rejects(db.query("INSERT INTO public.system_runs(job,ok) VALUES ('x',true)"),/permission denied/,'only the jobs write')
      await db.exec('RESET ROLE'); await db.query("UPDATE public.profiles SET role='visitor' WHERE id=$1",[ids.visitor]) // an earlier check promoted them
      await as('visitor'); assert.equal(await scalar('SELECT count(*)::int FROM public.system_runs'),0,'visitors do not see job health')
      await db.exec('RESET ROLE')
    })
    await test('an account links its Slack thread; replies there come back as notes, and only the Slack sync can say a note came from Slack',async()=>{
      await db.exec('RESET ROLE'); await db.query("SELECT set_config('request.jwt.claim.sub','',false)")
      const trial=await scalar("SELECT id FROM public.trial_accounts WHERE name='Solo trial'")
      await db.query("UPDATE public.profiles SET role='visitor' WHERE id=$1",[ids.visitor]) // an earlier check promoted them
      const link='https://taqtics.slack.com/archives/C0123ABCD/p1733312345678900'
      await as('visitor'); await assert.rejects(db.query('SELECT public.set_slack_thread($1,$2,$3)',['trial',trial,link]),/Only workspace members/)
      await as('member'); await db.query('SELECT public.set_slack_thread($1,$2,$3)',['trial',trial,link])
      assert.equal(await scalar('SELECT slack_thread_url FROM public.trial_accounts WHERE id=$1',[trial]),link)
      await assert.rejects(db.query('SELECT public.set_slack_thread($1,$2,$3)',['trial',trial,'https://evil.example/archives/C0123ABCD/p1733312345678900']),/trial_accounts_slack_thread_url/)
      await assert.rejects(db.query('SELECT public.set_slack_thread($1,$2,$3)',['client',trial,link]),/Account not found/)
      // A member's own note can't pose as a Slack reply.
      await db.query("INSERT INTO public.client_notes(trial_account_id,author_id,content,slack_message,slack_url) VALUES ($1,$2,'mine','C0123ABCD/1733312399.000100','https://taqtics.slack.com/archives/C0123ABCD/p1733312399000100')",[trial,ids.member])
      assert.deepEqual(Object.values((await db.query("SELECT slack_message,slack_url FROM public.client_notes WHERE content='mine'")).rows[0]),[null,null])
      // The Slack sync (no signed-in user) saves a reply, even from someone without a login, once per message.
      await db.exec('RESET ROLE'); await db.query("SELECT set_config('request.jwt.claim.sub','',false)")
      const reply="INSERT INTO public.client_notes(trial_account_id,author_id,author_name,content,is_personal,slack_message,created_at) VALUES ($1,NULL,'Riti (Slack)',$2,false,'C0123ABCD/1733312400.000200','2026-12-04T11:40:00Z')"
      await db.query(reply,[trial,'Client confirmed the store list'])
      await assert.rejects(db.query(reply,[trial,'again']),/client_notes_slack_message_key/,'a retried Slack event is saved once')
      assert.equal(await scalar("SELECT author_name FROM public.client_notes WHERE slack_message='C0123ABCD/1733312400.000200'"),'Riti (Slack)')
      await assert.rejects(db.query("INSERT INTO public.client_notes(trial_account_id,author_id,content) VALUES ($1,NULL,'orphan')",[trial]),/client_notes_author_or_slack/,'only a Slack reply may have no author')
      await as('visitor'); assert.equal(await scalar("SELECT count(*)::int FROM public.client_notes WHERE slack_message IS NOT NULL"),1,'the workspace reads Slack replies like any note')
      await db.exec('RESET ROLE')
    })
    await test('MCP tokens: members make and revoke their own, nobody reads hashes or anyone else\'s tokens',async()=>{
      await db.exec('RESET ROLE'); await db.query("UPDATE public.profiles SET role='visitor' WHERE id=$1",[ids.visitor])
      const hash=c=>c.repeat(64)
      await as('member'); await db.query("INSERT INTO public.mcp_tokens(name,token_hash,token_hint) VALUES ('Claude Code',$1,'abcd')",[hash('a')])
      assert.equal(await scalar('SELECT user_id FROM public.mcp_tokens'),ids.member,'the token belongs to whoever made it')
      await assert.rejects(db.query("INSERT INTO public.mcp_tokens(user_id,name,token_hash,token_hint) VALUES ($1,'x',$2,'abcd')",[ids.admin,hash('b')]),/permission denied/,'not for someone else')
      await assert.rejects(db.query('SELECT token_hash FROM public.mcp_tokens'),/permission denied/,'hashes are never read back')
      await as('other'); assert.equal(await scalar('SELECT count(*)::int FROM public.mcp_tokens'),0,'nobody sees another person\'s tokens')
      assert.equal((await db.query("UPDATE public.mcp_tokens SET revoked_at=now()")).rowCount,0,'or revokes them')
      await as('visitor'); await assert.rejects(db.query("INSERT INTO public.mcp_tokens(name,token_hash,token_hint) VALUES ('v',$1,'abcd')",[hash('c')]),/row-level security/,'visitors cannot make tokens')
      await as('member'); await assert.rejects(db.query("UPDATE public.mcp_tokens SET name='renamed'"),/permission denied/,'only revoking is allowed')
      assert.equal((await db.query("UPDATE public.mcp_tokens SET revoked_at=now()")).rowCount,1)
      await db.exec('RESET ROLE')
    })
    await test('removing a team member keeps the CSM records they entered',async()=>{
      await db.exec('RESET ROLE')
      ids.leaver='10000000-0000-4000-8000-0000000000aa'
      await db.query('INSERT INTO auth.users(id,email) VALUES ($1,$2)',[ids.leaver,'leaver@taqtics.co'])
      await db.query("INSERT INTO public.profiles(id,email,role) VALUES ($1,'leaver@taqtics.co','member') ON CONFLICT (id) DO UPDATE SET role='member'",[ids.leaver])
      await as('leaver')
      const account=await scalar("INSERT INTO public.csm_accounts(name) VALUES ('Keep me') RETURNING id")
      await as('member')
      await db.query("INSERT INTO public.csm_invoices(account_id,invoice_no,invoice_date,currency,amount) VALUES ($1,'INV-1','2026-12-01','INR',100)",[account])
      await as('admin'); assert.equal((await db.query('DELETE FROM public.profiles WHERE id=$1',[ids.leaver])).rowCount,1,'Team can still remove them')
      await db.exec('RESET ROLE')
      assert.equal(await scalar('SELECT count(*)::int FROM public.csm_accounts WHERE id=$1',[account]),1,'the account they entered stays')
      assert.equal(await scalar('SELECT created_by FROM public.csm_accounts WHERE id=$1',[account]),null)
      assert.equal(await scalar('SELECT created_by FROM public.csm_invoices WHERE account_id=$1',[account]),ids.member,'and so does what others added to it')
      // Every CSM table, including ones added later: a creator leaving must never delete rows.
      const rules=(await db.query("SELECT c.conrelid::regclass::text AS t, c.confdeltype::text AS rule, a.attnotnull FROM pg_constraint c JOIN pg_attribute a ON a.attrelid=c.conrelid AND a.attnum=c.conkey[1] WHERE c.contype='f' AND c.confrelid='public.profiles'::regclass AND a.attname='created_by' AND c.conrelid::regclass::text LIKE '%csm\\_%'")).rows
      assert.equal(rules.length,12,'eleven CSM tables plus csm_account_portals'); for (const r of rules) assert.deepEqual([r.rule,r.attnotnull],['n',false],r.t)
      await as('member'); await assert.rejects(db.query("INSERT INTO public.csm_accounts(name,created_by) VALUES ('No owner',NULL)"),/row-level security/,'new rows still record who entered them')
      await db.exec('RESET ROLE')
    })
  } finally { await db.close() }
  console.log(`\n${passed} backend regression checks passed.`)
}
main().catch(error => { console.error(error); process.exitCode=1 })
