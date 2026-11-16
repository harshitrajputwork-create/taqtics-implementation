# HubSpot Logs Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A HubSpot logs tab on every implementation and free-trial page, each account linked to one HubSpot deal (auto, picked, or created), and every non-private note copied to that deal.

**Architecture:** Server-only calls to the HubSpot CRM API through one module with a private-app token; nothing from HubSpot is stored except link ids. Notes are pushed after save with Next.js `after()`, claimed so they are never sent twice, and retried when the account page opens. Visitors never reach any HubSpot data.

**Tech Stack:** Next.js 16.3 App Router (server actions, `after` from `next/server`), Supabase (Postgres + RLS), HubSpot CRM v3/v4 REST via `fetch`, tests in plain Node (`tests/*.cjs`, PGlite for SQL).

**Spec:** `docs/superpowers/specs/2026-11-16-hubspot-logs-design.md` — read it first; this plan argues from it.

## Global Constraints

- Token: env var `HUBSPOT_ACCESS_TOKEN`, read only on the server; never sent to the browser, never logged. Without it every HubSpot feature reports "HubSpot is not connected" and notes save as today.
- No new npm dependency.
- Visitors: no HubSpot tab, and every HubSpot server action refuses them (`requireMutation()` → "Visitors have read-only access.").
- Never render HubSpot HTML; show plain text only.
- Private notes (`is_personal = true`) are never sent. All other notes are, including ones with no team/kind.
- A HubSpot failure never fails or slows saving, deleting or opening an account.
- Cap the tab at the latest 100 items with a "See the rest in HubSpot" link.
- Copy is plain English in the app's style (sentence case, no "Error:" prefixes).

## Review Focus

1. **No token / bad token / HubSpot down** — tab says "HubSpot is not connected" or "Could not reach HubSpot" with Try again; saving a note still works. Tests in Tasks 3 and 4.
2. **429 or network error while pushing** — note stays unsent, its claim expires after 2 minutes and the next page open sends it once. Test in Task 4.
3. **Hostile HubSpot content** (`<script>`, `<img onerror>`, entities in email bodies) — shown as inert text. Test in Task 2.
4. **Near-miss names** ("Sahrudya Hospitality Pvt. Ltd." vs "Sahrudya Hospitality"; "FnF" vs "FnF Kerala" and "FnF Expansion") — only one clear match auto-links. Test in Task 2.
5. **Deleting a note whose HubSpot copy is already gone (404)** — counts as deleted, no warning. Test in Task 3.

---

### Task 1: Database links and the link function

**Files:**
- Create: `supabase/migrations/20261116120000_hubspot_links.sql`
- Modify: `src/lib/types.ts` (Client, TrialAccount, ClientNoteEntry/ClientNote, ConfigOption)
- Test: `tests/backend-regressions.cjs` (new block next to the `set_account_flag` checks, ~line 435)

**Interfaces:**
- Produces columns: `clients.hubspot_deal_id text`, `clients.hubspot_auto_match boolean NOT NULL DEFAULT true`, same two on `trial_accounts`; `client_notes.hubspot_note_id text`, `client_notes.hubspot_sending_at timestamptz`; `config_options.hubspot_owner_id text`. Deal/owner ids are digit strings: `CHECK (hubspot_deal_id IS NULL OR hubspot_deal_id ~ '^[0-9]{1,20}$')`.
- Produces `public.set_hubspot_deal(p_kind text, p_id uuid, p_deal_id text) RETURNS void`, SECURITY DEFINER, `search_path = ''`, same role check as `set_account_flag` (admin or member, else 'Only workspace members can link HubSpot deals.'). Sets `hubspot_deal_id = p_deal_id` and `hubspot_auto_match = (p_deal_id IS NOT NULL)` on `clients` (`p_kind='client'`) or `trial_accounts` (`'trial'`); 'Unknown account type.' / 'Account not found.' otherwise. `REVOKE ... FROM PUBLIC, anon; GRANT EXECUTE ... TO authenticated`.
- `hubspot_note_id` / `hubspot_sending_at` are written only by the service role (Task 4); no grant to `authenticated`.
- Types: add the fields above as optional `string | null` / `boolean` to the matching interfaces.

