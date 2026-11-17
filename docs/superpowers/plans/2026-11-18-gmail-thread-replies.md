# Gmail Thread Replies Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Let a member send a template as a reply inside an existing Gmail thread, using either Reply all or Only ticked contacts.

**Architecture:**
- Connect Gmail adds `gmail.readonly`. Each connection records the scopes it was granted.
- Pure helpers take a thread's metadata and work out the reply's parent message, subject, headers and Reply-all recipients. They are unit-tested.
- The send action gains a thread mode. It reads the thread on the server, sends through Gmail's multipart upload with `threadId`, and records the reply with its recipients and thread id.

**Tech Stack:** Next.js 16, Supabase, Gmail API v1 (threads.list, threads.get with `format=metadata`, messages.send multipart upload), HubSpot CRM v3, Node test scripts.

**Spec:** `docs/superpowers/specs/2026-11-18-gmail-thread-replies-design.md`

## Global Constraints

- **Scopes:** `openid email https://www.googleapis.com/auth/gmail.send https://www.googleapis.com/auth/gmail.readonly`.
  - A consent missing `gmail.send` is refused, as today.
  - A consent missing `gmail.readonly` is refused with `reason=no_read_scope`, shown as "Allow Gmail to read your mail so you can reply in threads."
- **Existing connections** with no stored scopes count as send-only. They show "Reconnect Gmail to reply in threads", and new emails keep working.
- **Mode switch copy:** "New email" (the default) and "Reply in a Gmail thread". The reply choices are "Reply all" and "Only ticked contacts".
- **Default thread list:** the 10 most recent threads from the last 12 months involving any of the account's contact emails. Search returns up to 10 and uses Gmail's search syntax.
- **Parent message:** the latest message in the thread that does not carry the `DRAFT` label.
  - `In-Reply-To` is the parent's Message-ID.
  - `References` is the parent's References followed by its Message-ID.
  - The subject is the parent's subject with "Re: " added unless it already starts with "Re:" (case-insensitive).
  - The template subject is ignored in thread mode.
- **Reply all recipients:**
  - If the parent is from someone else: To is the parent's From plus its To addresses, and Cc is its Cc.
  - If the parent is from the sender: To and Cc are the parent's To and Cc.
  - The sender's own address is always removed, and addresses are de-duplicated, ignoring case.
- **Reply all needs a contact:** refuse the send with "This thread has none of this account's contacts on it." when no recipient is an account contact. Contact tick boxes are hidden in Reply all.
- **Contact-name fill-ins in Reply all** come from the first To recipient who is an account contact.
- **Only ticked contacts:** one reply per ticked contact. Every reply uses the same parent, and To is that contact alone.
- **No quoted history** in the reply body.
- **Record:**
  - `sent_emails.to_email` holds the To addresses joined with ", ".
  - New columns: `cc_emails text[] NOT NULL DEFAULT '{}'` and `gmail_thread_id text`.
  - The Emails tab shows "Reply in thread" when `gmail_thread_id` is set.
- **HubSpot:** log on the deal and its companies, and associate every recipient who is an account contact and exists in HubSpot.
- **Unchanged rules:** 25 MB attachments, server-side fill-in checks, visitors excluded, and the client-owner and member rule.
- **Never touch hosted services.** Commit to `main` locally and do not push.

## Review Focus

1. **The sender's own Gmail alias** appears in the thread with a different case, for example `Ritik.Sharma@Taqtics.co`. It must still be removed from Reply all. Pinned in Task 1.
2. **A thread whose latest message is a draft:** the reply follows the latest non-draft message. Pinned in Task 1.
3. **A subject that already starts with "RE:" or "re:"** must not become "Re: RE: …". Pinned in Task 1.
4. **A threadId from the browser that isn't in the sender's mailbox,** or a mailbox with no contacts on the thread: the send is refused before Gmail is called. Pinned in Task 3.
5. **A send-only connection** tries thread mode: the action returns `reconnect: true` and nothing is sent. Pinned in Task 3.

---

### Task 1: Thread helpers and MIME reply headers

**Files:**
- Create: `src/lib/gmail-threads.ts` (pure, browser-safe)
- Modify: `src/lib/email-mime.ts`
- Modify: `tests/email-regressions.cjs`

**Interfaces (produces):**
- `type ThreadMessage = { id: string; labelIds: string[]; from: string; to: string[]; cc: string[]; subject: string; messageId: string; references: string; date: string; snippet: string }`. Addresses are bare and lower-cased.
- `parseAddressList(header: string): { name: string; email: string }[]` handles quoted names with commas and `Name <a@x>` forms.
- `replyParent(messages: ThreadMessage[]): ThreadMessage | null` returns the latest message without the `DRAFT` label, by `date`.
- `replySubject(subject: string): string`.
- `replyAllRecipients(parent: ThreadMessage, self: string): { to: string[]; cc: string[] }`.
- `replyHeaders(parent: ThreadMessage): { inReplyTo: string; references: string }`.
- `MimeMessage` gains optional `cc?: string`, `inReplyTo?: string` and `references?: string`.
  - `buildMime` writes `Cc`, `In-Reply-To` and `References` only when they are set.
  - All three go through the existing `line()` CR/LF guard. Cc uses the same address encoding as To; split on commas so each address is encoded separately.

