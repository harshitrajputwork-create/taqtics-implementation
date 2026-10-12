# Implementation deployment

Updated 12 October 2026.

## Resources

- Account: sales@taqtics.co.
- Supabase organization: taqtics-work's Org (Free).
- Supabase project: Taqtics Implementation, `srxmvuzgyfyunjzzurpj`.
- Supabase region: Singapore (`ap-southeast-1`).
- Vercel team: Taqtics (`taqtics`), existing Hobby plan.
- Vercel project: `taqtics-implementation`.
- Vercel functions region: Singapore (`sin1`).
- Live application URL: https://taqtics-implementation.vercel.app.
- Ready production deployment: `dpl_3gkHqZqHXQn3DQUzqZiWLuP7W6Jh`.
- Google Cloud project: `taqtics-implementation`, in the `taqtics.co` organization, created with Sales.

The Supabase project is dedicated to Implementation. Sign Swiftly and the earlier onboarding deployment are separate resources. No simulated signing, fee or demo client records were copied into production.

## Database

All 25 migrations through `20261012070516_restrict_auth_trigger_execution.sql` have been applied. All 21 public tables have row-level security. The signed-COF, fee, dependency and report functions are installed. See [hosted verification](tests/hosted-verification-2026-10-12.md).

Google sign-in was verified end to end for `ritik.sharma@taqtics.co`. The administrator invitation was accepted and the hosted profile has the `admin` role. No invitation email was sent. The hosted client count remains zero.

## Application configuration

Vercel Production and Preview contain only these application variables:

- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY` (public anonymous key, not service-role)
- `NEXT_PUBLIC_PROPOSAL_APP_URL`

Local development credentials and demo flags are excluded from deployment. The Implementation application is the repository root; build from its source rather than uploading prebuilt local `.next` output. Production COF uploads are limited to 4 MB.

Supabase's Site URL and redirect allowlist use the application URL and `/auth/callback`. Configure additional exact callback URLs before using alternate domains.

Google's OAuth audience is Internal to `taqtics.co`. The dedicated web OAuth client uses `https://srxmvuzgyfyunjzzurpj.supabase.co/auth/v1/callback` as its only redirect URI. Its secret is configured in Supabase Auth, not application source or Vercel's public environment variables. Google provider is enabled with nonce checks retained. Login requests only basic identity (name, profile picture and email).

## Verification

- The remote Vercel production build passed using Next.js 16.3.8; the canonical URL serves the hydrated Google login screen.
- Google login completed in the browser, the administrator dashboard loaded, and New client showed the COF upload and Proposal import controls.
- Anonymous dashboard, new-client, COF parsing and sandbox requests redirect to login.
- All 119 local regression checks passed. The production dependency audit has zero findings; seven findings remain in Tailwind 3's development/build dependency chain and require a separately reviewed major upgrade.
- Supabase security advisors report zero findings after all 25 migrations. Performance advisors have four warnings and 30 informational index findings.

## Remaining activation

- Direct Proposal popup import is pending a deployment permission fix on the existing, separate Proposal project (`ritiksharma-9793s-projects/taqtics-proposal`). Its production `IMPLEMENTATION_APP_ORIGINS` now contains `https://taqtics-implementation.vercel.app`; its other 16 variables were retained.
- The handoff package and production build passed locally, and upload exclusions now protect Proposal's local `tmp/` and credential files. Vercel blocked deployment `dpl_AqfxUn1pqbdFwLnZaihVLv65JCVf` before building because Git author `Ritik-Taqtics <Ritik-Taqtics@users.noreply.github.com>` lacks deployment permission. The current CLI owner is `ritiksharma-9793`.
- `https://sales.trytaqtics.com` still serves its previous deployment; the popup handoff is not active. Resolve the actual account/Git author association using Vercel Account Settings > Login Connections, then redeploy. No author identity, repository visibility, membership or plan was changed to bypass the check. See [Vercel's troubleshooting guidance](https://vercel.com/docs/deployments/troubleshoot-project-collaboration).
- Client-signed PDF/DOCX upload in Implementation works independently of the Proposal popup. No real signed-client workflow was created in production during deployment verification.

No paid subscription was enabled. Vercel documents Hobby as personal/non-commercial; private access does not change the account's plan terms.
