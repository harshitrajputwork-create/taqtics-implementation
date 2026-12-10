// Screenshots on notes: storage paths, the server checks on save and delete, and who can open them.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { loadTs } = require('./cof-regressions.cjs')

const root = path.resolve(__dirname, '..')
const read = f => fs.readFileSync(path.join(root, f), 'utf8')
const n = loadTs('src/lib/note-images.ts')
let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }
const acct = '20000000-0000-4000-8000-00000000000A'
const up = '30000000-0000-4000-8000-000000000001'

const p = n.noteImagePath(acct, up, 'image/png')
assert.equal(p, `${acct.toLowerCase()}/${up}.png`)
assert.equal(n.noteImagePath(acct, up, 'image/jpeg').endsWith('.jpg'), true)
assert.equal(n.noteImagePath(acct, up, 'image/svg+xml'), null, 'no SVG: it can carry script')
assert.equal(n.noteImagePath(acct, up, 'text/html'), null)
assert.equal(n.isNoteImagePath(acct, p), true)
assert.equal(n.isNoteImagePath('20000000-0000-4000-8000-000000000002', p), false, "another account's folder")
assert.equal(n.isNoteImagePath(acct, `${acct}/../x/${up}.png`), false)
assert.equal(n.isNoteImagePath(acct, `${acct}/${up}.png.html`), false)
assert.equal(n.NOTE_IMAGE_MAX_COUNT, 6)
assert.equal(n.NOTE_IMAGE_MAX_BYTES, 10 * 1024 * 1024)
assert.equal(n.noteImageHref('note1', 2), '/notes/note1/images/2')
pass("images are PNG, JPG, WebP or GIF, stored only under the note's own account folder")

const server = read('src/lib/note-images-server.ts')
assert.match(server, /isNoteImagePath\(accountId, p\)/, "a saved path must be in this account's folder")
assert.match(server, /bucket\.list\(folder, \{ search: name/, 'and must really have been uploaded')
assert.match(server, /NOTE_IMAGE_MAX_COUNT/)
const upload = read('src/app/(app)/note-image-actions.ts')
assert.match(upload, /requireMutation\(\)/, 'only members and admins can upload')
assert.match(upload, /\.from\(kind === 'client' \? 'clients' : 'trial_accounts'\)\.select\('id'\)\.eq\('id', accountId\)/, 'the account is checked as the signed-in user')
assert.match(upload, /NOTE_IMAGE_TOO_BIG/)
for (const [file, owner, del] of [['src/app/(app)/clients/[id]/actions.ts', 'clientId', 'deleteClientNoteAction'], ['src/app/(app)/trial/actions.ts', 'trialAccountId', 'deleteTrialNoteAction']]) {
  const s = read(file)
  assert.match(s, new RegExp(`checkedNoteImages\\(${owner}, options\\.images\\)`), `${file}: the note's images are checked before saving`)
  assert.match(s, /image_paths: images/, `${file}: and saved on the note`)
  assert.match(s, /images\.length && !content\.trim\(\) && !options\.blocker \? '' : requiredText\(content, 'Note'\)/, `${file}: a screenshot alone is a note, a blocker still needs words`)
  const d = s.slice(s.indexOf(`export async function ${del}`))
  assert.match(d.slice(0, d.indexOf('\n}\n')), /await removeNoteImages\(/, `${file}: deleting a note removes its images`)
}
pass('uploads need a member; saves check every image landed in the right folder; deletes remove them')

const route = read('src/app/(app)/notes/[noteId]/images/[index]/route.ts')
assert.match(route, /if \(!user\) return new Response\('Sign in to view this image\.', \{ status: 401 \}\)/)
assert.match(route, /supabase\.from\('client_notes'\)\.select\('image_paths'\)\.eq\('id', noteId\)/, "the note is read as the signed-in user, so private notes' images stay private")
assert.match(route, /createSignedUrl\(path, 600\)/)
const hub = loadTs('src/lib/hubspot-format.ts', { 'date-fns': require('date-fns') })
const body = hub.hubspotNoteBody({ content: '', note_team: 'impl', note_kind: 'meeting', is_blocker: false, spoke_with: null, deadline: null, author_name: 'Asha', image_paths: ['a', 'b'] })
assert.equal(body, 'IMPL · Meeting · by Asha<br>2 screenshots on this note in the Implementation tracker')
pass('images open only for someone who can read the note; HubSpot gets a line saying they are in the tracker')

const ui = read('src/components/notes/NoteScreenshots.tsx')
assert.match(ui, /onPaste: \(e: React\.ClipboardEvent\)/, 'paste a screenshot into the note box')
assert.match(ui, /onDrop: \(e: React\.DragEvent\)/, 'or drop one on it')
for (const f of ['src/app/(app)/clients/[id]/AccountActivity.tsx', 'src/app/(app)/trial/[id]/TrialNotes.tsx']) {
  const s = read(f)
  assert.match(s, /\{\.\.\.shots\.boxHandlers\}/, `${f}: the note box takes pasted and dropped images`)
  assert.match(s, /<NoteScreenshots noteId=\{note\.id\} paths=\{note\.image_paths\} \/>/, `${f}: notes show their screenshots`)
  assert.match(s, /!shots\.uploading/, `${f}: posting waits for uploads`)
}
pass('both note boxes take pasted, dropped or chosen screenshots, and notes show them')

console.log(`\n${passed} note screenshot checks passed.`)