- [ ] **Step 1: Write the failing test** in `tests/backend-regressions.cjs`, inside the existing PGlite flow:
```js
// HubSpot deal links: members link, unlinking stops auto-match, visitors cannot.
await as('member'); await db.query("SELECT public.set_hubspot_deal('trial',$1,'12345678901')",[trial])
assert.deepEqual((await db.query('SELECT hubspot_deal_id,hubspot_auto_match FROM public.trial_accounts WHERE id=$1',[trial])).rows[0],{hubspot_deal_id:'12345678901',hubspot_auto_match:true})
await db.query("SELECT public.set_hubspot_deal('trial',$1,NULL)",[trial])
assert.equal(await scalar('SELECT hubspot_auto_match FROM public.trial_accounts WHERE id=$1',[trial]),false)
await assert.rejects(db.query("SELECT public.set_hubspot_deal('trial',$1,'abc')",[trial]), e => e.code === '23514')
await assert.rejects(db.query("SELECT public.set_hubspot_deal('lead',$1,'1')",[trial]),/Unknown account type/)
await as('visitor'); await assert.rejects(db.query("SELECT public.set_hubspot_deal('trial',$1,'1')",[trial]),/Only workspace members/)
await as('member'); await assert.rejects(db.query("UPDATE public.client_notes SET hubspot_note_id='1' WHERE id=$1",[blocker]),/permission denied/)
```
- [ ] **Step 2: Run** `node tests/backend-regressions.cjs` — expect FAIL (function does not exist).
- [ ] **Step 3: Write the migration and type fields** described in Interfaces. Record nothing else; keep the existing audit triggers (link changes on `clients`/`trial_accounts` are audited by them).
- [ ] **Step 4: Run** `node tests/backend-regressions.cjs` — expect PASS; then `npx tsc --noEmit` — clean.
- [ ] **Step 5: Commit** `git commit -m "HubSpot: deal link columns and set_hubspot_deal"`.

### Task 2: Pure HubSpot helpers (matching, note body, plain text, merging)

**Files:**
- Create: `src/lib/hubspot-format.ts`
- Create: `tests/hubspot-regressions.cjs` (copy the `loadTs` helper from `tests/cof-agreement-regressions.cjs`), and append `&& node tests/hubspot-regressions.cjs` to the `test` script in `package.json`.

**Interfaces (all exported from `src/lib/hubspot-format.ts`):**
- `normalizeCompanyName(name: string): string` — lower case, `&`→`and`, punctuation to spaces, drops the words `pvt private ltd limited llc wll inc co company`, collapses spaces, trims.
- `autoMatchDeal(accountName: string, deals: { id: string; name: string }[], takenDealIds: string[]): string | null` — among deals not in `takenDealIds`, those whose normalized name equals the normalized account name or starts with it followed by a space; returns the id only if exactly one.
- `type NoteForHubspot = { content: string; note_team: 'sales' | 'impl' | null; note_kind: 'note' | 'meeting' | 'call' | 'email' | null; is_blocker: boolean; spoke_with: string | null; deadline: string | null; author_name: string | null }`
- `hubspotNoteBody(note: NoteForHubspot): string` — HTML-escaped lines joined with `<br>`: first line `[Sales|IMPL] · [Note|Meeting|Call|Email] · by <author>`, leaving out parts that are null, so no team and no kind gives `Note · by <author>`; then `Blocker` if `is_blocker`; then the content (newlines → `<br>`); then `Spoke with: <name>` and `Follow up: <d MMM yyyy>` when present. Author falls back to `Someone`.
- `htmlToText(html: string | null | undefined, max = 300): string` — strips tags (including `<script>`/`<style>` contents), decodes `&amp; &lt; &gt; &quot; &#39; &nbsp;` and numeric entities, collapses whitespace, truncates to `max` with `…`.
- `type HubspotActivity = { id: string; type: 'note' | 'email' | 'call' | 'meeting' | 'task'; at: string; ownerId: string | null; title: string; preview: string; full: string }`
- `mergeActivities(lists: HubspotActivity[][], ownNoteIds: string[], cap = 100): { items: HubspotActivity[]; more: boolean }` — dedupe by `id`, drop `ownNoteIds`, newest `at` first, cap.

