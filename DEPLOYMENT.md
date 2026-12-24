# Implementation deployment

Updated 12 October 2026. Moved from Singapore to Mumbai the same day.

## Resources

- Account: sales@taqtics.co.
- Supabase organization: taqtics-work's Org (Free).
- Supabase project: Taqtics Implementation (Mumbai), `qojfocrslkqepkeiyewp`. The original Singapore project, `srxmvuzgyfyunjzzurpj`, was deleted on 17 October; it held no client data.
- Supabase region: Mumbai (`ap-south-1`).
- Vercel team: Taqtics (`taqtics`), existing Hobby plan.
- Vercel project: `taqtics-implementation`.
- Vercel functions region: Mumbai (`bom1`).
- Live application URL: https://implementation.taqtics.in.
- Alternate application URL: https://taqtics-implementation.vercel.app.
- Private source repository: https://github.com/taqtics-work/taqtics-implementation, production branch `main`.
- Initial Git-sourced production deployment: `dpl_Es1FsZZednqzYQm4tgDx4CNU5dMX`, commit `0e426448d725fafd38a6878b5fa0472fc7b6393e`.
- Google Cloud project: `taqtics-implementation`, in the `taqtics.co` organization, created with Sales.

The Supabase project is dedicated to Implementation. Sign Swiftly is a separate resource. No simulated signing, fee or demo client records were copied into production.

Vercel is connected to the private GitHub repository with the application at the repository root. Push changes to `main` to deploy. The custom domain was moved from the retired Vercel project without changing its authoritative DNS record.

On the Hobby plan Vercel deploys only commits authored by the Vercel account owner. Commits and merges by other people (for example HarshitTaq) are blocked, and a redeploy from the Vercel dashboard is blocked too, because it checks the same commit's author. Until the project moves to Pro or deploys through a token, the owner merges pull requests with **Create a merge commit**: the merge commit is theirs, so Vercel deploys `main` with everything merged before it.

## Database

All 42 migrations, through `20261017150000_record_migration_history.sql`, have been applied. The last three (17 October) drop the unused weekly-offs column (no client had any), add the Go-Live Report sharing record and the daily onboarding reminders (pg_cron job `onboarding-reminders`, 09:00 IST), and record every migration in `supabase_migrations.schema_migrations` so the Supabase CLI can take over (see Operations). Before them, `20261017120000_drop_timezone_vs_ist.sql` drops the old "Timezone vs IST" text from clients (one client had "Same as IST") and edits the creation function in place so it no longer writes it; the app now shows the country's UTC offset and local time instead. The one before it, `20261016220000_security_hardening.sql` (16 October), moves demo logins to the member-only `trial_credentials` table (no trial had any stored), blocks direct client and converted-trial inserts, stamps note and Activity authors in the database, keeps tasks with their client, caps day ranges, strips fee references from Activity (there were none) and removes users' upload permission on the `signed-cofs` bucket. Signed COFs are now stored by the app server, which needs `SUPABASE_SERVICE_ROLE_KEY` in Vercel. The one before it, `20261016200000_allow_client_delete.sql`, lets an admin delete a client with a signed COF; single signed tasks stay protected. The last three (16 October) keep `create_implementation_with_cof_workflow` as the only client-creation function the web API exposes, drop the one-person sign-in times functions, and fold legacy personal notes into Notes (there were none) to the Mumbai project in filename order. On 15 October the ticket size migration found no XL records, and the country migration removed the old country dropdown options; the only saved client country was already India. A test client, DEMO Mock Retail, was created on 12 October in the earlier scope format; it can be deleted. All 21 public tables have row-level security. The seeded catalog matches the Singapore project: 229 use cases, 10 step templates and 37 configuration options. The Singapore project held no client, trial or note data, so none was copied. Its [hosted verification](tests/hosted-verification-2026-10-12.md) describes the earlier Singapore setup.

The Mumbai project must have an admin invitation for `ritik.sharma@taqtics.co` before the first Google sign-in, so the new profile receives the `admin` role.

## Application configuration

Vercel Production and Preview contain only these application variables:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (public anonymous key, not service-role)
- `NEXT_PUBLIC_PROPOSAL_APP_URL` (`https://proposal.taqtics.in/`)

Local development credentials and demo flags are excluded from deployment. The Implementation application is the repository root; build from its source rather than uploading prebuilt local `.next` output. Production COF uploads are limited to 4 MB.

Supabase's Site URL is `https://implementation.taqtics.in`. Its redirect allowlist contains the exact `/auth/callback` URLs for both the custom domain and alternate Vercel URL. Configure additional exact callback URLs before using other domains.

