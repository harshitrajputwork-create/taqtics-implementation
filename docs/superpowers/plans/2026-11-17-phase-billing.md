# Phase Billing Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Each phase of a phased account gets its own payment, status, finance go-live email and onboarding end. Handover becomes one account-level step after every phase is onboarded.

**Architecture:** All phase rules live in `src/lib/implementations.ts`: a phase stage, an account status that follows the current phase, and phase-aware late markers. Server actions enforce the paid and handover rules and email finance on a phase go-live. The UI reads the new helpers, and one SQL migration moves existing ticks.

**Tech Stack:** Next.js 16 App Router, Supabase (Postgres + RLS), TypeScript, Tailwind 3, Node test scripts (`tests/*.cjs` via `loadTs`).

**Spec:** `docs/superpowers/specs/2026-11-17-phase-billing-design.md`

## Global Constraints

- **Phase status table (spec goal 2):**
  - No start: `not_scheduled`.
  - Unpaid with start more than 7 days away: `scheduled`, with a payment-pending note.
  - Unpaid with start 7 days away or less, or already past: `payment_due`.
  - Paid with a future start: `scheduled`.
  - Paid and started: `in_progress`, `ending_soon` (3 days or fewer left) or `overdue`.
  - `onboarded` ticked: `onboarded`.
- **"Start"** means `startOf()`: the actual start, else the tentative start. Planned marker dates keep using `plannedOn()`.
- **Phase markers stop at `onboarded`.** `handed_over` is only an account-level marker on phased accounts.
- **Order of checks on a phased account** (only when it has at least one phase):
  1. Cancelled or On hold.
  2. Handed over: `is_handed_over`, or an account-level `handed_over` tick.
  3. Handover due: every phase onboarded.
  4. Otherwise, the current phase's stage. The current phase is the lowest-`position` phase without `onboarded`.
- **A phased account with zero phases** behaves exactly like a single go-live account.
- **Badge text** for a phase-driven stage is `"<phase name> · <STAGE_LABEL>"`.
- **A Payment due phase that isn't the current phase:**
  - It still puts the account in the dashboard Payment due card.
  - It shows the tag `"<phase name> payment due"` beside the badge.
  - It adds the to-do `"Collect payment for <phase name>"`.
- **Phase go-live email** to `FINANCE_EMAIL`:
  - Sent when the date is first set or changed. Not sent when it's cleared or saved unchanged.
  - A failed email never blocks the save. The action returns `emailed: boolean | null`.
- **Single go-live accounts** behave exactly as before. Every existing test must stay green.
- **Never apply the migration to the hosted (production) Supabase.** Applying it there is a separate step that needs the user's explicit approval. Local Supabase only.
- **Commit to `main` locally. Do not push.**

## Review Focus

1. **A phase with only a tentative start in the past, unpaid:** it should be `payment_due`, not `overdue`. Pinned in Task 1.
2. **Phase 1 onboarded, Phase 2 unpaid with start in 10 days:**
   - The account badge reads `Phase 2 · Scheduled`.
   - The account isn't counted as Payment due yet.
   - The day it's 7 days out, it is counted.

   Pinned in Task 1.
3. **An account handed over before this change whose phases lack `onboarded`:** it must stay "Handed over", and unticking or reticking handover must not be blocked by the lock. Pinned in Task 1 (stage) and Task 2 (the action allows unticking).
4. **The migration when Phase 1 already has its own `paid` row:** the unique index `client_markers_one_per_phase` must not fail, and Phase 1 keeps its row. Pinned in Task 5.
5. **Phase go-live saved with an unchanged date:** no second finance email. Pinned in Task 2.

---

### Task 1: Phase rules in the shared helpers

**Files:**
- Modify: `src/lib/implementations.ts` (MARKERS area; the `AccountStage` union, `STAGE_LABEL` and `STAGE_COLOR`; `accountStage`, `lateMarkers`, `attentionRank`, `accountTodos`; the "Phased roll-outs" section)
- Modify every `phaseAsPlan` caller just enough to compile with the new signature:
  - `src/app/(app)/clients/PhaseRows.tsx`
  - `src/app/(app)/clients/[id]/AccountHeader.tsx`
  - `src/app/(app)/clients/[id]/PlanSection.tsx`
  - `src/app/(app)/dashboard/ImplementationsTable.tsx`
  - `src/lib/analytics.ts`

  Their behaviour changes come in Tasks 3 and 4. Also add the two new stages to every `Record<AccountStage, …>` (`ImplementationsTable.tsx` PROGRESS and `attentionRank`), or `tsc` fails.
