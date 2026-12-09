/** A note shown when hovering an account on the lists. */
export interface NoteSummary {
  text: string
  author?: string | null
  at?: string | null
  /** Set when the note was written in HubSpot rather than here. */
  source?: 'hubspot'
}

/**
 * The newer of the account's latest team note and its latest HubSpot note.
 * A team note copied to HubSpot keeps the note's own time, so on a tie (within 2 seconds) the note here wins.
 */
export function newestNote(ours: NoteSummary | null | undefined, hubspot: NoteSummary | null | undefined): NoteSummary | null {
  if (!hubspot) return ours ?? null
  if (!ours) return hubspot
  const h = hubspot.at ? Date.parse(hubspot.at) : NaN
  const o = ours.at ? Date.parse(ours.at) : NaN
  if (isNaN(h)) return ours
  if (isNaN(o)) return hubspot
  return h > o + 2000 ? hubspot : ours
}
