// Signed document uploads: file types, storage paths, where a document opens, and the server-side checks.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { loadTs } = require('./cof-regressions.cjs')

const root = path.resolve(__dirname, '..')
const d = loadTs('src/lib/client-documents.ts')
let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }
const cid = '20000000-0000-4000-8000-000000000001'
const up = '30000000-0000-4000-8000-000000000001'

assert.equal(d.documentContentType('Signed COF.PDF'), 'application/pdf')
assert.equal(d.documentContentType('scope.docx'), 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
assert.equal(d.documentContentType('receipt.jpeg'), 'image/jpeg')
assert.equal(d.documentContentType('tool.exe'), null)
assert.equal(d.documentContentType('noextension'), null)
assert.equal(d.documentContentType('page.html'), null, 'nothing a browser would run')
assert.equal(d.DOCUMENT_MAX_BYTES, 26214400)
assert.equal(d.opensInBrowser('application/pdf'), true)
assert.equal(d.opensInBrowser('image/png'), true)
assert.equal(d.opensInBrowser('application/vnd.ms-excel'), false)
pass('only PDF, Word, Excel, CSV, PNG and JPG files are taken, typed by their extension')

const p = d.documentPath(cid, up, 'ADNOC COF (signed) v2.pdf')
assert.equal(p, `${cid}/${up}-ADNOC_COF_signed_v2.pdf`)
assert.equal(d.isDocumentPath(cid, p), true)
assert.equal(d.isDocumentPath('20000000-0000-4000-8000-000000000002', p), false, "another client's folder")
assert.equal(d.isDocumentPath(cid, `${cid}/../x/${up}-a.pdf`), false)
assert.equal(d.isDocumentPath(cid, `${cid}/${up}-a/b.pdf`), false)
assert.equal(d.documentPath(cid, up, '../../.env').startsWith(`${cid}/${up}-`), true)
assert.equal(d.isDocumentPath(cid, d.documentPath(cid, up, '../../.env')), true)
pass("files are stored only under the client's own folder with a safe name")

assert.equal(d.documentHref({ id: 'doc1', client_id: cid, url: null, file_path: p }), `/clients/${cid}/documents/doc1`)
assert.equal(d.documentHref({ id: 'doc2', client_id: cid, url: 'https://drive.google.com/x', file_path: null }), 'https://drive.google.com/x')
assert.equal(d.formatFileSize(1_200_000), '1.1 MB')
assert.equal(d.formatFileSize(300), '1 KB')
pass('an uploaded file opens through the app; a link opens as before')

const actions = fs.readFileSync(path.join(root, 'src/app/(app)/clients/account-actions.ts'), 'utf8')
const uploadUrl = actions.slice(actions.indexOf('export async function documentUploadUrlAction'), actions.indexOf('export async function addDocumentAction'))
assert.match(uploadUrl, /requireMutation\(\)/, 'only members and admins can upload')
assert.match(uploadUrl, /DOCUMENT_TOO_BIG/)
const add = actions.slice(actions.indexOf('export async function addDocumentAction'), actions.indexOf('export async function deleteDocumentAction'))
assert.match(add, /isDocumentPath\(clientId, path\)/, "a saved file must be in this client's folder")
assert.match(add, /\.list\(folder/, 'and must really have been uploaded')
const del = actions.slice(actions.indexOf('export async function deleteDocumentAction'))
assert.match(del, /storage\.from\(DOCUMENT_BUCKET\)\.remove\(\[removed\.file_path\]\)/, 'removing a document deletes its file')
const route = fs.readFileSync(path.join(root, 'src/app/(app)/clients/[id]/documents/[docId]/route.ts'), 'utf8')
assert.match(route, /if \(!user\) return new Response\('Sign in to view this file\.', \{ status: 401 \}\)/)
assert.match(route, /supabase\.from\('client_documents'\)[^\n]*\.eq\('client_id', id\)/, 'the document is read as the signed-in user')
assert.match(route, /createSignedUrl\(doc\.file_path, 60/, 'files open through a one-minute private link')
pass('uploads need a member, saves check the file, deletes remove it, and opening needs a signed-in user')

console.log(`\n${passed} document upload checks passed.`)
