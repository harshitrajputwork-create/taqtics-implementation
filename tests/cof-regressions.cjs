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
const clauseRows = [
  ['4. How Onboarding Works'],
  ['1. The quantities above are the agreed scope. Additional items or quantities are handled through a Change Request (CRF) or Professional Services.'],
  ['2. The Client will share a SPOC, source material (SOPs, checklists, audit formats), user details, trainer nominations and device access when Taqtics asks for them.'],
  ["3. Taqtics configures everything the Client supplies. Anything not supplied by the end of the Onboarding Period is completed later under the Client's monthly Professional Support hours. This does not extend the Onboarding Period."],
  ['4. Not included: on-site visits, custom development, integrations, writing SOP or checklist content from scratch, hardware or network setup, and languages not listed above.'],
  ['5. At the end of the Onboarding Period, Taqtics shares a Go-Live Report summarising what was configured. The Subscription Term starts as set out in the COF.'],
  ['6. This document records scope only. It does not change the COF, MSA or Terms.'],
  ['5. Signatures'],
]
// The current scope sheet: one table grouped as General, Modules, Product add-ons and Platform add-ons.
const scopeRows = [
  ['ANNEXURE II'], ['PLATFORM CONFIGURATION & ONBOARDING SCOPE'], ['1. Client & Contacts'],
  ['COF Reference','TQ-COF-TEST-001'], ['Client','Test Retail'], ['Client SPOC','Test Ops'], ['Taqtics Project Manager','Test PM'],
  ['2. Onboarding Period'], ['Onboarding Period','45 days'], ['Start','Works begin on the day the onboarding fee is received'],
  ['3. Modules, Features & Add-ons in Scope'], ['#','Module / feature / add-ons','In Scope','Quantity'],
  ['General'], ['1','Locations','Yes','25'], ['2','Location User IDs','Yes','50'], ['3','Corporate User IDs','Yes','10'], ['4','Workflows','No','—'],
  ['Modules'], ['5','Tasks & Checklists','Yes','Up to 20'], ['6','Issue Tracking','Yes','—'], ['7','Operational Audit','No','—'],
  ['Product add-ons'], ['8','AI Image Review','Yes','Up to 100'],
  ['Platform add-ons'], ['9','Custom BI Dashboards','Yes','2'],
]
const fixture = [...scopeRows, ...clauseRows, ['ANNEXURE III'], ['Do not include later annexures']]
// One-page PDF layout checks use the table without the long clauses.
const shortFixture = [...scopeRows, ['4. How Onboarding Works'], ['ANNEXURE III'], ['Do not include later annexures']]
const workflowFixture = fixture
function fixtureDocx(rows = fixture) {
  const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const p = s => `<w:p><w:r><w:t>${escape(s)}</w:t></w:r></w:p>`
  const xml = `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${rows.map(r => r.length === 1 ? p(r[0]) : `<w:tbl><w:tr>${r.map(v => `<w:tc>${p(v)}</w:tc>`).join('')}</w:tr></w:tbl>`).join('')}</w:body></w:document>`
  return new File([zipSync({ 'word/document.xml': strToU8(xml) })], 'test-cof.docx', { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' })
}
function fixturePdf(rows, spacing = 18) {
  const pdf = new jsPDF({ unit: 'pt' }); pdf.setFontSize(9)
  rows.forEach((row, i) => row.forEach((cell, col) => pdf.text(cell, (row.length === 2 ? [30, 250] : [30, 60, 300, 380])[col], 30 + i * spacing)))
  return new File([pdf.output('arraybuffer')], 'test.pdf')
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
  const item = (scope, id) => scope.items.find(row => row.id === id)
  await test('scope sheet rows keep their group, In Scope answer and quantity, and stop before later annexures', () => {
    assert.equal(parsed.annexure, 'ANNEXURE II')
    assert.equal(parsed.scope.version, 2)
    assert.equal(parsed.scope.client.name, 'Test Retail')
    assert.equal(parsed.scope.reference, 'TQ-COF-TEST-001')
    assert.equal(parsed.scope.implementationDays, 45)
    assert.deepEqual(parsed.scope.contacts, { clientSpoc: 'Test Ops', projectManager: 'Test PM' })
    assert.deepEqual(parsed.scope.items.map(row => [row.group, row.id, row.included, row.quantity]), [
      ['general', 'locations', true, '25'], ['general', 'location-user-ids', true, '50'], ['general', 'corporate-user-ids', true, '10'], ['general', 'workflows', false, ''],
      ['modules', 'tasks-and-checklists', true, 'Up to 20'], ['modules', 'issue-tracking', true, ''], ['modules', 'operational-audit', false, ''],
      ['product_addons', 'ai-image-review', true, 'Up to 100'], ['platform_addons', 'custom-bi-dashboards', true, '2'],
    ])
    assert(!parsed.excerpt.includes('later annexures'))
    assert.deepEqual(parsed.warnings, [])
  })
  await test('all six onboarding clauses are recognised from sections 4 and 5', () => {
    const conditions = parsed.scope.conditions
    assert.equal(conditions.feeBeforeKickoff && conditions.startOnFeeReceipt && conditions.goLiveReportRequired, true)
    assert.equal(conditions.dependencies.length, 5)
    assert.equal(conditions.exclusions.length, 6)
    assert.equal(conditions.lateSubmissionPolicy, 'professional_support_no_extension')
  })
  await test('the country is read from the Part A registered address', () => {
    const lines = ['Part A – Client Details', 'Registered Address\t12 Marine Drive, Mumbai, India', 'Part B – Taqtics', ...fixture.map(r => r.join('\t'))]
    assert.equal(parser.parseScopeLines(lines).scope.client.country, 'India')
  })
  await test('a COF without the scope sheet or its table is rejected with a clear message', () => {
    assert.throws(() => parser.parseScopeLines(['ANNEXURE III', 'CHANGE REQUEST FORM']), /scope sheet was not found/)
    assert.throws(() => parser.parseScopeLines(['PLATFORM CONFIGURATION & ONBOARDING SCOPE', '3. MODULES IN SCOPE', 'M-1\tTasks\tYes']), /Modules, Features & Add-ons in Scope/)
  })
  await test('unclear In Scope answers are flagged and treated as not included', () => {
    const lines = fixture.map(r => r.join('\t')).map(l => l.replace('6\tIssue Tracking\tYes', '6\tIssue Tracking\tConfirm'))
    const result = parser.parseScopeLines(lines)
    assert.equal(item(result.scope, 'issue-tracking').included, false)
    assert(result.warnings.some(w => /Issue Tracking: the COF shows “Confirm”/.test(w)))
  })
  await test('phased COFs import as one onboarding: the Phase column and its wrapped cells are ignored', () => {
    const lines = fixture.flatMap(r => r[0] === '#' ? [[...r, 'Phase']] : r[0] === '1' ? [[...r, 'Phase 1: 10'], ['Phase 2: 15']] : /^\d+$/.test(r[0]) ? [[...r, 'Phase 1']] : [r]).map(r => r.join('\t'))
    const result = parser.parseScopeLines(lines)
    assert.deepEqual(result.scope.items.map(row => row.quantity), parsed.scope.items.map(row => row.quantity))
    assert(result.warnings.some(w => /phased roll-out/.test(w)))
  })
  await test('a blank Customer Platform URL (underscores to fill in) stays empty', () => {
    const lines = fixture.map(r => r.join('	'))
    assert.equal(parser.parseScopeLines([...lines, 'Customer Platform URL	https://_______________.taqtics.co/']).scope.client.accountUrl, '')
    assert.equal(parser.parseScopeLines([...lines, 'Customer Platform URL	https://fnfarena.taqtics.co/']).scope.client.accountUrl, 'https://fnfarena.taqtics.co/')
  })
  await test('e-signature page footers and the audit certificate are not read as COF text', () => {
    const footer = 'Sign Swiftly · Record SS-8A5C-8947-2FD1 · Page 8 of 9'
    const lines = fixture.map(r => r.join('\t')).map(l => l.replace('6\tIssue Tracking\tYes', `6\tIssue Tracking ${footer}\tYes`))
    const result = parser.parseScopeLines([...lines, footer, 'CERTIFICATE OF COMPLETION', 'Electronic signature audit record generated by Sign Swiftly', 'Status: completed'])
    assert.deepEqual(result.scope.items.map(row => row.label), parsed.scope.items.map(row => row.label))
    assert.equal(item(result.scope, 'issue-tracking').included, true)
    assert.equal(result.excerpt, parsed.excerpt)
  })
  await test('a table split across pages keeps every row after the repeated heading', () => {
    const lines = fixture.flatMap(r => r[0] === 'Modules' ? [['3. Modules, Features & Add-ons in Scope'], ['#','Module / feature / add-ons','In Scope','Quantity'], r] : [r]).map(r => r.join('\t'))
    assert.equal(parser.parseScopeLines(lines).scope.items.length, 9)
  })
  await test('the plan has one task per in-scope row and none for rows that are not in scope', () => {
    for (const days of [30, 45, 60, 90]) {
      const scope = { ...structuredClone(parsed.scope), implementationDays: days }
      const plan = plans.buildScopePlan(scope)
      for (const row of scope.items) {
        const tasks = plan.filter(step => step.scope_item_ids.includes(`item:${row.id}`))
        assert.equal(tasks.length, row.included ? 1 : 0, `${row.label} at ${days} days`)
      }
      assert.deepEqual(plan.find(step => step.step_name === 'Set up locations and users').scope_item_ids, ['item:locations', 'item:location-user-ids', 'item:corporate-user-ids'])
      assert(plan.some(step => step.step_name === 'Configure Tasks & Checklists (Up to 20)'))
      assert(plan.some(step => step.step_name === 'Set up Custom BI Dashboards (2)'))
      for (const ref of ['kickoff', 'client-inputs', 'training', 'validation', 'rollout', 'go-live-report', 'handover']) assert.equal(plan.filter(step => step.scope_item_ids.includes(ref)).length, 1, ref)
      assert.equal(plan.at(-1).ideated_day_range, `D${days}`)
      for (const step of plan) {
        const [start, end = start] = step.ideated_day_range.match(/\d+/g).map(Number)
        assert(start >= 1 && end >= start && end <= days, `${step.step_name}: ${step.ideated_day_range}`)
      }
      assert.doesNotThrow(() => validation.validateScopePlan(plan))
    }
  })
  await test('long row names still produce valid task names', () => {
    const scope = structuredClone(parsed.scope)
    item(scope, 'ai-image-review').label = 'A'.repeat(160)
    item(scope, 'ai-image-review').quantity = 'Up to 100 images per location per month, reviewed against the agreed standards'
    assert.doesNotThrow(() => validation.validateScopePlan(plans.buildScopePlan(scope)))
  })
  await test('Word table cells and XML entities are read without rendering uploaded markup', async () => {
    const result = await parser.parseCofFile(fixtureDocx())
    assert.equal(item(result.scope, 'tasks-and-checklists').label, 'Tasks & Checklists')
    assert.equal(result.scope.conditions.dependencies.length, 5)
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
  await test('ZIP bombs: duplicated directory entries and understated sizes are rejected before full inflate', async () => {
    // Copies the central directory record of word/document.xml, optionally with a forged size.
    function forge(xml, copies, declaredSize) {
      const zip = zipSync({ 'word/document.xml': strToU8(xml) })
      const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength)
      const eocd = zip.length - 22, cdStart = view.getUint32(eocd + 16, true), cdSize = view.getUint32(eocd + 12, true)
      const record = zip.slice(cdStart, cdStart + cdSize)
      if (declaredSize !== undefined) new DataView(record.buffer).setUint32(24, declaredSize, true)
      const out = new Uint8Array(cdStart + cdSize * copies + 22)
      out.set(zip.subarray(0, cdStart))
      for (let i = 0; i < copies; i++) out.set(record, cdStart + i * cdSize)
      out.set(zip.subarray(eocd), cdStart + cdSize * copies)
      const end = new DataView(out.buffer, out.length - 22)
      end.setUint16(8, copies, true); end.setUint16(10, copies, true); end.setUint32(12, cdSize * copies, true)
      return new File([out], 'bomb.docx')
    }
    const started = Date.now()
    await assert.rejects(parser.parseCofFile(forge('<w:document/>', 1500)), /unsupported format/)
    await assert.rejects(parser.parseCofFile(forge(`<w:document>${' '.repeat(20_000_000)}</w:document>`, 1, 1)), /too large/)
    assert.ok(Date.now() - started < 3000, `ZIP bombs took ${Date.now() - started} ms`)
  })
  await test('hostile long lines (whitespace runs, embedded line breaks, long tokens) parse in well under a second', async () => {
    const pad = ' '.repeat(200_000)
    const started = Date.now()
    // Unbounded lines straight into the line parsers.
    assert.throws(() => parser.parseScopeLines([`configuration${pad}x`]), /scope sheet was not found/)
    const raw = [...fixture.map(r => r.join('\t')), `Customer Platform URL${pad}x\nx`, `Sales Executive${pad}:${pad}x\ny`, 'Authorised Point of Contact\tTest Ops', `Email\t${'a'.repeat(200_000)}`]
    parser.parseScopeLines(raw)
    assert.equal(parser.parseClientContact(raw, '').email, '')
    // The same through a Word upload, where every line is bounded first.
    const result = await parser.parseCofFile(fixtureDocx([[`configuration${pad}x`], ...fixture, [`Sales Executive${pad}Jane Doe`], [`Customer Platform URL${pad}x\nx`], ['Authorised Point of Contact', 'Test Ops'], ['Email', `${'a'.repeat(1_500)} ops@test.example`]]))
    assert.equal(result.scope.client.salesSpoc, 'Jane Doe')
    assert.equal(result.contact.email, 'ops@test.example')
    assert.ok(Date.now() - started < 1000, `hostile lines took ${Date.now() - started} ms`)
  })
  await test('self-closing Word paragraphs do not merge the text that follows', async () => {
    const rows = fixture.flatMap(row => row.length === 1 ? [row, ['']] : [row])
    const escape = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const p = s => s ? `<w:p><w:r><w:t>${escape(s)}</w:t></w:r></w:p>` : '<w:p/>'
    const xml = `<w:document><w:body>${rows.map(r => r.length === 1 ? p(r[0]) : `<w:tbl><w:tr>${r.map(v => `<w:tc>${p(v)}</w:tc>`).join('')}</w:tr></w:tbl>`).join('')}</w:body></w:document>`
    const result = await parser.parseCofFile(new File([zipSync({ 'word/document.xml': strToU8(xml) })], 'empty-paragraphs.docx'))
    assert.equal(result.scope.items.length, 9)
    assert.equal(result.plan.at(-1).ideated_day_range, 'D45')
  })
  await test('PDF table columns and group headings are recovered from positioned text', async () => {
    const result = await parser.parseCofFile(fixturePdf(shortFixture))
    assert.equal(result.scope.client.name, 'Test Retail')
    assert.deepEqual(result.scope.items.map(row => [row.group, row.label, row.included, row.quantity]), parsed.scope.items.map(row => [row.group, row.label, row.included, row.quantity]))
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
  await test('wrapped PDF cells keep the row name and quantity together', async () => {
    const wrapped = shortFixture.flatMap(row => row[1] === 'Tasks & Checklists' ? [['5', 'Tasks &', 'Yes', 'Up to'], ['', 'Checklists', '', '20']] : [row])
    const result = await parser.parseCofFile(fixturePdf(wrapped))
    const tasks = item(result.scope, 'tasks-and-checklists')
    assert.equal(tasks.label, 'Tasks & Checklists')
    assert.equal(tasks.quantity, 'Up to 20')
    assert.equal(tasks.group, 'modules')
    assert(result.plan.some(step => step.step_name === 'Configure Tasks & Checklists (Up to 20)'))
  })
  await test('review validation rejects old formats, duplicate rows, unknown groups, invalid ranges and unsafe links', () => {
    const duplicate = structuredClone(parsed.scope); duplicate.items.push(duplicate.items[0]); assert.throws(() => validation.validateScope(duplicate), /duplicate/)
    const group = structuredClone(parsed.scope); group.items[0].group = 'training'; assert.throws(() => validation.validateScope(group), /scope group/)
    const old = structuredClone(parsed.scope); old.version = 1; assert.throws(() => validation.validateScope(old), /not supported/)
    const unsafe = structuredClone(parsed.scope); unsafe.client.accountUrl = 'javascript:alert(1)'; assert.throws(() => validation.validateScope(unsafe), /https/)
    const plan = plans.buildScopePlan(parsed.scope); plan[0].ideated_day_range = 'D4-D2'; assert.throws(() => validation.validateScopePlan(plan), /Day range/)
  })
  await test('final creation requires COF review before database mutation', async () => {
    const action = loadTs('src/app/(app)/clients/new/actions.ts', { 'next/cache': { revalidatePath() {} }, '@/lib/mutations': { requireMutation: async () => ({ supabase: {rpc() { throw Error('RPC should not run') }}, user: {id:'member'}, role:'member' }), actionError: e => ({error:e.message}), requireSaved: r => r.data } })
    const result = await action.createClientAction(new FormData()); assert.match(result.error, /Review the COF/)
  })
  function actionHarness(response = { data:'00000000-0000-4000-8000-000000000001', error:null }) {
    const calls = [], revalidated = [], uploads = [], inserts = []
    const mutationHelpers = loadTs('src/lib/mutations.ts', { '@/lib/supabase/server': {} })
    const action = loadTs('src/app/(app)/clients/new/actions.ts', {
      'next/cache': { revalidatePath(value) { revalidated.push(value) } },
      '@/lib/mutations': { ...mutationHelpers, requireMutation: async () => ({
        supabase: { async rpc(name, args) { calls.push({name, args}); return response },
          from(table) { return { async insert(row) { inserts.push({ table, row }); return { error: null } } } } },
        user:{id:'member'}, role:'member',
      }) },
      '@/lib/supabase/admin': { createAdminClient: () => ({ storage: { from(bucket) { return { async upload(path, body, options) { uploads.push({ bucket, path, type: options.contentType, size: body.size }); return { error: null } } } } } }) },
    })
    return { action, calls, revalidated, uploads, inserts }
  }
  function reviewedForm(file = fixtureDocx()) {
    const data = new FormData()
    const agreedScope = parser.parseScopeLines(fixture.map(row => row.join('\t'))).scope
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
    // Browser-supplied values for derived fields must be ignored.
    data.set('ticket_size','Small'); data.set('tz_offset','Same as IST'); data.append('weekly_offs','Saturday')
    return data
  }
  await test('the client contact comes from the scope sheet, with the phone from Part A', async () => {
    const lines = ['Part A – Client Details', 'Authorised Point of Contact\tAnanya Rao', 'Contact Number\t+91 98450 12345', 'Email\tananya.rao@brewline.example',
      'Part B – Taqtics', 'Authorised Point of Contact\tPavan Sumanth', 'Contact Number\t(+91) 96061-20442']
    assert.deepEqual(parser.parseClientContact(lines, 'Ananya Rao, Head of Operations, ananya.rao@brewline.example'),
      { name: 'Ananya Rao', department: 'Head of Operations', email: 'ananya.rao@brewline.example', phone: '+91 98450 12345' })
    assert.deepEqual(parser.parseClientContact(lines, ''), { name: 'Ananya Rao', department: '', email: 'ananya.rao@brewline.example', phone: '+91 98450 12345' }, 'without a SPOC row, Part A (the client) is used, never Part B')
    assert.equal(parser.parseClientContact(lines, 'Rahul Mehta, IT').phone, '', 'a different Part A contact does not lend its phone')
    assert.equal(parser.parseClientContact([], ''), null)
    const contacts = loadTs('src/lib/contacts.ts')
    assert.equal(contacts.contactFields({ name: 'A', phone: '(+91) 96061-20442' }).phone, '(+91) 96061-20442')
    assert.throws(() => contacts.contactFields({ name: 'A', phone: 'call me' }), /phone number/)
  })
  await test('creation reparses actual file bytes and sends reviewed fields with server provenance to the COF RPC', async () => {
    const file=fixtureDocx(), data=reviewedForm(file), {action,calls,revalidated,uploads,inserts}=actionHarness()
    data.set('spoc_name',' Ananya Rao '); data.set('spoc_department','Head of Operations'); data.set('spoc_email','ananya@client.example'); data.set('spoc_phone','+91 98450 12345')
    assert.deepEqual(await action.createClientAction(data),{id:'00000000-0000-4000-8000-000000000001'})
    assert.deepEqual(inserts,[{table:'client_spocs',row:{client_id:'00000000-0000-4000-8000-000000000001',name:'Ananya Rao',department:'Head of Operations',email:'ananya@client.example',phone:'+91 98450 12345',notes:null,sort_order:1}}])
    assert.deepEqual(uploads,[{bucket:'signed-cofs',path:`00000000-0000-4000-8000-000000000001/${calls[0].args.client_fields.cof_scope.source.sha256}.docx`,type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',size:file.size}])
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
    assert.equal(fields.ticket_size,'Medium', 'ticket size follows the 25 locations in scope')
    assert.equal(fields.tz_offset,undefined, 'no timezone field is stored; the country shows its local time')
    assert.equal(fields.weekly_offs,undefined)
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
    assert.match(result.error,/Apply the latest migration/); assert.equal(result.id,undefined)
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
    assert.deepEqual(await action.createClientAction(data), { id: '00000000-0000-4000-8000-000000000001' })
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
    assert.deepEqual(await action.createClientAction(data), { id: '00000000-0000-4000-8000-000000000001' })
    const fields = calls[0].args.client_fields
    assert.equal(fields.kickoff_date, null)
    assert.equal(fields.fee_received_on, undefined)
    assert.equal(fields.fee_reference, undefined)
  })
  await test('the reviewed plan cannot drop the Go-Live Report or the task for an in-scope row', async () => {
    for (const corrupt of [
      plan => plan.filter(step => !step.scope_item_ids.includes('go-live-report')),
      plan => plan.filter(step => !step.scope_item_ids.includes('item:tasks-and-checklists')),
      plan => { plan.find(step => step.scope_item_ids.includes('item:ai-image-review')).scope_item_ids = ['item:workflows']; return plan },
    ]) {
      const data = reviewedForm(); data.set('cof_plan', JSON.stringify(corrupt(JSON.parse(data.get('cof_plan')))))
      const { action, calls } = actionHarness()
      assert.match((await action.createClientAction(data)).error, /Keep a task for every in-scope row|Task links to the scope cannot be changed/)
      assert.equal(calls.length, 0)
    }
  })
  await test('the reviewed plan can drop optional tasks and add internal ones', async () => {
    const data = reviewedForm()
    const plan = JSON.parse(data.get('cof_plan')).filter(step => !step.scope_item_ids.includes('validation'))
    plan.push({ step_name: 'Internal dry run', description: '', ideated_day_range: 'D4–D6', step_order: plan.length + 1, scope_item_ids: [] })
    data.set('cof_plan', JSON.stringify(plan))
    const { action, calls } = actionHarness()
    assert.deepEqual(await action.createClientAction(data), { id: '00000000-0000-4000-8000-000000000001' })
    const saved = calls[0].args.client_fields.scoped_steps
    assert.equal(saved.at(-1).step_name, 'Internal dry run')
    assert(!saved.some(step => step.scope_item_ids.includes('validation')))
  })
  await test('plan dates cannot extend beyond the onboarding period', async () => {
    const data = reviewedForm(), plan = JSON.parse(data.get('cof_plan'))
    plan.at(-1).ideated_day_range = 'D46'; data.set('cof_plan', JSON.stringify(plan))
    const { action, calls } = actionHarness()
    assert.match((await action.createClientAction(data)).error, /within the onboarding period/)
    assert.equal(calls.length, 0)
  })
  await test('unsupported or missing onboarding clauses block creation', async () => {
    const amended = fixture.map(row => row.map(cell => cell.replace('This does not extend the Onboarding Period.', 'This extends the Onboarding Period.')))
    for (const file of [fixtureDocx(shortFixture), fixtureDocx(amended)]) {
      const { action, calls } = actionHarness()
      const result = await action.createClientAction(reviewedForm(file))
      assert.match(result.error, /Creation is blocked/)
      assert.equal(calls.length, 0)
    }
  })
  console.log(`${passed} COF regression checks passed.`)
}
module.exports = { loadTs, fixtureDocx, fixture, shortFixture, workflowFixture }
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1 })
