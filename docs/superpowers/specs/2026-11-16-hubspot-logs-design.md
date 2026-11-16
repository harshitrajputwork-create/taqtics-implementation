# HubSpot logs on every account — design

Date: 2026-11-16 · Status: draft for approval

## Why

Sales logs its work on deals in HubSpot; implementation logs its work as notes in this app. Today neither
team sees the other's history without switching tools. Every account page (implementations and free
trials) gets a **HubSpot logs** tab that shows what HubSpot has on the account's deal, and every team
note written in this app is copied to that deal in HubSpot, so both tools tell the same story.

## Goals

1. A **HubSpot logs** tab beside All activity · Sales notes · IMPL notes · Client inputs · Deviations ·
   Change log · Private notes, on both account pages:
   - implementations: `src/app/(app)/clients/[id]/AccountActivity.tsx`
   - free trials: `src/app/(app)/trial/[id]/TrialNotes.tsx`
2. Each account is linked to **one HubSpot deal**:
   - **Automatic:** when the tab opens on an unlinked account, search HubSpot deals by the account name;
     if there is exactly one clear match (rule below), link it.
   - **Manual:** otherwise the tab shows a search; a member or admin searches HubSpot deals by name and
     picks one.
   - **Create:** or they create a new deal from the tab. The app creates the company, the prospects as
     contacts, and the deal in HubSpot, associates them, and links the deal to the account.
   - A linked deal can be changed or unlinked later (member or admin).
3. The tab lists the deal's activity, newest first: notes, emails, calls, meetings and tasks on the
   **deal, its associated company and its associated contacts**, de-duplicated. Each item shows its type,
   date, who logged it (HubSpot owner name), a plain-text preview, and a link that opens it in HubSpot.
4. Every **team note** (Sales or IMPL; any kind: note, call, meeting, email; blockers included) is pushed
   to HubSpot as a note on the linked deal when it is saved. Deleting it here deletes the HubSpot copy.
5. **Sales SPOC → HubSpot owner:** an admin maps each Sales SPOC name (Settings · Configuration, the
   `sales_spoc` config options) to a HubSpot user, by hand. A deal created from the app gets that owner.

## Non-goals

- Private notes are never sent to HubSpot.
- Deviations, client inputs, the change log, markers and milestones are not sent to HubSpot.
- No automatic name matching of Sales SPOC to HubSpot users; the mapping is manual.
- No editing of HubSpot items from this app (notes here cannot be edited either; only add and delete).
- No copy of HubSpot data stored in our database beyond the link ids listed under Data.
- No scheduled sync, no webhooks.
- Not pre-checking the team's HubSpot pipelines or users during design.

## Anti-goals (would make this a failure even if it works)

- A HubSpot outage or a missing token stops anyone saving a note, opening an account or using the lists.
- The HubSpot token reaches the browser, or HubSpot HTML (email bodies, note bodies) is rendered as HTML.
- A note is pushed twice, or a note we pushed shows up again in the HubSpot logs tab.
- An account is silently linked to the wrong deal (the auto-match must be conservative).
- Visitors can see HubSpot data, change links or create deals.

## Constraints

- Next.js 16 App Router (server actions, `after()` available), Supabase with RLS, Vercel Hobby.
- HubSpot access through **one private-app token** with read and write scopes, stored as the Vercel env
  var `HUBSPOT_ACCESS_TOKEN` (and in `.env.local` for local use). The user's HubSpot admin creates it;
  the implementer never handles its value. Needed scopes: `crm.objects.deals.read/write`,
  `crm.objects.companies.read/write`, `crm.objects.contacts.read/write`, `crm.objects.owners.read`,
  `sales-email-read` (email bodies), plus pipeline read (`crm.schemas.deals.read` or as HubSpot requires).
- All HubSpot calls run on the server (server actions / server components) through one small module,
  e.g. `src/lib/hubspot.ts`, using `fetch` against the public CRM v3/v4 API. No new npm dependency.
- When `HUBSPOT_ACCESS_TOKEN` is not set (local preview, tests), the tab says "HubSpot is not connected"
  and note saving works exactly as today.
- Notes created through a private app show the integration as their creator in HubSpot, so the pushed
  body names the author.
- Existing conventions: actions return `{ error? }` through `actionError`; audit log triggers on tables;
  column-level grants on `clients`, `trial_accounts`, `client_notes`, `config_options`.

## Approaches considered

- **A. Call HubSpot when needed (chosen).** The tab fetches live; notes are pushed on save; failures are
  marked and retried. Only link ids are stored. Always current; the tab takes about a second to load and
  is empty while HubSpot is down.
- **B. Copy HubSpot into our database on a schedule.** Instant tab and usable in Analytics, but Vercel
  Hobby runs scheduled jobs once a day, so logs and pushed notes would lag a day; about twice the code and
  a stored copy of CRM data. Rejected.
- **C. HubSpot webhooks.** Needs a public HubSpot app and more setup for little gain at this size.
  Dropped.

The user chose **A**.

## Decided behaviour

### Linking an account to a deal