- [ ] **Step 1: Write failing tests** in `tests/hubspot-regressions.cjs`:
```js
const f = loadTs('src/lib/hubspot-format.ts')
test('names normalise company suffixes and punctuation', () => {
  assert.equal(f.normalizeCompanyName('Sahrudya Hospitality Pvt. Ltd.'), 'sahrudya hospitality')
  assert.equal(f.normalizeCompanyName('Family Food Centre W.L.L'), 'family food centre')
  assert.equal(f.normalizeCompanyName('Barns & Co'), 'barns and')
})
test('auto-match links only one clear deal', () => {
  const deals = [{ id: '1', name: 'Sahrudya Hospitality Pvt Ltd' }, { id: '2', name: 'FnF Kerala' }, { id: '3', name: 'FnF Expansion' }, { id: '4', name: 'Quickmart Kenya - Renewal' }]
  assert.equal(f.autoMatchDeal('Sahrudya Hospitality', deals, []), '1')
  assert.equal(f.autoMatchDeal('FnF', deals, []), null)
  assert.equal(f.autoMatchDeal('Quickmart Kenya', deals, []), '4')
  assert.equal(f.autoMatchDeal('Sahrudya Hospitality', deals, ['1']), null)
  assert.equal(f.autoMatchDeal('Sahrudya', deals, []), null)
})
test('note body names team, kind and author and escapes the text', () => {
  const base = { content: 'Store list <pending>\nCall Tue', note_team: 'impl', note_kind: 'call', is_blocker: true, spoke_with: 'Ravi', deadline: '2026-11-20', author_name: 'Lakshmi Sharma' }
  assert.equal(f.hubspotNoteBody(base), 'IMPL · Call · by Lakshmi Sharma<br>Blocker<br>Store list &lt;pending&gt;<br>Call Tue<br>Spoke with: Ravi<br>Follow up: 20 Nov 2026')
  assert.equal(f.hubspotNoteBody({ ...base, note_team: null, note_kind: null, is_blocker: false, spoke_with: null, deadline: null, author_name: null, content: 'x' }), 'Note · by Someone<br>x')
})
test('HubSpot HTML becomes inert plain text', () => {
  assert.equal(f.htmlToText('<p>Hi&nbsp;<b>Ravi</b> &amp; team</p><script>alert(1)</script><img src=x onerror=alert(2)>'), 'Hi Ravi & team')
  assert.equal(f.htmlToText('a'.repeat(305)).length, 301)
})
test('activities merge without duplicates or our own notes, newest first, capped', () => {
  const a = (id, at) => ({ id, type: 'note', at, ownerId: null, title: '', preview: '', full: '' })
  const r = f.mergeActivities([[a('1', '2026-11-01'), a('2', '2026-11-03')], [a('2', '2026-11-03'), a('3', '2026-11-02')]], ['3'], 1)
  assert.deepEqual(r.items.map(x => x.id), ['2']); assert.equal(r.more, true)
})
```
- [ ] **Step 2: Run** `node tests/hubspot-regressions.cjs` — expect FAIL (module missing).
- [ ] **Step 3: Implement `src/lib/hubspot-format.ts`** per Interfaces (use `date-fns` `format` for the follow-up date).
- [ ] **Step 4: Run** `node tests/hubspot-regressions.cjs` — PASS.
- [ ] **Step 5: Commit** `git commit -m "HubSpot: name matching, note body and plain-text helpers"`.

### Task 3: HubSpot API client

**Files:**
- Create: `src/lib/hubspot.ts` (server-only; never import it from a `'use client'` file)
- Test: `tests/hubspot-regressions.cjs` (stub `globalThis.fetch` and `process.env.HUBSPOT_ACCESS_TOKEN` per test)

