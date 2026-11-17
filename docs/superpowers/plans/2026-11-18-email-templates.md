# Email Templates Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Shared email templates (rich text, fill-ins, attachments) that members send to an account's contacts from their own Gmail, recorded on the account and logged in HubSpot.

**Architecture:**
- **Pure helpers** handle the risky parts: fill-ins, sanitising, the MIME message, token encryption and Google email matching. Each one is unit-tested.
- **Gmail:** a separate Google consent stores one encrypted refresh token per user in a table that only the server (service role) can read. Sending goes through the Gmail API upload endpoint.
- **Files** live in a private Storage bucket. Browsers upload them through signed upload URLs, so the 10 MB server-action limit never applies.
- **Records:** each send writes a `sent_emails` row first, then sends, then marks the row and logs it to HubSpot.

**Tech Stack:** Next.js 16 App Router, Supabase (Postgres, RLS, Storage, service role), Tiptap (new), sanitize-html (new), Gmail API, HubSpot CRM v3, Node test scripts with `loadTs`.

**Spec:** `docs/superpowers/specs/2026-11-17-email-templates-design.md`

## Global Constraints

- **Visitors** never see Templates (nav item, page, Send email, Emails tab). Server actions use `requireMutation('member')`.
- **Who can send:**
  - Clients: the client owner or an admin (`requireClientOwner`).
  - Trials: any member or admin, since trials are shared for editing (`src/app/(app)/trial/actions.ts:171`).
- **One email per ticked contact.** The server loads recipients by contact id from the account. It never takes an address from the browser.
- **Fill-ins:** keys `contact_first_name`, `contact_full_name`, `account_name`, `my_name`, `sales_spoc`, `impl_spoc`, `start_date`, `go_live_date`, `platform_url`.
  - Labels: "Contact first name", "Contact full name", "Account name", "My name", "Sales SPOC", "Implementation SPOC", "Start date", "Go-live date", "Platform URL".
  - Sources follow the spec table. Dates use `d MMM yyyy`.
  - The server refuses to send while any fill-in remains: "Fill in or remove the highlighted fields first."
- **Attachments:** 25 MB total per email (`25 * 1024 * 1024` bytes), counting template files plus added files. Over the limit: "Attachments are over Gmail's 25 MB limit."
- **Google:**
  - Scopes: `openid email https://www.googleapis.com/auth/gmail.send`, with `access_type=offline` and `prompt=consent`.
  - The connected Google email must equal the signed-in user's email, ignoring case. If not: "Connect the Google account you sign in with (`<user email>`)."
- **Environment:** `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GMAIL_TOKEN_KEY` (32 bytes, base64).
  - When any of these is missing, sending shows "Gmail sending isn't set up yet" and nothing else breaks.
  - Redirect URI: `${APP_URL}/api/gmail/callback`.
- **Copy in the UI:**
  - "Connect Gmail", "Reconnect Gmail" (shown when Google answers `invalid_grant`), "Disconnect".
  - HubSpot status: "Not logged in HubSpot" when the deal is linked but logging failed; nothing shown when no deal is linked.
- **Never apply migrations to hosted Supabase.** That's the user's step. Commit locally to `main`; do not push.

## Review Focus

1. **A contact id from another account is posted to the send action:** refuse with "That contact isn't on this account." and send nothing. Pinned in Task 6.
2. **Google consent made with a different Google account than the signed-in user:** refuse and store nothing. Pinned in Task 3.
3. **A fill-in value with HTML or `&`**, for example account name `A&B <Ltd>`, must be escaped in the body and plain text in the subject header. Pinned in Task 1.
4. **Template files plus added files over 25 MB:** refused before any Gmail call. Pinned in Task 6.
5. **A revoked or expired refresh token** (`invalid_grant`): the record is marked failed with "Reconnect Gmail" and the UI offers Reconnect. Pinned in Task 6.

---

### Task 1: Pure email helpers

**Files:**
- Create:
  - `src/lib/email-fillins.ts`
  - `src/lib/email-mime.ts`
  - `src/lib/secret-box.ts`
  - `src/lib/email-html.ts`
