# Phase billing and phase onboarding

Status: draft for approval (2026-11-17)

## Why

A client signs one contract for the full volume (for example 100 locations at a
volume-discounted price). Because several products are involved, onboarding is
split into phases. The client pays only for the locations and products in each
phase: every phase has its own amount (taken from its signed Phase Activation
Order), its own payment, its own onboarding, and its own subscription billing
start.

The app does not match this today:

- One account-level **Paid** tick is shared by every phase, so Phase 2 looks paid
  as soon as Phase 1 is.
- An unpaid phase shows **Payment due** even when it has not started.
- A phase's **go-live** is saved and logged but finance is never emailed; only the
  account-level go-live emails finance, and phased accounts do not use it.
- Each phase has its own **Handed to CSM** marker, but handover happens once,
  after Implementation has finished every phase.
- The account's **status badge** (header, dashboard filters, sidebar) comes from
  the account's own start date and period and ignores its phases.

## Goals

1. Each phase has its own Paid marker. Paying one phase says nothing about another.
2. A phase's status follows its own payment and dates:

   | Phase situation | Status |
   |---|---|
   | No start date | Not scheduled |
   | Start more than 7 days away, not paid | Scheduled (with a small "payment pending" note) |
   | Start 7 days away or less (or passed), not paid | **Payment due** |
   | Paid, start in the future | Scheduled |
   | Paid and started | In progress / Ending soon / Overdue, as today |
   | Onboarding complete ticked | Onboarded (done) |

   "Start" is the phase's start as the app already defines it: actual start,
   else tentative start.
3. A phase's markers stop at **Onboarding complete**. Phases no longer have a
   **Handed to CSM** marker.
4. **Handover** is one account-level marker. It can only be ticked once every
   phase has Onboarding complete ticked; until then it is locked with a note
   such as "2 of 3 phases still onboarding".
5. Setting or changing a **phase's go-live date** emails finance (same address and
   format as today's account go-live email): "Subscription billing for
   <Phase> starts on <date>", with that phase's MRR, stores, modules, scope
   label, PAO reference and signed date (or "PAO not linked"), plus the existing
   account rows (billing type, country, Sales SPOC, implementation owner, set
   by, reason). A changed date says "changed from <old date>".
6. The **account status badge** of a phased account follows its *current phase*:
   the first phase (by position) whose Onboarding complete is not ticked. It
   reads "Phase 2 · Payment due", "Phase 2 · Overdue" and so on. When every phase
   is onboarded and the account is not yet handed over, it reads
   **Handover due**. After the handover tick, **Handed over**. On hold and
   Cancelled (set by hand on the account) still win over everything.
   Dashboard filters (Active, Payment due, At risk, Overdue, Ending soon,
   Handover due, Handed over) use this same status, with one addition below.
6a. **A later phase's payment is never hidden.** Any phase that is Payment due
   (not only the current one) puts the account in the dashboard's **Payment due**
   filter, shows a small "Phase 2 payment due" tag next to the account's badge
   (dashboard row and account header), and adds the to-do
   "Collect payment for Phase 2". The badge itself still reads the current phase.
   (Decided by the user after the builder check.)
7. **Existing data:** for every account that has phases, the account-level Paid
   tick (if any) moves to its first phase (lowest position). Each phase-level
   **Handed to CSM** tick becomes an **Onboarding complete** tick on that phase
   if one is not already there, then is removed. Account-level handover is left
   as it is.

## Non-goals

- The app does not calculate billing amounts. Phase MRR is typed in from the
  signed PAO, as now.
