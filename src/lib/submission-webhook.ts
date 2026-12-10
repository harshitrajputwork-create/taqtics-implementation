import 'server-only'
import { APP_URL } from '@/lib/email'
import { webhookKey } from '@/lib/submissions'

/**
 * The secret behind each account's webhook key. TAQTICS_WEBHOOK_SECRET when set; otherwise derived
 * from the service key, so the webhook works with no extra setup. Changing it changes every URL.
 */
export function webhookSecret(): string | null {
  const own = process.env.TAQTICS_WEBHOOK_SECRET?.trim()
  if (own) return own
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY
  return service ? `service:${service}` : null
}

/** The URL to paste in Taqtics (Admin config → Webhook Configurations → PROCESS Settings) for one account. */
export function webhookUrl(subdomain: string): string | null {
  const secret = webhookSecret()
  return secret ? `${APP_URL}/api/webhooks/taqtics?account=${subdomain}&key=${webhookKey(subdomain, secret)}` : null
}
