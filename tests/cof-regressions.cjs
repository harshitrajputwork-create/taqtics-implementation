const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const { createHash } = require('node:crypto')
const { zipSync, strToU8 } = require('fflate')
const { jsPDF } = require('jspdf')
const root = path.resolve(__dirname, '..')
function loadTs(relative, overrides = {}, cache = new Map()) {
  const file = path.resolve(root, relative)
  if (cache.has(file)) return cache.get(file).exports
  const module = { exports: {} }; cache.set(file, module)
  const js = ts.transpileModule(fs.readFileSync(file, 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText
  function localRequire(name) {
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
const fixture = [
  ['ANNEXURE III'], ['PLATFORM CONFIGURATION & ONBOARDING SCOPE'], ['1. CLIENT & CONTACTS'],
  ['COF Reference','TQ-COF-TEST-001'], ['Client','Test Retail'], ['Client SPOC','Test Ops'], ['Taqtics Project Manager','Test PM'],
  ['2. ONBOARDING PERIOD'], ['Onboarding Period','45 days'], ['3. MODULES IN SCOPE'], ['#','Module','In Scope','Notes'],
  ['M-1','Tasks & Checklists','Yes','Daily checks'], ['M-2','Audits & Inspections','No',''], ['M-3','Issue Tracking','Yes','Maintenance'],
  ['M-8','Custom Product','Confirm','To confirm'], ['4. CONFIGURATION VOLUMES'], ['Item','Quantity','Notes'],
  ['Locations','25',''], ['Checklist Templates','Up to 20','Opening and closing'], ['Audit Templates','0',''], ['Issue Categories','Up to 10',''],
  ['Corporate User IDs','10',''], ['Location User IDs','25',''], ['BI Dashboards','0',''], ['AI Review Parameters','Up to 100','Images'],
  ['5. TRAINING'], ['Who will be trained','Store managers'], ['Number of batches','2'], ['Training language(s)','English'], ['Other',''],
  ['6. HOW ONBOARDING WORKS'], ['The quantities above are the agreed scope.'], ['ANNEXURE IV'], ['Do not include later annexures']
]
// Keep the short fixture above for one-page PDF geometry checks. Creation uses the complete clauses.
const workflowClauseRows = [
  ['1. The quantities above are the agreed scope. Additional items or quantities are handled through a Change Request (CRF) or Professional Services.'],
  ['2. The Client will share a SPOC, source material (SOPs, checklists, audit formats), user details, trainer nominations and device access when Taqtics asks for them.'],
  ["3. Taqtics configures everything the Client supplies. Anything not supplied by the end of the Onboarding Period is completed later under the Client's monthly Professional Support hours. This does not extend the Onboarding Period."],
  ['4. Not included: on-site visits, custom development, integrations, writing SOP or checklist content from scratch, hardware or network setup, and languages not listed above.'],
  ['5. At the end of the Onboarding Period, Taqtics shares a Go-Live Report summarising what was configured. The Subscription Term starts as set out in the COF.'],
  ['6. This document records scope only. It does not change the COF, MSA or Terms.'],
  ['7. SIGNATURES'],
]
const workflowFixture = fixture.flatMap(row => row[0] === '3. MODULES IN SCOPE'
  ? [['Start', 'Works begin on the day the onboarding fee is received'], row]
  : row[0] === 'The quantities above are the agreed scope.' ? workflowClauseRows : [row])
function fixtureDocx(rows = fixture) {
  const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const p = s => `<w:p><w:r><w:t>${escape(s)}</w:t></w:r></w:p>`
  const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${rows.map(r => r.length === 1 ? p(r[0]) : `<w:tbl><w:tr>${r.map(v => `<w:tc>${p(v)}</w:tc>`).join('')}</w:tr></w:tbl>`).join('')}</w:body></w:document>`
  return new File([zipSync({ 'word/document.xml': strToU8(xml) })], 'test-cof.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}
async function main() {
  const parser = loadTs('src/lib/cof-parser.ts')
  const plans = loadTs('src/lib/cof-plan.ts')
  const validation = loadTs('src/lib/cof-validation.ts')
  let passed = 0
  async function test(name, fn) { await fn(); console.log(`PASS ${name}`); passed++ }
  async function withNodeEnv(environment, fn) {
    const previous = process.env.NODE_ENV
    process.env.NODE_ENV = environment
    try { return await fn() } finally {
      if (previous === undefined) delete process.env.NODE_ENV
      else process.env.NODE_ENV = previous
    }
  }
  const parsed = parser.parseScopeLines(fixture.map(r => r.join('\t')))
  await test('scope annexure preserves quantities and stops before later annexures', () => {
    assert.equal(parsed.annexure, 'ANNEXURE III')
    assert.equal(parsed.scope.client.name, 'Test Retail')
    assert.equal(parsed.scope.implementationDays, 45)
    assert.equal(parsed.scope.volumes.find(v => v.key === 'checklistTemplates').quantity, 'Up to 20')
    assert.equal(parsed.scope.training.batches, '2')
    assert(!parsed.excerpt.includes('later annexures'))
  })
  await test('legacy Annexure II is recognised without parsing the change request annexure', () => {
    const old = fixture.map(r => r.join('\t')); old[0] = 'ANNEXURE II'
    assert.equal(parser.parseScopeLines(old).scope.reference, 'TQ-COF-TEST-001')
    assert.throws(() => parser.parseScopeLines(['ANNEXURE III', 'CHANGE REQUEST FORM']), /scope sheet was not found/)
  })
  await test('included products produce scoped tasks; No and Confirm do not configure products', () => {
    const plan = plans.buildScopePlan(parsed.scope)
    assert(plan.some(s => s.step_name === 'Configure Tasks & Checklists (Checklist Templates: Up to 20)' && s.description.includes('Up to 20')))
    assert(plan.some(s => s.step_name === 'Configure AI review parameters' && s.description.includes('Up to 100')))
    assert(!plan.some(s => /Configure Operational Audit|Configure Custom Product|Set up BI/.test(s.step_name)))
    assert.equal(plan.at(-1).ideated_day_range, 'D45')
  })
  await test('missing quantities remain unresolved and produce a confirmation task', () => {
    const scope = structuredClone(parsed.scope); scope.volumes.find(v => v.key === 'checklistTemplates').quantity = ''; scope.implementationDays = null
    const plan = plans.buildScopePlan(scope)
    assert(plan.some(s => s.step_name === 'Confirm pending scope details'))
    assert(plan.find(s => s.step_name === 'Configure Tasks & Checklists').description.includes('to confirm'))
  })
  await test('declared checklist, audit and training quantities remain visible across 30, 60 and 90 day plans', () => {
    const scope = structuredClone(parsed.scope)
    scope.modules.find(m => m.id === 'audits').inScope = 'yes'
    scope.modules.find(m => m.id === 'issues').inScope = 'no'
    scope.volumes.find(v => v.key === 'checklistTemplates').quantity = '2'
    scope.volumes.find(v => v.key === 'auditTemplates').quantity = '2'
    scope.training.batches = '3'
    for (const days of [30, 60, 90]) {
      scope.implementationDays = days
      const plan = plans.buildScopePlan(scope)
      const checklists = plan.filter(s => s.scope_item_ids.includes('module:tasks'))
      const audits = plan.filter(s => s.scope_item_ids.includes('module:audits'))
      const training = plan.filter(s => s.scope_item_ids.includes('training'))
      assert.equal(checklists.length, 1)
      assert.equal(checklists[0].step_name, 'Configure Tasks & Checklists (Checklist Templates: 2)')
      assert.equal(audits.length, 1)
      assert.equal(audits[0].step_name, 'Configure Operational Audit (Audit Templates: 2)')
      assert.equal(training.length, 1)
      assert.equal(training[0].step_name, 'Complete training (Batches: 3)')
      assert(!/sessions/i.test(training[0].description))
      for (const excluded of scope.modules.filter(m => m.inScope !== 'yes')) {
        assert(!plan.some(s => s.scope_item_ids.includes(`module:${excluded.id}`)))
      }
      assert.equal(plan.at(-1).ideated_day_range, `D${days}`)
      assert.match(plan[0].description, new RegExp(`${days}-day draft schedule`))
      for (const step of plan) {
        const [start, end = start] = step.ideated_day_range.match(/\d+/g).map(Number)
        assert(start >= 1 && end >= start && end <= days, `${step.step_name}: ${step.ideated_day_range}`)
      }
    }
  })
  await test('upper limits retain their qualifiers and unknown limits never become item or session counts', () => {
    const scope = structuredClone(parsed.scope)
    scope.volumes.find(v => v.key === 'checklistTemplates').quantity = 'Up to 2'
    scope.training.batches = 'Up to 3'
    let plan = plans.buildScopePlan(scope)
    assert.equal(plan.filter(s => s.scope_item_ids.includes('module:tasks')).length, 1)
    assert.equal(plan.find(s => s.scope_item_ids.includes('module:tasks')).step_name, 'Configure Tasks & Checklists (Checklist Templates: Up to 2)')
    assert.equal(plan.find(s => s.scope_item_ids.includes('training')).step_name, 'Complete training (Batches: Up to 3)')
    scope.volumes.find(v => v.key === 'checklistTemplates').quantity = 'To be confirmed'
    scope.training.batches = ''
    plan = plans.buildScopePlan(scope)
    assert.equal(plan.find(s => s.scope_item_ids.includes('module:tasks')).step_name, 'Configure Tasks & Checklists')
    assert.match(plan.find(s => s.scope_item_ids.includes('module:tasks')).description, /Checklist Templates: to confirm/)
    assert.equal(plan.find(s => s.scope_item_ids.includes('training')).step_name, 'Complete training')
    assert.match(plan.find(s => s.scope_item_ids.includes('training')).description, /Batches: to confirm/)
    assert(plan.some(s => s.step_name === 'Confirm pending scope details'))
  })
  await test('long qualified limits stay complete in descriptions without producing invalid task names', () => {
    const scope = structuredClone(parsed.scope)
    scope.modules[0].label = 'A'.repeat(120)
    scope.volumes.find(v => v.key === 'checklistTemplates').quantity = 'Up to 2 per region, only for the locations and workflows agreed in the signed scope sheet.'
    const plan = plans.buildScopePlan(scope)
    assert.doesNotThrow(() => validation.validateScopePlan(plan))
    assert.match(plan.find(s => s.scope_item_ids.includes('module:tasks')).description, /only for the locations and workflows agreed in the signed scope sheet\./)
  })
  await test('product order cannot change product identity; unknown products remain visible', () => {
    const lines = fixture.map(r => r.join('\t')).map(l => l.replace('M-2\tAudits & Inspections', 'M-2\tNoticeboard'))
    const scope = parser.parseScopeLines(lines).scope
    assert.equal(scope.modules[1].id, 'noticeboard')
    assert.equal(scope.modules[3].label, 'Custom Product')
  })
  await test('Word table cells and XML entities are read without rendering uploaded markup', async () => {
    const result = await parser.parseCofFile(fixtureDocx())
    assert.equal(result.scope.modules[0].label, 'Tasks & Checklists')
    assert.equal(result.source.sha256.length, 64)
    assert.equal(result.plan.at(-1).ideated_day_range, 'D45')
  })
  await test('crafted Word documents are rejected quickly instead of stalling extraction', async () => {
    const docx = xml => new File([zipSync({ 'word/document.xml': strToU8(xml) })], 'crafted.docx')
    const started = Date.now()
    for (const filler of ['<w:p>', '<w:p ', '<w:t>', '<w:tr><w:tc>']) {
      await assert.rejects(parser.parseCofFile(docx(`<w:document><w:body>${filler.repeat(Math.floor(3_500_000 / filler.length))}</w:body></w:document>`)))
    }
    assert.ok(Date.now() - started < 5000, `crafted documents took ${Date.now() - started} ms`)
    // A ZIP64 end record claiming a million entries in a file that holds one.
    const zip = zipSync({ 'word/document.xml': strToU8('<w:document/>') })
    const eocd = zip.length - 22
    const forged = new Uint8Array(zip.length + 76)
    forged.set(zip.subarray(0, eocd))
    forged.set(zip.subarray(eocd), eocd + 76)
    const view = new DataView(forged.buffer)
    view.setUint32(eocd, 0x06064b50, true)
    view.setUint32(eocd + 32, 1_000_000, true)
    view.setUint32(eocd + 48, view.getUint32(eocd + 76 + 16, true), true)
    view.setUint32(eocd + 56, 0x07064b50, true)
    view.setUint32(eocd + 64, eocd, true)
    await assert.rejects(parser.parseCofFile(new File([forged], 'forged.docx')), /too many parts/)
  })
  await test('self-closing Word paragraphs do not merge the text that follows', async () => {
    const rows = fixture.flatMap(row => row.length === 1 ? [row, ['']] : [row])
    const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const p = s => s ? `<w:p><w:r><w:t>${escape(s)}</w:t></w:r></w:p>` : '<w:p/>'
    const xml = `<w:document><w:body>${rows.map(r => r.length === 1 ? p(r[0]) : `<w:tbl><w:tr>${r.map(v => `<w:tc>${p(v)}</w:tc>`).join('')}</w:tr></w:tbl>`).join('')}</w:body></w:document>`
    const result = await parser.parseCofFile(new File([zipSync({ 'word/document.xml': strToU8(xml) })], 'empty-paragraphs.docx'))
    assert.equal(result.scope.modules[0].label, 'Tasks & Checklists')
    assert.equal(result.plan.at(-1).ideated_day_range, 'D45')
  })
  await test('PDF table columns are recovered from positioned text', async () => {
    const pdf = new jsPDF({ unit: 'pt' }); pdf.setFontSize(9)
    fixture.forEach((row, i) => row.forEach((cell, col) => pdf.text(cell, [30, 250, 350, 420][col], 30 + i * 20)))
    const result = await parser.parseCofFile(new File([pdf.output('arraybuffer')], 'test.pdf'))
    assert.equal(result.scope.client.name, 'Test Retail')
    assert.equal(result.scope.modules[0].inScope, 'yes')
    assert.equal(result.scope.volumes.find(v => v.key === 'checklistTemplates').quantity, 'Up to 20')
  })
  await test('file type, content and size are checked before extraction', async () => {
    await assert.rejects(parser.parseCofFile(new File(['fake'], 'fake.pdf')), /content does not match/)
    await assert.rejects(parser.parseCofFile(new File(['fake'], 'file.exe')), /PDF or Word/)
    await assert.rejects(parser.parseCofFile(new File([new Uint8Array(parser.MAX_COF_BYTES + 1)], 'large.pdf')), /8 MB/)
    const emptyPdf = new jsPDF(); await assert.rejects(parser.parseCofFile(new File([emptyPdf.output('arraybuffer')], 'scan.pdf')), /no readable text/)
  })
  await test('production upload limits leave multipart headroom while local parsing retains 8 MB', async () => {
    await withNodeEnv('production', () => {
      const upload = loadTs('src/lib/cof-upload.ts')
      assert.equal(upload.MAX_COF_UPLOAD_BYTES, 4 * 1024 * 1024)
      assert.doesNotThrow(() => upload.validateCofUploadSize({ size: upload.MAX_COF_UPLOAD_BYTES }))
      assert.throws(() => upload.validateCofUploadSize({ size: upload.MAX_COF_UPLOAD_BYTES + 1 }), /4 MB/)
      assert.throws(() => upload.validateCofUploadSize({ size: 0 }), /4 MB/)
    })
    await withNodeEnv('development', () => assert.equal(loadTs('src/lib/cof-upload.ts').MAX_COF_UPLOAD_BYTES, parser.MAX_COF_BYTES))
    assert.equal(parser.MAX_COF_BYTES, 8 * 1024 * 1024)
  })
  await test('production parse API rejects oversize headers and files before document extraction', async () => withNodeEnv('production', async () => {
    let parsedFiles = 0
    const route = loadTs('src/app/api/cof/parse/route.ts', {
      '@/lib/dev-mock': { IS_DEV_BYPASS: false },
      '@/lib/mutations': { requireMutation: async () => ({}) },
      '@/lib/cof-parser': { parseCofFile: async () => { parsedFiles++; return { scope: {}, plan: [] } } },
    })
    const headerRejection = await route.POST({
      headers: new Headers({ 'content-length': String(4 * 1024 * 1024 + 100_001) }),
      formData() { throw new Error('Oversize request must not be read') },
    })
    assert.equal(headerRejection.status, 413)
    for (const size of [4 * 1024 * 1024 + 1, 0, 4 * 1024 * 1024]) {
      const form = new FormData(); form.set('file', new File([new Uint8Array(size)], 'upload.pdf'))
      const response = await route.POST(new Request('https://implementation.example/api/cof/parse', { method: 'POST', body: form }))
      assert.equal(response.status, size === 0 ? 400 : size > 4 * 1024 * 1024 ? 413 : 200)
      if (!response.ok) assert.match((await response.json()).error, /4 MB/)
    }
    assert.equal(parsedFiles, 1)
    // A streamed body has no Content-Length header; the received bytes still count.
    const form = new FormData(); form.set('file', new File([new Uint8Array(5 * 1024 * 1024)], 'upload.pdf'))
    const encoded = new Response(form)
    const bytes = new Uint8Array(await encoded.arrayBuffer())
    let offset = 0
    const body = new ReadableStream({ pull(controller) {
      if (offset >= bytes.length) return controller.close()
      controller.enqueue(bytes.slice(offset, offset += 64 * 1024))
    } })
    const chunkedRequest = new Request('https://implementation.example/api/cof/parse', { method: 'POST', body, duplex: 'half', headers: { 'content-type': encoded.headers.get('content-type') } })
    assert.equal(chunkedRequest.headers.get('content-length'), null)
    assert.equal((await route.POST(chunkedRequest)).status, 413)
    assert.equal(parsedFiles, 1)
  }))
  await test('wrapped PDF cells preserve product identity and numeric quantity continuations', async () => {
    const wrapped = fixture.flatMap(row => row[0] === 'M-1' ? [['M-1', 'Tasks &', 'Yes', 'Daily checks'], ['', 'Checklists', '', '']] : row[0] === 'Checklist Templates' ? [['Checklist Templates', 'Up to', 'Opening and closing'], ['', '20', '']] : [row])
    const pdf = new jsPDF({ unit: 'pt' }); pdf.setFontSize(9)
    wrapped.forEach((row, i) => row.forEach((cell, col) => pdf.text(cell, [30, 250, 350, 420][col], 30 + i * 18)))
    const result = await parser.parseCofFile(new File([pdf.output('arraybuffer')], 'wrapped.pdf'))
    assert.equal(result.scope.modules[0].id, 'tasks')
    assert.equal(result.scope.modules[0].label, 'Tasks & Checklists')
    assert.equal(result.scope.volumes.find(v => v.key === 'checklistTemplates').quantity, 'Up to 20')
    assert(result.plan.find(s => s.scope_item_ids.includes('module:tasks')).description.includes('Up to 20'))
  })
  await test('review validation rejects invalid ranges, duplicate fields and unsafe links', () => {
    const scope = structuredClone(parsed.scope); scope.modules.push(scope.modules[0]); assert.throws(() => validation.validateScope(scope), /duplicate/)
    const unsafe = structuredClone(parsed.scope); unsafe.client.accountUrl = 'javascript:alert(1)'; assert.throws(() => validation.validateScope(unsafe), /https/)
    const plan = plans.buildScopePlan(parsed.scope); plan[0].ideated_day_range = 'D4-D2'; assert.throws(() => validation.validateScopePlan(plan), /Day range/)
  })
  await test('final creation requires COF review before database mutation', async () => {
    const action = loadTs('src/app/(app)/clients/new/actions.ts', { 'next/cache': { revalidatePath() {} }, '@/lib/mutations': { requireMutation: async () => ({ supabase: {rpc() { throw Error('RPC should not run') }}, user: {id:'member'}, role:'member' }), actionError: e => ({error:e.message}), requireSaved: r => r.data } })
    const result = await action.createClientAction(new FormData()); assert.match(result.error, /Review the COF/)
  })
  function actionHarness(response = { data:'created-client', error:null }) {
    const calls = [], revalidated = []
    const mutationHelpers = loadTs('src/lib/mutations.ts', { '@/lib/supabase/server': {} })
    const action = loadTs('src/app/(app)/clients/new/actions.ts', {
      'next/cache': { revalidatePath(value) { revalidated.push(value) } },
      '@/lib/mutations': { ...mutationHelpers, requireMutation: async () => ({
        supabase: { async rpc(name, args) { calls.push({name, args}); return response } },
        user:{id:'member'}, role:'member',
      }) },
    })
    return { action, calls, revalidated }
  }
  function reviewedForm(file = fixtureDocx(workflowFixture)) {
    const data = new FormData()
    const agreedScope = parser.parseScopeLines(workflowFixture.map(row => row.join('\t'))).scope
    agreedScope.modules = agreedScope.modules.map(module => module.inScope === 'confirm' ? { ...module, inScope:'no' } : module)
    for (const [key, value] of Object.entries({
      cof_reviewed:'true', cof_origin:'upload', name:'Reviewed Retail', owner_id:'member',
      cof_signed_confirmed:'true', cof_signed_on:'2026-10-01', cof_signer_name:'Client signer', cof_signed_document_url:'https://example.com/signed-cof.pdf',
      country:'Qatar', sales_spoc:'Current sales owner', account_url:'https://reviewed.example',
      kickoff_date:'2026-10-12', from_trial:'trial-account',
      cof_scope:JSON.stringify(agreedScope), cof_plan:JSON.stringify(plans.buildScopePlan(agreedScope)),
      cof_source:JSON.stringify({sha256:'forged',fileName:'forged.pdf',excerpt:'Forged source'}),
      cof_warnings:JSON.stringify(['A forged warning']),
    })) data.set(key,value)
    data.set('cof_file',file)
    data.append('weekly_offs','Saturday'); data.append('weekly_offs','Sunday')
    return data
  }
  await test('creation reparses actual file bytes and sends reviewed fields with server provenance to the COF RPC', async () => {
    const file=fixtureDocx(workflowFixture), data=reviewedForm(file), {action,calls,revalidated}=actionHarness()
    assert.deepEqual(await action.createClientAction(data),{id:'created-client'})
    assert.equal(calls.length,1); assert.equal(calls[0].name,'create_implementation_with_cof_workflow')
    const {client_fields:fields,from_trial:trial}=calls[0].args
    assert.equal(trial,'trial-account'); assert.equal(fields.country,'Qatar')
    assert.deepEqual(fields.cof_scope.scope.client,{name:'Reviewed Retail',country:'Qatar',accountUrl:'https://reviewed.example/',salesSpoc:'Current sales owner'})
    assert.equal(fields.cof_scope.source.sha256,createHash('sha256').update(new Uint8Array(await file.arrayBuffer())).digest('hex'))
    assert.equal(fields.cof_scope.source.fileName,'test-cof.docx')
    assert.equal(fields.cof_scope.source.agreement.confirmedBy,'member')
    assert.equal(fields.cof_scope.source.agreement.status,'signed')
    assert.equal(fields.cof_scope.source.agreement.method,'internal_review')
    assert.match(fields.cof_scope.source.excerpt,/TQ-COF-TEST-001/)
    assert(!fields.cof_scope.source.excerpt.includes('Forged'))
    assert(!fields.cof_scope.warnings.includes('A forged warning'))
    assert.deepEqual(fields.modules,['Tasks & Checklists','Issue Tracking'])
    assert.equal(fields.weekly_offs,'Saturday, Sunday')
    assert.equal(fields.kickoff_date,null)
    assert.equal(fields.cof_scope.scope.conditions.startOnFeeReceipt,true)
    assert.deepEqual(fields.scoped_steps,validation.validateScopePlan(JSON.parse(data.get('cof_plan'))))
    assert.deepEqual(revalidated,['/dashboard','/trial','/trial/trial-account'])
  })
  await test('creation rejects substituted file bytes even when the submitted review is valid', async () => {
    const {action,calls}=actionHarness()
    const result=await action.createClientAction(reviewedForm(new File(['not a document'],'changed.docx')))
    assert.match(result.error,/content does not match/); assert.equal(calls.length,0)
  })
  await test('production client creation rejects an oversize signed COF before parsing or saving', async () => withNodeEnv('production', async () => {
    const { action, calls } = actionHarness()
    const result = await action.createClientAction(reviewedForm(new File([new Uint8Array(4 * 1024 * 1024 + 1)], 'signed-cof.pdf')))
    assert.match(result.error, /4 MB/)
    assert.equal(calls.length, 0)
  }))
  await test('an older database cannot silently create the default plan for a COF import', async () => {
    const {action,calls,revalidated}=actionHarness({data:null,error:{code:'PGRST202',message:'Function was not found'}})
    const result=await action.createClientAction(reviewedForm())
    assert.match(result.error,/latest database migration/); assert.equal(result.id,undefined)
    assert.equal(calls.length,1); assert.equal(calls[0].name,'create_implementation_with_cof_workflow')
    assert.deepEqual(revalidated,[])
  })
  await test('duplicate import and empty RPC results cannot report a saved client', async () => {
    for (const response of [{data:null,error:{code:'P0001',message:'This COF document has already been imported.'}},{data:null,error:null}]) {
      const {action,revalidated}=actionHarness(response)
      const result=await action.createClientAction(reviewedForm())
      assert.equal(result.id,undefined); assert.ok(result.error)
      assert.deepEqual(revalidated,[])
    }
  })
  await test('uploaded source conditions replace browser-submitted rules before creation', async () => {
    const { parseCofConditions } = loadTs('src/lib/cof-conditions.ts')
    const data = reviewedForm(), reviewed = JSON.parse(data.get('cof_scope'))
    reviewed.conditions = parseCofConditions('')
    data.set('cof_scope', JSON.stringify(reviewed))
    const { action, calls } = actionHarness()
    assert.deepEqual(await action.createClientAction(data), { id: 'created-client' })
    const captured = calls[0].args.client_fields.cof_scope.scope.conditions
    assert.equal(captured.feeBeforeKickoff, true)
    assert.equal(captured.goLiveReportRequired, true)
    assert.equal(captured.dependencies.length, 5)
    assert.match(captured.clauses.fee, /fee is received/)
  })
  await test('creation leaves kickoff pending until fee receipt and ignores forged receipt fields', async () => {
    const data = reviewedForm()
    data.set('kickoff_date', '2020-01-01')
    data.set('fee_received_on', '2020-01-01')
    data.set('fee_reference', 'unverified browser input')
    const { action, calls } = actionHarness()
    assert.deepEqual(await action.createClientAction(data), { id: 'created-client' })
    const fields = calls[0].args.client_fields
    assert.equal(fields.kickoff_date, null)
    assert.equal(fields.fee_received_on, undefined)
    assert.equal(fields.fee_reference, undefined)
  })
  await test('review cannot remove report tasks or dependency references from the agreed plan', async () => {
    for (const corrupt of [
      plan => plan.filter(step => !step.scope_item_ids.includes('go-live-report')),
      plan => { plan[0].scope_item_ids = plan[0].scope_item_ids.filter(id => !id.startsWith('dependency:')); return plan },
      plan => { plan.find(step => step.scope_item_ids.includes('module:tasks')).scope_item_ids = ['module:tasks']; return plan },
    ]) {
      const data = reviewedForm(); data.set('cof_plan', JSON.stringify(corrupt(JSON.parse(data.get('cof_plan')))))
      const { action, calls } = actionHarness()
      assert.match((await action.createClientAction(data)).error, /Required scope tasks and dependencies/)
      assert.equal(calls.length, 0)
    }
  })
  await test('plan dates cannot extend beyond the duration agreed in the COF', async () => {
    const data = reviewedForm(), plan = JSON.parse(data.get('cof_plan'))
    plan.at(-1).ideated_day_range = 'D46'; data.set('cof_plan', JSON.stringify(plan))
    const { action, calls } = actionHarness()
    assert.match((await action.createClientAction(data)).error, /within the signed COF period/)
    assert.equal(calls.length, 0)
  })
  await test('unsupported uploaded terms cannot be overridden by a supported browser scope', async () => {
    const amended = workflowFixture.map(row => row.map(cell => cell.replace('This does not extend the Onboarding Period.', 'This extends the Onboarding Period.')))
    for (const file of [fixtureDocx(), fixtureDocx(amended)]) {
      const { action, calls } = actionHarness()
      const result = await action.createClientAction(reviewedForm(file))
      assert.match(result.error, /Creation is blocked/)
      assert.equal(calls.length, 0)
    }
  })
  console.log(`${passed} COF regression checks passed.`)
}
module.exports = { loadTs, fixtureDocx, fixture, workflowFixture }
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1 })
