// Ticket size tiers, shared by clients and trial accounts.
export const TICKET_SIZES = ['Small', 'Medium', 'Large', 'Enterprise']

export const TICKET_SIZE_COLOR: Record<string, string> = {
  Small:      'bg-red-50 text-red-700 border-transparent',
  Medium:     'bg-amber-50 text-amber-700 border-transparent',
  Large:      'bg-green-50 text-green-700 border-transparent',
  Enterprise: 'bg-teal-700 text-white border-transparent',
}

export const TICKET_SIZE_RULE = '20 or fewer locations is Small, 21–100 Medium, 101–200 Large and 201 or more Enterprise.'

/** Client ticket size follows the number of locations; it is never picked by hand. */
export function ticketSizeFor(locations: number | null): string | null {
  if (locations === null || !Number.isFinite(locations) || locations < 1) return null
  if (locations <= 20) return 'Small'
  if (locations <= 100) return 'Medium'
  if (locations <= 200) return 'Large'
  return 'Enterprise'
}

/** The first whole number in text such as "120", "1,200 stores" or "Up to 50". */
export function locationCount(text: string | null | undefined): number | null {
  const match = text?.match(/\d[\d,]*/)
  if (!match) return null
  const count = Number(match[0].replace(/,/g, ''))
  return Number.isSafeInteger(count) ? count : null
}

/** The Locations row of a signed scope sheet, when it is in scope. */
export function scopeLocationCount(scope: { items: { label: string; included: boolean; quantity: string }[] } | null | undefined): number | null {
  const row = scope?.items.find(item => item.included && /^locations?$/i.test(item.label.trim()))
  return row ? locationCount(row.quantity) : null
}

/** Free trials size the expected deal by monthly value; clients size by locations (above). */
export const TRIAL_TICKET_BANDS: Record<string, string> = {
  Small: 'Under USD 300/month',
  Medium: 'USD 300–750/month',
  Large: 'USD 750–1,500/month',
  Enterprise: 'Over USD 1,500/month',
}