- [ ] **Step 1: Write the failing tests**

```js
test('reply subject adds Re: once', () => {
  assert.equal(replySubject('Kick-off'), 'Re: Kick-off'); assert.equal(replySubject('RE: Kick-off'), 'RE: Kick-off'); assert.equal(replySubject('re:Kick-off'), 're:Kick-off')
})
test('the reply follows the latest non-draft message and keeps the references chain', () => {
  const m = (id, date, extra = {}) => ({ id, labelIds: [], from: 'a@client.com', to: ['me@taqtics.co'], cc: [], subject: 'Kick-off', messageId: `<${id}@x>`, references: '', date, snippet: '', ...extra })
  const p = replyParent([m('1', '2026-11-01T10:00:00Z'), m('2', '2026-11-02T10:00:00Z', { references: '<1@x>' }), m('3', '2026-11-03T10:00:00Z', { labelIds: ['DRAFT'] })])
  assert.equal(p.id, '2'); assert.deepEqual(replyHeaders(p), { inReplyTo: '<2@x>', references: '<1@x> <2@x>' })
})
test('reply all follows Gmail and never includes the sender', () => {
  const fromClient = { from: 'a@client.com', to: ['ritik.sharma@taqtics.co', 'b@client.com'], cc: ['c@client.com', 'A@client.com'] }
  assert.deepEqual(replyAllRecipients(fromClient, 'Ritik.Sharma@Taqtics.co'), { to: ['a@client.com', 'b@client.com'], cc: ['c@client.com'] })
  const fromMe = { from: 'ritik.sharma@taqtics.co', to: ['a@client.com'], cc: ['ritik.sharma@taqtics.co'] }
  assert.deepEqual(replyAllRecipients(fromMe, 'ritik.sharma@taqtics.co'), { to: ['a@client.com'], cc: [] })
})
test('address lists parse quoted names with commas', () => {
  assert.deepEqual(parseAddressList('"Rao, Ananya" <a@x.com>, b@y.com').map(a => a.email), ['a@x.com', 'b@y.com'])
})
test('MIME carries Cc and reply headers only when set, without line breaks', () => {
  const raw = buildMime({ from: 'r@t.co', to: 'a@x.com', cc: 'b@x.com, Zoë <z@x.com>', subject: 'Re: Hi', html: '<p>x</p>', text: 'x', inline: [], attachments: [], inReplyTo: '<1@x>\r\nBcc: e@vil', references: '<0@x> <1@x>' })
  const head = raw.split('\r\n\r\n')[0]
  assert.ok(/^Cc: b@x\.com, =\?UTF-8\?B\?/m.test(head)); assert.ok(/^In-Reply-To: <1@x> Bcc: e@vil$/m.test(head)); assert.ok(!/^Bcc:/m.test(head))
  assert.ok(!/^Cc:/m.test(buildMime({ from: 'r@t.co', to: 'a@x.com', subject: 's', html: '', text: '', inline: [], attachments: [] }).split('\r\n\r\n')[0]))
})
```

- [ ] **Step 2: Run** `node tests/email-regressions.cjs`. **Expected:** FAIL, because the module is missing.
- [ ] **Step 3: Implement** the helpers above.
- [ ] **Step 4: Run** `node tests/email-regressions.cjs && npx tsc --noEmit`. **Expected:** PASS.
- [ ] **Step 5: Commit**: "Gmail thread helpers: reply parent, subject, headers and recipients; MIME Cc and reply headers".

### Task 2: Read access, scopes recorded, thread search

**Files:**
- Create: `supabase/migrations/20261118140000_gmail_thread_replies.sql` adds three columns:
  - `gmail_connections.scopes text`
  - `sent_emails.cc_emails text[] NOT NULL DEFAULT '{}'`
  - `sent_emails.gmail_thread_id text`
- Modify: `src/lib/gmail.ts`
  - The scopes in Global Constraints.
  - `grantsRead(scope)`, and `exchangeCode` throws `GmailNoReadScope` when read access is missing. It now returns `{ refreshToken, email, scopes }`.
  - `readScopeGranted(scopes: string | null): boolean`.
  - `gmailNotice` maps `no_read_scope`.
  - `listThreads(token: string, query: string, max = 10): Promise<ThreadSummary[]>`, using threads.list then threads.get with `format=metadata` and `metadataHeaders` From, To, Cc, Subject, Message-ID, References and Date.
  - `getThread(token: string, threadId: string): Promise<ThreadMessage[]>`.