**Interfaces (exported from `src/lib/hubspot.ts`):**
- `class HubspotError extends Error { status: number }`; `hubspotConfigured(): boolean`.
- Internal `hs<T>(path: string, init?: RequestInit): Promise<T>` → `https://api.hubapi.com${path}`, `Authorization: Bearer <token>`, JSON; non-2xx throws `HubspotError` with status; no token throws `HubspotError('HubSpot is not connected.', 0)`.
- `type DealSummary = { id: string; name: string; pipelineLabel: string | null; stageLabel: string | null; ownerId: string | null; amount: string | null }`
- `searchDeals(query: string, limit = 20): Promise<DealSummary[]>` — `POST /crm/v3/objects/deals/search` with `query`, properties `dealname, pipeline, dealstage, hubspot_owner_id, amount`; labels resolved from `listPipelines()`.
- `getDeal(id: string): Promise<DealSummary & { companyIds: string[]; contactIds: string[] }>` — deal + v4 associations to companies and contacts.
- `listActivities(dealId: string, companyIds: string[], contactIds: string[]): Promise<HubspotActivity[]>` — for each of `notes, emails, calls, meetings, tasks`, `POST /crm/v3/objects/<type>/search` filtered by `associations.deal`, `associations.company`, `associations.contact` (one filterGroup per id, at most 5 groups per request; batch the rest), sorted by `hs_timestamp` desc, limit 100; map title/body properties (`hs_note_body`, `hs_email_subject`/`hs_email_text`, `hs_call_title`/`hs_call_body`, `hs_meeting_title`/`hs_meeting_body`, `hs_task_subject`/`hs_task_body`) through `htmlToText` (`preview` 300, `full` 5000).
- `listOwners(): Promise<{ id: string; name: string; email: string }[]>` — `GET /crm/v3/owners`, all pages.
- `listPipelines(): Promise<{ id: string; label: string; stages: { id: string; label: string }[] }[]>` — `GET /crm/v3/pipelines/deals`; cache per request with React `cache`.
- `portalId(): Promise<string>` — `GET /account-info/v3/details`, cached; `recordUrl(objectTypeId: '0-1' | '0-2' | '0-3', id: string): Promise<string>` → `https://app.hubspot.com/contacts/<portal>/record/<type>/<id>` (contact 0-1, company 0-2, deal 0-3).
- `searchCompanies(query: string): Promise<{ id: string; name: string; domain: string | null; country: string | null }[]>`; `companyContacts(companyId: string): Promise<{ id: string; name: string; email: string | null }[]>`.
- `createCompany(name: string, country: string | null): Promise<string>`; `findOrCreateContact(p: { name: string; email: string | null; phone: string | null }): Promise<string>` (search by email first when given); `createDeal(p: { name: string; pipelineId: string; stageId: string; amount: number | null; ownerId: string | null; companyId: string; contactIds: string[] }): Promise<string>` (creates with associations deal→company and deal→contacts); `associateContactToCompany(contactId: string, companyId: string): Promise<void>`.
- `createNote(p: { dealId: string; companyIds: string[]; body: string; at: string }): Promise<string>` — `POST /crm/v3/objects/notes`, properties `hs_note_body`, `hs_timestamp`, associations to the deal (HUBSPOT_DEFINED type 214) and each company (190).
- `deleteNote(id: string): Promise<void>` — `DELETE /crm/v3/objects/notes/<id>`; a 404 counts as success.
- Association type ids above come from HubSpot's published defaults; verify each against HubSpot's association docs while implementing and keep them as named constants.

- [ ] **Step 1: Write failing tests:**
```js
test('without a token HubSpot reports not connected and sends nothing', async () => {
  delete process.env.HUBSPOT_ACCESS_TOKEN; let called = 0; globalThis.fetch = async () => { called++ }
  const hs = loadTs('src/lib/hubspot.ts', { react: { cache: fn => fn } })
  assert.equal(hs.hubspotConfigured(), false)
  await assert.rejects(hs.searchDeals('FnF'), /not connected/); assert.equal(called, 0)
})
test('a pushed note goes to the deal and its company with the original time', async () => {
  process.env.HUBSPOT_ACCESS_TOKEN = 'test'; let sent
  globalThis.fetch = async (url, init) => { sent = { url, init }; return new Response(JSON.stringify({ id: '991' }), { status: 201 }) }
  const hs = loadTs('src/lib/hubspot.ts', { react: { cache: fn => fn } })
  assert.equal(await hs.createNote({ dealId: '55', companyIds: ['77'], body: 'x', at: '2026-11-16T05:00:00.000Z' }), '991')
  const body = JSON.parse(sent.init.body)
  assert.equal(sent.url, 'https://api.hubapi.com/crm/v3/objects/notes'); assert.equal(sent.init.headers.Authorization, 'Bearer test')
  assert.equal(body.properties.hs_timestamp, '2026-11-16T05:00:00.000Z')
  assert.deepEqual(body.associations.map(a => [a.to.id, a.types[0].associationTypeId]), [['55', 214], ['77', 190]])
})
test('deleting a HubSpot note that is already gone counts as deleted', async () => {
  process.env.HUBSPOT_ACCESS_TOKEN = 'test'; globalThis.fetch = async () => new Response('', { status: 404 })
  const hs = loadTs('src/lib/hubspot.ts', { react: { cache: fn => fn } })
  await hs.deleteNote('991')
})
```
- [ ] **Step 2: Run** `node tests/hubspot-regressions.cjs` — FAIL (module missing).
- [ ] **Step 3: Implement `src/lib/hubspot.ts`** per Interfaces.
- [ ] **Step 4: Run** `node tests/hubspot-regressions.cjs` — PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `git commit -m "HubSpot: CRM API client"`.

