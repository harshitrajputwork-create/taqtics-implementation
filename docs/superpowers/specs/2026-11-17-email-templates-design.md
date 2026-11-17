# Email templates and sending from Gmail

Status: draft for approval (2026-11-17)

## Why

The team writes the same emails to prospects again and again (kick-off details,
data requests, go-live notes) by hand in Gmail. They want shared templates in the
app, and to send them to an account's contacts from the account page, from their
own Gmail, with every send recorded on the account and in HubSpot.

## Goals

1. **Templates page.** A new **Templates** item in the main navigation. Members and
   admins can create, edit and delete any template. Visitors do not see the menu
   item, cannot open the page (direct URL is refused), and get no Send email button.
2. **A template** has a name, a subject, a rich-text body and optional attachments
   (files stored in the app, attached every time the template is used).
3. **Fill-ins.** Subject and body can contain fill-ins, inserted from a "Fill-in"
   menu in the editor and filled at compose time from the account, the recipient
   and the sender:
   contact first name, contact full name, account name, my name (sender),
   Sales SPOC, Implementation SPOC, start date, go-live date, platform URL.
   A fill-in with no value (e.g. no go-live date) stays visible and highlighted in
   the compose box so the sender fixes it before sending; sending is blocked while
   any unfilled fill-in remains.
4. **Editor (templates and compose box):** bold, italic, underline, strikethrough,
   headings / text size, text colour and highlight, bulleted and numbered lists,
   alignment, links, quote, divider, inline images, clear formatting.
5. **Contacts on trials.** Free trials get a contact list like implementation
   accounts already have (`client_spocs`: name, email, phone, department, notes),
   editable the same way.