- Create: `tests/email-regressions.cjs`
- Modify: `package.json`
  - Add the dependencies `sanitize-html` and `@types/sanitize-html` (dev).
  - Append `&& node tests/email-regressions.cjs` to `test`.

**Interfaces (produces):**

- **`email-fillins.ts`:**
  - `FILL_INS: { key: FillKey; label: string }[]`, in the Global Constraints order; `type FillKey`.
  - `fillInValues(src: FillSource): Record<FillKey, string | null>`, where `FillSource = { kind: 'client' | 'trial'; accountName: string; salesSpoc: string | null; implSpoc: string | null; start: string | null; goLive: string | null; platformUrl: string | null; contactName: string; senderName: string }`. `start` and `goLive` are ISO dates and are formatted `d MMM yyyy`.
  - `fillHtml(html: string, values): { html: string; missing: FillKey[] }` replaces each `<span data-fill="key">…</span>` with the escaped value. A span with no value is kept and its key goes into `missing`.
  - `fillSubject(subject: string, values): { subject: string; missing: FillKey[] }` does the same with `{{key}}` tokens.
  - `hasFillIns(html: string, subject: string): boolean`.
- **`email-html.ts`:**
  - `sanitizeEmailHtml(html: string): string`.
    - Allowed tags: Tiptap output (p, br, strong, em, u, s, h1–h3, ul, ol, li, blockquote, hr, a, span, img, mark).
    - Allowed styles: `color`, `background-color`, `text-align`.
    - Links: http, https and mailto only. Images: `data:image/*` and `cid:` only.
    - `span[data-fill]` is kept.
  - `htmlToPlainText(html: string): string`.
  - `extractInlineImages(html: string): { html: string; inline: { cid: string; contentType: string; data: Buffer }[] }` turns each `data:image/...;base64` source into `cid:img-N`.
- **`email-mime.ts`:**
  - `buildMime(m: { from: string; to: string; subject: string; html: string; text: string; inline: {...}[]; attachments: { name: string; contentType: string; data: Buffer }[] }): string`.
  - Uses CRLF line endings, an RFC 2047 encoded-word subject, and base64 parts.
  - Structure: `multipart/mixed` → `multipart/related` → `multipart/alternative` (text + html) → inline images, then the attachments.
- **`secret-box.ts`:**
  - `seal(plain: string, keyB64: string): string` uses AES-256-GCM and returns `iv.tag.ciphertext` in base64url.
  - `open(sealed: string, keyB64: string): string`.

- [ ] **Step 1: Write the failing tests** in `tests/email-regressions.cjs`, in the style of `tests/phase-billing-regressions.cjs`:

```js
test('fill-ins come from the account, contact and sender', () => {
  const v = fillInValues({ kind: 'trial', accountName: 'A&B <Ltd>', salesSpoc: 'Riti', implSpoc: null, start: '2026-11-01', goLive: null, platformUrl: 'https://x.taqtics.co', contactName: 'Ananya Rao', senderName: 'Ritik Sharma' })
  assert.equal(v.contact_first_name, 'Ananya'); assert.equal(v.start_date, '1 Nov 2026'); assert.equal(v.go_live_date, null)
  const b = fillHtml('<p>Hi <span data-fill="contact_first_name">Contact first name</span>, <span data-fill="account_name">x</span> live <span data-fill="go_live_date">Go-live date</span></p>', v)
  assert.ok(b.html.includes('Hi Ananya, A&amp;B &lt;Ltd&gt; live')); assert.deepEqual(b.missing, ['go_live_date'])
  assert.deepEqual(fillSubject('Welcome {{account_name}}', v), { subject: 'Welcome A&B <Ltd>', missing: [] })
  assert.equal(hasFillIns(b.html, 'ok'), true)
})
test('sanitizing keeps formatting and drops scripts, handlers and unsafe links', () => {
  const out = sanitizeEmailHtml('<p style="color:red;position:fixed" onclick="x()"><strong>a</strong><script>bad()</script><a href="javascript:alert(1)">j</a><a href="https://t.co">ok</a></p>')
  assert.ok(out.includes('<strong>a</strong>') && out.includes('color:red') && out.includes('href="https://t.co"'))
  assert.ok(!/script|onclick|javascript:|position/.test(out))
})
test('inline images become cid parts', () => {
  const r = extractInlineImages('<p><img src="data:image/png;base64,iVBORw0KGgo="></p>')
  assert.ok(r.html.includes('src="cid:img-1"')); assert.equal(r.inline[0].contentType, 'image/png')
})
test('the MIME message carries an encoded subject, both bodies and attachments', () => {
  const raw = buildMime({ from: 'r@taqtics.co', to: 'Ananya Rao <a@x.com>', subject: 'Kick-off — A&B', html: '<p>Hi</p>', text: 'Hi', inline: [], attachments: [{ name: 'plan.pdf', contentType: 'application/pdf', data: Buffer.from('%PDF') }] })
  assert.ok(raw.includes('Subject: =?UTF-8?B?')); assert.ok(raw.includes('multipart/alternative')); assert.ok(raw.includes('filename="plan.pdf"')); assert.ok(raw.includes('\r\n'))
})
test('secrets round-trip and fail with the wrong key', () => {
  const k = Buffer.alloc(32, 7).toString('base64'); const s = seal('refresh-token', k)
  assert.equal(open(s, k), 'refresh-token'); assert.throws(() => open(s, Buffer.alloc(32, 8).toString('base64')))
})
```