### Task 4: Note sync (push, claim, retry, delete)

**Files:**
- Create: `src/lib/hubspot-sync.ts`
- Modify: `src/app/(app)/clients/[id]/actions.ts` (`addClientNoteAction`, `deleteClientNoteAction`), `src/app/(app)/trial/actions.ts` (`addTrialNoteAction`, `deleteTrialNoteAction`), `src/app/(app)/clients/[id]/page.tsx`, the trial page server component that renders `TrialDetailClient` (`src/app/(app)/trial/[id]/page.tsx`)
- Test: `tests/hubspot-regressions.cjs` (override `@/lib/supabase/admin` with an in-memory fake and `@/lib/hubspot` with a fake via `loadTs` overrides)

**Interfaces:**
- Consumes: Task 1 columns; Task 2 `hubspotNoteBody`; Task 3 `hubspotConfigured`, `getDeal`, `createNote`, `deleteNote`.
- Produces: `type AccountRef = { kind: 'client' | 'trial'; id: string }`; `pushPendingNotes(account: AccountRef): Promise<{ sent: number; failed: number }>` — no-op when not configured or not linked. Uses `createAdminClient()`. Selects notes for the account where `is_personal = false`, `hubspot_note_id IS NULL`, and `hubspot_sending_at` is null or older than 2 minutes, oldest first. For each: claim with `update({ hubspot_sending_at: now }).eq('id').is('hubspot_note_id', null).or('hubspot_sending_at.is.null,hubspot_sending_at.lt.<now-2min>')` and skip if no row came back; `createNote({ dealId, companyIds: deal.companyIds, body: hubspotNoteBody(note), at: note.created_at })`; then set `hubspot_note_id` and clear `hubspot_sending_at`. A failure leaves the claim to expire and moves on.
- Produces: `deleteHubspotNoteCopy(hubspotNoteId: string | null): Promise<boolean>` — true when nothing was left in HubSpot.
- Add/Delete actions: after the note insert, when not personal, `after(() => pushPendingNotes({ kind, id }))`. Delete actions read `hubspot_note_id` before deleting, then `await deleteHubspotNoteCopy(...)` inside try/catch and return `{ hubspotWarning?: 'Deleted here. The copy in HubSpot could not be removed; delete it there.' }` (previously `void`; callers that ignore the result keep working).
- Pages: when the viewer is not a visitor and the account has `hubspot_deal_id`, call `after(() => pushPendingNotes({ kind, id }))`.

