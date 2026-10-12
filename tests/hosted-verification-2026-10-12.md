# Hosted Supabase verification — 12 October 2026

Target: dedicated Implementation project `srxmvuzgyfyunjzzurpj` (Singapore).

## Before the auth-trigger hardening migration

Read-only Management API queries through the Supabase CLI confirmed:

- All 24 expected migrations are recorded, through `20261012053817`.
- All 21 public application tables have row-level security enabled and policies.
- The five delivery RPCs exist, run with invoker privileges, permit authenticated execution and deny anonymous execution: `activate_cof_workflow`, `record_implementation_fee`, `save_client_dependency`, `create_implementation_with_cof_workflow`, and `publish_go_live_report`.
- `client_scope` and `go_live_reports` do not permit authenticated updates or deletes. Their insert-column restrictions remain intact.
- `client_delivery` permits updates only to the fee date/reference; `client_dependencies` permits updates only to its request/due/received dates and reference/notes.
- `client_notes` permits authenticated updates only to `deadline_done`.
- Clients, profiles, scopes and Go-Live Reports each contain zero rows. No simulated demonstration client was copied.
- Anonymous scope reads fail with PostgreSQL `42501` (permission denied).
- Anonymous reads of the configuration and use-case tables return zero rows under RLS.
- An authenticated-role call with an empty COF workflow payload fails the signed-delivery-condition validator.

These checks created no users, clients, payments or reports. Queries that switched roles ran in read-only transactions. They do not verify browser OAuth or a real signed-client workflow.

## Advisors and follow-up

Initial advisors reported:

| Finding | Count | Response |
| --- | ---: | --- |
| Anonymous execution grants on legacy SECURITY DEFINER trigger functions | 3 warnings | Revoke direct execution in migration `20261012070516` |
| Authenticated execution grants on the same trigger functions | 3 warnings | Same migration |
| Multiple permissive SELECT policies | 4 performance warnings | Existing read/admin policy overlap; no access change in this patch |
| Unindexed foreign keys | 23 informational | Review against observed queries as usage grows |
| Unused indexes | 7 informational | Fresh database; retain required indexes |

The three affected functions return `trigger`: `handle_new_user()`, `accept_invitation_on_login()`, and `enforce_taqtics_domain()`. The follow-up migration only revokes direct `EXECUTE` from `PUBLIC`, `anon`, and `authenticated`. It does not alter table grants, row policies or trigger attachment.

Local verification of the follow-up passed 40 backend checks against all 25 migrations. Added checks verify denied direct execution, successful profile creation/invitation acceptance, and continued rejection of outside-domain signup.

## Final hosted verification after hardening

The parent agent applied `20261012070516_restrict_auth_trigger_execution.sql`. A fresh, sequential hosted verification confirmed:

- Migration history contains all **25** migrations, with `20261012070516` latest.
- All three trigger functions deny direct execution to both `anon` and `authenticated`.
- Security advisors report **zero security findings**. The four performance warnings and 30 informational index findings remain as described above.
- All **21 of 21** public application tables retain RLS.
- Auth users, profiles, clients, scopes and reports still contain **zero** rows.
- There is **one pending administrator invitation**, created by the parent agent for the intended first administrator. It has not created an auth user or profile. No invitation email was sent by this verification.

The database state above is the pre-login checkpoint. After explicit user approval of Google's policy agreement, Google OAuth was configured with an Internal audience under the Sales-owned Cloud project. Browser sign-in completed for `ritik.sharma@taqtics.co`, and a fresh database query confirmed the `admin` profile, accepted invitation, and zero hosted clients. This verifies sign-in and administrator access; no real or simulated client creation was performed on production.

## Production application checks

Vercel deployment `dpl_3gkHqZqHXQn3DQUzqZiWLuP7W6Jh` completed successfully at `https://taqtics-implementation.vercel.app` with Next.js 16.3.8. A browser check confirmed the hydrated login page and its Continue with Google button. Unauthenticated HTTP checks returned 200 for `/login` and 307 redirects to `/login` for `/dashboard`, `/clients/new`, POST `/api/cof/parse`, and sandbox URLs. The deployed build's route list contains no sandbox route.

Run remote Supabase CLI operations sequentially for this project: overlapping commands rotate the same temporary login role and caused one earlier anonymous-RPC runtime check to fail at connection authentication. That incomplete check is not counted as a successful authorization test; function-privilege metadata separately confirms anonymous workflow execution is denied. All verification CLI jobs are closed.
