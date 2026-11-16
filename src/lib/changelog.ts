export interface ChangelogEntry {
  date: string
  version: string
  changes: string[]
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-11-16',
    version: 'v1.22',
    changes: [
      "Implementations and Free trials have a Status filter: pick one or more statuses to see those accounts across the whole list.",
      "Smaller, consistent text across the app: 13px for body text, 12px for secondary text and labels, and slightly smaller headings. Numbers in tables line up.",
      "Columns: hide the columns you don't need on Implementations and Free trials. Your choice is remembered on this browser; Show all columns brings them back.",
      "Layout fixes: summary cards no longer squeeze their labels, marker and milestone headings are readable, the client and trial headers stack into rows on smaller screens, long Analytics labels wrap instead of being cut off, and the Planner's Add a task form no longer crams its fields.",
    ],
  },
  {
    date: '2026-11-14',
    version: 'v1.21',
    changes: [
      "Analytics (in the sidebar, under Planner): conversion, MRR, products, delays and blockers across trials and onboardings, filtered by period, sales and IMPL reps, account size, product, trial outcome, country and sector.",
      "Overview: the trial funnel, conversion by account size, country and sector, trial MRR by size, and trials started per month.",
      "Sales & IMPL reps: trials by account size for each rep, conversion, won MRR, pipeline, average days late, onboardings, overdue and blockers.",
      "Products: trials and onboardings per product, use-case adoption, conversion when included, conversion by number of products, and products pushed by each rep.",
      "Delays & blockers: where trials and onboardings run late, blockers grouped by theme, the latest blockers and the most delayed accounts. Explore: pick rows, columns and a measure, click a cell to see its accounts, and download it as CSV.",
    ],
  },
  {
    date: '2026-11-14',
    version: 'v1.20',
    changes: [
      "Phased roll-outs: add phases in Edit details (Account / Phase 1 / + Add phase). Each phase has its own stores, products, MRR, implementation SPOC, tentative and actual start, onboarding period, go-live date, signed Phase Activation Order and nine markers; Paid comes from the account.",
      "Phased accounts show a Phases table, an Overall roll-out chart and a plan tab per phase. On the list, open a phased account to see its phases; its markers show as one thin row per phase.",
      "The go-live card lists each phase's date; changing one asks why and keeps a change log. Documents can apply to the account or one phase.",
      "Agreed scope is now a list you can edit: what was agreed and what has been delivered, row by row, with a tile per kind (locations, user IDs, checklists, audits…). A COF uploaded with its scope sheet fills it in; otherwise start from the standard rows. Log extra requests as their own rows.",
    ],
  },
  {
    date: '2026-11-13',
    version: 'v1.19',
    changes: [
      "Nothing blocks an implementation any more. Add account creates one without a COF; attach the signed COF and scope later under Signed documents. Uploading a COF to prefill still works.",
      "Every account follows nine markers: Paid, Data requested, Data received, Configured, Approved, Training, Adoption good, Onboarding period completed and Handed over to CSM. Tick them from the list or the account page; late ones show in red. Done tasks from the old plans were carried over.",
      "Implementations open on Active accounts, most urgent first, with cards for Payment due, At risk, Overdue, Blocked, Ending soon, Handover due, Handed over and MRR onboarding. Hover a name for the latest note.",
      "The account page keeps everything on one screen: figures and markers at the top, the onboarding plan against today, activity tabs (Sales notes, IMPL notes, Client inputs, Deviations, Change log, Private notes), and Go-live, To do, Journey, Contacts, Account status and Signed documents on the right.",
      "Changing the go-live date, start date or onboarding period asks why; every change is kept in the change log with who made it.",
      "Accounts record stores subscribed, MRR (the ticket size follows it), onboarding period, tentative and actual start, roll-out, COF number, payment reference and Customer Success Manager.",
      "Anyone in the team can write notes on any account, as Sales or IMPL notes, and post one as a blocker to raise the red flag.",
    ],
  },
  {
    date: '2026-11-13',
    version: 'v1.18',
    changes: [
      "Free trials open on every trial, most urgent first. Cards at the top count Running now, Planning, Ending soon, Overdue, Blocked, No usage yet, Closure due, Completed, Converted, Lost / stalled and stores in trial; click one to filter the list.",
      "Active trials show as Planning until their start date, then Running. Ending soon means 2 days or fewer left; Overdue means the trial period is over.",
      "Each trial has five milestone boxes: Configured, Training call, Usage, Closure call and End. Tick them in any order from the list or the trial page; the trial page shows when each was done and by whom. Ticking End marks the trial Completed.",
      "Trials record stores in trial, total stores and the monthly billing value (MRR); the ticket size follows the MRR. Trials run 5 days unless you set another period.",
      "Add trial opens a form at the bottom of the list with every field, including the implementation SPOC and a first note.",
      "Hover a trial's name or subdomain on the list to read its latest note.",
      "The trial page shows the figures in one row, a red Blocked banner with Resolve, a Use cases table (module, form ID, who uses it, status), and Notes split into Sales and IMPL with meeting, call and email types, follow-ups and Post as blocker.",
    ],
  },
  {
    date: '2026-11-12',
    version: 'v1.17',
    changes: [
      "Flag any client or free trial with the red flag next to its name and a short comment on the blocker. Anyone in the team can raise or clear it, and the comment shows in red under the name. Use Flagged on the lists to see only those accounts in the morning scrum.",
      "The lists have a Notes column. Hover the pencil to read the latest team note; on a Completed trial it shows the sales remark, and on a Lost trial the lost remark. Click it to open the notes.",
      "Free trials have a Running filter: Active trials whose Day 1 is set.",
      "Marking a trial Lost asks for a lost remark. Marking it Completed asks how the client felt (happy, neutral or unhappy), shown in a Feedback column on the Completed list so sales know who to follow up with.",
      "Free trials have a Free trial manager, set in the trial's edit form and shown under its name.",
      "Notes and remarks can be bold, italic or larger: use the buttons above the box, or Ctrl+B and Ctrl+I.",
      "The use case box on a trial is taller.",
    ],
  },
  {
    date: '2026-11-03',
    version: 'v1.16',
    changes: [
      'The sidebar is light again. Choose Dark sidebar at the bottom of the sidebar to switch to the dark navy one; each person picks their own.',
      'Free trial ticket sizes show the expected monthly value: Small is under USD 300, Medium USD 300–750, Large USD 750–1,500 and Enterprise over USD 1,500.',
      'A free trial page opens with its next step and a progress bar (Day 4 of 7), with a button for the next action: set the start date, mark it completed or convert it.',
      'The trial link and First login guide sit under the trial name, and the use case box is shorter so Notes is higher on the page.',
      'Clients can be created from the new COF template (November 2026). Its five client inputs (Device access is not tracked), out-of-scope items and Configuration Validation are read from the COF; the Go-Live Report is the record of that validation.',
      'The new COF has no late-inputs rule, so for these clients missing inputs are not moved to Professional Support. Older COFs keep their terms.',
    ],
  },
  {
    date: '2026-10-28',
    version: 'v1.15',
    changes: [
      "Free trials have a Completed status for when the trial is over and the client is deciding. Marking it asks for the completion date and a sales remark.",
      "The In trial day count stops at the end date once a trial is Completed, Converted or Lost; an active trial past 7 days shows in amber.",
      "Free trials and clients can have several countries; the local time covers all of them.",
      "Free trials have a sector, like clients, and it carries over when a trial is converted.",
    ],
  },
  {
    date: '2026-10-27',
    version: 'v1.14',
    changes: [
      "The client page opens on the plan: the Gantt chart is right under the header, with fee receipt and client inputs below it.",
      "The Go-Live Report sits in the Go-live card in the side column, with the go-live date. Its form opens in a window.",
      "The separate Next step banner is gone; the To do card shows the next step and the onboarding period.",
      "Not included moved to the bottom of the page.",
      "Add-on Data Storage needs no setup: new plans cover it in the kickoff task, like SOC2 Compliant Environment and Noticeboard.",
    ],
  },
  {
    date: '2026-10-26',
    version: 'v1.13',
    changes: [
      "First login guide: download the client's first-login PDF from the client or free trial page. It fills in the workspace and temporary password from the account URL.",
    ],
  },
  {
    date: '2026-10-26',
    version: 'v1.12',
    changes: [
      "Rollout date is now called Go-live date and every client has it, including clients created from a signed COF. Billing starts from it.",
      "Setting or changing a client's Go-live date emails finance@taqtics.co with the client's details and latest functional store count.",
      "On the 1st and 15th, finance@taqtics.co receives the list of all accounts with their functional store counts for billing.",
    ],
  },
  {
    date: '2026-10-24',
    version: 'v1.11',
    changes: [
      "Store count: each client's Functional and Non-Functional stores are recorded from its Taqtics account on the 1st and 15th of every month. The new Store count tab on the client page keeps the history.",
      "The Overview shows each client's latest functional store count and its date.",
      'Client details have an Operations group (1, 2 or 5), which decides how the store count signs in to the account.',
    ],
  },
  {
    date: '2026-10-24',
    version: 'v1.10',
    changes: [
      'A dark sidebar with Overview, New client and the client list at the top; Planner, Notifications, Use cases and Settings sit together at the bottom.',
      'The installed app\'s window frame is blue in Implementation and purple in Free trials.',
      'The Overview table shows Country, Size, Sales SPOC, Days in (red after 30 days) and whether the status is set automatically. Click anywhere on a row to open the client.',
      'The Handed over tab shows the owner, account manager and handover date.',
      'Notes and Activity are on the client page itself, at the bottom, and the whole page scrolls as one.',
      'The Enterprise ticket size badge is visible again.',
    ],
  },
  {
    date: '2026-10-17',
    version: 'v1.9',
    changes: [
      'A refreshed look in the style of Apple apps: white cards on a light grey background, rounded buttons and segmented tabs.',
      'Choosing a country shows its UTC offset and current local time. The "Timezone vs IST" field has been removed.',
      'The client page header and Next step banner are more compact, and the side column stays in view while you scroll.',
      'The Go-Live Report no longer shows the fee payment reference.',
      'Daily reminders in Notifications: fee not recorded, client inputs outstanding, the last week of the period, a report that is due, and a report not yet sent.',
      'The Go-Live Report form starts each row from the plan and flags rows that do not match their tasks.',
      'Record when the Go-Live Report was sent to the client and when they acknowledged it.',
      "The Client update shows each task's planned dates and whether it finished early, on time or late.",
      'Noticeboard, SOC2 Compliant Environment and Auto Action Point Assignment need no setup: new plans cover them in the kickoff task, and the Go-Live Report shows them as Included.',
    ],
  },
  {
    date: '2026-10-15',
    version: 'v1.8',
    changes: [
      'Ticket size is set from the number of locations: 20 or fewer is Small, 21–100 Medium, 101–200 Large and 201 or more Enterprise (formerly XL).',
      'The time difference from IST is filled in from the client\'s country.',
      'Weekly offs have been removed from client details.',
      'New dropdowns and date pickers. Long lists such as Country can be searched.',
      'Country now lists every country, A to Z.',
      'Creating a client no longer asks for the signatory, signing date or a link. The uploaded COF is the signed copy, confirmed with one tick.',
      'The signed COF is stored with the client. Open it with View signed COF on the client page.',
      'Settings has a filterable audit log of changes and sign-ins.',
      'Admins can delete a client from its page, with two confirmation steps.',
      'New clients get their contact person and phone number from the COF. Contacts have a phone field.',
      'Client pages open with the next step and a to-do list with the onboarding stage. The agreed scope is below the plan.',
      'When creating a client you can add steps, delete optional ones and pick each step\'s days on a Day 1–N picker.',
    ],
  },
  {
    date: '2026-10-10',
    version: 'v1.7',
    changes: [
      'A client is created from a confirmed client-signed COF, with its signing details and a link to the retained copy.',
      'The implementation plan is generated from the included products, quantities and training requirements, and can be edited.',
      'A COF generated in Taqtics Proposal can be previewed before the signed version is uploaded to create the client.',
      'Agreed scope limits show alongside the plan. Extra requests are recorded separately.',
    ],
  },
  {
    date: '2026-09-18',
    version: 'v1.6',
    changes: [
      '@mentions in notes and the deviation log notify the teammate',
      'Notification bell in the sidebar for mentions and upcoming due dates. Click one to open it.',
      'Notes can have a due date, marked done from the note or the Planner',
      'Planner: a private task list with team, person, account, priority and due date, sortable by due date or priority. It also lists the due dates you set on client notes.',
      'Team and Configuration merged into one Settings page',
      'Sidebar: What\'s new is a small icon by your name. Planner and Notifications are at the top of the bottom panel.',
      'Admins can permanently delete a client from Edit details, with a typed confirmation',
      'Account manager is a managed dropdown in Config. A new overview tab groups clients by account manager.',
      'Status badges show how overdue a client is, such as "4mo 12d overdue"',
      'New client fields: timezone vs IST and weekly offs, shown in the client header',
    ],
  },
  {
    date: '2026-09-13',
    version: 'v1.5',
    changes: [
      'New client fields: ticket size (Small, Medium, Large, XL), Sales SPOC, country and modules',
      'Overview: Country, Ticket size and SPOC columns, clickable rows and multi-select filters',
      'Client page: edit all client details from one Edit details button',
      'Admins manage the Sales SPOC, Country and Module dropdown values',
      'Sidebar: a scrollable list of every client',
      'Sidebar: admin-only links to Team, Use cases and Configuration at the bottom',
      'Default plan steps, set at /config, apply to every new client',
    ],
  },
  {
    date: '2026-09-12',
    version: 'v1.1',
    changes: [
      'Team page: invite team members by email and assign roles (Admin, Member, Visitor)',
      'Each deviation can be tagged as client-caused, internal or other',
      'Steps past their target date flag the client as At Risk or Blocked',
      'Client Update export: a PDF for the client without internal notes or deviation deltas',
      'Overview: last activity, a warning for clients idle 3+ days, and quick mark-done',
      'Use case library, managed by admins. Each client\'s Growth tab shows use cases for its industry.',
    ],
  },
  {
    date: '2026-09-11',
    version: 'v1.0.2',
    changes: [
      'Client pages open on a Gantt chart, with a Steps list view',
      'Each step shows calendar dates based on the kickoff date',
      'Steps have a Mark done button with a date picker',
      'Completed steps show a deviation badge, such as +2d late or 1d early',
      'Journey report: Target date and Deviation columns',
      'Fixed a crash when opening the journey report',
      'Step notes confirm when they are saved',
    ],
  },
  {
    date: '2026-09-10',
    version: 'v1.0.1',
    changes: [
      'Fixed the sign-in redirect on the live site',
    ],
  },
  {
    date: '2026-09-09',
    version: 'v1.0',
    changes: [
      'Overview with the client list, status filters and summary cards',
      'New clients start with the 30-day plan from the template',
      'Step status tracking with deviation log',
      'Rollout date confirmation and handover to the account manager',
      'Journey report export (print or PDF)',
      'Google sign-in and role-based access (Admin, Member, Visitor)',
    ],
  },
]
