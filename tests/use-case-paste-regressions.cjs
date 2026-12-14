// Paste from Taqtics: rows copied from the Process or Audit list become use cases (Form ID + name).
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { loadTs } = require('./cof-regressions.cjs')

let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }
const p = loadTs('src/lib/use-case-paste.ts')
const T = '\t'

// One full row, as copied from Taqtics (tab-separated, with a trailing tab and the empty Process Tag column).
assert.deepEqual(p.parseUseCasePaste(['IPLFORM753', 'test', 'Harshit Rajput', '10 December 2026', 'Daily', '', '1', '2'].join(T)), [{ formId: 'IPLFORM753', title: 'test' }])
const many = [
  ['IPLFORM753', 'test', 'Harshit Rajput', '10 December 2026', 'Daily', '', '1', '2', ''].join(T),
  ['IPLFORM746', 'Real-time Fruits & Vegetables Receiving Check AI - Item Select Defects', 'Harshit Rajput', '03 December 2026', 'Daily', '', '3', '4', ''].join(T),
  ['IPLFORM744', 'Specific Item Select - Fruits & Vegetables Receiving Check AI', 'Admin', '03 December 2026', 'Daily', '', '3', '4', ''].join(T),
  ['IPLFORM724', 'Any Item Photos - Fruits & Vegetables Receiving Check AI', 'Admin', '01 December 2026', 'Daily', '', '3'].join(T),
  ['IPLFORM717', 'Location Periodic Cleaning Checklist - Monthly', 'Admin'].join(T),
].join('\r\n')
const rows = p.parseUseCasePaste(many)
assert.deepEqual(rows.map(r => r.formId), ['IPLFORM753', 'IPLFORM746', 'IPLFORM744', 'IPLFORM724', 'IPLFORM717'])
assert.equal(rows[1].title, 'Real-time Fruits & Vegetables Receiving Check AI - Item Select Defects')
assert.equal(rows[4].title, 'Location Periodic Cleaning Checklist - Monthly', 'a row cut short by the copy still counts')
pass('rows copied from the Taqtics Process list give each Form ID and its name, whatever other columns come along')

assert.deepEqual(p.parseUseCasePaste(['Form ID', 'Title', 'Owner'].join(T) + '\n\n' + 'IPLFORM738' + T + 'Freezing Units' + '\n' + 'IPLFORM738' + T + 'Again' + '\n' + 'IPLFORM705'), [{ formId: 'IPLFORM738', title: 'Freezing Units' }, { formId: 'IPLFORM705', title: '' }], 'header skipped, each ID once, an ID alone still counts')
const typed = 'Locations - 1- Intercat - One Zabeel\n               2-Intercat - DWTC\n\nIPLFORM702  03 Bain-Marie Temperature Record v3\nIPLFORM703  Chiller Temperature & Monitoring\nIPLFORM701 02 Personnel Hygiene Inspection v2'
assert.deepEqual(p.parseUseCasePaste(typed), [{ formId: 'IPLFORM702', title: '03 Bain-Marie Temperature Record v3' }, { formId: 'IPLFORM703', title: 'Chiller Temperature & Monitoring' }, { formId: 'IPLFORM701', title: '02 Personnel Hygiene Inspection v2' }], 'typed lines in the client requirement work too')
assert.deepEqual(p.parseUseCasePaste('Please build the opening checklist for 3 stores\nStore1 and Day2 first\nDWTC1 opens later'.replace('DWTC1 opens later', 'Dwtc1 opens later')), [], 'ordinary text has no Form IDs')
pass('headers, repeats, typed lines and ordinary text are handled')

const mods = ['Tasks & Checklists', 'Audit', 'Ticketing']
assert.equal(p.pastedModule([{ formId: 'IPLAUDIT12', title: '' }], mods, 'Tasks & Checklists'), 'Audit')
assert.equal(p.pastedModule([{ formId: 'ADTFORM41', title: '' }], mods, 'Tasks & Checklists'), 'Tasks & Checklists', 'ADT is an account prefix, not an audit')
pass('the module is Audit only when every ID says AUDIT')

assert.equal(p.pastedRows('IPLFORM753'), null, 'one plain ID pasted into the Form ID box is an ordinary paste')
assert.equal(p.pastedRows('Opening checklist'), null, 'so is ordinary text')
assert.deepEqual(p.pastedRows(['IPLFORM753', 'test', 'Harshit Rajput'].join(T)), [{ formId: 'IPLFORM753', title: 'test' }], 'one copied row fills the row')
assert.equal(p.pastedRows(many).length, 5, 'five copied rows make five use cases')

const root = path.resolve(__dirname, '..')
const actions = fs.readFileSync(path.join(root, 'src/app/(app)/trial/actions.ts'), 'utf8')
assert.match(actions, /export async function pasteUseCasesAction/)
assert.match(actions, /update\(\{ \.\.\.first, module: moduleName \}\)\.eq\('id', intoId\)/, 'the row pasted into takes the first form')
assert.match(actions, /insert\(rest\.map/, 'each other form gets its own row')
assert.match(actions, /if \(have\.has\(formId\)\) continue/, 'Form IDs the trial already has are skipped')
assert.match(actions, /MAX_PASTED_USE_CASES = 50/)
const ui = fs.readFileSync(path.join(root, 'src/app/(app)/trial/[id]/TrialUseCases.tsx'), 'utf8')
assert.equal((ui.match(/onPaste=\{paste\}/g) ?? []).length, 2, 'works in the Use case and the Form ID box')
assert.ok(!/Paste from Taqtics/.test(ui), 'no extra button or panel: it is the same Add use case row')
pass('pasting rows into an Add use case row spreads them over that many rows, with no questions')

console.log(`\n${passed} use case paste checks passed.`)
