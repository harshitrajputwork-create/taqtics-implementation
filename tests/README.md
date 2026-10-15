# Backend regression checks

Run these from the repository root:

```powershell
npm ci
npm test
npm run typecheck
```

PGlite 0.5.8 is pinned as a development dependency. It is not used by the app at runtime.

The suite creates disposable PostgreSQL storage in memory. It applies every local migration, creates test users and records, and checks permissions, private notes, revoked membership, conversion transactions, template reordering, date handling, URL validation and failed mutations. It never connects to a Supabase project.

The database engine and row policies are real PostgreSQL. Supabase's `auth.users`, `auth.uid()` and `auth.jwt()` are minimal local fixtures. These tests do not verify hosted Supabase OAuth, session refresh over the network, PostgREST schema-cache updates, email delivery, or the target project's existing data and grants. The action checks mock the Supabase query interface to test rejected saves and record scoping.

## Database deployment

The migrations that existed on 12 October 2026 were applied to the dedicated Implementation Supabase project that day. Google sign-in and administrator access were verified in the hosted application. See [deployment status](../DEPLOYMENT.md) and [hosted verification](hosted-verification-2026-10-12.md). The notes below describe migration requirements for a new database.

`20261010152159_enforce_workspace_access_and_atomic_creation.sql` must be applied after `019_login_visibility.sql` before using the updated app with real data. It replaces permissive policies, removes direct profile self-promotion, and adds the atomic client creation and template reorder functions. It does not delete client data.

Confirm a new target database's migration history and take its normal backup before applying migrations in filename order through the existing deployment process.

`20261010173859_persist_cof_scope_and_scoped_plans.sql` adds immutable COF scope records and task scope references. It creates the `create_implementation_from_cof` endpoint and extends atomic creation to save the client, reviewed scope and scoped plan together. It retains the previous endpoint and default-plan behavior for older callers. New COF creation fails with a migration error until the new endpoint exists; it cannot silently create a default plan on an older database. Apply this migration and refresh PostgREST's schema cache before enabling imports against the target project.

COF scope records are visible to current members and admins, and may be inserted by the client owner or an admin. Their content and import timestamps cannot be updated through the authenticated API. The source SHA-256 has a unique index, so repeat imports of identical bytes fail without disclosing another client's ID. Revised files with the same COF reference are allowed. Deleting a client cascades to its scope snapshot. The scope record holds the reviewed fields, an Annexure excerpt and provenance. The signed file is stored separately, in the private `signed-cofs` Supabase Storage bucket.

A table CHECK and the creation RPC share an immutable, invoker-rights JSON validator. Direct Data API inserts must satisfy the same source, scope, warning and size requirements, preventing incomplete snapshots from breaking the client detail view.

The disposable database tests cover reviewed scope persistence, scoped tasks instead of templates, malformed direct RPC requests, visitor/revoked access, immutable records, duplicate detection, revised files, idempotent trial conversion, and rollback after a forced plan-write failure. Hosted Supabase authorization and file extraction are outside those database tests; parser and file validation have a separate COF suite.

`20261010182036_require_signed_cof_for_implementation.sql` requires an internal confirmation of the uploaded signed COF, the signing date and a retained HTTPS document link. An insert trigger rejects unsigned or incomplete scope records through both RPC and direct inserts. The `create_implementation_from_signed_cof` endpoint rejects older databases. Existing records are retained without inventing signing details.

`20261010220000_align_proposal_product_catalog.sql` follows these migrations and aligns module choices with the eight products in Taqtics Proposal. It updates configuration only; existing client/trial selections and custom options are retained.

## Signed-scope delivery workflow (12 October 2026)

The suite covers backend access rules, COF extraction and actions, agreement, conditions, workflow helpers, PostgreSQL workflow rules, workflow actions and the local COF sandbox. Every migration executes locally. The workflow suite verifies generated 30/60/90-day plans, receipt-before-progress/rollout, ownership, immutable fee/kickoff, task dependency gates, late input routing, scope/quantity limits, final-report timing and completeness, immutable report snapshots, handover gates and historical activation. It includes direct table/API writes and late submissions after report finalization.

`20261012053817_enforce_signed_scope_delivery_workflow.sql` adds `client_delivery`, `client_dependencies`, `go_live_reports` and their RPCs/triggers. Apply it with the team's normal release process. The local tests do not replace the separate hosted Supabase/PostgREST verification linked above.