Google's OAuth audience is Internal to `taqtics.co`. The dedicated web OAuth client uses `https://qojfocrslkqepkeiyewp.supabase.co/auth/v1/callback` as its redirect URI. Its secret is configured in Supabase Auth, not application source or Vercel's public environment variables. Google provider is enabled with nonce checks retained. Login requests only basic identity (name, profile picture and email).

### Gmail sending (email templates)

Each member connects their own Gmail once; emails are sent as them through the Gmail API. Setup:

1. In Google Cloud, create a separate Web OAuth client in the same Internal project and enable the Gmail API. Add `https://implementation.taqtics.in/api/gmail/callback` (plus any preview or local origin in use) as an authorised redirect URI. Scopes used: `openid`, `email`, `gmail.send`.
2. Add `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` and `GMAIL_TOKEN_KEY` to Vercel (server-side, no `NEXT_PUBLIC_` prefix). Generate the key with `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`. Changing or losing it forces everyone to reconnect.
3. If any of the three is missing, connecting reports that Gmail is not configured and nothing else is affected.
4. Apply `supabase/migrations/20261118130000_email_templates.sql` to production before pushing the code. If you apply it through the SQL Editor, also record it in `supabase_migrations.schema_migrations` (version `20261118130000`, name `email_templates`), as with earlier migrations. Account pages read the missing tables as empty, but templates, contacts on trials and sending need the migration.
5. HubSpot: each sent email is created as an email activity through `/crm/v3/objects/emails` with the existing private app. The repository does not confirm which scope HubSpot requires to create email activities; the scopes in `docs/hubspot-setup.md` (including `crm.objects.contacts.write` and `sales-email-read`) are the ones the app already has. If every send shows "Not logged in HubSpot", the token lacks a scope: open the private app's scopes in HubSpot, add the one it asks for to write email engagements, and redeploy.
6. Preview and local environments need `NEXT_PUBLIC_APP_URL` set to their own URL (for example `http://localhost:3001`), and that URL's `/api/gmail/callback` added as a redirect URI. Without it the Google callback goes to production and connecting fails.
7. In Vercel, check that the Node.js version is 22.12 or later (`sanitize-html` needs it) and that Fluid compute is on, because one Send emails every ticked contact, one after another, in a single request.

## Verification

- The remote Vercel production build passed using Next.js 16.3.8; the canonical URL serves the hydrated Google login screen.
- Google login completed in the browser on both application domains. The administrator dashboard loaded at `implementation.taqtics.in/dashboard`; New client showed the COF upload and Proposal import controls on the alternate domain.
- Anonymous dashboard, new-client, COF parsing and sandbox requests redirect to login.
- All 119 local regression checks passed. The production dependency audit has zero findings; seven findings remain in Tailwind 3's development/build dependency chain and require a separately reviewed major upgrade.
- Supabase security advisors report zero findings after all 25 migrations. Performance advisors have four warnings and 30 informational index findings.

## Legacy retirement

The old `taqtics-work/taqtics-onboarding` GitHub repository and Vercel `taqtics-onboarding` project have been deleted. The old Cloudflare `taqtics-onboarding` Worker, D1 database and `taqtics-onboarding-files` R2 bucket have also been removed after backup. The new project owns `implementation.taqtics.in`; the earlier onboarding application is retired.

Legacy source, complete Git history, local data, Worker source/settings and the D1 export were saved outside the active workspace under the local `Codex/ImplementationBackups/2026-10-12-replace-legacy` recovery folder. The active Git repository contains only the new Implementation application. Recovery files and credentials are excluded from Git.

## Remaining activation