- [ ] **Step 1: Write failing tests:**
```js
test('push sends unsent team notes once, skips private and claimed ones, and survives failures', async () => {
  // fake db rows: n1 team, n2 private, n3 claimed 30s ago, n4 team; fake HubSpot fails on n4
  const r = await sync.pushPendingNotes({ kind: 'trial', id: 't1' })
  assert.deepEqual(r, { sent: 1, failed: 1 })
  assert.equal(rows.n1.hubspot_note_id, 'hs-n1'); assert.equal(rows.n2.hubspot_note_id, null); assert.equal(rows.n3.hubspot_note_id, null)
  assert.equal(rows.n4.hubspot_note_id, null); assert.ok(rows.n4.hubspot_sending_at)
  assert.equal(created.length, 2) // n1 and the failed attempt for n4 only
})
test('a failed note is retried once its claim is two minutes old', async () => {
  rows.n4.hubspot_sending_at = new Date(Date.now() - 3 * 60_000).toISOString(); hubspotFails = false
  assert.deepEqual(await sync.pushPendingNotes({ kind: 'trial', id: 't1' }), { sent: 1, failed: 0 })
})
test('nothing is pushed while HubSpot is not connected or the account has no deal', async () => {
  configured = false; assert.deepEqual(await sync.pushPendingNotes({ kind: 'trial', id: 't1' }), { sent: 0, failed: 0 })
})
```
(The fake admin client implements only the `from().select().eq().is().or().order()` / `update()` chains `hubspot-sync.ts` uses.)
- [ ] **Step 2: Run** — FAIL (module missing).
- [ ] **Step 3: Implement `src/lib/hubspot-sync.ts`** and wire the four actions and two pages per Interfaces. Show `hubspotWarning` where the delete actions are called (`AccountActivity.tsx`, `TrialNotes.tsx`) with the existing error/notice pattern in those components.
- [ ] **Step 4: Run** `npm test` — all suites PASS; `npx tsc --noEmit` clean.
- [ ] **Step 5: Commit** `git commit -m "HubSpot: push notes to the linked deal, retry and delete copies"`.

### Task 5: HubSpot server actions (load, link, unlink, create)

**Files:**
- Create: `src/app/(app)/hubspot-actions.ts` (`'use server'`)
- Test: `tests/hubspot-regressions.cjs` (load the module with `requireMutation`, `@/lib/hubspot`, `@/lib/supabase/server`, `next/server` and `next/cache` overridden)

**Interfaces (all start with `const session = await requireMutation()`, so visitors get "Visitors have read-only access."; all return `{ error }` via `actionError` on failure):**
- `type HubspotItem = HubspotActivity & { ownerName: string | null; url: string }`
- `type HubspotTabState = { status: 'not_connected' } | { status: 'unlinked'; candidates: DealSummary[] } | { status: 'linked'; deal: DealSummary & { ownerName: string | null; url: string }; items: HubspotItem[]; more: boolean; allUrl: string }`
- `loadHubspotLogsAction(kind: 'client' | 'trial', id: string): Promise<HubspotTabState | { error: string }>` — order: not configured → `not_connected`; unlinked client whose converted trial (`trial_accounts.converted_client_id = id`) has a deal → link it via `set_hubspot_deal`; unlinked with `hubspot_auto_match` → `searchDeals(name)`, `autoMatchDeal(name, deals, <deal ids linked to other accounts of either kind, except that trial>)` → link, `after(() => pushPendingNotes(...))`; still unlinked → `unlinked` with the search hits as candidates; linked → `getDeal`, `listActivities`, `mergeActivities(lists, <hubspot_note_id of this account's notes>)`, owner names from `listOwners`, urls from `recordUrl` (item url = the deal record).
- `searchHubspotDealsAction(query: string): Promise<DealSummary[] | { error: string }>` — trims; under 2 characters returns `[]`.
- `linkHubspotDealAction(kind, id, dealId: string): Promise<{ error?: string }>` — rpc `set_hubspot_deal`, then `after(() => pushPendingNotes(...))`, `revalidatePath` of the account page.
- `unlinkHubspotDealAction(kind, id): Promise<{ error?: string }>` — rpc with `null`.
- `hubspotCreateOptionsAction(kind, id): Promise<{ companies: Awaited<ReturnType<typeof searchCompanies>>; pipelines: Awaited<ReturnType<typeof listPipelines>>; owners: Awaited<ReturnType<typeof listOwners>>; ownerId: string | null; prospects: { name: string; email: string | null; phone: string | null }[]; dealName: string; amount: number | null; country: string | null } | { error: string }>` — `ownerId` from the `config_options` row (`config_key='sales_spoc'`, `label = account.sales_spoc`) `hubspot_owner_id`; prospects from `client_spocs` for clients, `[]` for trials; amount from `mrr_usd`.
- `companyContactsAction(companyId: string)` → `companyContacts(companyId)` or `{ error }`.
- `type CreateProgress = { companyId?: string; contactIds?: string[]; dealId?: string }`
- `createHubspotDealAction(kind, id, input: { companyId: string | null; companyName: string; country: string | null; prospects: { name: string; email: string | null; phone: string | null }[]; existingContactIds: string[]; dealName: string; pipelineId: string; stageId: string; amount: number | null; ownerId: string | null }, progress: CreateProgress): Promise<{ dealId: string } | { error: string; progress: CreateProgress }>` — resumes from `progress`: company (existing or `createCompany`), contacts (`findOrCreateContact` + `associateContactToCompany`), deal (`createDeal`), then `set_hubspot_deal` and backfill. Validates: deal name 1–200 chars, pipeline and stage required, prospect names 1–200, emails pass the app's existing email check in `src/lib/validation.ts`.