- [ ] **Step 2: Run** `node tests/email-regressions.cjs`. **Expected:** FAIL (module not found).
- [ ] **Step 3: Implement** the four modules. Run `npm install sanitize-html @types/sanitize-html`, with the types as a dev dependency.
- [ ] **Step 4: Run** `node tests/email-regressions.cjs && npx tsc --noEmit`. **Expected:** PASS.
- [ ] **Step 5: Commit**: "Email helpers: fill-ins, sanitising, MIME, token sealing".

### Task 2: Database — templates, trial contacts, sent emails, Gmail connections, file bucket

**Files:**
- Create: `supabase/migrations/20261118130000_email_templates.sql`
- Modify: `src/lib/types.ts` (adds `EmailTemplate`, `EmailTemplateFile`, `TrialContact`, `SentEmail`)
- Modify: `tests/email-regressions.cjs`

**Interfaces (produces):** the following tables, all with RLS on.

| Table | Columns | Who reads | Who writes |
|---|---|---|---|
| `email_templates` | `id, name (1–200), subject (≤ 500), body_html, created_by, updated_by, created_at, updated_at` | admin, member | admin, member |
| `email_template_files` | `id, template_id → email_templates ON DELETE CASCADE, name, path, size, content_type, created_at` | admin, member | admin, member |
| `trial_contacts` | the same columns as `client_spocs` (including `phone`), with `trial_account_id` instead of `client_id` | workspace | admin, member |
| `sent_emails` | see below | admin, member | service role only |
| `gmail_connections` | `user_id PK → profiles, google_email, refresh_token_sealed, connected_at` | nobody (`REVOKE ALL` from authenticated) | service role only |

`sent_emails` columns:
- `id`
- `client_id` and `trial_id`, both nullable, with a CHECK that exactly one is set
- `sender_id, sender_email, to_name, to_email, subject, body_html`
- `template_id` (ON DELETE SET NULL) and `template_name`
- `attachment_names text[]`
- `status` (`sending` | `sent` | `failed`) and `error`
- `gmail_message_id`, `hubspot_email_id`
- `hubspot_status` (`logged` | `failed` | `not_linked`)
- `created_at`, `sent_at`

Storage: a private bucket `email-files` with a 25 MB file-size limit and no user policies, inserted the same way as the `signed-cofs` migration.

- [ ] **Step 1: Write the failing test.** It reads the SQL file and asserts:
  - `email_templates`, `email_template_files`, `trial_contacts`, `sent_emails` and `gmail_connections` all exist.
  - `gmail_connections` has `REVOKE ALL ... FROM PUBLIC, anon, authenticated` and no policy.
  - `sent_emails` has the exactly-one CHECK and no insert, update or delete grant to `authenticated`.
  - The bucket id is `'email-files'` and it is not public.
