import sanitizeHtml from 'sanitize-html'

const colour = /^[#\w(),.\s%-]+$/

export function sanitizeEmailHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ['p', 'br', 'strong', 'em', 'u', 's', 'h1', 'h2', 'h3', 'ul', 'ol', 'li', 'blockquote', 'hr', 'a', 'span', 'img', 'mark'],
    allowedAttributes: { a: ['href'], img: ['src', 'alt', 'width', 'height'], span: ['data-fill', 'style'], '*': ['style'] },
    allowedStyles: { '*': { color: [colour], 'background-color': [colour], 'text-align': [/^(left|right|center|justify)$/] } },
    allowedSchemes: ['http', 'https', 'mailto'],
    allowedSchemesByTag: { img: ['data', 'cid'] },
    allowProtocolRelative: false,
    // Relative hrefs ("/settings") carry no scheme, so sanitize-html would keep them; a link must name http, https or mailto.
    transformTags: { a: (tagName, { href, ...attribs }) => ({ tagName, attribs: /^(https?|mailto):/i.test(href ?? '') ? { ...attribs, href } : attribs }) },
    exclusiveFilter: f => f.tag === 'img' && !/^(data:image\/|cid:)/i.test(f.attribs.src ?? ''),
  })
}

const entities: Record<string, string> = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'", '&nbsp;': ' ', '&amp;': '&' }

export function htmlToPlainText(html: string): string {
  const withBreaks = html.replace(/<br\s*\/?>/gi, '\n').replace(/<\/(p|h[1-3]|li|blockquote)>/gi, '\n').replace(/<hr\s*\/?>/gi, '\n')
  return sanitizeHtml(withBreaks, { allowedTags: [], allowedAttributes: {} })
    .replace(/&(lt|gt|quot|#39|nbsp|amp);/g, m => entities[m])
    .replace(/\n{3,}/g, '\n\n').trim()
}

export function extractInlineImages(html: string) {
  const inline: { cid: string; contentType: string; data: Buffer }[] = []
  const out = html.replace(/src="data:(image\/[\w.+-]+);base64,([^"]+)"/gi, (_, contentType: string, b64: string) => {
    const cid = `img-${inline.length + 1}`
    inline.push({ cid, contentType, data: Buffer.from(b64, 'base64') })
    return `src="cid:${cid}"`
  })
  return { html: out, inline }
}