- [ ] **Step 1: Write failing tests:**
```js
test('visitors get no HubSpot data', async () => { role = 'visitor'; assert.match((await act.loadHubspotLogsAction('trial', 't1')).error, /read-only/) })
test('the tab says not connected without a token', async () => { role = 'member'; configured = false; assert.deepEqual(await act.loadHubspotLogsAction('trial', 't1'), { status: 'not_connected' }) })
test('an unlinked account links its one clear deal and shows its logs', async () => { /* account 'Quickmart Kenya', searchDeals → [{ id: '4', name: 'Quickmart Kenya - Renewal' }] */ const r = await act.loadHubspotLogsAction('trial', 't1'); assert.equal(rpcCalls[0].p_deal_id, '4'); assert.equal(r.status, 'linked') })
test('an account someone unlinked is not auto-linked again', async () => { account.hubspot_auto_match = false; assert.equal((await act.loadHubspotLogsAction('trial', 't1')).status, 'unlinked'); assert.equal(rpcCalls.length, 0) })
test('a converted client takes its trial’s deal', async () => { /* client unlinked, trial with converted_client_id=c1 has deal '9' */ await act.loadHubspotLogsAction('client', 'c1'); assert.equal(rpcCalls[0].p_deal_id, '9') })
test('a failed create resumes without creating the company twice', async () => {
  dealFails = true; const first = await act.createHubspotDealAction('trial', 't1', input, {}); assert.ok(first.progress.companyId)
  dealFails = false; await act.createHubspotDealAction('trial', 't1', input, first.progress); assert.equal(companiesCreated, 1)
})
```
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement `src/app/(app)/hubspot-actions.ts`** per Interfaces.
- [ ] **Step 4: Run** `npm test` and `npx tsc --noEmit` — PASS / clean.
- [ ] **Step 5: Commit** `git commit -m "HubSpot: load, link, unlink and create actions"`.

### Task 6: The HubSpot logs tab and the create form

**Files:**
- Create: `src/components/HubspotLogs.tsx`, `src/components/HubspotCreateDeal.tsx` (`'use client'`)
- Modify: `src/app/(app)/clients/[id]/AccountActivity.tsx` (add `'hubspot'` to `Tab`, label "HubSpot logs", count = items length once loaded else "—"), `src/app/(app)/trial/[id]/TrialNotes.tsx` (add a fourth segment "HubSpot logs"), their callers (`src/app/(app)/clients/[id]/page.tsx`, `src/app/(app)/trial/[id]/TrialDetailClient.tsx`) to pass `showHubspot = role !== 'visitor'` and `hubspotLinked = !!account.hubspot_deal_id`.

**Interfaces:**
- Consumes: Task 5 actions and types.
- `HubspotLogs({ kind, accountId, accountName, accent }: { kind: 'client' | 'trial'; accountId: string; accountName: string; accent: 'blue' | 'purple' })` — calls `loadHubspotLogsAction` on mount and on Try again. States and copy:
  - loading: "Loading HubSpot…"
  - `not_connected`: "HubSpot is not connected. An admin adds the HubSpot key in Vercel."
  - error: "Could not reach HubSpot." + Try again button.
  - `unlinked`: "No HubSpot deal is linked to this account yet." + a deal search input (debounced 300 ms, `searchHubspotDealsAction`) listing name · pipeline/stage · owner · amount with a Link button each, starting with `candidates`; plus a "Create in HubSpot" button opening `HubspotCreateDeal`.
  - `linked`: header line with deal name, stage, owner, "Open in HubSpot" (`deal.url`, new tab), Change (back to search) and Unlink (confirm "Unlink this deal? Notes already sent stay in HubSpot."); then the list: type icon + label, date/time (`d MMM yyyy, h:mm a`), owner, title, `preview` with "Show more" swapping to `full`, "Open in HubSpot"; footer "See the rest in HubSpot" (`allUrl`) when `more`.
  - All text rendered as React text (never `dangerouslySetInnerHTML`).
