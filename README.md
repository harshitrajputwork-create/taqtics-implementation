# Implementation Tracker

Taqtics' internal Implementation workspace, with signed-COF scope controls, delivery plans, fee tracking, client dependencies and Go-Live Reports.

## Run locally

Node.js 22 or later is required for COF document extraction.

```powershell
npm ci
Copy-Item .env.local.example .env.local
# Set the team's Supabase URL, anon key and service-role key in .env.local.
npm run dev
```

Open http://localhost:3001/dashboard. Production uses `npm run build` and `npm run start`.

## Database setup

For a new database, apply all files in `supabase/migrations/` in filename order using the team's normal deployment process. The migrations include workspace permissions, atomic client creation, signed-COF scope, the Proposal product catalog and delivery controls. Preserve existing migration history when updating a database.

The migrations passed the local PostgreSQL regression suite and were applied to the dedicated Sales-account Supabase project on 12 October 2026. See [deployment status](DEPLOYMENT.md) and [database verification](tests/hosted-verification-2026-10-12.md).

The module selectors use the eight products from Taqtics Proposal. The catalog migration retains custom choices and saved client/trial selections.

## Create a client from a COF

Create the client only after the client signs the COF. Upload that PDF or Word file (up to 4 MB in production; 8 MB in local development), and review its configuration scope sheet. The upload is the signed copy: a team member ticks one confirmation that it is the version the client signed, and the app records who confirmed it and when. This is an internal check; the app does not read signatures.

Production uploads and Proposal imports share a 4 MB file limit to leave room for multipart fields within Vercel's 4.5 MB request limit. The browser, extraction API and final client-creation action enforce the same limit. The document parser and isolated local walkthrough retain their 8 MB limit. Larger signed files can't be uploaded in production.

The importer reads the scope sheet (**Platform Configuration & Onboarding Scope**), whatever its annexure number:

- **Client & Contacts:** COF reference, client, client SPOC and Taqtics project manager. The client SPOC (name, role, email) becomes the first entry in Client Contacts, with the phone number from the COF's Part A authorised point of contact; it can be corrected in the details step.
- **Onboarding Period:** the number of days and the start rule (work begins when the onboarding fee is received).
- **Modules, Features & Add-ons in Scope:** one table grouped as General, Modules, Product add-ons and Platform add-ons, with In Scope (Yes/No) and Quantity for each row. A dash means no quantity is stated.
- **How Onboarding Works:** the six standard clauses. Missing or changed clauses block creation for a terms review.

Check each row against the signed document and correct anything read wrongly. The plan has one task per in-scope row, plus kickoff, client inputs, training, validation, go-live, the Go-Live Report and handover, spread across the onboarding period. Before creating the client you can rename tasks, choose their days on a Day 1–N picker, add your own tasks, and delete the validation, go-live or added tasks. Tasks for in-scope rows and for kickoff, client inputs, training, the Go-Live Report and handover cannot be deleted. Only the current scope sheet format is supported. Phased roll-out COFs import as one onboarding period; the Phase column is not tracked yet. Scanned/image-only and password-protected PDFs require an original text export or an unlocked searchable copy.

Ticket size is filled in automatically, never picked by hand. **Ticket size** follows the Locations quantity in the signed scope: 20 or fewer is Small, 21–100 Medium, 101–200 Large and 201 or more Enterprise. Clients without a signed scope use the number in Company size. **Country** is chosen from the built-in A–Z list of all countries; the field then shows the country's UTC offset and current local time, using current daylight-saving rules. Countries spanning several zones show a range, and unrecognised entries (such as "Global") show none.

The agreed scope becomes a fixed record; task edits do not change it. Extra requests are recorded separately in the deviation log. Logging a request does not approve it or change the agreed quantities.

The reviewed scope, source excerpt, filename, SHA-256 and internal signing confirmation are saved with the client. The signed file is stored in a private Supabase Storage bucket (`signed-cofs`) under the client's ID and opened from the client page: **View signed COF** shows a PDF inside the app, and Word files download. Only workspace members can open it; it is served through the app, never by a public link, and only if its bytes still match the recorded SHA-256. Only the app server writes to the bucket, using `SUPABASE_SERVICE_ROLE_KEY` after hashing the file, so nobody can store different bytes under a client's file name. Set that key on the server (Vercel and `.env.local`); without it the client is still created and the file can be attached later. Files are never replaced; deleting a client removes its file. If storing fails, or the client was created before files were kept, the owner or an admin can **Attach signed COF**: the app accepts only the exact file the client was created from, matched by its SHA-256. Clients created earlier also show the signatory, signing date and link recorded at the time. The database creates the client, scope and tasks in one transaction and rejects duplicate document bytes. Existing client plans are unchanged; old records without signing details are identified as such.

