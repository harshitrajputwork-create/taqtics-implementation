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
    title: 'Free Trial',
    description: 'Open a trial account to view its demo access, use cases and notes.',
  },
  {
    path: '/dashboard',
    selector: '[data-tour="dashboard-clients"]',
    title: 'Implementation clients',
    description: 'Open a client to view the 30-day plan, notes and growth opportunities.',
  },
  {
    path: '/dashboard',
    clickPath: [FIRST_CLIENT_ROW, '[data-tour="tab-growth"]'],
    selector: '[data-tour="growth-tab"]',
    title: 'Growth: use cases & exports',
    description: 'Select the use cases a client uses. These selections appear in Client Update and Journey Report exports.',
  },
  {
    path: '/dashboard',
    clickPath: [FIRST_CLIENT_ROW, '[data-tour="tab-notes"]'],
    selector: '[data-tour="client-notes"]',
    title: 'Team and personal notes',
    description: 'Open Notes to log team updates or private notes, mention a teammate, and set a deadline.',
  },
]

const PLANNER_STEP: TourStep = {
  path: '/planner',
  selector: '[data-tour="planner-main"]',
  title: 'Planner and activity',
  description: 'Manage your private tasks and view recent account notes.',
}

const ADMIN_STEP: TourStep = {
  path: '/planner',
  selector: '[data-tour="admin-links"]',
  title: 'Use Cases & Settings',
  description: 'Manage the use case library, team roles, dropdown options and default 30-day plan.',
}

export function getTourSteps(role: Role): TourStep[] {
  const steps = [...CORE_STEPS, PLANNER_STEP]
  if (role === 'admin') steps.push(ADMIN_STEP)
  return steps
}