- **Auto-match** (runs when the HubSpot tab is opened on an unlinked account, server-side): search deals
  whose name contains the account name's tokens. Normalise both names (lower case, drop punctuation and
  company suffixes such as "pvt", "private", "ltd", "limited", "llc", "wll", "inc"). Link automatically
  only when **exactly one** deal's normalised name equals the normalised account name, or starts with it
  followed by a space or separator. Anything else (no hit, several hits, a partial hit) shows the
  search/pick view with the hits pre-filled. *(Rule is the designer's call; conservative on purpose.)*
- Auto-match does not run again for an account someone has unlinked by hand.
- **Manual search**: a search box (deal name), results show deal name, pipeline/stage, owner and
  amount; picking one links it.
- **Create in HubSpot** form (member or admin):
  - Company: the form first searches HubSpot companies by the account name and lists the hits; the user
    picks an existing company or chooses "Create new company" (name prefilled with the account name,
    country prefilled). With an existing company, its contacts are listed too so they are not
    re-created. *(Decided by the user.)*
  - Prospects: for implementations, the account's client contacts (`client_spocs`) listed with
    checkboxes; for both kinds, rows to add a prospect (name, email, phone). Free trials have no stored
    contacts, so they rely on the added rows. *(Designer's call.)*
  - Deal name (prefilled with the account name), pipeline and stage (picked from HubSpot's deal pipelines),
    amount (prefilled from the account's MRR), owner (prefilled from the Sales SPOC mapping; editable;
    "no owner" if unmapped).
  - On submit: create the company (unless an existing one was picked), create each prospect as a contact (reuse an existing contact when one
    with the same email already exists in HubSpot), create the deal, associate deal↔company,
    deal↔contacts, company↔contacts, then save the link. If a step fails, show what was created so far
    and do not save a half link. The form keeps the ids it already created, so submitting again resumes
    from the failed step instead of creating duplicates. *(Designer's call.)*
- When a free trial is converted to an implementation, the new client gets the trial's deal link.
  *(Designer's call.)*

### The HubSpot logs tab

- Header line: the linked deal's name, stage and owner, an "Open in HubSpot" link, and Change/Unlink.
- List: notes, emails, calls, meetings, tasks on the deal, its company and its contacts; de-duplicated
  by HubSpot id; newest first; capped at the latest 100 with a "see the rest in HubSpot" link.
- Each item: type icon and label, date and time, owner name (from HubSpot owners), subject or title, a
  plain-text preview (HTML stripped, about 300 characters, expandable), and a link to the item in HubSpot.
- Notes that this app pushed (their HubSpot ids are stored on our notes) are left out of this list.
- Loading state while fetching; "HubSpot is not connected" without a token; "Could not reach HubSpot"
  with a retry button on errors.
- **Visitors do not see the tab at all**, and the server refuses HubSpot data (logs, deal search, owners,
  pipelines) to anyone who is not a member or admin, since HubSpot items often mention pricing. Hiding the
  tab is not enough on its own; the check is on the server. *(Decided by the user.)*
- The tab count shows the number of items once loaded (or "—" before).

### Pushing notes

- "Team note" means every note that is not private, including older notes saved without a team or kind
  (the user asked for all notes to be pushed); those get the first line `Note · by <author name>`.
  *(Designer's call.)*
- On save of a team note (not private) on an account with a linked deal: create a HubSpot note
  associated with the deal (and the deal's company), timestamp = the note's `created_at`, body:
  `<team> · <kind> · by <author name>` on the first line, then the note text, plus "Spoke with: …" and the
  follow-up date when present, plus "Blocker" when it is one. Store the returned HubSpot note id.
- The push runs after the note is saved and must not fail or slow the save: use Next.js `after()` or an
  equivalent, and mark failures.
- **Backfill:** when a deal gets linked (auto, manual or create), push that account's existing team notes
  that have no HubSpot id, oldest first.
- **Retry:** team notes on linked accounts without a HubSpot id are retried whenever the account page
  is opened (after the response).
- **Delete:** deleting a note here deletes its HubSpot copy (best effort; if HubSpot refuses, the note is
  still deleted here and the user is told the HubSpot copy remains).
- **Unlink or change deal:** already-pushed notes stay where they are in HubSpot; only new or unsent notes
  go to the new deal. *(Designer's call.)*
- A small marker on each team note in the notes tabs: "In HubSpot" (sent), "Not sent to HubSpot"
  (linked account, no id). Nothing when the account is not linked.

### Sales SPOC → HubSpot owner (Settings)

- In Settings · Configuration, each Sales SPOC option gets a "HubSpot user" select listing HubSpot owners
  (name and email, read from HubSpot). Admins only. Stored on the config option.

## Data (one migration)

- `clients.hubspot_deal_id text`, `trial_accounts.hubspot_deal_id text`.
- A way to remember a manual unlink so auto-match does not relink (e.g. `hubspot_deal_id = ''` or a
  boolean `hubspot_auto_match boolean default true`). *(Builder's choice.)*
- `client_notes.hubspot_note_id text` (null = not sent).
- `config_options.hubspot_owner_id text`.
- Writes to these columns go through server code that already checks the session and role; grant or
  use the service role as the existing patterns require, without widening what members can edit
  elsewhere. Audit log entries for link/unlink follow the existing audit triggers.

## Settled during the builder check (designer's calls)

- Auto-match runs when a member or admin opens the tab (visitors never see it), and skips deals already linked to another
  account (a converted trial and its client share a deal by design).
- A claim on each note (e.g. a "sending" timestamp) stops two triggers pushing the same note twice.
- HubSpot copies stay in HubSpot when an account is deleted here.

## Left to the builder

- Exact HubSpot endpoints, association type ids, paging and rate-limit handling (HubSpot allows about
  100 requests per 10 seconds for private apps; one tab load should stay within a handful of requests,
  using batch read endpoints).
- How the trial notes component and the client activity component share the tab UI.
- Tests: unit tests for name normalisation and the auto-match rule, the note body format and the
  "leave out our own notes" filter, with HubSpot calls faked; no real HubSpot calls in CI.
- Changelog entry and a short setup note (which scopes to tick when creating the private app, and where
  to paste the token in Vercel).
