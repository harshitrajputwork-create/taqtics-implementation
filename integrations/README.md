# Proposal COF handoff

`proposal-cof-handoff.patch` contains the companion changes to the Taqtics Proposal app. They are already present in the local Proposal checkout used for this feature; do not apply them there again.

For another checkout of the same Proposal version, inspect the patch, run `git apply --check <path-to-patch>`, then apply it. Resolve any differences against the current Proposal code before deployment.

The patch adds an authenticated origin check, a ten-minute popup handoff and an import action in the COF form. The generated COF opens as a scope preview. After client signing, upload the signed version in Implementation and confirm its signing details before creating the client. This connection has no signature-completion webhook. It preserves ordinary COF downloads and does not create a COF archive or change quote pricing.

Before deployment, set Proposal's `IMPLEMENTATION_APP_ORIGINS` to the exact HTTPS Implementation origin, without a trailing slash. Set Implementation's `NEXT_PUBLIC_PROPOSAL_APP_URL` to Proposal's URL. Deploy both apps and apply the Implementation scope migration. Existing Google sign-in can break a popup connection; sign in first and reopen the import if prompted.

Verification during development: Proposal production build, origin/nonce/expiry tests, and all six existing COF export variants passed. Proposal's full standalone typecheck still reports errors in files outside this patch. Production authentication and cross-origin transfer must be checked after both apps are deployed; local file upload and scope/plan review are verified separately.
