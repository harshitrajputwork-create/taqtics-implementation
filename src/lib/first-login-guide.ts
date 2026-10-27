// Client first-login guide (the PDF shared with a client's users), built in the browser.
// public/first-login/first-login-guide.pdf is the support team's PowerPoint guide rendered once
// with the workspace box and password lines left blank; this writes them in at the same places.
import { defaultDemoPassword } from '@/lib/utils'

const GREY = [0x6c / 255, 0x71 / 255, 0x80 / 255] as const
const PAGE_HEIGHT = 540

/** The workspace (subdomain) users type in the app, from a https://{workspace}.taqtics.co URL. */
export function guideWorkspace(url: string | null | undefined): string | null {
  try {
    const host = new URL(url ?? '').hostname.toLowerCase()
    const match = host.match(/^([a-z0-9][a-z0-9-]{0,31})\.taqtics\.co$/)
    return match ? match[1] : null
  } catch { return null }
}

/** Builds the guide for a workspace and returns the PDF bytes. */
export async function buildFirstLoginGuide(workspace: string): Promise<Uint8Array> {
  const [{ PDFDocument, rgb }, { default: fontkit }] = await Promise.all([import('pdf-lib'), import('@pdf-lib/fontkit')])
  const load = (file: string) => fetch(`/first-login/${file}`).then(r => { if (!r.ok) throw new Error('Could not load the guide template.'); return r.arrayBuffer() })
  const [template, regularBytes, boldBytes] = await Promise.all([load('first-login-guide.pdf'), load('FiraSans-Regular.ttf'), load('FiraSans-Bold.ttf')])
  const doc = await PDFDocument.load(template)
  doc.registerFontkit(fontkit)
  // Full fonts: pdf-lib's subsetting drops glyphs from these TrueType files.
  const [regular, bold] = await Promise.all([doc.embedFont(regularBytes), doc.embedFont(boldBytes)])
  const password = defaultDemoPassword(`https://${workspace}.taqtics.co`)
  const pages = doc.getPages()
  const grey = rgb(...GREY)
  // Largest size up to `size` at which the text fits in `maxWidth`.
  const fit = (font: typeof bold, text: string, size: number, maxWidth: number) => Math.min(size, size * maxWidth / font.widthOfTextAtSize(text, size))

  // Page 2, step 1: the workspace in the box (315–470 pt wide), positions measured from the generator's output.
  const wsSize = fit(bold, workspace, 13.56, 143)
  pages[1].drawText(workspace, { x: 321.77, y: PAGE_HEIGHT - 204.72, size: wsSize, font: bold, color: grey })

  // Page 3, step 3: the password sentence, and the password callout centred in its box.
  const sentence = `Use ${password} as your temporary password.`
  pages[2].drawText(sentence, { x: 112.32, y: PAGE_HEIGHT - 363.29, size: fit(regular, sentence, 13.56, 400), font: regular, color: grey })
  const callout = `Temporary Password: ${password}`
  const calloutSize = fit(bold, callout, 18, 390)
  pages[2].drawText(callout, { x: 719.25 - bold.widthOfTextAtSize(callout, calloutSize) / 2, y: PAGE_HEIGHT - 459.14, size: calloutSize, font: bold, color: rgb(0, 0, 0) })

  doc.setTitle(`First login guide (${workspace})`)
  return doc.save()
}
