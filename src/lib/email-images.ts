/** Inline images travel as base64 data URLs in the Save request, which Next caps at 10 MB (next.config.ts). */
export const INLINE_IMAGES_MAX = 7 * 1024 * 1024

/** True when adding `dataUrl` keeps the data: images in `html` within INLINE_IMAGES_MAX characters. */
export function imageFits(html: string, dataUrl: string): boolean {
  const used = (html.match(/src="data:[^"]*"/g) ?? []).reduce((sum, src) => sum + src.length - 6, 0)
  return used + dataUrl.length <= INLINE_IMAGES_MAX
}
