# UI and copy review

The active app uses the shared ZIP's workflows and Supabase model.

## Layout changes

- Shared left page edge, responsive padding and heading spacing.
- Planner expands to the available width when it has no account-note sidebar.
- Persistent labels for planner and trial fields; task entry comes before its metadata.
- Readable helper text, larger phone controls and stronger trial-button contrast.
- Account actions wrap; plan controls stack before the chart becomes cramped.
- Client names are keyboard-accessible links in the dashboard table.
- The account status selector reflects its saved override and offers Automatic, using the existing status action.

## Copy review

| Before | Draft | Remaining issue | Final copy |
| --- | --- | --- | --- |
| Your personal task list, private to you, across every team and account. | Your private task list across all teams and accounts. | Repeats task-list language already shown by the page. | Private tasks for your teams and accounts. |
| Creates a client record pre-populated with the standard 30-day implementation plan. | Create a client with a pre-filled implementation plan. | Pre-filled describes the implementation rather than the user's action. | Add a client with the standard 30-day plan. |
| Trial start date isn't set here. Add it once the trial actually kicks off. | Set the trial date on the account page. | Does not say when the date should be set. | Set the start date on the account page when the trial begins. |
| The last note logged on each account so you don't have to remember. | View the latest account notes. | Implies a separate action. | The latest note from each account. |
| Log a delay, blocker, or deviation. Type @ to tag someone. | Log a blocker and tag someone with @. | Drops delays and uses an unclear reference to someone. | Describe the delay or blocker. Type @ to mention a teammate. |
| No email is sent. This just pre-assigns a role before they've ever signed in. | Pre-assign a role for the first Google sign-in. | Omits the account domain, email behavior and default role. | Set a role for a @taqtics.co Google account before its first sign-in. The role applies when the person signs in; this does not send an email. Accounts without a pre-assigned role receive Visitor access. |

The final copy uses direct instructions and specific nouns. It removes rhetorical filler, decorative emojis and unnecessary dashes. Saved client notes, account names, technical day ranges and historical changelog content retain their original wording.

## Verification

TypeScript and production build pass. Browser checks cover dashboard, account plan, new client, trials, planner, library and settings. Phone checks use 390 CSS pixels; the tablet account check uses 1024 CSS pixels. Gantt and table scrolling stay inside their own containers.

The preview uses local sample data. PDF downloads have since been verified in the browser, including exports from the phone layout. Production saves still require the team's Supabase environment. See [the full project review](REVIEW-FIXES.md) for the latest fixes and verification.
