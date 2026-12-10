// Uploaded signed documents (COF, PAO, MSA, receipts…): the private bucket, the file types it takes,
// and the checks shared by the browser, the server actions and the open route.

export const DOCUMENT_BUCKET = 'client-documents'
export const DOCUMENT_MAX_BYTES = 25 * 1024 * 1024
export const DOCUMENT_TOO_BIG = 'That file is over 25 MB. Upload a smaller copy or paste a link instead.'

/** The type is taken from the extension, so a file the browser labels oddly (or not at all) still uploads correctly. */
export const DOCUMENT_TYPES_BY_EXTENSION: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  csv: 'text/csv',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
}

/** For the file picker's accept attribute. */
export const DOCUMENT_ACCEPT = Object.keys(DOCUMENT_TYPES_BY_EXTENSION).map(e => `.${e}`).join(',')

export function documentContentType(fileName: string): string | null {
  const ext = /\.([a-z0-9]+)$/i.exec(fileName.trim())?.[1]?.toLowerCase()
  return (ext && DOCUMENT_TYPES_BY_EXTENSION[ext]) || null
}

/** Shown in the browser rather than downloaded. */
export const opensInBrowser = (contentType: string | null | undefined) => contentType === 'application/pdf' || !!contentType?.startsWith('image/')

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'

/** Storage path: {client id}/{random id}-{safe file name}. */
export function documentPath(clientId: string, uploadId: string, fileName: string): string {
  const safe = fileName.trim().replace(/[^\w.-]+/g, '_').replace(/^[._]+/, '').slice(-100) || 'document'
  return `${clientId}/${uploadId}-${safe}`
}

/** True only for a path made by documentPath for this client. */
export function isDocumentPath(clientId: string, path: string): boolean {
  return new RegExp(`^${UUID}/${UUID}-[A-Za-z0-9_.-]{1,100}$`, 'i').test(path) && path.startsWith(`${clientId.toLowerCase()}/`)
}

export function formatFileSize(bytes: number | null | undefined): string {
  if (!bytes) return ''
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}

/** Where a document opens: an uploaded file through the app's open route, otherwise its link. */
export function documentHref(doc: { id: string; client_id: string; url: string | null; file_path?: string | null }): string {
  return doc.file_path ? `/clients/${doc.client_id}/documents/${doc.id}` : doc.url ?? '#documents'
}