- Modify: `src/app/api/gmail/callback/route.ts` maps `GmailNoReadScope` to `no_read_scope` and stores `scopes` on upsert.
- Modify: `src/lib/types.ts`. `GmailStatus` gains `canReadThreads: boolean`. `SentEmail` gains `cc_emails: string[]` and `gmail_thread_id: string | null`.
- Modify: `src/app/(app)/email-actions.ts`
  - `gmailStatusAction` sets `canReadThreads`.
  - New `searchThreadsAction(kind, accountId, query: string | null): Promise<{ threads: ThreadSummary[] } | { error: string; reconnect?: boolean }>`, with the same permission checks as sending. A null query builds the default list from the account's contact emails: `{from:a to:a from:b to:b …} newer_than:1y`.
- Modify: `tests/email-regressions.cjs`.
- **Interfaces (produces):** `type ThreadSummary = { id: string; subject: string; people: string[]; lastDate: string; snippet: string }`, exported from `gmail-threads.ts`.

- [ ] **Step 1: Write the failing tests:**
  - `grantsRead` and `readScopeGranted(null) === false`.
  - With a stubbed token endpoint, `exchangeCode` throws `GmailNoReadScope` when read access is missing.
  - The default query for contacts `a@x.com` and `b@y.com` contains both and `newer_than:1y`.
  - `searchThreadsAction` returns `{ reconnect: true }` when the stored scopes lack read access. Use the fake database pattern.
  - A SQL check that the migration adds the three columns.
- [ ] **Step 2: Run.** **Expected:** FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. **Expected:** PASS. Apply the migration to the LOCAL Supabase only.
- [ ] **Step 5: Commit**: "Gmail read access: scopes recorded, thread search".

### Task 3: Send into a thread

**Files:**
- Modify: `src/lib/gmail.ts`: `sendRaw(token, raw, threadId?: string)`. With a thread id it uses `uploadType=multipart` with metadata `{ threadId }`; without one, it is unchanged.
- Modify: `src/lib/hubspot.ts`: `createEmail` accepts `contactIds: string[]` in place of `contactId`. Update the existing caller.
- Modify: `src/app/(app)/email-actions.ts`: `sendEmailAction` input gains `thread?: { id: string; mode: 'reply_all' | 'ticked' }`. In thread mode the action follows these rules:
  1. Run the same permission check as today.
  2. Refuse with `reconnect: true` when the stored scopes lack read access.
  3. Read the thread with the sender's token. A Gmail 404 is refused with "That thread isn't in your Gmail."
  4. Work out the parent, the subject and the headers.
  5. `reply_all`:
     - The recipients come from `replyAllRecipients`.
     - Refuse when none of them is an account contact.
     - The fill-in contact is the first To recipient who is an account contact.
     - One send, and one row, with `to_email` joined, `cc_emails` and `gmail_thread_id`.
  6. `ticked`: today's per-contact loop, with the thread subject, the headers and the thread id.
  7. Everything else, including the order of checks, the 25 MB limit and the record-first rule, stays as it is.
- Modify: `src/components/email/ComposeEmail.tsx`
  - The mode switch, the thread list (default list plus search), and the reply choice.
  - Contact ticks are hidden in Reply all.
  - The subject is read-only and shows the thread's subject.
  - The "Reconnect Gmail to reply in threads" prompt for send-only connections.
- Modify: `src/components/email/SentEmails.tsx`: a "Reply in thread" mark, with Cc shown.
- Modify: `src/lib/changelog.ts`: one plain-words entry.
- Modify: `tests/email-regressions.cjs`.

- [ ] **Step 1: Write the failing tests.** These are behaviour tests with the fake database and stubbed Gmail fetch, in the style of the existing `sendEmailAction` tests:
  - **Reply all** sends one message with `threadId`, the "Re:" subject, the In-Reply-To header and the Cc line, and writes one row with `cc_emails` and `gmail_thread_id`.
  - **Reply all** on a thread with no account contacts is refused with "This thread has none of this account's contacts on it." There are no Gmail send calls and no writes.
  - **A thread id Gmail returns 404 for** is refused with "That thread isn't in your Gmail.", with no send.
  - **A send-only connection in thread mode** returns `{ reconnect: true }`, with no Gmail calls.
  - **Ticked mode with two contacts** sends two messages with the same `threadId` and In-Reply-To.
- [ ] **Step 2: Run.** **Expected:** FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run** `npm test && npx tsc --noEmit`. **Expected:** PASS. **Preview (local):** with Gmail not configured, check the mode switch and the reconnect prompt render. Real thread replies are checked by the user after deploy.
- [ ] **Step 5: Commit**: "Reply in a Gmail thread from the compose box".
