const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const ts = require('typescript')
const root = path.resolve(__dirname, '..')
function loadTs(relative, cache = new Map()) {
  const file = path.resolve(root, relative)
  if (cache.has(file)) return cache.get(file).exports
  const module = { exports:{} }; cache.set(file,module)
  const js = ts.transpileModule(fs.readFileSync(file,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText
  function localRequire(name) {
    if (name.startsWith('@/') || name.startsWith('.')) {
      let dep = name.startsWith('@/') ? path.join(root,'src',name.slice(2)) : path.resolve(path.dirname(file),name)
      if (!path.extname(dep)) dep += '.ts'
      return loadTs(path.relative(root,dep),cache)
    }
    return require(name)
  }
  vm.runInThisContext(`(function(require,module,exports){${js}\n})`,{filename:file})(localRequire,module,module.exports)
  return module.exports
}
const { validateAgreedScope, validateSignedCofAgreement } = loadTs('src/lib/cof-agreement.ts')
const { buildScopePlan, scopeWarnings } = loadTs('src/lib/cof-plan.ts')
const { parseCofConditions } = loadTs('src/lib/cof-conditions.ts')
const { workflowFixture } = require('./cof-regressions.cjs')
let passed=0
function test(name,fn) { fn(); passed++; console.log(`PASS ${name}`) }
const now = new Date('2026-10-10T12:00:00.000Z')
function form() {
  const result = new FormData()
  for (const [key,value] of Object.entries({cof_origin:'upload',cof_signed_confirmed:'true',cof_signed_on:'2026-10-10',cof_signer_name:'Client signer',cof_signed_document_url:'https://example.com/signed.pdf',confirmedBy:'forged-user',confirmedAt:'2000-01-01'})) result.set(key,value)
  return result
}
function scope() { return { version:1,reference:'COF-001',client:{name:'Client',country:'India',accountUrl:'',salesSpoc:''},implementationDays:30,contacts:{clientSpoc:'Client lead',projectManager:'Project lead'},modules:[{id:'tasks',label:'Tasks & Checklists',inScope:'yes',notes:''},{id:'audits',label:'Operational Audit',inScope:'no',notes:''},{id:'other',label:'Other Module / Product',inScope:'confirm',notes:''}],volumes:[{key:'checklistTemplates',label:'Checklist Templates',quantity:'Up to 2',notes:''},{key:'auditTemplates',label:'Audit Templates',quantity:'0',notes:''}],training:{audience:'Store managers',batches:'3',languages:'English',notes:''},conditions:parseCofConditions(workflowFixture.map(row => row.join('\t')).join('\n')) } }
test('signed agreement derives reviewer and confirmation time from the server',()=>{
  assert.deepEqual(validateSignedCofAgreement(form(),'actual-user',now),{status:'signed',signedOn:'2026-10-10',signerName:'Client signer',documentUrl:'https://example.com/signed.pdf',confirmedBy:'actual-user',confirmedAt:now.toISOString(),method:'internal_review'})
})
test('Proposal draft and missing confirmation cannot pass signed review',()=>{
  const draft=form(); draft.set('cof_origin','proposal'); assert.throws(()=>validateSignedCofAgreement(draft,'user',now),/Upload the signed COF/)
  const unsigned=form(); unsigned.delete('cof_signed_confirmed'); assert.throws(()=>validateSignedCofAgreement(unsigned,'user',now),/Confirm/)
})
test('signing date rejects future and rolled-over calendar dates',()=>{
  for (const date of ['2026-10-11','2026-02-30','10-10-2026','']) { const data=form(); data.set('cof_signed_on',date); assert.throws(()=>validateSignedCofAgreement(data,'user',now)) }
  const data=form(); data.set('cof_signed_on','2024-02-29'); assert.equal(validateSignedCofAgreement(data,'user',now).signedOn,'2024-02-29')
})
test('signed copy reference requires HTTPS and rejects credentials or malformed links',()=>{
  for (const value of ['', 'http://example.com', 'javascript:alert(1)', 'https://user:pass@example.com/file.pdf', 'https://example.com/a b', 'https:\\example.com', 'not a url']) { const data=form(); data.set('cof_signed_document_url',value); assert.throws(()=>validateSignedCofAgreement(data,'user',now)) }
  for (const value of ['', ' '.repeat(10), 'x'.repeat(201)]) { const data=form(); data.set('cof_signer_name',value); assert.throws(()=>validateSignedCofAgreement(data,'user',now)) }
})
test('agreed scope requires reference, duration, selected products and resolved product choices',()=>{
  assert.doesNotThrow(()=>validateAgreedScope(scope()))
  for (const corrupt of [s=>{s.reference=''},s=>{s.implementationDays=null},s=>{s.modules[0].inScope='no'},s=>{s.modules[1].inScope='confirm'},s=>{s.modules[2].notes='Included custom configuration'}]) {const data=scope();corrupt(data);assert.throws(()=>validateAgreedScope(data))}
})
test('agreed product limits reject missing and placeholder terms without changing freeform limits',()=>{
  for (const quantity of ['', '0', 'TBD', 'TBC', 'unknown', 'to confirm', 'pending', 'Pending client approval', 'Not specified']) {const data=scope();data.volumes[0].quantity=quantity;assert.throws(()=>validateAgreedScope(data),/agreed quantity/)}
  for (const quantity of ['2', 'Up to 2', 'Unlimited', 'Up to 2 per region']) {const data=scope();data.volumes[0].quantity=quantity;validateAgreedScope(data);assert.equal(data.volumes[0].quantity,quantity)}
  const absent=scope();absent.volumes=[];assert.throws(()=>validateAgreedScope(absent),/agreed quantity/)
  const inconsistent=scope();inconsistent.volumes[1].quantity='2';assert.throws(()=>validateAgreedScope(inconsistent),/not included/)
})
test('training exclusion stays explicit and creates no training work or missing-training warning',()=>{
  for (const batches of ['0','0.0','none','NO','not included','Not applicable','NA',' N/A ']) {
    const data=scope();data.training={audience:'',batches,languages:'',notes:''};validateAgreedScope(data)
    assert(!buildScopePlan(data).some(step=>step.scope_item_ids.includes('training')))
    assert(!scopeWarnings(data).some(warning=>/Training details/.test(warning)))
  }
})
test('unspecified training cannot pass signoff and positive training terms remain unchanged',()=>{
  for (const batches of ['', 'TBD','To be confirmed','unknown','pending']) {const data=scope();data.training.batches=batches;assert.throws(()=>validateAgreedScope(data),/training batches/)}
  for (const batches of ['', 'To be confirmed']) {const data=scope();data.training.batches=batches;assert(buildScopePlan(data).some(step=>step.scope_item_ids.includes('training')));assert(scopeWarnings(data).some(warning=>/Training details/.test(warning)))}
  for (const batches of ['3','Up to 3']) {const data=scope();data.training.batches=batches;validateAgreedScope(data);assert(buildScopePlan(data).some(step=>step.scope_item_ids.includes('training') && step.description.includes(batches)))}
  const data=scope();data.training.languages='';assert.throws(()=>validateAgreedScope(data),/training audience and languages/)
})
console.log(`\n${passed} signed COF agreement checks passed.`)