- `HubspotCreateDeal({ kind, accountId, onDone, onCancel })` — loads `hubspotCreateOptionsAction`; sections: Company (existing hits as radio list + "Create new company" with name/country prefilled; picking an existing one loads `companyContactsAction` and lists them checked), Prospects (account contacts checked by default + "Add a prospect" rows: name, email, phone), Deal (name, pipeline select, stage select filtered by pipeline, amount, owner select prefilled from `ownerId`, "No owner" option). Submit button "Create in HubSpot"; keeps `progress` from a failed attempt and shows "Created so far: company, 2 contacts. Fix the problem and press Create in HubSpot again to finish."
- Note markers in both notes lists: when `hubspotLinked` and the note is not private, "In HubSpot" (has `hubspot_note_id`) or "Not sent to HubSpot" (none), as small muted text next to the note's date.

- [ ] **Step 1: Run the local preview** (`.claude/launch.json` "Local preview (local Supabase)") without `HUBSPOT_ACCESS_TOKEN` and confirm the tab shows the not-connected copy on a client and a trial, and is absent when signed in as a visitor.
- [ ] **Step 2: Implement both components and the wiring.**
- [ ] **Step 3: Verify in the preview:** member sees the tab on both page types; visitor does not; notes tabs unchanged; layout check (no clipped/overflowing text) at 1536 px and 1280 px.
- [ ] **Step 4: Run** `npm test` and `npx tsc --noEmit`.
- [ ] **Step 5: Commit** `git commit -m "HubSpot: logs tab, deal search and create form"`.

### Task 7: Sales SPOC → HubSpot user in Settings, docs and changelog

**Files:**
- Modify: `src/app/(app)/config/ConfigOptionsEditor.tsx` (for `sales_spoc` rows, an admin-only "HubSpot user" select), `src/app/(app)/config/actions.ts` (new `setSalesSpocHubspotOwnerAction(optionId: string, ownerId: string | null): Promise<{ error?: string }>`, `requireMutation('admin')`, only for `config_key = 'sales_spoc'`, owner id digits or null), new `listHubspotOwnersAction(): Promise<{ id: string; name: string; email: string }[] | { error: string }>` (admin) in the same file.
- Create: `docs/hubspot-setup.md` — how to create the HubSpot private app (scopes from the spec's Constraints), where to add `HUBSPOT_ACCESS_TOKEN` in Vercel (Production and Preview) and `.env.local`, then redeploy.
- Modify: `src/lib/changelog.ts` — new top entry `v1.23`, date of release: the HubSpot logs tab, linking/creating deals, notes copied to HubSpot (not private ones), the Settings mapping.
- Test: `tests/hubspot-regressions.cjs`

- [ ] **Step 1: Write failing test:**
```js
test('only admins map a Sales SPOC to a HubSpot user, with a numeric id', async () => {
  role = 'member'; assert.match((await cfg.setSalesSpocHubspotOwnerAction('o1', '123')).error, /Only admins/)
  role = 'admin'; assert.match((await cfg.setSalesSpocHubspotOwnerAction('o1', 'abc')).error, /HubSpot user/)
  assert.deepEqual(await cfg.setSalesSpocHubspotOwnerAction('o1', '123'), {})
})
```
- [ ] **Step 2: Run** — FAIL.
- [ ] **Step 3: Implement** the action, the select (shows "HubSpot is not connected" when the owners call returns that error), the setup doc and the changelog entry.
- [ ] **Step 4: Run** `npm test`, `npx tsc --noEmit`; check Settings · Configuration in the preview as admin and member.
- [ ] **Step 5: Commit** `git commit -m "HubSpot: Sales SPOC owner mapping, setup guide, changelog"`.

---

## Release (after all tasks, with the user)

1. User approves pushing. 2. Run the migration on production in the Supabase SQL editor and record it in `supabase_migrations.schema_migrations`. 3. Push `main`; wait for Vercel and CI. 4. The user's HubSpot admin creates the private app and adds `HUBSPOT_ACCESS_TOKEN` in Vercel, then redeploys. 5. Check one account end to end with the user watching (auto-link or pick, note pushed, delete removes the copy).
