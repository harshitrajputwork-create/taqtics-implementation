# Implementation Tracker

Taqtics' internal Implementation workspace, with signed-COF scope controls, delivery plans, fee tracking, client dependencies and Go-Live Reports.

## Run locally

Node.js 22 or later is required for COF document extraction.

```powershell
npm ci
Copy-Item .env.local.example .env.local
# Set the team's Supabase URL and anon key in .env.local.
npm run dev
```

Open http://localhost:3001/dashboard. Production uses `npm run build` and `npm run start`.

## Database setup

For a new database, apply all files in `supabase/migrations/` in filename order using the team's normal deployment process. The migrations include workspace permissions, atomic client creation, signed-COF scope, the Proposal product catalog and delivery controls. Preserve existing migration history when updating a database.

The migrations passed the local PostgreSQL regression suite and were applied to the dedicated Sales-account Supabase project on 12 October 2026. See [deployment status](DEPLOYMENT.md) and [database verification](tests/hosted-verification-2026-10-12.md).

The module selectors use the eight products from Taqtics Proposal. The catalog migration retains custom choices and saved client/trial selections.

## Sample preview

For local review, set `DEV_BYPASS=true` and provide a syntactically valid Supabase URL and anon key. The preview includes sample implementations and a sample trial. It displays a preview banner and rejects writes before contacting the database. PDF exports work with the sample records. This mode is disabled in production.

## Create a client from a COF

Create the client only after the client signs the COF. Upload that PDF or Word file (up to 4 MB in production; 8 MB in local development), review its configuration scope sheet, and record the client signatory, signing date and HTTPS link to the retained signed copy. A team member must confirm that the upload and linked document match. This records an internal review; it is not automatic signature verification.

Production uploads and Proposal imports share a 4 MB file limit to leave room for multipart fields within Vercel's 4.5 MB request limit. The browser, extraction API and final client-creation action enforce the same limit. The document parser and isolated local walkthrough retain their 8 MB limit. Larger signed files are not supported in production; direct storage uploads are not implemented.

The app copies account details and proposes tasks for the agreed products, quantities, training and 30, 60, 90 or other stated implementation period. Correct extraction errors to match the signed document. Resolve missing duration, included-product quantities and training commitments before saving. The agreed scope becomes a fixed record; execution task edits do not change it. Extra requests are recorded separately in the deviation log, with their impact and any approval reference. Logging a request does not approve it or increase the agreed quantities.

The supplied Proposal template calls the scope sheet **Annexure II**. The importer recognises the scope heading and tables, so Annexure III also works. It does not use the change request annexure as implementation scope. Missing quantities stay unresolved; proposed day ranges are editable planning suggestions, not dates promised by the COF. Scanned/image-only and password-protected PDFs require an original text export or an unlocked searchable copy.

The reviewed scope, source excerpt, filename, SHA-256 and internal signing confirmation are saved with the client. The original file remains in the team's document or signing system, linked from the scope record. The database creates the client, scope and tasks in one transaction and rejects duplicate document bytes. Existing client plans are unchanged; old records without signing details are identified as such.

For another environment, apply `supabase/migrations/20261010173859_persist_cof_scope_and_scoped_plans.sql` and `supabase/migrations/20261010182036_require_signed_cof_for_implementation.sql` after the access-control migration. New creation calls a signed-COF RPC entry point so a database missing this migration cannot silently accept an unsigned import. Apply pending migrations in filename order; preserve existing migration history.

### Import directly from Proposal

Set `NEXT_PUBLIC_PROPOSAL_APP_URL` to the Proposal app address. In Proposal, deploy the accompanying handoff changes and set `IMPLEMENTATION_APP_ORIGINS` to the exact HTTPS origin of this Implementation app. Proposal must approve that origin before it will transfer a document.

Choose **Import from Proposal**, open the client's quote, choose **Generate COF**, complete the configuration scope and select **Import COF to Implementation**. The generated PDF returns for scope preview. It cannot create a client: upload the client-signed version after signing, which replaces the preview scope. There is no signature-completion webhook in this connection. Existing Proposal downloads are not an archive; signed files can be uploaded directly. Saved quotes do not contain previously entered COF scope fields.