- [ ] **Step 2: Run** `node tests/email-regressions.cjs`. **Expected:** FAIL.
- [ ] **Step 3: Write the migration** following `20261113180000_implementation_tracker.sql` (grants, policies, `private.workspace_role()`), and add the types.
- [ ] **Step 4: Run** `npm test`. **Expected:** PASS, including "all N migrations execute on disposable PostgreSQL".
- [ ] **Step 5: Apply to the LOCAL Supabase only** (`docker exec -i supabase_db_impl-local-pentest psql -U postgres < file`), then commit: "Email templates: tables, trial contacts, sent emails, Gmail connections".

### Task 3: Connect Gmail

**Files:**
- Create: `src/lib/gmail.ts` (server only)
- Create: `src/app/api/gmail/connect/route.ts` and `src/app/api/gmail/callback/route.ts`
- Create: `src/app/(app)/email-actions.ts` (`'use server'`)
- Modify: `tests/email-regressions.cjs`, `DEPLOYMENT.md` (setup steps: redirect URI, three env vars, key generation command)

**Interfaces (produces):**
- **`gmail.ts`:**
  - `gmailConfigured(): boolean`.
  - `authUrl(state: string, loginHint: string): string`.
  - `exchangeCode(code: string): Promise<{ refreshToken: string; email: string }>`. The email comes from the id_token.
  - `accessToken(userId: string): Promise<string>` reads and opens the sealed token with the admin client. It throws `GmailReconnect` on `invalid_grant` or when no row exists.
  - `sendRaw(accessToken: string, raw: string): Promise<{ id: string }>` posts to `https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media` with `Content-Type: message/rfc822`.
  - `connectionMatches(googleEmail: string, userEmail: string): boolean`.
- **`email-actions.ts`:**
  - `gmailStatusAction(): Promise<{ configured: boolean; connected: boolean; email: string | null }>`.
  - `disconnectGmailAction(): Promise<{ error?: string }>` deletes the row and revokes at `https://oauth2.googleapis.com/revoke`.
- **Routes:**
  - `connect` is members only. It sets a random `gmail_oauth_state` httpOnly, SameSite=Lax cookie (10 minutes) and redirects to `authUrl`. A `?return=` path, which must start with `/`, is stored in the cookie.
  - `callback` checks the state against the cookie, exchanges the code, and checks `connectionMatches`. If they match it upserts the sealed token and redirects back with `?gmail=connected`. Otherwise it redirects with `?gmail=error&reason=…`.

- [ ] **Step 1: Write the failing tests:**
  - `connectionMatches('Ritik@Taqtics.co', 'ritik@taqtics.co') === true`; `('other@gmail.com', 'ritik@taqtics.co') === false`.
  - A source check that the callback rejects when the state doesn't equal the cookie before calling `exchangeCode`, and calls `connectionMatches` before the upsert.
- [ ] **Step 2: Run.** **Expected:** FAIL.
- [ ] **Step 3: Implement.** Use `fetch` only, with no Google SDK.
- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. **Expected:** PASS.
- [ ] **Step 5: Commit**: "Connect Gmail: consent, sealed refresh token, status and disconnect".

### Task 4: Templates page and editor

**Files:**
- Create:
  - `src/components/email/EmailEditor.tsx` (Tiptap: StarterKit, Underline, TextStyle + Color, Highlight, TextAlign, Link, Image as base64 at 2 MB max each, plus a custom `FillIn` inline node with `parseHTML` `span[data-fill]` and `renderHTML` `['span', { 'data-fill': key, class: 'fill-in' }, label]`; the toolbar has every format in spec goal 4 and a "Fill-in" menu)
  - `src/app/(app)/templates/page.tsx` (server: `notFound()` for visitors), `TemplatesClient.tsx`
  - `src/app/(app)/templates/actions.ts`
- Modify:
  - `src/components/Sidebar.tsx`: a `NavLink` "Templates" with the lucide `Mail` icon after Analytics, shown when `user.role !== 'visitor'`.
  - `src/app/globals.css`: a `.fill-in` chip style; amber when unfilled.
- Modify: `package.json`: add the Tiptap packages (`@tiptap/react`, `@tiptap/pm`, `@tiptap/starter-kit`, and the extensions above).