- Create: `tests/phase-billing-regressions.cjs`
- Modify: `package.json` (append `&& node tests/phase-billing-regressions.cjs` to `test`)

**Interfaces:**
- **Produces:**
  - `export const PHASE_MARKERS`: `MARKERS` without `handed_over`.
  - `export type PhaseStage = 'not_scheduled' | 'scheduled' | 'payment_due' | 'in_progress' | 'ending_soon' | 'overdue' | 'onboarded'`
  - `AccountStage` gains `'onboarded' | 'handover_due'`.
    - `STAGE_LABEL`: `onboarded: 'Onboarded'`, `handover_due: 'Handover due'`.
    - `STAGE_COLOR`: `onboarded` uses the green of `handed_over`; `handover_due` uses the amber of `ending_soon`.
    - `isActive('handover_due') === true`.
  - `export function phaseAsPlan(phase: ClientPhase, phaseMarkers: ClientMarker[])`. Same return shape as today, but `markers` is only the phase's own markers. It no longer copies the account's Paid; the old `accountMarkers` parameter is removed.
  - `export function phaseStage(phase: ClientPhase, phaseMarkers: ClientMarker[], today = new Date()): PhaseStage`
  - `export function currentPhase(phases: ClientPhase[], phaseMarkers: Record<string, ClientMarker[]>): ClientPhase | null`
  - `export function allPhasesOnboarded(phases: ClientPhase[], phaseMarkers: Record<string, ClientMarker[]>): boolean`
  - `export interface AccountStatus { stage: AccountStage; phase: ClientPhase | null; plan: Plan; duePhases: ClientPhase[] }`
    - `phase`: the phase the stage came from, else null.
    - `plan`: the dates the stage is measured on (the current phase's `phaseAsPlan`, else the client).
    - `duePhases`: every phase whose `phaseStage` is `payment_due`.
  - `export function accountStatus(client: StageInput, today = new Date()): AccountStatus`.
    - `StageInput` gains `phaseMarkers?: Record<string, ClientMarker[]>`; a missing value means `{}`.
  - `accountStage(client, today)` returns `accountStatus(client, today).stage`.
  - `lateMarkers(client)` on a phased account returns the current phase's late `PHASE_MARKERS`. It returns `[]` when there's no current phase, or when the current phase isn't `in_progress`, `ending_soon` or `overdue`.
  - `accountTodos({ …, phaseMarkers?: Record<string, ClientMarker[]> })` adds `{ key: \`pay-${phase.id}\`, text: \`Collect payment for ${phase.name}\`, due: startOf(phasePlan), overdue: start passed }` for each due phase.

- [ ] **Step 1: Write the failing tests** in `tests/phase-billing-regressions.cjs`. Use the `test()`/`assert` style of `tests/cof-workflow-helpers.cjs` and `loadTs('src/lib/implementations.ts')`. Use fixed `today = new Date('2026-11-17T12:00:00')` and build phases with `phase(id, position, { tentative_start, actual_start, onboarding_period_days: 30 })`, plus markers `{ marker, done_on, phase_id }`.

```js
test('an unpaid phase is scheduled until 7 days before its start, then payment due', () => {
  assert.equal(phaseStage(phase('p2', 2, { tentative_start: '2026-11-25' }), [], today), 'scheduled')   // 8 days out
  assert.equal(phaseStage(phase('p2', 2, { tentative_start: '2026-11-24' }), [], today), 'payment_due') // 7 days out
  assert.equal(phaseStage(phase('p2', 2, { tentative_start: '2026-10-01' }), [], today), 'payment_due') // past, unpaid: never overdue
  assert.equal(phaseStage(phase('p2', 2, {}), [], today), 'not_scheduled')
})
test('a paid phase runs on its own dates and stops at onboarded', () => {
  const paid = [{ marker: 'paid', done_on: '2026-11-01', phase_id: 'p1' }]
  assert.equal(phaseStage(phase('p1', 1, { actual_start: '2026-12-01' }), paid, today), 'scheduled')
  assert.equal(phaseStage(phase('p1', 1, { actual_start: '2026-11-01' }), paid, today), 'in_progress')
  assert.equal(phaseStage(phase('p1', 1, { actual_start: '2026-10-01' }), paid, today), 'overdue')
  assert.equal(phaseStage(phase('p1', 1, { actual_start: '2026-10-01' }), [...paid, { marker: 'onboarded', done_on: '2026-11-10', phase_id: 'p1' }], today), 'onboarded')
})
test('the account Paid tick no longer pays its phases', () => {
  const plan = phaseAsPlan(phase('p1', 1, { actual_start: '2026-11-01' }), [])
  assert.equal(plan.markers.some(m => m.marker === 'paid'), false)
})
test('a phased account follows its current phase and surfaces later payments', () => {
  const c = account({ phases: [phase('p1', 1, { actual_start: '2026-11-01' }), phase('p2', 2, { tentative_start: '2026-11-20' })],
    phaseMarkers: { p1: [{ marker: 'paid', done_on: '2026-10-30', phase_id: 'p1' }] } })
  const s = accountStatus(c, today)
  assert.equal(s.stage, 'in_progress'); assert.equal(s.phase.id, 'p1')
  assert.deepEqual(s.duePhases.map(p => p.id), ['p2'])
})
test('handover due once every phase is onboarded; handed over always wins', () => {
  const done = id => [{ marker: 'paid', done_on: '2026-10-01', phase_id: id }, { marker: 'onboarded', done_on: '2026-11-01', phase_id: id }]
  const phases = [phase('p1', 1, { actual_start: '2026-10-01' }), phase('p2', 2, { actual_start: '2026-10-05' })]
  assert.equal(accountStage(account({ phases, phaseMarkers: { p1: done('p1'), p2: done('p2') } }), today), 'handover_due')
  assert.equal(accountStage(account({ phases, phaseMarkers: {}, is_handed_over: true }), today), 'handed_over') // old handover, phases never onboarded
  assert.equal(accountStage(account({ phases, phaseMarkers: {}, hold_status: 'on_hold' }), today), 'on_hold')
})
test('a phased account with no phases is a single go-live account', () => {
  assert.equal(accountStage(account({ rollout: 'phased', phases: [], kickoff_date: '2026-11-01', markers: [{ marker: 'paid', done_on: '2026-10-30', phase_id: null }] }), today), 'in_progress')
})
test('collect-payment to-do for every due phase', () => {
  const todos = accountTodos({ client: account({}), documents: [], goLive: null, hasSignedScope: true, phases: [phase('p2', 2, { tentative_start: '2026-11-20', name: 'Phase 2' })], phaseMarkers: {}, today })
  assert.ok(todos.some(t => t.text === 'Collect payment for Phase 2'))
})
```

- [ ] **Step 2: Run** `node tests/phase-billing-regressions.cjs`. **Expected:** it fails (`phaseStage` / `accountStatus` are not functions).
- [ ] **Step 3: Implement the interfaces above** in `src/lib/implementations.ts`. `ownMarkers` for a phased account becomes `MARKERS.filter(m => m.key === 'handed_over')`, so the account's own late check never looks at Paid. Update the `phaseAsPlan` callers to the two-argument form, add the new stages to the `Record<AccountStage, …>` maps, and remove the `if (c.phases?.length && m.key === 'paid') continue` skip in `analytics.ts` `markerDelays` (phases own their Paid now). Iterate `PHASE_MARKERS` there for phases.
- [ ] **Step 4: Run** `node tests/phase-billing-regressions.cjs && npx tsc --noEmit && npm test`. **Expected:** all PASS, no type errors.
- [ ] **Step 5: Commit** the lib, callers, test and `package.json`: `git commit -m "Phases own their Paid and status; account follows the current phase"` (with the Co-Authored-By line).

### Task 2: Server actions — paid and handover rules, phase go-live email

**Files:**
- Create: `src/lib/go-live-email.ts` (pure, with no `server-only` import, so tests can load it)
- Modify: `src/app/(app)/clients/[id]/actions.ts` (`emailGoLive` builds its body with the new helper; same output as today)
- Modify: `src/app/(app)/clients/account-actions.ts`: `setMarkerAction` and `setPhaseGoLiveAction`
- Modify: `tests/phase-billing-regressions.cjs`

**Interfaces:**
- **Produces:**
  - `export function goLiveMessage({ intro, rows, link, linkLabel }: { intro: string; rows: [string, string][]; link: string; linkLabel: string }): { text: string; html: string }`
    - The HTML is the table that `emailGoLive` sends today. Every value goes through `esc`; copy the 5-line `esc` into this file, since `lib/email.ts` is `server-only`.
  - `setPhaseGoLiveAction` returns `Promise<Result & { emailed?: boolean | null }>`.

- [ ] **Step 1: Write the failing tests:**
  - `goLiveMessage` escapes `<script>` in a row value.
  - Its text contains `Subscription billing for Phase 2 starts on`.
  - A source check that `setMarkerAction` contains three rejections, phrased the way the file already reads source in `tests/hubspot-regressions.cjs`.
  - A source check that `setPhaseGoLiveAction` calls `sendEmail` only after the `current.go_live_date === next` early return.
- [ ] **Step 2: Run** `node tests/phase-billing-regressions.cjs`. **Expected:** FAIL.
- [ ] **Step 3: Implement.**
  - **`setMarkerAction`:** load `client_phases(id)` for the client and reject with these exact messages:
    - Ticking `handed_over` with a `phaseId`: "Phases end at Onboarding complete; hand the account over once every phase is done."
    - Ticking `paid` with no `phaseId` on an account with phases: "Tick Paid on the phase the payment is for."
    - Ticking account `handed_over` while `allPhasesOnboarded` is false: "`N` of `M` phases are still onboarding." Load the phase markers for this check.

    Unticking is always allowed.
  - **`setPhaseGoLiveAction`:** after the save and the change-log row, if `next` is not null, send to `FINANCE_EMAIL`.
    - **Subject:** `Go-live: <client> · <phase> on <date>`, or `Go-live date changed: …` when there was a previous date.
    - **Intro:** `Subscription billing for <phase> starts on <date>.`
    - **Rows:**
      - Client, Phase, Go-live date ("changed from …" when there was one).
      - MRR in this phase (`formatUsd`), Stores in this phase, Modules, Scope.
      - PAO: reference and signed date from `client_documents` (`doc_type 'pao'`, this `phase_id`), or "PAO not linked".
      - Billing type, Country, Sales SPOC, Implementation owner (the phase owner, else the account owner).
      - Reason, Set by.

    Return `{ emailed }`. `emailed` is null when nothing was sent.
- [ ] **Step 4: Run** `node tests/phase-billing-regressions.cjs && npx tsc --noEmit && npm test`. **Expected:** PASS.
- [ ] **Step 5: Commit**: "Phase go-live emails finance; Paid and handover follow the phase rules".

### Task 3: Account page — phase markers, handover control, status and go-live message

**Files:**
- Modify: `src/app/(app)/clients/MarkerBoxes.tsx`
  - Phase targets render `PHASE_MARKERS`; drop `isInherited`.
  - `PhaseMarkerStack` takes `handedOver: boolean`. Each phase row keeps its 9th (CSM) cell, showing the account handover, so it stays aligned with `MarkerHeadings`.
- Modify: `src/app/(app)/clients/[id]/OnboardingPlan.tsx`: a phase target lists `PHASE_MARKERS`; no inherited Paid.
- Modify: `src/app/(app)/clients/[id]/PlanSection.tsx`
  - The header reads "`N` of `M` phases onboarded".
  - Add a **Hand over to CSM** button that calls `setMarkerAction(clientId, 'handed_over', …)`.
    - Disabled, with the title "`N` of `M` phases are still onboarding", until `allPhasesOnboarded`.
    - Shows "Handed over `d MMM`" with an undo once done.
    - Confirms with the existing `window.confirm` text.
  - `RolloutChart`: the actual bar ends at the phase's `onboarded` date. The legend reads "Actual, onboarded"; the stage pill uses `phaseStage`.
- Modify: `src/app/(app)/clients/PhaseRows.tsx`
  - The Paid-on column shows the phase's own Paid.
  - The stage comes from `phaseStage`.
  - An unpaid `scheduled` phase shows "payment pending" under the pill.
- Modify: `src/app/(app)/clients/[id]/AccountHeader.tsx`
  - The badge and Progress use `accountStatus`, with the label prefixed by the phase name.
  - Progress and days left are measured on `status.plan`.
  - Render one amber tag per `duePhases` entry other than `status.phase`: "`<phase>` payment due".
- Modify: `src/app/(app)/clients/[id]/AccountSideCards.tsx`: after `setPhaseGoLiveAction`, show the same "Saved. Finance has been emailed." / "Saved, but the finance email could not be sent." message as the account go-live.
- Modify: `src/app/(app)/clients/[id]/page.tsx`: pass `phaseMarkers` to `accountTodos`.
- Modify: `src/lib/changelog.ts`: one user-facing entry describing the change in plain words.

**Interfaces:**
- **Consumes:** everything from Task 1, plus `setPhaseGoLiveAction`'s `emailed`.

- [ ] **Step 1: Implement** the changes above.
- [ ] **Step 2: Run** `npx tsc --noEmit && npm test`. **Expected:** PASS.
- [ ] **Step 3: Verify in the local preview** (`.claude/launch.json` "Local preview (local Supabase)", local DB only). On a local test account with two phases, check:
  - Phase 2's Paid can be ticked on its own.
  - Phase 2, unpaid with start in 5 days, shows the tag and the to-do.
  - Handover is disabled until both phases are onboarded.
  - Restore the test account afterwards.
- [ ] **Step 4: Commit**: "Account page: per-phase Paid, handover after all phases, status follows the current phase".

### Task 4: Dashboard

**Files:**
- Modify: `src/app/(app)/dashboard/ImplementationsTable.tsx`

**Interfaces:**
- **Consumes:** `accountStatus`, `phaseStage`, `phaseAsPlan`, `allPhasesOnboarded` and `PHASE_MARKERS` from Task 1.

- [ ] **Step 1: Implement.**
  - **Cards:**
    - `payment_due`: `stage === 'payment_due' || duePhases.length > 0`.
    - `handover_due`: for an account with phases, `stage === 'handover_due'`; otherwise unchanged.
    - `active`, `at_risk`, `overdue` and `ending_soon` keep their tests; they now see phase-aware `accountStage` and `lateMarkers`.
  - **Row:**
    - The status pill reads `"<phase> · <label>"` when `status.phase` is set, plus the due-phase tags as in Task 3.
    - Progress and days-left columns and sorts measure `status.plan` instead of `c`.
    - The "phases done" count uses `onboarded`.
    - `PhaseMarkerStack` gets `handedOver`.
- [ ] **Step 2: Run** `npx tsc --noEmit && npm test`. **Expected:** PASS.
- [ ] **Step 3: Verify in the local preview** that the Payment due card counts the Task 3 test account and that its row shows the tag.
- [ ] **Step 4: Commit**: "Dashboard: phased accounts by current phase, later payments surfaced".

### Task 5: Migration for existing phased accounts

**Files:**
- Create: `supabase/migrations/20261117120000_phase_payment.sql`
- Modify: `tests/phase-billing-regressions.cjs`

- [ ] **Step 1: Write the migration** as one transaction:
  1. For each client with phases, move the account-level `paid` row (`phase_id IS NULL`) onto its lowest-`position` phase by setting `phase_id`, but only when that phase has no `paid` row.
  2. Delete any account-level `paid` rows still left on clients with phases.
  3. For each phase-level `handed_over` row, insert an `onboarded` row for the same phase with the same `done_on`, `done_by` and `done_by_name`, unless one exists. Then delete the phase-level `handed_over` rows.

  First read `private.stamp_milestone` (in `20261113180000_implementation_tracker.sql`). If it overwrites `done_by` or `done_by_name` on insert or update, keep the original values: disable the trigger inside the transaction, or re-set the columns after it runs. The audit trigger stays on.
- [ ] **Step 2: Add a test** that reads the SQL file and asserts:
  - It updates `phase_id` for `marker = 'paid'`.
  - The update is guarded by `NOT EXISTS` on the phase's own paid row (Review Focus 4).
  - It never touches rows where `phase_id IS NULL AND marker = 'handed_over'`.
- [ ] **Step 3: Apply to the LOCAL Supabase only** (`docker exec supabase_db_impl-local-pentest psql -U postgres -f -` with the file). Seed a phased account first:
  - an account Paid tick;
  - Phase 1 with its own Paid;
  - a phase-level `handed_over`.

  Check that Phase 1 keeps its row, the account Paid is gone and the `handed_over` became `onboarded`. **Do not** run it against hosted Supabase.
- [ ] **Step 4: Run** `npm test`. **Expected:** PASS.
- [ ] **Step 5: Commit**: "Migration: move account Paid to Phase 1, phase handovers become onboarded".
