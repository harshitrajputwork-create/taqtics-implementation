# Project review and fixes

Current deployment: all 25 migrations and the application are live as of 12 October 2026, with Google administrator sign-in verified. See [deployment status](DEPLOYMENT.md). The review notes below record their verification state when written.

## Signed COF delivery controls — 12 October 2026

- Implemented fee receipt before kickoff/work, task-linked client dependencies, fixed-period late-submission routing, exclusions/change control, and a saved Go-Live Report before closure or handover.
- Conditions are extracted from the complete supported signed-template clauses and retained with the immutable scope. Unrecognised amendments block creation for review.
- Database triggers enforce the gates through direct API writes too. Late receipts can be recorded after finalization without changing the report or extending the period.
- Historical signed clients can activate controls while retaining their previous kickoff and plan. An actual receipt must reconcile with that kickoff.
- 114 local regression checks pass across 24 migrations. The preview remains sample-only. The new migration must be applied before hosted use; no remote database or deployment was changed.

## Earlier review

Reviewed on 10 October 2026. Scope: the active `tracker/` app from the shared ZIP. The legacy project at the workspace root was not changed in this review.

## Fixed

| Area | Issue and change |
| --- | --- |
| Saves | Rejected and zero-row writes could report success. Mutations now verify authorization and saved rows; forms retain drafts and show errors. |
| Pending actions | Several transitions started a request without awaiting it. Controls now remain pending until the request finishes. |
| Client creation | A trial could be marked converted before plan creation succeeded. A database transaction now creates the client and complete plan, then links the trial. Repeated conversion returns the existing client. |
| Access | Permissive row policies and editable profile roles allowed writes beyond UI permissions. The migration enforces workspace membership, client ownership, private-note visibility and admin role management. Removed members cannot reuse old sessions to read records. |
| Account ownership | Owner selection rejects visitor accounts; members cannot transfer their own client to another member. Child mutations also match the supplied client ID. |
| Notes | Personal drafts could carry into the team composer. Each composer now retains its own draft. Removed mentions no longer remain in the pending recipient list. Authors can finish note deadlines after an account is reassigned. |
| Planner | Newly added tasks used temporary IDs, breaking later actions. The server returns the saved task; failed updates roll back and failed additions retain input. |
| Trials | Failed edits and status changes lacked recovery. Forms now retain drafts, refreshed notes appear, and conversion uses the implementation creation flow. The local preview has a working trial-detail route. |
| Configuration and team | Revalidated props did not update editors, reordering could partially save, and trial settings could remain stale. Editors now synchronize, template reordering is atomic, and both settings routes refresh. Failed role edits recover. |
| Dates and plan | UTC conversions could move calendar dates; malformed ranges could produce invalid chart geometry. Calendar parsing and range validation are explicit. Gantt completion bars include overdue work and support keyboard input. |
| Navigation | Old notification links could open the wrong tab. Notes and deviation links resolve to their actual sections. The tour targets the Notes tab and visible client links. |
| Filters and notifications | Popovers could clip inside tables or extend past phone edges. Shared portal placement constrains them to the viewport. Escape restores focus, notifications have loading/error recovery, and polling failures are handled. |
| Mobile and keyboard | Added phone search, drawer focus handling, accessible controls, compact tabs and wrapping step actions. Hidden mobile navigation no longer remains keyboard-accessible. |
| Reports | Print styles hid nested report content. Exports used phone-width layouts and split headings/cards. Reports now use a consistent paper layout, 14 mm margins, grouped content, readable errors and compressed images. |
| Read failures | Database failures could look like empty lists or missing records. Main pages now distinguish failed reads from valid empty results and show retry UI. |
| Input and auth | Added strict date/range, owner and URL checks; blocked external callback redirects and executable CSV formulas. OAuth and sign-out errors allow retry. |
| Preview | Sample data looked editable even though writes were not stored. The banner identifies preview mode; the server rejects writes before any database call. |
| Dropdown options | Preview forms used a three-row trial fixture while settings and client editing had no options. All six preview routes now share the ZIP's complete seeded lists: 6 Sales SPOCs, 18 country/region choices, 7 modules and 5 KAMs. Saved values absent from the current configuration stay visible in edit forms. Option changes also refresh the client and trial routes. |

## Verification

- 25 backend checks pass. The suite executes all migrations in disposable PostgreSQL, including permission, transaction, rollback and reassignment cases.
- TypeScript and production build pass.
- Desktop route checks: dashboard, planner, trial list/detail, settings, library, new client, all client tabs and both reports.
- Phone route checks at 360 CSS pixels: dashboard, planner, trial list/detail, settings, library, new client and the implementation plan. No page-level horizontal overflow in those checks.
- Browser interaction checks: filter Escape/focus return; mobile navigation, notifications and search; failed completion retains its form; private draft stays separate from team draft; trial prefilling survives a rejected create request.
- Journey PDF downloaded from the phone layout and visually inspected: two A4 pages, intact headings/cards/footer, 14 mm margins, approximately 356 KB after compression (previous export was 15.4 MB).

## Product catalog follow-up

The Modules choices now use the eight products from the referenced Taqtics Proposal project's checked catalog: Tasks & Checklists, Issue Tracking, Roster Mgmt, Operational Audit, Visual Merchandising, Knowledge Centre, Asset Management and Noticeboard. The earlier dropdown/form styling experiment was reverted. Existing saved module labels remain available in edit forms. The reference checkout had no configured live catalog sheet, so this is a verified source-code catalog rather than a live sheet integration.

For a connected database, apply `20261010220000_align_proposal_product_catalog.sql` after the access migration below. No remote migration was applied.

## Before live use

Apply `supabase/migrations/20261010152159_enforce_workspace_access_and_atomic_creation.sql` to the intended Supabase database before deploying the updated app. The local preview does not use the team's database, and this review did not change production.

Hosted Google OAuth, session refresh over the network, PostgREST schema refresh and the team's existing grants/data still require a check in the configured environment. Local auth fixtures and their limits are described in `tests/README.md`.
# COF scope import — 10 October 2026

- New client creation requires the client-signed PDF/DOCX COF, signatory, signing date, retained HTTPS signed-copy link and internal confirmation. Generated COFs can be previewed but cannot create a client.
- Document parsing preserves table columns and wrapped quantities, recognises the configuration scope section under Annexure II or III, and keeps missing values unresolved. No external AI service is used.
- Proposal now has a companion authenticated popup handoff for newly generated COFs. Its patch and connection instructions are in `integrations/`.
- The server re-reads the document at save time. Client, immutable reviewed scope and selected plan are saved atomically, with duplicate-file protection and a fail-closed migration gate.
- Verified 38 backend/database checks, 18 document/action checks and 8 signed-agreement checks. Both apps have passed production builds. Browser review covers import, scope review, the disabled create action before signing confirmation and the separate extra-scope request form.
- Agreed quantities and training commitments stay fixed after creation. Plan titles show declared limits, including upper bounds, and preserve 30/60/90-day periods. Extra requests are pending notes for review; entering an approval reference does not approve work or change the original scope.
- Live setup remains: apply the scope migration, deploy both apps and configure Proposal's exact Implementation origin. Hosted authentication and the deployed popup transfer are not yet verified. Preview mode intentionally does not save records. Original documents are not archived; scope, excerpt and provenance are retained.
