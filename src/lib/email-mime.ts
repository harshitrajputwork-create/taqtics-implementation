import { randomBytes } from 'node:crypto'
import { parseAddressList } from './gmail-threads'

type Part = { contentType: string; data: Buffer }
export type MimeMessage = {
  from: string; to: string; cc?: string; subject: string; html: string; text: string
  inReplyTo?: string; references?: string
  inline: (Part & { cid: string })[]
  attachments: (Part & { name: string })[]
}

const CRLF = '\r\n'
const line = (s: string) => s.replace(/[\r\n]+/g, ' ') // header-injection guard
// Folds a space-separated ID list onto continuation lines near 76 characters (RFC 5322 caps a line at 998).
const fold = (name: string, ids: string) => {
  const lines = [name + ':']
  for (const id of line(ids).split(' ').filter(Boolean)) {
    const last = lines[lines.length - 1]
    if (last.length + 1 + id.length > 76 && last !== name + ':') lines.push(' ' + id)
    else lines[lines.length - 1] = last + ' ' + id
  }
  return lines.join(CRLF)
}
const b64 =(data: Buffer) => (data.toString('base64').match(/.{1,76}/g) ?? []).join(CRLF)
const boundary = () => `=_${randomBytes(12).toString('hex')}`

// RFC 2047: split on code points so each word stays under 75 bytes and never cuts a character.
function encodeWords(s: string): string {
  const words: string[] = []
  let cur = ''
  for (const ch of line(s)) {
    if (Buffer.byteLength(cur + ch) > 30) { words.push(cur); cur = '' }
    cur += ch
  }
  words.push(cur)
  return words.map(w => `=?UTF-8?B?${Buffer.from(w).toString('base64')}?=`).join(CRLF + ' ')
}
// "Name <addr>": quote an ASCII name, encode a non-ASCII one; a bare address passes through. One address; a Cc list is split first (see buildMime).
function address(a: string): string {
  const m = line(a).match(/^\s*(.*?)\s*<([^<>]+)>\s*$/)
  if (!m) return line(a).trim()
  const name = m[1].replace(/^"(.*)"$/, '$1')
  if (!name) return `<${m[2]}>`
  const shown = /^[\x20-\x7e]*$/.test(name) ? `"${name.replace(/["\\]/g, '\\$&')}"` : encodeWords(name)
  return `${shown} <${m[2]}>`
}
const filename = (n: string) => (/^[\x20-\x7e]*$/.test(n) ? n.replace(/["\\]/g, '_') : encodeWords(n))

const part = (headers: string[], body: string) => headers.join(CRLF) + CRLF + CRLF + body
const multipart = (type: string, b: string, parts: string[]) =>
  [`Content-Type: multipart/${type}; boundary="${b}"`, '', ...parts.map(p => `--${b}${CRLF}${p}`), `--${b}--`].join(CRLF)
const body = (type: string, content: string) =>
  part([`Content-Type: ${type}; charset=UTF-8`, 'Content-Transfer-Encoding: base64'], b64(Buffer.from(content)))

export function buildMime(m: MimeMessage): string {
  const alt = multipart('alternative', boundary(), [body('text/plain', m.text), body('text/html', m.html)])
  const related = multipart('related', boundary(), [
    alt,
    ...m.inline.map(i => part([`Content-Type: ${line(i.contentType)}`, 'Content-Transfer-Encoding: base64', `Content-ID: <${line(i.cid)}>`, 'Content-Disposition: inline'], b64(i.data))),
  ])
  const mixed = multipart('mixed', boundary(), [
    related,
    ...m.attachments.map(a => part([`Content-Type: ${line(a.contentType)}; name="${filename(a.name)}"`, 'Content-Transfer-Encoding: base64', `Content-Disposition: attachment; filename="${filename(a.name)}"`], b64(a.data))),
  ])
  const cc = m.cc ? parseAddressList(line(m.cc)).map(a => address(a.name ? `${a.name} <${a.email}>` : a.email)).join(', ') : ''
  return [
    `From: ${address(m.from)}`, `To: ${address(m.to)}`, ...(cc ? [`Cc: ${cc}`] : []),
    ...(m.inReplyTo ? [`In-Reply-To: ${line(m.inReplyTo)}`] : []), ...(m.references ? [fold('References', m.references)] : []),
    `Subject: ${encodeWords(m.subject)}`, 'MIME-Version: 1.0', mixed,
  ].join(CRLF)
}
