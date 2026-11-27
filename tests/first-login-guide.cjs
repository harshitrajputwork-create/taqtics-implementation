// First login guide: the template takes every account value, fits long workspaces, and saves.
// Set FIRST_LOGIN_OUT=<folder> to also write the filled PDFs there for a visual check.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { PDFDocument } = require('pdf-lib')
const fontkit = require('@pdf-lib/fontkit')
const { loadTs } = require('./cof-regressions.cjs')

const root = path.resolve(__dirname, '..')
const { guideWorkspace, fillFirstLoginGuide } = loadTs('src/lib/first-login-guide.ts')
const { GUIDE_SLOTS } = loadTs('src/lib/first-login-layout.ts')
const { defaultDemoPassword } = loadTs('src/lib/utils.ts')
const asset = file => fs.readFileSync(path.join(root, 'public/first-login', file))
let passed = 0
const pass = name => { console.log(`PASS ${name}`); passed++ }

async function build(workspace) {
  const doc = await PDFDocument.load(asset('first-login-guide.pdf'))
  doc.registerFontkit(fontkit)
  const [regular, medium, semibold] = await Promise.all(['Regular', 'Medium', 'SemiBold'].map(w => doc.embedFont(asset(`Poppins-${w}.ttf`))))
  const drawn = await fillFirstLoginGuide(doc, { regular, medium, semibold }, workspace, defaultDemoPassword(`https://${workspace}.taqtics.co`))
  return { doc, drawn, bytes: await doc.save() }
}

;(async () => {
  assert.equal(guideWorkspace('https://adnoc.taqtics.co/'), 'adnoc')
  assert.equal(guideWorkspace('https://h&m.taqtics.co/'), null)
  assert.equal(guideWorkspace('https://adnoc.example.com'), null)
  pass('the workspace comes only from a valid https://{workspace}.taqtics.co URL')

  const kinds = GUIDE_SLOTS.reduce((n, s) => ({ ...n, [s.kind]: (n[s.kind] ?? 0) + 1 }), {})
  assert.deepEqual(kinds, { url: 6, ws: 2, pw: 4, 'ws-url': 1 })
  const pages = new Set(GUIDE_SLOTS.map(s => s.page))
  assert.deepEqual([...pages].sort(), [0, 1, 2, 3])
  pass('the layout places the web address, company name and password on the cover, web and app pages')

  const longest = 'a'.repeat(32) // guideWorkspace allows up to 32 characters
  for (const workspace of ['adnoc', 'familyfoodcentre', longest]) {
    const { doc, drawn, bytes } = await build(workspace)
    assert.equal(doc.getPageCount(), 5)
    assert.equal(drawn.length, GUIDE_SLOTS.length)
    for (const d of drawn) {
      assert.ok(d.width <= d.slot.maxWidth + 0.01, `${workspace}: ${d.slot.kind} on page ${d.slot.page + 1} overflows`)
      assert.ok(d.size <= d.slot.size, `${workspace}: ${d.slot.kind} grew past its size`)
      // Values inside the small phone screenshots (under 9 pt) may shrink more than the guide's own text.
      const floor = d.slot.size < 9 ? 0.8 : 0.9
      if (workspace !== longest) assert.ok(d.size >= d.slot.size * floor, `${workspace}: ${d.slot.kind} on page ${d.slot.page + 1} shrank to ${d.size.toFixed(1)} pt`)
    }
    const password = defaultDemoPassword(`https://${workspace}.taqtics.co`)
    assert.deepEqual(drawn.filter(d => d.slot.kind === 'pw').map(d => d.text), [password, password, password, password])
    assert.ok(drawn.some(d => d.text === `${workspace}.taqtics.co`))
    assert.ok((await PDFDocument.load(bytes)).getPageCount() === 5)
    if (process.env.FIRST_LOGIN_OUT) fs.writeFileSync(path.join(process.env.FIRST_LOGIN_OUT, `guide-${workspace.slice(0, 20)}.pdf`), bytes)
  }
  pass('every value fits its space: normal workspaces at (nearly) full size, the longest shrunk to fit')

  console.log(`\n${passed} first login guide checks passed.`)
})().catch(e => { console.error('FAIL', e.message); process.exit(1) })
