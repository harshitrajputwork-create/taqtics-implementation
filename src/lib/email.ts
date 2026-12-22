import 'server-only'
import nodemailer from 'nodemailer'

/** Where billing notices go. */
export const FINANCE_EMAIL = process.env.FINANCE_EMAIL || 'finance@taqtics.co'
/** The live app, for links in emails. */
export const APP_URL = process.env.NEXT_PUBLIC_APP_URL || 'https://implementation.taqtics.in'

/**
 * Sends an email from the Google Workspace mailbox in SMTP_USER (onboarding.gpt@taqtics.co), using an
 * app password in SMTP_PASSWORD. Returns false instead of throwing, so a saved change is never
 * reported as failed because the notice could not be sent.
 */
export async function sendEmail({ to, subject, html, text, replyTo }: { to: string; subject: string; html: string; text: string; replyTo?: string }): Promise<boolean> {
  const user = process.env.SMTP_USER, pass = process.env.SMTP_PASSWORD
  if (!user || !pass) { console.error('email_not_configured', subject); return false }
  try {
    const transport = nodemailer.createTransport({ host: 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } })
    await transport.sendMail({ from: `Taqtics Implementation <${user}>`, to, subject, html, text, ...(replyTo ? { replyTo } : {}) })
    return true
  } catch (error) {
    console.error('email_failed', subject, error instanceof Error ? error.message : error)
    return false
  }
}

/** Escapes text for an HTML email body. */
export function esc(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}