Transfers require a signed-in Proposal user, the correct popup, matching origins and a one-time browser nonce. They expire after 10 minutes. If signing in closes the browser connection, reopen the import after sign-in. Files are parsed on the Implementation server; they are not sent to an external AI service. Local Proposal development permits `http://127.0.0.1:3100` as the Implementation origin.

## Delivery controls from the signed COF

Apply `supabase/migrations/20261012053817_enforce_signed_scope_delivery_workflow.sql` after all earlier migrations before enabling this version in another environment. New creation calls `create_implementation_with_cof_workflow` and fails if the migration is missing. The Sales-account database has this migration and the subsequent auth-trigger permission fix.

1. **Signed scope:** upload and internally confirm the signed COF. The importer captures the fee start clause, five client dependencies, late-submission policy, six exclusions and Go-Live Report requirement from the retained scope text. It recognises the complete current Proposal template. Missing or amended clauses block creation for a terms review; they are not replaced with defaults.
2. **Fee receipt:** the client is created with kickoff pending. The owner or admin records the received date, reference and internal confirmation. Work and rollout are blocked until then. Day 1 is the receipt date; the signed duration sets an inclusive calendar-day cutoff. This is an internal finance check, not a payment gateway integration.
3. **Client dependencies:** record requests, due dates, receipt dates and references for the client SPOC, source material, user details, trainer nominations and device access. Relevant plan steps remain blocked until their inputs arrive. Follow-up deadlines do not change the signed cutoff.
4. **Late submissions:** outstanding inputs after the cutoff and later receipts are marked for monthly Professional Support. They cannot unlock base implementation work or extend the period. Late receipts and support notes remain recordable after the final report; the report snapshot stays unchanged.
5. **Exclusions and changes:** excluded products and unagreed scope references cannot be added to the base plan. Numeric delivery quantities cannot exceed numeric or “Up to N” limits. Qualified/text limits retain their wording and require a recorded explanation. Additional work stays in the separate extra-scope request log for CRF or Professional Services review.
6. **Go-Live Report:** at or after period end, record configured work, actual delivery against every agreed item, evidence/shortfall reasons and outstanding work. Saving creates an immutable report containing the signed scope, receipt, deadline, dependency snapshot and task status. A PDF export is provided. Handover and completion require the report. The app does not send it to the client or change subscription dates.

Previous COF clients require activation against their retained signed clauses. Activation retains prior tasks and kickoff, attaches dependency gates and adds the report task. Fee receipt must reconcile with an existing kickoff. Records without signed confirmation cannot be activated. Clients without a COF retain their legacy workflow.

Preview examples (illustrative only; no actual signed client or payment is created):

- `/clients/demo-cof-workflow`: pending fee and dependency controls.
- `/clients/demo-cof-report/go-live-report`: sample final report showing eight of ten checklist templates delivered and the outstanding work.

### Interactive local COF walkthrough

To save a demonstration using an unsigned sample COF, keep `DEV_BYPASS=true` in the local environment and start a loopback-only development server:

```powershell
$env:LOCAL_COF_SANDBOX = 'true'
npx next dev --turbopack --hostname 127.0.0.1 --port 3100
```

Open `http://127.0.0.1:3100/sandbox/cof`. Upload the COF, review the extracted scope and simulate signing. The sandbox then saves fee receipts, dependency dates, task progress and a final report in `.local-demo/cof-workflow`, using the same migrations, database functions and access rules as the team workspace. It never connects to hosted Supabase. Signing and payment are explicitly simulated; the source document remains unsigned and unchanged. A past simulated signing/receipt date lets the walkthrough demonstrate the fixed cutoff and late submissions. The sandbox is unavailable in production and rejects non-loopback requests.

Run `node tests/local-cof-sandbox-regressions.cjs` for the local sandbox guard checks. Set `LOCAL_COF_TEST_PDF` to an absolute sample COF path to include the real PDF extraction-to-report checks.

## Checks

```powershell
npm test
npm run typecheck
npm run build
```

The regression suite runs an in-memory PostgreSQL database and never connects to a Supabase project. It checks all migrations, access rules, private notes, failed writes, conversion rollback, dates and URL handling.

[Review findings and verification](REVIEW-FIXES.md) lists the fixes and remaining live-environment checks.