Apply all migrations in filename order; `20261015120000_simplify_scope_sheet.sql` switches the database to the current scope sheet format.

### Import directly from Proposal

Set `NEXT_PUBLIC_PROPOSAL_APP_URL` to the Proposal app address. The Proposal app must allow this app's origin: set its `IMPLEMENTATION_APP_ORIGINS` to the exact HTTPS origin of this Implementation app. Proposal transfers documents only to origins on that list.

Choose **Import from Proposal**, open the client's quote, choose **Generate COF**, complete the configuration scope and select **Import COF to Implementation**. The generated PDF returns for scope preview. It cannot create a client: upload the client-signed version after signing, which replaces the preview scope. There is no signature-completion webhook in this connection. Existing Proposal downloads are not an archive; signed files can be uploaded directly. Saved quotes do not contain previously entered COF scope fields.

Transfers require a signed-in Proposal user, the correct popup, matching origins and a one-time browser nonce. They expire after 10 minutes. If signing in closes the browser connection, reopen the import after sign-in. Files are parsed on the Implementation server; they are not sent to an external AI service. Local Proposal development permits `http://127.0.0.1:3100` as the Implementation origin.

## Audit log and deleting clients

**Settings → Audit log** (admins only) lists every addition, change and deletion across clients, plan tasks, onboarding records, notes, trials, team access and settings, plus sign-ins. Filter by activity type (Added, Changed, Deleted, Sign-ins), area, person, date range or a search for a client or record. Changes show each field's old and new value; note text is never copied into the log. Database triggers write the entries, so nothing in the app can skip them, and nobody can edit or delete them. A deleted client's entries remain. Activity before 16 October 2026 was not recorded.

Admins delete a client from the bin icon beside its name. The first step lists what will be removed; the second requires typing the client's name. Deleting removes the client, its plan, scope, onboarding records, contacts, notes and stored signed COF, and cannot be undone.

## Onboarding after the COF is signed

The process follows the scope sheet's "How Onboarding Works" section:

1. **Fee receipt starts the clock.** The client is created with kickoff pending. The owner or an admin records the date the onboarding fee was received and its payment reference. Day 1 is that date, and the onboarding period sets a fixed end date. Tasks cannot start before it. This is an internal finance record. No payment system is connected.
2. **Client inputs are a checklist.** Tick off the client SPOC, source material, user details, trainer nominations and device access as they arrive, with a received date and a note. They never block tasks. Anything missing at the end of the period, or received after it, is flagged for monthly Professional Support and does not extend the period.
3. **The plan follows the scope.** Each in-scope row keeps its task; those tasks can be renamed or rescheduled but not deleted. Extra internal tasks can be added. Rows not in scope cannot be added to the plan: extra work goes through a Change Request (CRF) or Professional Services and is logged in the deviation log.
4. **Go-Live Report.** Once every task is done, or the period has ended, record a result for each in-scope row (Configured, Partly configured or Not configured, with a note for any gap), a summary and any outstanding work. The saved report is fixed and can be downloaded as a PDF. Handover requires it. The app does not send it to the client or change subscription dates.

### Interactive local COF walkthrough

To save a demonstration using an unsigned sample COF, start a loopback-only development server with the sandbox enabled:

```powershell
$env:LOCAL_COF_SANDBOX = 'true'
npm run sandbox
```

Open `http://127.0.0.1:3100/sandbox/cof`. Upload the COF, review the extracted scope and simulate signing. The sandbox then saves fee receipts, client inputs, task progress and a final report in `.local-demo/cof-workflow`, using the same migrations, database functions and access rules as the team workspace. It never connects to hosted Supabase. Signing and payment are simulated, and the source document is left unchanged. A past simulated signing/receipt date lets the walkthrough demonstrate the fixed cutoff and late submissions. The sandbox is unavailable in production. `/sandbox/cof` skips workspace sign-in only when `NODE_ENV` is `development`, `LOCAL_COF_SANDBOX=true`, the dev server was started bound to `127.0.0.1` (`npm run sandbox` runs `next dev --hostname 127.0.0.1`) and the request host is loopback; every other page still requires sign-in. Any client can set the Host header, so that check only guards against DNS rebinding: the loopback bind is what keeps other machines out, and the sandbox stays disabled on a plain `npm run dev`, which listens on every network interface.

Run `node tests/local-cof-sandbox-regressions.cjs` for the local sandbox guard checks. Set `LOCAL_COF_TEST_PDF` to an absolute sample COF path to include the real PDF extraction-to-report checks.

## Checks

```powershell
npm test
npm run typecheck
npm run build
```

The regression suite runs an in-memory PostgreSQL database and never connects to a Supabase project. It checks all migrations, access rules, private notes, failed writes, conversion rollback, dates and URL handling.
