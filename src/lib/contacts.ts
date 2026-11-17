import { requiredText } from './validation'

/** One plain address, so a stored "a@x.com, b@y.com" can never put two people in one To header. */
export const singleEmail = (email: string) => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)

export interface ContactInput { name: string; email?: string; department?: string; phone?: string; notes?: string }

/** Validated client contact row, shared by the contacts list and client creation. */
export function contactFields(fields: ContactInput) {
  const phone = fields.phone?.trim() || null
  if (phone && !/^[\d\s()+.-]{5,40}$/.test(phone)) throw new Error('Enter a phone number using digits, spaces, +, - or brackets.')
  return {
    name: requiredText(fields.name, 'Contact name', 200),
    email: fields.email?.trim().slice(0, 320) || null,
    department: fields.department?.trim().slice(0, 200) || null,
    phone,
    notes: fields.notes?.trim() || null,
  }
}
