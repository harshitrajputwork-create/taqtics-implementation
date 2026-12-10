// Slack thread links on accounts: what Slack's "Copy link" gives for a message, read into the
// channel and message timestamp the bot replies to. Shared by the browser and the server.

export type SlackThread = { channel: string; ts: string; url: string }

const LINK = /^https:\/\/([a-z0-9-]+)\.slack\.com\/archives\/([CG][A-Z0-9]{6,20})\/p(\d{10})(\d{6})(?:[?#].*)?$/

/**
 * The thread a pasted Slack link points to. A link to a reply inside a thread carries the
 * thread's own timestamp (thread_ts), so the reply goes to the top of that thread. Null if it
 * isn't a Slack message link.
 */
export function parseSlackThread(raw: string | null | undefined): SlackThread | null {
  const text = raw?.trim()
  if (!text) return null
  const m = LINK.exec(text)
  if (!m) return null
  const [, workspace, channel, secs, micros] = m
  let ts = `${secs}.${micros}`
  const threadTs = /[?&]thread_ts=(\d{10}\.\d{6})/.exec(text)?.[1]
  if (threadTs) ts = threadTs
  return { channel, ts, url: `https://${workspace}.slack.com/archives/${channel}/p${ts.replace('.', '')}` }
}

export const SLACK_THREAD_HELP = 'In Slack, hover over the first message of the thread → ⋯ → Copy link, then paste it here.'
