// Product labels from the referenced Taqtics Proposal project's pricing/data.ts
// and pricing/safe-data.ts, verified 10 October 2026. No live sheet overrides
// were configured in that checkout. Keep pricing and add-ons in Proposal.
export const PRODUCT_CATALOG = [
  { id: 'tasks', name: 'Tasks & Checklists' },
  { id: 'issues', name: 'Issue Tracking' },
  { id: 'roster', name: 'Roster Mgmt' },
  { id: 'audits', name: 'Operational Audit' },
  { id: 'vm', name: 'Visual Merchandising' },
  { id: 'kc', name: 'Knowledge Centre' },
  { id: 'asset', name: 'Asset Management' },
  { id: 'noticeboard', name: 'Noticeboard' },
] as const
