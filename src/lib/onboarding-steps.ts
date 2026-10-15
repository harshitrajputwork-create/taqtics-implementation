import type { Role } from './types'

export interface TourStep {
  path?: string
  // Sequence of real, already-on-page elements to click through (each
  // waited for before clicking) to arrive at `selector` — used for steps
  // that drill into a real account instead of just describing the list.
  clickPath?: string[]
  selector: string
  title: string
  description: string
}

const FIRST_CLIENT_ROW = '[data-tour="dashboard-clients"] a[href^="/clients/"]'

// Steps every signed-in role sees, in order. Each targets a real element on
// a real page — the tour navigates the browser (via router.push, or by
// clicking through real elements already on the page), waits for the
// target to appear, then highlights it.
const CORE_STEPS: TourStep[] = [
  {
    path: '/dashboard',
    selector: '[data-tour="mode-toggle"]',
    title: 'Trial and implementation',
    description: 'Switch between trial accounts and active implementations.',
  },
  {
    path: '/trial',
    selector: '[data-tour="trial-dashboard"]',
    title: 'Free trials',
    description: 'Open a trial to see its demo logins, use case and notes.',
  },
  {
    path: '/dashboard',
    selector: '[data-tour="dashboard-clients"]',
    title: 'Implementation clients',
    description: 'Open a client to view the onboarding plan, notes and growth opportunities.',
  },
  {
    path: '/dashboard',
    clickPath: [FIRST_CLIENT_ROW, '[data-tour="tab-growth"]'],
    selector: '[data-tour="growth-tab"]',
    title: 'Growth',
    description: 'Use cases you select here appear in the Client Update export.',
  },
  {
    path: '/dashboard',
    clickPath: [FIRST_CLIENT_ROW, '[data-tour="tab-notes"]'],
    selector: '[data-tour="client-notes"]',
    title: 'Notes',
    description: 'Log team or private notes. Type @ to mention a teammate, and add a due date if needed.',
  },
]

const PLANNER_STEP: TourStep = {
  path: '/planner',
  selector: '[data-tour="planner-main"]',
  title: 'Planner',
  description: 'Your private tasks and the latest note from each account.',
}

const ADMIN_STEP: TourStep = {
  path: '/planner',
  selector: '[data-tour="admin-links"]',
  title: 'Use cases and settings',
  description: 'Manage the use case library, team roles, dropdown options and default onboarding plan.',
}

export function getTourSteps(role: Role): TourStep[] {
  const steps = [...CORE_STEPS, PLANNER_STEP]
  if (role === 'admin') steps.push(ADMIN_STEP)
  return steps
}