6. **Send email** on every implementation account and free trial page (members and
   admins): pick a template (or start blank) → compose box opens with subject and
   body filled in, editable → tick which of the account's contacts receive it
   (only contacts with an email address can be ticked) → template attachments are
   pre-attached and removable for this email; more files can be added from the
   computer → Send. Limit: 25 MB total attachments per email (Gmail's limit).
7. **Sent from the sender's own Gmail.** Each member connects Gmail once ("Connect
   Gmail", in Settings and offered in the compose box when not connected). The email
   goes out through the Gmail API as that person and appears in their Sent folder.
   They can disconnect at any time.
8. **Recorded on the account.** Every sent email is stored: account, sender,
   recipients, subject, body, template used, attachment names and sent time. It
   shows on the account in a new **Emails** tab among the activity tabs (clients and
   trials), newest first, with the body viewable.
9. **Logged in HubSpot.** If the account is linked to a HubSpot deal, the sent email
   is also created as an email activity on that deal (and its company and the
   matching contacts where HubSpot already has them). If HubSpot logging fails, the
   email still counts as sent; the record shows "Not logged in HubSpot" so it is
   visible.

## Non-goals

- No reading the inbox, threads or replies; no reply tracking or open tracking.
- No scheduled sending, no bulk/mass campaigns across accounts, no unsubscribe.
- No sending to addresses that are not contacts on the account (CC/BCC to
  colleagues is out for now).
- No change to how users sign in.

## Anti-goals

- Visitors seeing or using templates.
- An email sent from the wrong person's Gmail, or a stored Google permission that
  the browser or another user could read.
- An email going out with an unfilled fill-in ("Hi {contact first name}").
- A sent email missing from the account's record.

## Constraints

- Google sign-in app is **Internal** (taqtics.co), so `gmail.send` needs no Google
  review. The same Google OAuth client can be reused with an extra redirect URI;
  its client ID and secret must be added to Vercel env.
- The stored Google permission (refresh token) is encrypted at rest with a server
  key in env, kept in a table no browser role can read, and used only on the server.
- Server actions accept up to 10 MB (`next.config.ts`), less than Gmail's 25 MB, so
  attachments must reach the server another way (upload to private Storage first,
  then send by reference).
- HubSpot writes go to the live CRM; the private app may need an extra scope to
  create email activities (builder to check and tell the user).

## Approaches considered

- **A. Separate "Connect Gmail" step (chosen).** Own Google consent for
  `gmail.send` with offline access; encrypted refresh token per user; server sends
  through the Gmail API. Sign-in untouched, works indefinitely, revocable. Costs a
  second consent screen and token storage/refresh code.
- **B. Add Gmail scope to the Supabase Google sign-in.** Less code, but everyone
  (visitors too) is asked for mail access at every sign-in, and the token Supabase
  hands back expires in an hour and is not refreshed. Rejected.
- **C. SMTP with per-user app passwords.** Not really "their Google account" and
  often blocked by Workspace. Rejected.

The user picked A.

## Decided (with the user)

- Contacts: both implementation accounts and trials; trials get a contact list.
- Compose box: full editor and file attachments; templates use the same editor.
- Templates can carry their own attachments; more can be added at send time.
- Sent emails recorded in the app and logged on the HubSpot deal.
- Members and admins can create, edit and remove any template; visitors don't see
  Templates at all.
- Google app is Internal; sending uses approach A.
- Fill-in list above was proposed and not changed by the user.

- After the builder check (user): **one email per ticked contact**, each personalised
  and recorded separately (one Gmail message, one record, one HubSpot activity each).
- After the builder check (user): a member can send only from accounts they can
  already edit (the account's Implementation SPOC; admins can send from any account).
  The server enforces this the same way as other account edits.

## Author's calls after the builder check (check while reading)

- **Fill-in sources.**

  | Fill-in | Implementation account | Free trial |
  |---|---|---|
  | Contact first name | first word of the contact's name | same |
  | Contact full name | the contact's name | same |
  | Account name | account name | trial name |
  | My name | sender's profile name | same |
  | Sales SPOC | Sales SPOC as typed | same |
  | Implementation SPOC | the account's SPOC (owner) | the trial's Implementation SPOC |
  | Start date | actual start, else tentative start | trial start date |
  | Go-live date | confirmed go-live | no value |
  | Platform URL | platform URL | trial URL |

  On a phased account, start date, go-live date and Implementation SPOC come from
  the current phase, falling back to the account's SPOC.
- **Unfilled fill-ins.** Fill-ins are editor tokens, not typed text. At compose time
  each is replaced with its value; one with no value stays as a highlighted token.
  The sender can type over it or delete it. The server refuses to send while any
  token remains in the subject or body.
- **Order of a send.** For each recipient:
  1. Write a "sending" record.
  2. Send through Gmail.
  3. Mark the record sent with the Gmail message id, or failed with the reason.
  4. Log to HubSpot.

  A crash leaves a "sending" or "failed" record, never nothing. If Google refuses
  the stored permission, the sender sees "Reconnect Gmail" and nothing is sent.
  Uploaded files are kept until the email is sent, so the sender can retry.
- **HubSpot:**
  - The email is logged as an outgoing email activity on the deal and its company.
  - It's also logged on the HubSpot contact with the same email address, if one
    exists and the key can read contacts.
  - A failure is recorded as "Not logged in HubSpot", with no automatic retry.
- **Rollout:**
  - Until the Google client ID, secret and encryption key are set in Vercel,
    Connect Gmail shows "Gmail sending isn't set up yet".
  - The database migration is applied to the live project by the user, as with
    phase billing.
  - Adding a HubSpot scope, if needed, is the user's step.
- **Sanitising:**
  - Allowed: the editor's own tags, inline colour and alignment styles, and only
    http, https and mailto links.
  - Inline images are sent embedded in the email, so they always display and need
    no public link.
- **Deleting a template** keeps every sent record intact: the record keeps the
  template's name and the attachment file names. Template edits are last-write-wins.

## Author's calls

- Editor: Tiptap (open-source React rich-text editor); new dependency.
- Files: a private Supabase Storage bucket for template attachments and for
  send-time uploads; send-time uploads are deleted after the email is sent.
- Email HTML: the editor's HTML is sanitized on the server before sending and
  before storing; a plain-text version is sent alongside.
- Sent-email record lives in one new table keyed by account kind (client/trial) and
  account id.

## Left to the builder

- Exact page layout of Templates and the compose box (modal or side panel), within
  the app's existing look.
- Table and column names, RLS details (following existing patterns), token refresh
  handling.
- How inline images are stored (Storage URL vs embedded), as long as they display in
  Gmail.