**Interfaces (produces):**
- `saveTemplateAction(input: { id?: string; name: string; subject: string; bodyHtml: string }): Promise<{ id?: string; error?: string }>` sanitises the body with `sanitizeEmailHtml`.
- `deleteTemplateAction(id: string)`.
- `templateUploadUrlAction(templateId: string, name: string, size: number, contentType: string): Promise<{ path: string; token: string } | { error: string }>` creates a signed upload URL with the admin client at `templates/<templateId>/<uuid>-<safe name>` and checks the 25 MB total for that template.
- `addTemplateFileAction(templateId, { path, name, size, contentType })` and `removeTemplateFileAction(fileId)` (which also removes the stored object).
- **The page:**
  - A list of templates (name, subject, last edited by, attachments count), New template, and edit in place with name, subject (with a Fill-in menu inserting `{{key}}`), the body editor and files.
  - A Gmail connection strip at the top: Connect Gmail / connected as … / Disconnect.

- [ ] **Step 1: Write the failing tests.** Source checks:
  - The page calls `notFound()` for the visitor role.
  - Every action starts with `requireMutation('member')`.
  - `saveTemplateAction` calls `sanitizeEmailHtml`.
  - The Sidebar Templates link is inside a `user.role !== 'visitor'` condition.
- [ ] **Step 2: Run.** **Expected:** FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. **Expected:** PASS. Then **verify in the local preview:**
  - Create a template with bold, a list, a colour, a link, the fill-ins "Contact first name" and "Account name", and one PDF.
  - Reload and check it's all kept.
  - Then delete it.
- [ ] **Step 5: Commit**: "Templates page with rich editor, fill-ins and attachments".

### Task 5: Contacts on free trials

**Files:**
- Modify: `src/app/(app)/clients/[id]/ClientSpocs.tsx`. Add a prop `kind: 'client' | 'trial'` (default `'client'`) that picks client or trial actions. The heading and fields stay the same.
- Modify: `src/app/(app)/trial/actions.ts`. Add `addTrialContactAction(trialId, fields: ContactInput)`, `updateTrialContactAction(contactId, trialId, fields)` and `deleteTrialContactAction(contactId, trialId)`. They use `contactFields()` and `requireMutation('member')`, and every query is scoped by `trial_account_id`.
- Modify: `src/app/(app)/trial/[id]/page.tsx` and `TrialDetailClient.tsx`. Load `trial_contacts` and render `<ClientSpocs kind="trial" …>` in the side column. Editing is for non-visitors.

- [ ] **Step 1: Write the failing test.** A source check that every trial contact action scopes by `.eq('trial_account_id', trialId)` and calls `contactFields`.
- [ ] **Step 2: Run.** **Expected:** FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. **Expected:** PASS. **Preview:** add, edit and delete a contact on a local trial.
- [ ] **Step 5: Commit**: "Free trials get a contact list".

### Task 6: Compose, send, record, HubSpot, Emails tab

**Files:**
- Create: `src/components/email/ComposeEmail.tsx`:
  - A modal with a template picker (or blank), a contact checklist (only contacts with an email can be ticked) and the subject.
  - The `EmailEditor` shows the per-contact preview for the first ticked contact, with fill-ins that have no value in amber.
  - The template's files can be removed for this email; more files can be added through a signed upload, `composeUploadUrlAction`.
  - A total-size meter, the Gmail strip, and Send.
- Create: `src/components/email/SentEmails.tsx`. The Emails tab lists rows: to, subject, sender, time, status, HubSpot status, and the body when opened.
- Modify: `src/app/(app)/email-actions.ts`. Add `composeUploadUrlAction(kind, accountId, name, size, contentType)` (path `uploads/<userId>/<uuid>-<name>`) and `sendEmailAction(input)`.
- Modify: `src/lib/hubspot.ts`. Add `createEmail(p: { dealId: string; companyIds: string[]; contactId: string | null; subject: string; html: string; text: string; fromEmail: string; toEmail: string; at: string }): Promise<string>`. It posts to `/crm/v3/objects/emails` with `hs_email_direction: 'EMAIL'` and `hs_email_status: 'SENT'`, associated with the deal (210), the companies (186) and the contact (198). Also add `findContactIdByEmail(email): Promise<string | null>`.
- Modify:
  - `src/app/(app)/clients/[id]/AccountActivity.tsx`: an "Emails" tab for non-visitors.
  - `src/app/(app)/trial/[id]/TrialNotes.tsx`: the same tab.
  - Both pages: a **Send email** button in the account header for users who can send.
