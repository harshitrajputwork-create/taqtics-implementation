// Production uploads leave room for multipart fields within Vercel's 4.5 MB request limit.
// Local document parsing and the isolated walkthrough retain the 8 MB parser limit.
export const MAX_COF_UPLOAD_MB = process.env.NODE_ENV === 'production' ? 4 : 8
export const MAX_COF_UPLOAD_BYTES = MAX_COF_UPLOAD_MB * 1024 * 1024
export const COF_UPLOAD_SIZE_ERROR = `Choose a COF file between 1 byte and ${MAX_COF_UPLOAD_MB} MB.`

export function validateCofUploadSize(file: { size: number }): void {
  if (!Number.isSafeInteger(file.size) || file.size < 1 || file.size > MAX_COF_UPLOAD_BYTES) {
    throw new Error(COF_UPLOAD_SIZE_ERROR)
  }
}