- No invoicing, no payment collection, no change to single go-live accounts.
- No change to how the account totals and phase shares work (shipped in #14).
- No change to the COF fee-receipt workflow.

## Anti-goals (would make this a failure even if it works)

- A future phase showing Payment due weeks before it starts.
- Finance missing a phase go-live, or getting an email with the whole account's
  numbers instead of the phase's.
- An existing phased account that looks paid today suddenly showing its current
  phase as Payment due after the change (the migration must carry the tick).
- Being able to hand an account over while a phase is still onboarding.

## Approaches considered

- **A. Reuse the existing markers (chosen).** `client_markers` already allows one
  row per (client, phase, marker) (`client_markers_one_per_phase`), so a phase
  can hold its own Paid without a schema change. The work is in the shared
  helpers that currently share the account's Paid with phases
  (`phaseAsPlan`, `ownMarkers`, `accountStage`, `lateMarkers`, analytics), the
  marker UIs, the phase go-live action, and one data migration.
- **B. Payment fields on each phase** (paid-on date, reference). Easier to read,
  but "paid" would live in two systems (markers for single accounts, fields for
  phases), and the plan timeline and analytics would need both. Rejected.
- **C. Each phase as its own account record.** Clean separation, but a rebuild of
  how phases, documents, notes and contract totals relate. Far too big. Rejected.

The user picked A.

## Decided

- Phase amount: typed from the signed PAO (existing "MRR in this phase" field).
- Payment timing: each phase is paid before its onboarding starts.
- Payment due appears 7 days before the phase's start, not earlier.
- Subscription billing for a phase starts on that phase's go-live date.
- Handover only after Implementation completes every phase.
- Status badge follows the current phase.
- Existing Paid tick moves to Phase 1. After the final review the user added: a later phase that has already
  started was paid (no phase starts without payment), so it gets a Paid dated on its start.
- Phased accounts have no account-level go-live: each phase's go-live is the billing start (user, after review).

## Where it touches (from reading the code)

- `src/lib/implementations.ts`: `MARKERS`, `phaseAsPlan` (stop copying the
  account's Paid; phase marker list without `handed_over`), `ownMarkers`
  (phased account owns only `handed_over`), `accountStage` (phase rules and
  current-phase rule), `lateMarkers`, `accountTodos` (PAO to-do already exists;
  add a "Collect payment for <Phase>" to-do once Payment due).
- `src/app/(app)/clients/account-actions.ts`: `setMarkerAction` (reject
  `handed_over` on a phase; reject account `handed_over` while a phase is not
  onboarded; reject account-level `paid` on a phased account),
  `setPhaseGoLiveAction` (email finance).
- `src/app/(app)/clients/[id]/actions.ts`: `emailGoLive` (reuse its format for
  the phase email).
- Marker UIs: `MarkerBoxes.tsx`, `OnboardingPlan.tsx`, `PlanSection.tsx`
  ("N handed over" becomes "N onboarded"), `PhaseRows.tsx`,
  `AccountHeader.tsx` (marker stack and status), `ImplementationsTable.tsx`
  ("phases done" counts onboarded), `AccountSideCards.tsx`.
- `src/lib/analytics.ts`: lateness per phase now includes the phase's own Paid.
- A Supabase migration for the existing-data step (goal 7).
- `src/lib/changelog.ts`: a user-facing entry.

## Calls made after the builder check (author's calls, check while reading)

- **"Onboarding complete" is the existing `onboarded` marker.** A phase can be
  ticked Onboarded whatever its other markers say (as today; no new gate).
- **Zero phases:** an account marked phased but with no phases yet behaves like a
  single go-live account (today's rule: phase logic applies only when phases exist).
- **Badge label:** every phase stage reads with its phase name, including
  "Phase 2 · Scheduled" and "Phase 2 · Not scheduled".
- **Order of checks for a phased account:** Cancelled / On hold, then Handed over
  (account handover tick or `is_handed_over`; this wins even if older phases lack
  `onboarded`), then Handover due (every phase onboarded), then the current phase.
- **Dashboard cards for phased accounts:** Handover due = every phase onboarded
  and not handed over. At risk = current phase in progress or ending soon with a
  late marker. Blocked and Phased keep their current tests. Single go-live
  accounts keep today's tests unchanged.
- **The 7-day Payment due test uses `startOf`** (actual start, else tentative).
  Planned marker dates keep using `plannedOn` as today.
- **Phase go-live email** sends when the date is first set or changed; not when
  cleared or saved unchanged. A failed email does not block the save; the action
  reports whether it was emailed, like the account go-live does today.
- **Migration details:** the account Paid row moves to the first phase keeping its
  `done_on`; if that phase already has its own Paid, the phase's row is kept and the
  account row is deleted. A phase `handed_over` row becomes an `onboarded` row with
  the same `done_on` unless `onboarded` already exists; intermediate markers are
  not ticked.

## Left to the builder

- Exact wording of locks, notes and the email, within the meanings above.
- Whether "Onboarded" is a new stage value or shown through existing ones, as
  long as the badge and filters behave as described.
- Test shape, following the existing suites in `scripts/` / `npm test`.