- Modify: `src/lib/changelog.ts` (one plain-words entry) and `tests/email-regressions.cjs`.

**Interfaces:**
- **Consumes:**
  - Task 1: all helpers.
  - Task 3: `accessToken`, `sendRaw`, `GmailReconnect`, `gmailConfigured`.
  - Task 4: template tables.
- **Produces:**
  - `composeContextAction(kind, accountId): Promise<{ base: Omit<FillSource, 'contactName' | 'senderName'>; senderName: string; contacts: { id; name; email }[]; templates: (EmailTemplate & { files: EmailTemplateFile[] })[]; gmail: GmailStatus } | { error }>`. The compose box and the send action use the same values.
    - On a client, it reads the account through `accountStatus` (from `src/lib/implementations.ts`).
    - `start`: `startOf(status.plan)`.
    - `goLive`: the current phase's `go_live_date` on a phased account, otherwise `rollout_confirmations.confirmed_date`.
    - `implSpoc`: the phase owner's name, else the account owner's.
    - On a trial: `start` is `trial_start_date`, `goLive` is null, `implSpoc` is the owner's name and `platformUrl` is `trial_url`.

  ```ts
  sendEmailAction(input: {
    kind: 'client' | 'trial'
    accountId: string
    contactIds: string[]
    templateId: string | null
    subject: string
    bodyHtml: string
    templateFileIds: string[]
    uploads: { path: string; name: string; size: number; contentType: string }[]
  }): Promise<{
    results: { contactId: string; status: 'sent' | 'failed'; error?: string; hubspot: 'logged' | 'failed' | 'not_linked' }[]
    error?: string
    reconnect?: boolean
  }>
  ```

  It runs in this order:
  1. `requireMutation('member')`, then the account permission from Global Constraints.
  2. Load the contacts by id, scoped to the account. Refuse any id not found with "That contact isn't on this account." and refuse contacts without an email.
  3. Load the template files by id, scoped to the template.
  4. Check every upload path starts with `uploads/<userId>/`.
  5. Sum the sizes and refuse anything over 25 MB.
  6. Sanitise the body.
  7. Get the access token. On `GmailReconnect`, return `{ reconnect: true }` and send nothing.
  8. Download the files once.
  9. For each contact:
     1. Fill the subject and body (refuse if `missing.length` or `hasFillIns`).
     2. Extract the inline images and build the MIME message.
     3. Insert a `sent_emails` row with status `sending` using the admin client.
     4. `sendRaw`, then update the row to `sent` with the Gmail id (or to `failed` with the error).
     5. If the account has a `hubspot_deal_id`, call `createEmail` and update `hubspot_status`.
  10. Delete the uploads afterwards.
  11. `logAction` on clients: "sent an email", with detail `<subject> to <name>`.

- [ ] **Step 1: Write the failing tests:**
  - Source checks, in order within `sendEmailAction`:
    - contacts are loaded with the account scope;
    - the "That contact isn't on this account." refusal comes before `accessToken(`;
    - the 25 MB check comes before `accessToken(`;
    - `sending` is inserted before `sendRaw(`;
    - `GmailReconnect` returns `reconnect: true`.
  - `createEmail` builds the association ids 210, 186 and 198.
- [ ] **Step 2: Run.** **Expected:** FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. **Expected:** PASS. **Preview (local):** compose from a template on a local client with two contacts, one of them without an email. Check:
  - only one can be ticked;
  - an unfilled go-live shows amber and Send is refused until it's removed;
  - with no Google env set, the strip reads "Gmail sending isn't set up yet" and Send is disabled.

  Real sending is checked by the user after setup.
- [ ] **Step 5: Commit**: "Send email from templates: compose, Gmail send, Emails tab, HubSpot log".
