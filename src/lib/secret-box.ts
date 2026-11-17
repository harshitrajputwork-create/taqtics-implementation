import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

const key = (b64: string) => {
  const k = Buffer.from(b64, 'base64')
  if (k.length !== 32) throw new Error('Encryption key must be 32 bytes (base64)')
  return k
}

export function seal(plain: string, keyB64: string): string {
  const iv = randomBytes(12)
  const c = createCipheriv('aes-256-gcm', key(keyB64), iv)
  const ct = Buffer.concat([c.update(plain, 'utf8'), c.final()])
  return [iv, c.getAuthTag(), ct].map(b => b.toString('base64url')).join('.')
}

export function open(sealed: string, keyB64: string): string {
  const [iv, tag, ct] = sealed.split('.').map(p => Buffer.from(p, 'base64url'))
  if (!iv || !tag || !ct) throw new Error('Malformed sealed value')
  const d = createDecipheriv('aes-256-gcm', key(keyB64), iv)
  d.setAuthTag(tag)
  return Buffer.concat([d.update(ct), d.final()]).toString('utf8')
}