- Direct Proposal popup import is pending a deployment permission fix on the existing, separate Proposal project (`ritiksharma-9793s-projects/taqtics-proposal`). Its production `IMPLEMENTATION_APP_ORIGINS` now contains `https://taqtics-implementation.vercel.app`; its other 16 variables were retained.
- Before activating the Proposal handoff on the custom domain, add `https://implementation.taqtics.in` to Proposal's existing origin allowlist and deploy the pending handoff changes there.
- The handoff package and production build passed locally, and upload exclusions now protect Proposal's local `tmp/` and credential files. Vercel blocked deployment `dpl_AqfxUn1pqbdFwLnZaihVLv65JCVf` before building because Git author `Ritik-Taqtics <Ritik-Taqtics@users.noreply.github.com>` lacks deployment permission. The current CLI owner is `ritiksharma-9793`.
- The Proposal app address is now `https://proposal.taqtics.in`. The popup handoff stays inactive until that deployment includes the handoff changes and allows this app's origin. Resolve the actual account/Git author association using Vercel Account Settings > Login Connections, then redeploy. No author identity, repository visibility, membership or plan was changed to bypass the check. See [Vercel's troubleshooting guidance](https://vercel.com/docs/deployments/troubleshoot-project-collaboration).
- Client-signed PDF/DOCX upload in Implementation works independently of the Proposal popup. No real signed-client workflow was created in production during deployment verification.

No paid subscription was enabled. Vercel documents Hobby as personal/non-commercial; private access does not change the account's plan terms.

## Operations

Everything here uses free tiers only.

- **Checks on every push.** `.github/workflows/ci.yml` runs type check, tests and build on GitHub for each push to `main`. Vercel → Settings → Build and Deployment → Deployment Checks requires its `checks` job (set 17 October), so a deployment is promoted to production only after it passes; a failing commit stays unpromoted and the live site keeps the previous version.
- **Server errors.** `src/instrumentation.ts` writes one `server_error` line per server error (route, message, digest; never headers or form data). Search the Vercel logs for `server_error`.
- **Backups.** The Supabase Free plan has no backups, and point-in-time recovery is a paid add-on. `.github/workflows/backup.yml` makes a nightly encrypted dump (roles, schema, data) at 02:30 IST, kept 30 days as a private GitHub artifact. Its secrets `SUPABASE_DB_URL` (Session pooler string) and `BACKUP_PASSPHRASE` were added on 17 October and the first run succeeded. The passphrase is kept outside GitHub; restoring needs it.
- **Reminders.** `private.send_onboarding_reminders()` runs daily at 09:00 IST through pg_cron and adds in-app reminders for each client's owner: fee not recorded 3 days after creation, client inputs outstanding a week after fee receipt, the last 7 days of the period, a period ended without a Go-Live Report, and a saved report not yet recorded as sent. Each kind repeats at most every 3 days (the period notice every 7). Check runs with `SELECT * FROM cron.job_run_details ORDER BY start_time DESC LIMIT 5;`.
- **Migrations from now on.** The CLI history table is backfilled, so new migrations can be applied with `npx supabase@2.119.0 link --project-ref qojfocrslkqepkeiyewp` (asks for the database password) and `npx supabase@2.119.0 db push`, instead of the SQL editor.
- **Test copy (optional).** The Free plan allows two active projects per organization, and both slots are in use (Mumbai and the unrelated Sign Swiftly project). A free test project would need a separate Free organization; link it and run `db push` there first.
- **Store counts.** `.github/workflows/store-counts.yml` runs `scripts/store-counts.cjs` on the 1st and 15th at 06:00 IST (a 12:00 IST run retries failures; it can also be started by hand from Actions). It reads each client's store list from `https://{subdomain}.taqtics.co` (the client's Account URL), signing in with the master password of the client's Operations group, and adds a row to `public.store_counts`. It needs the repository secrets `SUPABASE_DB_URL`, `TAQTICS_PASSWORD_OPERATION_1`, `TAQTICS_PASSWORD_OPERATION_2` and `TAQTICS_PASSWORD_OPERATION_5`; without them it does nothing.
- **Finance emails.** Emails go from `onboarding.gpt@taqtics.co` (Google Workspace, SMTP with an app password) to `finance@taqtics.co`. Setting or changing a client's Go-live date sends one from the app, which needs `SMTP_USER` and `SMTP_PASSWORD` in Vercel (Production). The 12:00 IST store-count run on the 1st and 15th sends the billing list, which needs the same two values as GitHub repository secrets. Without them nothing is sent and the app says so after saving.
- **Onboarding links.** Apply `supabase/migrations/20261224120000_onboarding_links.sql` before merging the code; until then the Onboarding page says its links could not be loaded and nothing else is affected. It also creates the private `onboarding-files` bucket. Client links open at `/start/<token>` with no sign-in and need `SUPABASE_SERVICE_ROLE_KEY` in Vercel, which signed COFs already use. Client files and answers are kept until someone deletes them in Supabase; closing a link only stops the client from opening it.
- **Rate limits.** Supabase Auth keeps its defaults (sign-ins 360/hour and token refreshes 1,800/hour per IP). Sign-in is Google only.

## Owner actions still open

- Add `SUPABASE_SERVICE_ROLE_KEY` to Vercel Preview if signed-COF uploads are tested on preview links.

