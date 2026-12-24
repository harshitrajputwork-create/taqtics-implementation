export interface ChangelogEntry {
  date: string
  version: string
  changes: string[]
}

export const CHANGELOG: ChangelogEntry[] = [
  {
    date: '2026-12-24',
    version: 'v1.47',
    changes: [
      "New Onboarding workspace: make one private link for any company, on a free trial, in implementation or not in the tracker yet. The client opens it without signing in, uploads the files they already have, answers what is missing and submits. Everything saves as they go.",
      "Onboarding: each company's page shows what the client has given, what is still to fix, when they opened and submitted, and their original files to download. Open client page shows exactly what they see. Close the link when you are done.",
      "The menu is now Planner, Onboarding, Customer success, Templates, Notifications, Settings. Use cases moved inside Settings.",
    ],
  },
  {
    date: '2026-12-17',
    version: 'v1.45',
    changes: [
      "Free trials: a new Catch-up box between Use and Cl.Call, for a quick call to hear challenges or changes the client wants before the closure call. The next step reminds you once Use is ticked, and Analytics expects it halfway through the trial.",
      "Free trials: End now means Trial ended and IDs deactivated. Marking a trial Completed still ticks it, so deactivate the IDs first; the tracker records this, it does not switch the IDs off in Taqtics.",
      "Free trials: Days left on a finished trial now just shows the date it ended.",
      "Free trials: Notes now sit right under the trial summary, across the full width.",
    ],
  },
  {
    date: '2026-12-17',
    version: 'v1.44',
    changes: [
      "Implementations: ticking Paid now sets the start date to the payment date when none is set, so Progress and Days left start counting. On a phased account it starts the phase that was paid for. A start date already set, actual or tentative, is kept; correcting the payment date also moves a start that was the same day.",
      "Free trials: finished trials now show how they ended under Days left (3 days over, On time, 2 days early) and the date they ended. Filter that column by Ended to list them.",
    ],
  },
  {
    date: '2026-12-17',
    version: 'v1.43',
    changes: [
      "Free trials: two new outcomes, Closed - Won and Closed - Lost, for how the deal ended. Use Closed - Won once the client is buying (convert it when you set up the account), and Closed - Lost when the trial finished but they did not buy; it asks why. Lost stays for a trial that fell through. Analytics counts Closed - Won as won right away, so Converted now reads Won there.",
    ],
  },
  {
    date: '2026-12-15',
    version: 'v1.42',
    changes: [
      "Add an implementation: upload the signed COF right in the form. It fills in what the COF says (account name from the subdomain, business name, country, Sales SPOC, Implementation SPOC from the project manager, stores, MRR, onboarding period, COF number, platform URL, the client contact and the signed date) and lists what you still fill in. When you add the account the COF is saved under Signed documents and the contact under Client contacts. Works with the older COF layout too; a scanned COF is saved but not read.",
      "Existing accounts: choose a COF under Signed documents (type COF) and it is read too. It lists what it would fill in, the empty fields ticked and anything the account already has shown crossed out (tick to replace), plus the client contact if it is new. Save and fill details saves the COF and fills the ticked fields.",
      "Signed documents has an Invoice type. An invoice uploaded there is read: its number, date and total fill the document, a paid invoice offers to tick Paid, and it can fill the account's empty details (business name, country, stores, a USD MRR, modules, payment reference). Once payment is in, the To-do asks for the first billing-cycle invoice.",
      "Accounts have a Business name: the registered company name on the COF, which finance knows the client by. It is shown under the account name, can be edited in Account details, and is in the go-live emails to finance.",
      "Free trials: a Trial summary for the closure call, in the Taqtics brand, with a PDF download. It shows what the prospect's team did (checklists submitted, active stores and people, compliance, on-time rate, action points), a day-by-day table, store by store and checklist results, their use cases, and next steps for going live. Built from client submissions only; no pricing.",
      "Search (Ctrl K) finds every account: implementation accounts and free trials, whatever their stage (handed over, converted, lost). Each result says which it is; words can be typed in any order.",
      "Free trials: an active trial shows what is still pending in one small line, on the list and on the trial page: its Taqtics URL, Form IDs on its use cases, or its Slack thread. Hover for what to do.",
      "Implementation accounts can't be handed over until the go-live date is logged (on a phased account, every phase's), since billing starts from go-live.",
      "Free trials: add many use cases at once. In Taqtics, select the rows in the Process (or Audit) list and copy them, click Add use case and paste into the new row: each Form ID becomes its own row with its name. The other columns are ignored, and Form IDs already on the trial are skipped.",
      "Free trials: each client submission is posted in the trial's linked Slack thread as it comes in (checklist, store, who, compliance, non-compliances, action points, and which number it is; the first is called out). Submissions by anyone@taqtics.co, and trials that are no longer Active, are not posted.",
      "Slack digest moves to the morning, 9:45 IST: Tuesday to Friday it covers yesterday, and on Monday it is a weekly summary of last week (submissions compared with the week before, and the trials ending this week). Nothing at the weekend. Running trials are a compact grid, two to a row, so the whole digest fits on one screen. It goes out through Vercel Cron, with GitHub as the backup.",
      "Connect Claude: members and admins can make a personal token (Settings → Connect Claude, or search Connect Claude) and add the tracker to Claude as an MCP server. Claude can then list trials and accounts, open one, read notes, see store counts and job health, and add a note as you. Tokens can be revoked at any time.",
    ],
  },
  {
    date: '2026-12-14',
    version: 'v1.41',
    changes: [
      "Note times are India time everywhere. A reloaded page showed UTC (17:11 instead of 22:41), and notes after midnight were grouped under the day before.",
      "Free trials: the Use box ticks itself when the first client submission counts for the trial, dated that day and signed Live submissions. Submissions by anyone@taqtics.co don't tick it.",
      "Free trials: a running trial with no client submission for more than 4 days is marked Quiet, on the list (with a Quiet card), on the trial page and in the Slack digest.",
      "Implementation accounts get live submissions too: the same Taqtics webhook on the account's own subdomain. The account page shows the counts, the latest submissions and the webhook URL to copy, for Customer Success after handover.",
      "Store count tab: a Change column shows functional stores gained or lost since the previous snapshot.",
      "Settings → Health (admins): the last webhook submission per account, the last Slack digest and who isn't found in Slack, the last store-count run and what wasn't recorded, the Monday API key check, accounts without a Taqtics URL, and whether the Vercel settings are present.",
      "Store counts: a scheduled run that GitHub starts late still records the 1st or 15th it was meant for, instead of a new date. Every Monday each account's API key is checked so a rotated key shows up before the 1st.",
      "Slack: people whose Slack email is name@taqtics.in while the tracker has name@taqtics.co (or the other way round) now get mentions and the digest, and their thread replies are signed with their name.",
    ],
  },
  {
    date: '2026-12-13',
    version: 'v1.40',
    changes: [
      "Free trials: a new use case starts with the module Tasks & Checklists. Type the checklist's Form ID on the row and its live submissions count for that trial straight away.",
      "Live submissions by anyone@taqtics.co (our own test runs) are no longer counted: the trial's totals, today, last 7 days, the Free trials Submissions column, the forms list and the digest cover the client's submissions only. They are still listed on the trial, marked Taqtics team · not counted.",
    ],
  },
  {
    date: '2026-12-12',
    version: 'v1.39',
    changes: [
      "Slack threads: link a free trial or implementation account to its Slack thread (Link Slack thread, above the notes). An @mention in the account's notes is then posted in that thread, tagging the people mentioned, so everyone there is looped in. Accounts without a thread still send a direct message.",
      "Replies in a linked Slack thread are added to the account's notes, marked Slack; editing or deleting the reply in Slack does the same here.",
      "Evening digest at 19:00 IST as a Slack direct message from Taqtics Accounts Tracker: your mentions from the last 24 hours, and each running free trial's submissions in the last 24 hours and so far. Submissions by anyone@taqtics.co are not counted. It replaces the submission emails.",
    ],
  },
  {
    date: '2026-12-11',
    version: 'v1.38',
    changes: [
      "Notes take screenshots: paste one into the note box (Ctrl+V), drop it on the box, or click Screenshot. Up to 6 per note, PNG, JPG, WebP or GIF up to 10 MB each. A screenshot on its own can be posted as a note. Click a thumbnail to see it full size. Works on free trials and implementation accounts; images are kept privately and deleting the note deletes them.",
    ],
  },
  {
    date: '2026-12-10',
    version: 'v1.37',
    changes: [
      "Free trials: live submissions from the Taqtics webhook. Each trial shows its submission count (total, today, last 7 days, forms used, average compliance) in a new Submissions column and on its page, with the Taqtics account's webhook URL to copy.",
      "On a shared Taqtics account such as impl3, a submission counts for the trial whose use cases name its form (by Form ID or title). Forms no trial counts yet are listed on the trial page with Count for this trial.",
    ],
  },
  {
    date: '2026-12-10',
    version: 'v1.36',
    changes: [
      "Store counts for finance now read each account with its Taqtics API key, as the old master-password sign-in was retired. The finance email says why an account was not recorded (no API key, key rejected, or no account URL), and a missed 1st or 15th can be recorded later from a manual run.",
    ],
  },
  {
    date: '2026-12-09',
    version: 'v1.35',
    changes: [
      "New client: Create without COF. A COF no longer blocks any way of creating an account, including converting a free trial: the account form opens filled in from the trial, and saving marks the trial converted. Add the signed COF later under Signed documents.",
    ],
  },
  {
    date: '2026-12-09',
    version: 'v1.34',
    changes: [
      "Signed documents: upload the file itself (PDF, Word, Excel, CSV, PNG or JPG, up to 25 MB) instead of pasting a link. Files are kept privately in the app and open only for signed-in team members. Pasting a link still works, and removing a document deletes its file.",
    ],
  },
  {
    date: '2026-12-09',
    version: 'v1.33',
    changes: [
      "Slack: when someone @mentions you in a note or the deviation log, you also get a Slack direct message from the Taqtics app with the note and an Open in tracker button. It uses your @taqtics.co email to find you in Slack.",
    ],
  },
  {
    date: '2026-12-09',
    version: 'v1.32',
    changes: [
      "First login guide: the app page shows the new mobile app screens (workspace name, login and create password), with the account's workspace and temporary password filled in.",
      "Free trials: Completed, Lost and Stalled trials with no change for over 10 days are hidden from the list and its counts. Settings on the list shows them again.",
      "Hovering an account name on the Implementations and Free trials lists shows the newest note, whether it was written here or in HubSpot.",
    ],
  },
  {
    date: '2026-11-27',
    version: 'v1.31',
    changes: [
      "New First login guide, in the Taqtics brand style. It covers logging in on a laptop (web) as well as the mobile app, so a client's decision makers can follow it without installing the app. Page 1 lets the reader pick laptop or app and jumps to that page. Each account's web address, company name and temporary password are filled in throughout, and it ends with a short set of common questions, such as one login on many devices and sharing a changed password.",
    ],
  },
  {
    date: '2026-11-19',
    version: 'v1.30',
    changes: [
      "Go-Live Confirmation Report: Date Changes now lists only real changes (a date that moved), not the first time a date was set. The section is left out when nothing moved.",
      "The report no longer has the Documents and Contacts section or the Adoption levels good step.",
      "Fixed: ticking a trial milestone (Conf, Train, Use, Cl.Call, End) showed \"Not saved\" and unticked itself. Ticks and their dates now save.",
      "The sidebar's Clients list shows only accounts still being onboarded. Handed-over accounts stay in search and on the Implementations page.",
      "Go-Live Confirmation Report: Stores live removed; the report shows stores subscribed.",
    ],
  },
  {
    date: '2026-11-18',
    version: 'v1.29',
    changes: [
      "Send a template as a reply in a Gmail conversation you already have with the client. In Send email, choose Reply in a Gmail thread, pick a recent thread with this account's contacts or search your Gmail, then reply to everyone on it or only to the contacts you tick. The reply lands in the same conversation, keeps its subject and shows as Reply in thread in the Emails tab. If you connected Gmail before this, reconnect it once so the app can read your threads.",
    ],
  },
  {
    date: '2026-11-18',
    version: 'v1.28',
    changes: [
      "Send email from any implementation or trial page you can edit: pick a template or start blank, tick the contacts, add or remove files, and send from your own Gmail. Each contact gets their own copy with their name filled in. Every email shows in the account's new Emails tab and is logged on the linked HubSpot deal.",
    ],
  },
  {
    date: '2026-11-17',
    version: 'v1.27',
    changes: [
      "Client-facing documents now follow the Taqtics Brand Guidelines 2026: the Go-Live Confirmation Report, the Client update and the COF Go-Live Report.",
      "Each has the Taqtics logo, the blue-to-magenta strip, Poppins, navy headings with numbered sections, navy table headers and status badges (green done, amber at risk, red late).",
      "In the Go-Live Confirmation Report, Key Dates and Onboarding Journey show only the date each step happened, without planned dates or days late.",
      "Downloaded PDFs use the brand's A4 margins, with the strip on every page and a footer showing taqtics.co, the document and \"Page x of y\". Files are named like taqtics_go-live-confirmation_client-name_20261117.pdf.",
    ],
  },
  {
    date: '2026-11-17',
    version: 'v1.26',
    changes: [
      "Every account has a Go-Live Confirmation Report, however it was created, and a phased account has one per phase too. Open it from the go-live card.",
      "The report brings together the account details, key dates planned against actual (COF signed, first payment, start, go-live, onboarding complete, handover), each phase, the onboarding steps, agreed scope against delivered, client inputs, date changes, deviations, documents and contacts.",
      "Numbers from a signed COF's scope sheet are already filled in as agreed. Write what was delivered against them in the report. The summary, what was configured, outstanding work, client feedback and internal notes can be edited any time.",
      "A Client copy leaves out internal notes, internal deviations and who ticked what. Billing figures (MRR, ticket size, payment reference) are never in the report. Download either copy as a PDF.",
      "Handing an account over now asks for the Customer Success Manager (picked from the account manager list) and the date. The name shows on the account and in the report.",
    ],
  },
  {
    date: '2026-11-17',
    version: 'v1.25',
    changes: [
      "Phased accounts are paid for phase by phase. Each phase has its own Paid tick, and a phase shows Payment due from a week before it starts. Phases that start later stay Scheduled.",
      "Setting a phase's go-live date emails finance that subscription billing for that phase starts then, with its MRR, stores, modules and PAO. Phased accounts no longer have a separate account go-live date.",
      "A phase ends at Onboarding complete. The account is handed over to Customer Success once, from the plan, after every phase is onboarded.",
      "A phased account's status follows the phase being worked on (\"Phase 2 · Overdue\"). A later phase waiting on payment shows as a tag, a to-do and in the Payment due filter.",
    ],
  },
  {
    date: '2026-11-16',
    version: 'v1.24',
    changes: [
      "For a phased account, the Account tab holds the totals for all phases: total stores, total MRR and every module. Each phase takes its share: the stores going live in it, its MRR, and modules picked only from the account's list.",
      "Each phase shows how much is left (\"of 60 on the account · 40 not yet in a phase\", \"USD 2,700 left\") and which modules another phase already has; the Account tab shows what the phases cover so far.",
    ],
  },
  {
    date: '2026-11-16',
    version: 'v1.23',
    changes: [
      "HubSpot logs tab on every implementation and trial page (members and admins only): the emails, calls, meetings and notes logged on the account's HubSpot deal, right next to our notes.",
      "Sort Implementations and Free trials by any column: click a header for ascending, again for descending, and a third time to go back to what needs attention. Blanks always go last.",
      "Implementations, Free trials, Analytics and account pages use the full width of the screen, so wide tables only scroll when they really don't fit.",
      "Linking the deal: it links automatically when one deal clearly matches the account name, or you search for a deal, or create one (with the company and contacts) from the tab.",
      "Every note that isn't private is copied to the linked deal in HubSpot, and deleting a note deletes its copy.",
      "Settings, Configuration: map each Sales SPOC to a HubSpot user, so new deals created from the tab are owned by the right person.",
      "Needs the HubSpot key set up by an admin (see docs/hubspot-setup.md); without it the tab says HubSpot is not connected and notes work as before.",
    ],
  },
  {
    date: '2026-11-16',
    version: 'v1.22',
    changes: [
      "Implementations and Free trials have a Status filter: pick one or more statuses to see those accounts across the whole list.",
      "Smaller, consistent text across the app: 13px for body text, 12px for secondary text and labels, and slightly smaller headings. Numbers in tables line up.",
      "Column filters: every column header on Implementations and Free trials has a filter icon. Tick one or more values (a country, a month, Done, Over, None ticked and so on) to keep only those rows. Status, Sales, Impl, Country and Ticket size share their selection with the dropdowns above the table.",
      "The Ticket size column on both lists shows just the size badge; hover it to see the MRR, or on a trial without one, the size's monthly range.",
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
