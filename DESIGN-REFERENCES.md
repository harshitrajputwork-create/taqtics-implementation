# Product UI references and changes

## References
- [Linear projects](https://linear.app/docs/projects): portfolio views, a clear project header, ownership and project properties. Inspected the official project overview screenshot.
- [Attio record pages](https://attio.com/help/reference/managing-your-data/records/create-and-view-records): searchable records, focused tabs and a consistent details sidebar.
- [Asana features](https://asana.com/features): multiple views of the same work, including lists and timelines.
- [21st dashboard sidebar](https://21st.dev/@arunjdass/components/dashboard-sidebar): navigation hierarchy and workspace framing. Used catalog metadata; no component code imported.

## Implemented
- Shared Taqtics workspace shell, compact metrics, consistent borders, typography and spacing. Font weights stay at or below 600.
- Portfolio search, sorting, owner filters, attention filter, table/card views and automatic cards on phones.
- Completion uses completed steps divided by total steps, including customized plans.
- Global client/page search with Ctrl/Cmd K, Enter and Escape, a native modal focus boundary, and role-aware page shortcuts.
- Client header and summary, separate Plan/Growth/Activity/Notes views, plan panel and account properties.
- Existing note notifications and planner links open Notes. Old note hash URLs also resolve to Notes.
- Structured account creation sections with associated labels and keyboard-visible selection controls.
- Planner and trial search, clearer empty states and accessible trial account links.
- Sidebar status dots use the same automatic status calculation as the portfolio.

## Copy review
Draft: “Manage delivery from kickoff to KAM handover.”
Audit: concrete workflow language; no inflated claim or generic promise.
Final: unchanged.

Draft: “No matching clients.”
Audit: needs a recovery action.
Final: “No matching clients. Try a different search or reset the filters.”

The shared ZIP remains the application base. Backend tables, permissions, exports, trial conversion and original server actions remain in place. The local preview uses sample data and does not verify live database persistence.
