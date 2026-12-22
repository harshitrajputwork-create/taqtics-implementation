import 'server-only'

/**
 * "Fetch now" in the CSM workspace: starts the Store counts workflow (.github/workflows/store-counts.yml) on
 * GitHub, the same job that runs on the 1st and 15th. It records today's portal counts and fills the monthly
 * counts; it never emails finance. Needs GITHUB_DISPATCH_TOKEN (a fine-grained token for this repository with
 * Actions: read and write) in the app's environment; the portal sign-in stays in GitHub secrets only.
 */
const REPO = process.env.STORE_COUNTS_REPO || 'taqtics-work/taqtics-implementation'
const WORKFLOW = 'store-counts.yml'

export const canFetchNow = () => !!process.env.GITHUB_DISPATCH_TOKEN

type GitHubRun = { status: string; created_at: string; event: string }

async function github(path: string, init?: RequestInit) {
  return fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${WORKFLOW}${path}`, {
    ...init,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${process.env.GITHUB_DISPATCH_TOKEN}`, 'X-GitHub-Api-Version': '2022-11-28', ...init?.headers },
    cache: 'no-store',
  })
}

/** Starts a fetch unless one is already queued or running. Returns a message for the person who pressed it. */
export async function startStoreCountRun(): Promise<{ ok: true } | { error: string }> {
  if (!canFetchNow()) return { error: 'Fetch now is not set up yet: the owner adds GITHUB_DISPATCH_TOKEN to the app settings once.' }
  try {
    const runs = await github('/runs?per_page=5')
    if (!runs.ok) return { error: 'Could not reach GitHub to start the fetch. Try again in a minute.' }
    const latest = ((await runs.json()) as { workflow_runs?: GitHubRun[] }).workflow_runs ?? []
    if (latest.some(r => r.status === 'queued' || r.status === 'in_progress' || r.status === 'waiting' || r.status === 'pending'))
      return { error: 'A fetch is already running. Refresh this page in a few minutes.' }
    const res = await github('/dispatches', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ref: 'main' }) })
    if (res.status !== 204) return { error: 'GitHub did not start the fetch. Try again in a minute.' }
    return { ok: true }
  } catch {
    return { error: 'Could not reach GitHub to start the fetch. Try again in a minute.' }
  }
}
