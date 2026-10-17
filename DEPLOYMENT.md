# Implementation deployment

Updated 12 October 2026. Moved from Singapore to Mumbai the same day.

## Resources

- Account: sales@taqtics.co.
- Supabase organization: taqtics-work's Org (Free).
- Supabase project: Taqtics Implementation (Mumbai), `qojfocrslkqepkeiyewp`. The original Singapore project, `srxmvuzgyfyunjzzurpj`, is paused and due for deletion.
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

## Database

All 39 migrations, through `20261017120000_drop_timezone_vs_ist.sql`, have been applied. That last one (17 October) drops the old "Timezone vs IST" text from clients (one client had "Same as IST") and edits the creation function in place so it no longer writes it; the app now shows the country's UTC offset and local time instead. The one before it, `20261016220000_security_hardening.sql` (16 October), moves demo logins to the member-only `trial_credentials` table (no trial had any stored), blocks direct client and converted-trial inserts, stamps note and Activity authors in the database, keeps tasks with their client, caps day ranges, strips fee references from Activity (there were none) and removes users' upload permission on the `signed-cofs` bucket. Signed COFs are now stored by the app server, which needs `SUPABASE_SERVICE_ROLE_KEY` in Vercel. The one before it, `20261016200000_allow_client_delete.sql`, lets an admin delete a client with a signed COF; single signed tasks stay protected. The last three (16 October) keep `create_implementation_with_cof_workflow` as the only client-creation function the web API exposes, drop the one-person sign-in times functions, and fold legacy personal notes into Notes (there were none) to the Mumbai project in filename order. On 15 October the ticket size migration found no XL records, and the country migration removed the old country dropdown options; the only saved client country was already India. A test client, DEMO Mock Retail, was created on 12 October in the earlier scope format; it can be deleted. All 21 public tables have row-level security. The seeded catalog matches the Singapore project: 229 use cases, 10 step templates and 37 configuration options. The Singapore project held no client, trial or note data, so none was copied. Its [hosted verification](tests/hosted-verification-2026-10-12.md) describes the earlier Singapore setup.

The Mumbai project must have an admin invitation for `ritik.sharma@taqtics.co` before the first Google sign-in, so the new profile receives the `admin` role.

## Application configuration

Vercel Production and Preview contain only these application variables:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (public anonymous key, not service-role)
- `NEXT_PUBLIC_PROPOSAL_APP_URL` (`https://proposal.taqtics.in/`)

Local development credentials and demo flags are excluded from deployment. The Implementation application is the repository root; build from its source rather than uploading prebuilt local `.next` output. Production COF uploads are limited to 4 MB.

Supabase's Site URL is `https://implementation.taqtics.in`. Its redirect allowlist contains the exact `/auth/callback` URLs for both the custom domain and alternate Vercel URL. Configure additional exact callback URLs before using other domains.

Google's OAuth audience is Internal to `taqtics.co`. The dedicated web OAuth client uses `https://qojfocrslkqepkeiyewp.supabase.co/auth/v1/callback` as its redirect URI. Its secret is configured in Supabase Auth, not application source or Vercel's public environment variables. Google provider is enabled with nonce checks retained. Login requests only basic identity (name, profile picture and email).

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
