// Client first-login guide (the PDF shared with a client's users), built in the browser.
// public/first-login/first-login-guide.pdf is scripts/first-login/guide.html printed with every
// account-specific value left blank; this draws the workspace and temporary password into the
// places listed in first-login-layout.ts (both made by scripts/first-login/build.py).
import type { PDFDocument as PDFDocumentType, PDFFont } from 'pdf-lib'
import { defaultDemoPassword } from '@/lib/utils'
import { GUIDE_SLOTS, type GuideSlot } from '@/lib/first-login-layout'

/** The workspace (subdomain) users type in the app, from a https://{workspace}.taqtics.co URL. */
export function guideWorkspace(url: string | null | undefined): string | null {
  try {
    const host = new URL(url ?? '').hostname.toLowerCase()
    const match = host.match(/^([a-z0-9][a-z0-9-]{0,31})\.taqtics\.co$/)
    return match ? match[1] : null
  } catch { return null }
}

type GuideFonts = Record<GuideSlot['font'], PDFFont>

/** Rounded rectangle as an SVG path, drawn from its top-left corner. */
function roundedRect(width: number, height: number, radius: number): string {
  const r = Math.min(radius, height / 2, width / 2)
  return `M ${r} 0 H ${width - r} Q ${width} 0 ${width} ${r} V ${height - r} Q ${width} ${height} ${width - r} ${height} H ${r} Q 0 ${height} 0 ${height - r} V ${r} Q 0 0 ${r} 0 Z`
}

/** Writes the workspace and password into a loaded template and returns what it drew. Kept apart from loading so it can be tested. */
export async function fillFirstLoginGuide(doc: PDFDocumentType, fonts: GuideFonts, workspace: string, password: string) {
  const { rgb } = await import('pdf-lib')
  const pages = doc.getPages()
  const drawn: { slot: GuideSlot; text: string; size: number; width: number }[] = []
  for (const slot of GUIDE_SLOTS) {
    const page = pages[slot.page]
    const font = fonts[slot.font]
    // ws-url: the workspace in the slot's weight, then ".taqtics.co" in regular, as in the app's field.
    const runs: { text: string; font: PDFFont }[] =
      slot.kind === 'url' ? [{ text: `${workspace}.taqtics.co`, font }]
      : slot.kind === 'ws' ? [{ text: workspace, font }]
      : slot.kind === 'pw' ? [{ text: password, font }]
      : [{ text: workspace, font }, { text: '.taqtics.co', font: fonts.regular }]
    const widthAt = (size: number) => runs.reduce((sum, run) => sum + run.font.widthOfTextAtSize(run.text, size), 0)
    // Largest size up to the template's at which the value fits its space.
    const size = Math.min(slot.size, slot.size * slot.maxWidth / widthAt(slot.size))
    const width = widthAt(size)
    if (slot.box) {
      const b = slot.box
      page.drawSvgPath(roundedRect(width + b.padLeft + b.padRight, b.height, b.radius), { x: slot.x - b.padLeft, y: b.top, color: rgb(...b.color) })
    }
    let x = slot.x
    for (const run of runs) {
      page.drawText(run.text, { x, y: slot.y, size, font: run.font, color: rgb(...slot.color) })
      x += run.font.widthOfTextAtSize(run.text, size)
    }
    drawn.push({ slot, text: runs.map(run => run.text).join(''), size, width })
  }
  return drawn
}

/** Builds the guide for a workspace and returns the PDF bytes. */
export async function buildFirstLoginGuide(workspace: string): Promise<Uint8Array> {
  const [{ PDFDocument }, { default: fontkit }] = await Promise.all([import('pdf-lib'), import('@pdf-lib/fontkit')])
  const load = (file: string) => fetch(`/first-login/${file}`).then(r => { if (!r.ok) throw new Error('Could not load the guide template.'); return r.arrayBuffer() })
  const [template, regular, medium, semibold] = await Promise.all(
    ['first-login-guide.pdf', 'Poppins-Regular.ttf', 'Poppins-Medium.ttf', 'Poppins-SemiBold.ttf'].map(load))
  const doc = await PDFDocument.load(template)
  doc.registerFontkit(fontkit)
  // Full fonts: pdf-lib's subsetting can drop glyphs from TrueType files.
  const [r, m, s] = await Promise.all([doc.embedFont(regular), doc.embedFont(medium), doc.embedFont(semibold)])
  await fillFirstLoginGuide(doc, { regular: r, medium: m, semibold: s }, workspace, defaultDemoPassword(`https://${workspace}.taqtics.co`))
  doc.setTitle(`First login guide (${workspace})`)
  return doc.save()
}
