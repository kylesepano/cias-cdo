# Implementation progress

## Current phase

Phase 0 is complete. The first Phase 1 slice is implemented. Phase 8 integrated verification is the current workstream. Phase 1 has additional acceptance criteria.

## Phase 8 delivered

- The Office Simulator viewport checks and local production-build smoke suite passed. On the user-supplied Vercel deployment, the signed-out Simulator deep link, public Supabase connection, account-service CORS preflight, and both Word template assets passed.

- The leave cancellation browser suite also checks responsive request forms, status filters, and supervisor review controls at 320 px and 1280 px. The request can be filed and its cancellation confirmed at 320 px.

- Responsive project planning coverage verifies opening project cards at 320 px and desktop widths, assigning an activity to two employees on a phone viewport, and opening the saved activity from the timeline at both widths. The timeline has a named keyboard-focusable region and wraps activity and milestone titles.

- The Reports browser suite verifies reporting period controls, Annex A and B editing, draft save and reopen, and both Word downloads at 320 px and desktop widths. The checked controls fit in their cards without horizontal page overflow.

- The responsive Messages browser suite covers mobile Back and conversation selection, desktop side-by-side navigation, sending and receiving messages, search, group management, mute, archive and restore, and preserving the selected conversation on resize. The conversation type selector has an explicit accessible name.

- Calendar event controls expose a button role in Month and List views. Browser checks cover timed and all-day events, visible keyboard focus, Enter and Space, and returning focus to the selected event after Escape on desktop and mobile.

- Header Notifications and Account shortcuts support keyboard opening, Tab navigation, dismissal on focus exit, and Escape focus restoration at desktop and mobile widths. Mark all as read retains focus when unread items reach zero.

- Project activity and review dialogs have keyboard regression coverage for reviewer search, enabled and disabled choices, visible focus, Escape, approval, and focus restoration. The shared modal restores its opener after save or dismissal when focus would otherwise fall back to the page body.

- The standalone audit browser suite verifies engagement creation, eligible reviewers, member task and milestone links, progress after approval, and denial of nonmember access. Audit task assignment now loads the existing server-filtered reviewer list.

- The targeted announcement browser suite verifies recipient delivery, notification read state, dashboard access, acknowledgment persistence, and the publisherâ€™s summary. Excluded staff receive no notification and cannot open the notice.

- The project activity browser suite verifies assignment in My Tasks, a calendar deadline that opens the same task, independent review from the notification, and project progress and monthly draft updates after approval. The draft uses the recorded work date and retains it after saving and reopening.

- The leave cancellation browser suite verifies that approved leave stays on Calendar and in Simulator availability until the Supervising Administrative Officer confirms. Confirmation removes the calendar block, clears the linked employeeâ€™s scheduled leave, and returns credit once. A repeated confirmation is rejected.

- The report browser suite verifies that an RSVP alone stays out of the monthly draft, organizer-confirmed recurring attendance enters the draft, and a series edit preserves the verified title and date in the saved draft and Annex B Word download.

- The route authorization browser suite covers signed-out visitors, employees, calendar managers, Admins and Superadmins. It verifies direct navigation, project membership, and Administration controls with live local Supabase authorization.

## Phase 7 delivered

- The desktop workspace sidebar collapses to icons and remembers its state in the browser across tabs and reloads. Links retain accessible names and keyboard navigation. The mobile drawer keeps visible labels and closes when the viewport moves to desktop.

- Personal Settings offers Comfortable and Compact spacing for signed-in workspace pages. Compact reduces vertical spacing in headings, cards, lists and tables while preserving text and control sizes. The browser stores the choice and synchronizes it across tabs. The public calendar, printed reports and simulator retain their dedicated layouts.

- Personal Settings offers Light, Dark, and System theme choices. The selection uses the existing browser preference, stays in sync across tabs, and applies to the public calendar and workspace. The header toggle still switches directly between Light and Dark.

- Personal Settings shows up to 20 recent audited changes affecting the signed-in employee's own account. The list uses Philippine timestamps, displays approved descriptions, and refreshes after the employee signs out other sessions.

- Superadmins can change the office display name and locality shown on the public calendar and sign-in screens. Supabase stores both values, rejects stale edits, and records changes in the activity log.

- Superadmin Administration filters the activity log by persisted record type and inclusive Philippine dates. Older entries load in batches of 30 using the last displayed record ID. The existing log permissions protect both the entries and filter choices.

- Superadmin Administration displays independent live checks for database connectivity and the account service, with Philippine timestamps, manual refresh, and clear failure states.

- Settings lists the employee's current and other sign-in sessions with Philippine timestamps. Employees can revoke one other session or all other sessions. CIAS keeps the current sign-in and records successful revocations in the account audit log.

## Phase 6 delivered

- The simulator toolbar opens an accessible employee status legend. It shows the current simulated activity icons and labels, and explains the date-based scheduled availability shown in linked employee profiles.

- The simulator can enter and exit browser fullscreen. The control reflects the browser's fullscreen state, and the same canvas, camera target, and playback state stay active through the transition.

- The office directory can search avatar names, roles, and linked employee names and designations. Locate opens the employee panel and centers the camera on the visible avatar or assigned workstation.

- Office settings includes a Low graphics switch. It reduces the drawing resolution and disables real-time shadows. The browser remembers the setting, and changing it keeps the current scene and simulation state.

- Linked employee panels open the existing message composer for a colleague and preview up to four visible events or open task deadlines over seven days from the attendance date. Each entry opens its original record.

- Selecting a linked avatar or its assigned workstation opens the simulator profile with the linked employee's directory name, designation, and scheduled availability for the selected date. Links open the employee profile or its schedule for that date.

## Phase 5 delivered

- Accomplishment report assignments and resubmissions notify the current reviewer. Returns and approvals notify the owner. Generic notices link to the specific report and recheck access when opened.

- Reviewers can print the assigned report list with its date and status filters. The print view refreshes permissions through the existing queue query, shows period totals by status, and limits each row to employee, reporting period, and status.

- Reports assigned to me can be filtered by overlapping reporting dates and by status. Counts for Submitted, Under review, and Approved reflect the selected reporting period and use the existing reviewer access rules.

- Reports shows a private workflow timeline for submission, reviewer assignment or reassignment, review start, return, resubmission, and approval. It records names and timestamps with each successful transition. It starts when migration 057 is applied.

- The assigned reviewer can approve the current Under review revision after confirming the action. Reports records the approval date and shows the saved report read-only to its owner and assigned reviewer. Owners can still download both Word annexes.

- Assigned reviewers can return an Under review report with a required private note. Owners can edit and save returned reports, then resubmit their latest saved revision to the same reviewer. While a report is returned, its content and feedback are visible only to its owner. Reports retains the latest revision note.

- Employees can assign or change an eligible reviewer on a submitted report before review starts. Assigned reviewers see their queue and can start review with a revision check. Reports shows the assigned reviewer and Under review status to the owner. Existing submitted reports remain unassigned until routed by their owner.

- Employees can submit their own saved accomplishment report for a reporting period. Submission checks the saved revision, records the timestamp, and locks the saved text. Reports displays Draft or Submitted for each saved period. Both Word downloads remain available. Annex B continues to calculate eligible source records at download time.

## Phase 4 delivered

- Audit workspaces separate Overview, Team, Tasks, Schedule, Milestones, and Activity History into sections with shareable URLs. Overview contains the summary and phase controls. Team contains the roster and workload. Calendar milestone links open the source record on Milestones, and a milestone opened from Schedule returns there when closed.

- Audit engagements show open, due-soon, and overdue assignments by current team member. Expand a member to open their visible tasks. Shared tasks count for each assigned member. Due soon includes today through seven calendar days ahead in Philippine time.

- Audit engagements have a monthly schedule in Philippine time. It shows planned dates, visible task deadlines, milestones, and linked calendar occurrences. An overdue filter finds unfinished tasks and milestones from earlier months, and entries open their source records. CIAS runs as a standalone workspace. AGIS work is deferred.

- Audit engagements support milestones with target dates, descriptions, completion and removal. Member-visible deadlines appear in the calendar and its ICS export, linking back to the original milestone.

- Administrators can configure, order and archive audit phases. Authorized engagement leads and creators can update the current phase. Member-visible history retains the phase name recorded at each change, and the engagement list supports phase filtering.

## Phase 3 delivered

- Authorized leave reviewers can filter and print a management summary by overlapping leave dates, employee, type, and status. Reports show request-level credit amounts and omit private reasons and balances.

- Leave types support configurable classification eligibility, hourly requests, and per-weekday credit charges. Existing defaults are preserved, and unchanged leave windows keep their original deductions.

- Leave credit history records opening balances, grants, reductions, reservations, and reversals. Employees see their own ledger. Authorized reviewers can inspect it from Manage credits.

- Leave forms and approval actions check overlapping pending and approved requests, including partial-day time windows. The interface asks for explicit confirmation when an overlap is found.

- Employee profiles include filterable activity history for task transitions, workspace changes, calendar edits, and changes to the employee's profile and training records. Source permissions apply, and private notes and raw audit metadata are excluded.

- Employee profiles include training and certificate records with issuer, issue or completion date, optional certificate reference and expiry, and an expired indicator. Employees see their own records, and directory editors maintain them.

- Employee profiles contain permission-aware leave history with request status filters and links to the existing Leave workspace. Reasons and balances are omitted.

- Employee profiles show permitted owned events, invitations and assignment deadlines by date, plus completed assignments and verified attendance by month. Owners can open Reports for the selected month directly.

- Employee profiles have separate Assigned tasks, Projects and Audit engagements views. Each links to the original record and uses the viewer's existing permissions.

- Employees shows scheduled availability by Philippine date, including all-day and partial-day leave, office holidays, weekends and overtime. Employee profiles link to available source calendar entries. Dashboard uses the same availability labels.

- Employees has grid and list views, profile details, position, classification and division filters, and an organization view based on assigned supervisors. Directory editors can maintain office details and reporting lines.

## Phase 2 delivered

- Events and Calendar share completion summaries, printable attendance sheets, and organizer-verified participation for one-time and recurring events. The server verifies the original recurrence date and any exception. Completion history and accomplishment reporting preserve the actual date and title after a series edit. An accepted RSVP remains an invitation response. Events gained time filters and duplication.
- Event editors can set required or optional attendance and supply instructions. Those instructions appear in occurrence details and on the printable attendance form. Organizers can send a private announcement to invitees for an occurrence or its entire series. Notifications open the corresponding event and announcement.
- Messages now has in-conversation search, previews, date separators, replies, author edits, reactions, one conversation pin, and personal mute and archive controls. New message alerts are consolidated per conversation.
- Each project and audit workspace now has one Team conversation, created on first use. Current workspace membership controls access. Incoming members can see the existing history, and prior messages start marked read for them. Workspace leads and creators can pin messages.
- Messages supports typing `@` or opening the mention picker to tag current conversation members. Mention notifications open the exact message in context, including older messages outside the first history page.
- Announcements now supports drafts, scheduled and immediate publication, selected or all-staff audiences, categories, priority, pinning, expiry, archive, and publisher acknowledgment tracking. The database releases scheduled notices through the existing minute-based `pg_cron` mechanism.
- Administrators can add, rename, archive, and restore announcement categories from Administration. New drafts use active categories. Existing notices and drafts keep their recorded labels, and filters group them by the catalog entry across renames.
- Staff can save personal notification preferences for messages and mentions, task updates, optional calendar events, general announcements, and leave decisions. Required alerts still deliver and conversation mute still applies.
- Notifications now uses the full unread count and has module and unread filters with incremental history. Existing record deep links and click-to-read behavior remain in use.

## Phase 2 files and configuration

- Added `src/pages/Announcements.tsx` and `src/ui/EventCompletion.tsx`. Updated the Event editor, Calendar details, Events, Messages, Dashboard, Notifications, navigation, and the API test suite.
- `src/ui/WorkspaceConversationButton.tsx` opens the shared conversation from project and audit details. Messages links back to the source workspace and shows an unavailable state when membership is removed.
- Apply migrations `202611190025` through `202611190034` before deploying this frontend. This uses the current Supabase project and requires no new runtime credentials.
- Remaining Phase 2 work includes secure attachments and photos, retention-based deletion, and notifications for standalone project updates. File storage and retention rules need the corresponding office decisions before production use.

## Completed in this slice

- Dashboard uses Philippine time and current user data for the greeting, designation, scheduled leave, 11 possible widgets, and approval queues. The daily agenda links to individual occurrences and original task and workspace records.
- Staff can hide, reorder, and reset dashboard metrics. Preferences save per account in the current browser.
- Calendar supports authorized drag-and-drop and a date form for rescheduling. Moving a recurring date preserves the original occurrence identity. Overlap warnings check readable calendar events and approved leave before a move or schedule save.
- Calendar date-range filters use inclusive Philippine dates, support up to 366 days, and are stored in the URL. ICS export uses the full selected range and the active category, workspace, search, and recurrence filters.
- Calendar adds date navigation, search, a category legend, ICS export of the filtered view, and links to assigned deadlines and project or audit target dates.
- My Tasks adds assignment and review queues, due-date filters, and paginated task reads. The existing list and board share the filters.
- Task creators can set optional estimates in minutes. Assignees can record or remove private actual effort without changing task status. Recurring assignments inherit the schedule estimate.
- Projects can be archived and restored. Archival removes project planning dates from active views while preserving source records and existing assignment workflows.
- Assignees receive one upcoming reminder the day before or on the due date and one overdue reminder the next day. The optional preference is separate from task assignment and review alerts.
- Standalone tasks can repeat daily, weekly, or monthly. Each date produces one assignment through the normal task workflow. Schedule owners can see upcoming dates and stop future assignments.
- Staff with task creation permission can save and archive private standalone task templates. Applying a template fills editable task fields and suggests a due date from the new start date.
- Staff with project creation permission can save private project templates and start new projects with shifted dates, fresh assignments, and copied milestones, subtasks, and prerequisites.
- Administrators can name project and task workflow stages and select the starting stage for new tasks. Projects can use an explicit stage or derive it from progress. Tasks support holds, cancellation, and review in progress. Revision requests require a comment.
- Project activities support same-project prerequisites. Activity details, cards and the timeline show blocked work. The server checks readiness on status transitions and rejects circular and concurrent conflicting dependency edits.
- Project milestones support target dates, descriptions, completion and reopening. They appear in the Milestones tab, timeline, and calendar, where they link back to the project.
- Projects adds card, list and board views with persistent in-page filters, sorting, and overdue indicators. Project detail retains its existing activity timeline and progress.
- Dashboard shortcuts open the existing task, project, message, announcement, and leave forms where authorized. The accomplishment shortcut opens the Reports workspace.

## Files and database

- Dashboard and work queues use the shared queries and calendar projections in `src/workspace-schedule.ts`.
- The UI changes are in `src/pages/Dashboard.tsx`, `Calendar.tsx`, `Work.tsx`, `Projects.tsx`, `Messages.tsx`, `Leave.tsx`, `Operations.tsx`, `src/ui/CalendarBoard.tsx`, and `src/styles.css`.
- `src/calendar-export.ts` serializes exported occurrences. `tests/browser.mjs` checks the integrated views.
- This slice changes no database schema, production settings, or dependencies. The changes use existing Supabase migrations and RLS. See DATABASE_CHANGES.md and SECURITY_AND_PERMISSIONS.md.

## Outstanding work

- Active-project counts use existing task completion and planned starts. Dashboard availability reflects approved leave. Broader availability and shared dashboard preferences remain future work.
- Calendar project and audit target dates come from planned end dates. Project milestones are projected from their own records and follow workspace membership.
- Phases 3â€“8 remain open. Existing leave, simulator, employee administration and reporting features remain the foundation for those phases.

## Next implementation step

The next incomplete milestone is authenticated hosted verification. With an approved test account, verify username sign-in, session restoration after refreshing the Simulator deep link, 3D canvas rendering, and in-app downloads for both Word annexes. The public checks on the supplied deployment have passed. A separate staging environment has yet to be confirmed. Storage usage and backup reporting require verified data sources. Phase 4 confidential file storage awaits approved access rules. Phase 3 leave entitlement and accrual awaits confirmed values, frequency, effective dates, and carryover rules. Phase 2 attachments and message deletion await office storage and retention decisions.

## Verification and configuration

See TESTING_REPORT.md. Local verification uses the existing local Supabase stack and Vite. This slice has no new environment variables or service setup.

## Inventory stock movement accountability — December 21, 2026

Implemented receipts, issues, and corrected balances for office supplies. Existing +/- controls open transaction forms. Receipts require a supplier/source; issues require an active receiving employee; all transactions require a date and purpose/reason. Quantity is read-only when editing existing items. Equipment continues to use registration, assignment, and returns.

Migration `202611190076_inventory_movements.sql` adds a snapshot ledger and an atomic, permission-checked stock transaction RPC. Row locking and expected timestamps reject stale/concurrent saves. The database blocks quantity edits through legacy item-save/adjustment APIs without a transaction. Ledger snapshots survive item/category/account deletion. Existing supplies get a clearly labeled migration opening balance; prior movements are not reconstructed. Explicit superadmin Inventory/All resets also clear the ledger.

Stock history provides category, date, and transaction filters, pagination, recorded-by/source/recipient/reason, before/after balances, and CSV export of all filtered rows. Balances follow recording order, including when a transaction is backdated.

Verification: migration applied to local Supabase; `npm run test:inventory` covers persisted transactions, invalid/unauthorized requests, negative stock, concurrent/stale requests, protected history, equipment exclusion, UI forms, CSV filtering, reload, desktop/mobile and dark mode, and inventory reset in a rolled-back transaction. Production build includes TypeScript validation. Hosted deployment is not performed by this milestone.

Next inventory milestone: equipment condition and maintenance history (working/for repair/returned), with permission-checked updates and maintenance dates. No maintenance or purchase-order workflow is included in this slice. The broader enhancement plan's pending office policy/configuration decisions remain unchanged.

## Equipment condition and maintenance — December 21, 2026

Delivered equipment-level Working / For repair conditions, condition inspections with required notes, completed maintenance entries, last-maintained and next-due dates, and paginated history. Ordinary staff can view history; `directory:edit` controls writes. Each entry stores actor/name, serial/item snapshots, condition transition and scheduling fields in the same transaction. Version checks and row locks reject stale/concurrent changes. Registration and existing Return actions automatically record history; returned equipment remains read-only in the archive with accessible history.

Inventory shows a For repair count/filter and excludes repair units from available equipment. The maintenance queue lists due/overdue equipment and schedules within the next 30 days in Philippine time. Inspections can retain an existing overdue schedule. Completed maintenance can clear or replace it. Maintenance does not change assignments or supply quantities.

Migration `202611190077_equipment_maintenance.sql` adds condition/date fields, immutable history, triggers, the maintenance RPC, and compatibility with explicit superadmin Inventory/All resets. Existing active equipment defaults to Working with an explicit starting-history note asking staff to confirm its physical condition; previous service records are unavailable. Existing returned equipment is recorded as Returned.

Verification: new API/browser runner `npm run test:equipment` checks condition/maintenance persistence, required notes/dates, overdue inspections, stale/concurrent requests, history RLS and immutability, assignment preservation, scheduling/clearing, due queue, filters, refresh, pagination, reader-only history, return/archive behavior, mobile and dark mode. Stock movement regression testing includes the additional history in reset coverage and fixture cleanup. Migration 077 is applied locally; hosted deployment remains pending.

Next inventory milestone: equipment-register and maintenance-history reports with CSV exports and date/category filters. Automated reminders, service costs, purchasing workflows, and external integrations remain outside this milestone.

## Equipment register and maintenance reports — December 21, 2026

Delivered the Inventory > Equipment reports workspace with paginated Equipment register and Maintenance history views. Ready staff can preview and export every matching row across pages using the same inventory/history RLS. Register filters include current category, active/returned/working/for-repair condition, text search, and inclusive date ranges against an explicitly selected next-maintenance, last-maintenance, or return date. Undated equipment remains included until a date range is set. Returned timestamps are converted to Philippine dates.

Maintenance reporting supports event dates, event types, current-category and text filters. Item names, serials, actors, notes, and recorded conditions come from saved history snapshots. Category is explicitly the current item's category; the existing ledger has no historical category snapshots. Entries whose source item is unavailable remain readable/exportable under Unavailable / deleted item. Neither report is a historical as-of inventory reconstruction.

CSV export includes all filtered pages and is disabled for invalid, empty, failed or incomplete reads. A discovered shared CSV-helper bug with multiline formula-like text is fixed and covered by a new unit regression test. No database migration, new permission, dependency, or external service is required. Existing migrations through 077 remain prerequisites.

Verification: `npm run test:equipment:reports` covers ordinary staff exports, all-page completeness and unique equipment IDs, filters, Philippine return dates, snapshot retention after rename/reclassification/deletion, multiline CSV escaping, error/empty/invalid guards, pagination, module switching, signed-out access, mobile/tablet/desktop and dark mode. Existing inventory and maintenance tests are regression checks. `npm test` now includes nine tests. Hosted verification remains pending deployment.

Next inventory milestone: monthly supply-consumption and reorder-planning summaries using stock-out transactions, with category/month filtering and CSV export. Purchasing approvals, reminders and service costs remain separate future work.

## Monthly supply consumption and reorder planning — December 21, 2026

Delivered Inventory > Supply summaries with Monthly consumption and Reorder planning tabs, month/category/search filters, paginated previews, and all-matching-row CSV exports. Monthly data is filtered by ledger transaction date in Philippine time. Issues alone count as consumption; receipts, starting entries, and signed corrections are separate columns. Quantities are accumulated in integer hundredths to avoid decimal drift. Current supplies with no recorded movements show zero recorded use; deleted supplies retain ledger snapshots. Different units and recorded categories remain separate consumption lines.

Reorder planning uses current supply quantities, current categories/units, and existing optional thresholds, even when a past month is selected. The usage comparison sums the selected month's recorded issues matching the current item/unit, across previous categories. It performs no unit conversion. Gap to recorded usage is max(0, recorded issues - current stock); it is a reference, not a forecast or purchase quantity. Threshold review includes stock equal to the threshold and configured zero thresholds; a null threshold disables review. Equipment is excluded, including registered equipment moved into an untracked category. The report does not reconstruct historical opening/closing balances or invent pre-tracking usage.

No schema, permission, environment or dependency changes are required. Read access and snapshots use existing inventory RLS and migrations through 077. Export is disabled for incomplete/failed reads, invalid/future months or empty filtered results. The stock and equipment workflows remain intact.

Verification: six aggregation unit cases plus the existing CSV/recurrence checks pass (15 tests total). `npm run test:inventory:summary` exercises two months of real RPC transactions, decimal issues, receipts/corrections, category/unit changes, unused/deleted supplies, equipment exclusion, planning comparisons, zero/null/equal thresholds, pagination and complete CSV, formula escaping, invalid/empty/read-error guards, employee read-only access, module switching, responsive sizes and dark mode. Existing inventory and equipment report runners provide regression checks. Hosted deployment is not part of this milestone.

Next inventory milestone: employee supply-issuance reports with recipient, category and date filters plus CSV export, using the existing stock-out ledger. Purchasing requests/approvals and forecasting remain separate future work.

## Employee supply issuance report — December 22, 2026

Delivered Supply summaries > Employee issuance, retaining the grouped Inventory navigation. The report lists stock-out transactions only, with date, recipient, saved item/category, quantity/unit, purpose, issuing staff, recorded timestamp and stored before/after balances. Default dates cover the current month through today in Philippine time. Inclusive/open date ranges, stable recipient/category ID filters and recorded-detail text search support older transactions. Filters use ledger snapshots, so former employees and deleted supplies/categories remain available. Current directory renames do not rewrite historical display names.

The preview and CSV include every matching transaction across paginated reads/views. Counts report transactions, known recipient IDs and item/unit combinations; unlike units are never totaled together. Invalid date ranges, empty results, incomplete reads and failed reads cannot export. No migration, permission, environment variable or dependency is added. The report follows existing ready-staff ledger read access; editing remains controlled by the existing stock transaction permissions.

Verification: `npm run test:inventory:issuance` creates real issues across two months and checks exclusion of receipts/corrections, recipient/category/purpose/issuer filters, retained snapshots after rename/deletion, decimal quantities and mixed units, full-page CSV/formula safety, inclusive date boundaries, preserved selections with no results, invalid/empty/error export guards, signed-out protection, ordinary employee read access, tab switching, refresh persistence, desktop/tablet/mobile fit and dark mode. Monthly summaries and stock-movement runners are regression checks. TypeScript/production build and all 15 existing unit tests pass. Hosted verification remains pending deployment.

Next inventory milestone: release acceptance QA and deployment-readiness review across roles, reset scopes, stock/equipment workflows and exports. Purchasing approvals, forecasts, automatic reminders and historical stock reconstruction remain separate future work.

## Inventory production acceptance and deployment readiness — December 22, 2026

Delivered `npm run test:inventory:acceptance`, combining TypeScript/unit checks with a temporary local production build and six sequential API/browser suites. A new role/reset acceptance suite covers ready employee, capability editor, system admin, superadmin, inactive/first-sign-in-gated fixtures and anonymous access; direct-write restrictions; creation/reset UI; all four reset scopes and typed confirmation; reset audit records; inventory/leave/calendar boundaries; and account/directory/configuration preservation. Every reset probe rolls back; the UI test cancels without submitting a reset. A control superadmin session verifies that suite cleanup does not revoke other sessions.

Fixed the existing stock regression test's global superadmin sign-out to use its own local session, including failure cleanup. Updated Inventory/All reset descriptions to disclose stock/issuance and equipment maintenance history deletion. No database migration, permission, reset behavior, dependency or hosted configuration changed.

All six inventory suites passed against the production build; stock/equipment workflows and all report CSV flows passed, including responsive/dark-mode checks. The expanded directory/audit reset probes passed separately. All 15 unit tests, TypeScript/standard production build and local database lint passed. See `docs/INVENTORY_ACCEPTANCE.md` for evidence, role/reset matrix, repeatable command, deployment prerequisites and explicit limits.

Next incomplete milestone: authenticated hosted inventory smoke verification after applying pending migrations through 077 and deploying the frontend. The local gate does not verify deployed username sign-in/Edge Function configuration, hosted schema, Vercel routing or real office data. No hosted migrations, resets or test fixtures were performed.

## Authenticated hosted inventory smoke verification — December 22, 2026

Implemented `npm run test:inventory:hosted`, using explicit approved app/backend origins and process-supplied credentials. A tested request policy blocks business mutations, resets, other account actions, additional login attempts and unapproved origins. Only reads, one login and three named read RPCs are allowed in the page; cleanup closes only the test Auth session via local-scope logout. No credentials, tokens or office CSV records are logged or saved in the workspace.

Executed against the user-supplied Vercel app and Supabase origin with the previously supplied staff login. Public deep link/CORS, actual username sign-in, authenticated inventory schema reads, `/inventory` refresh/session restoration, creation-control role agreement, report navigation, responsive widths and theme toggle passed. Five actual CSVs parsed with expected columns: stock history, equipment register, maintenance history, monthly consumption and reorder planning. Employee issuance was empty for both the default period and all dates; its disabled empty state passed, but its hosted CSV download remains unverified. No hosted business records, resets or migrations were performed. Normal sign-in/scoped-logout session activity occurred.

The four request-policy regression cases bring the unit suite to 19 passing tests. TypeScript/production build pass. See `INVENTORY_ACCEPTANCE.md` for observed results, repeat instructions and explicit limits.

Next incomplete milestone: controlled staging receipt/issue/correction and equipment workflow/role validation, including an actual employee-issuance CSV. A confirmed staging target or explicit authorization for isolated hosted test records is required before business writes; the hosted smoke runner remains read-only. Other hosted roles and unrelated modules are not marked complete.

## Mobile usability pass — December 22, 2026

Delivered shared phone improvements for the workspace: 44px primary/small/icon touch controls, 16px text fields, wrapping view controls, full-width creation-action rows, and a sticky top bar. The mobile navigation drawer keeps its close control reachable. Dialogs retain the header/close button above an independently scrolling form body, fit dynamic short viewports/safe-area margins, and preserve Escape/focus restoration. Desktop dialog sizing remains intact. Inventory tables keep horizontal scrolling within their region and show a swipe cue on phones.

The populated long-title test uncovered unbroken task names expanding the physical mobile viewport and shifting dialogs off-center. Shared record-row wrapping now prevents it. Mobile tests compare document width against the actual configured device width, rather than an already-expanded innerWidth. No database, permission, dependency or hosted data changes are introduced.

Verification: `npm run test:mobile:usability` checks 15 workspace routes at 320px/390px, seeded long project/activity/supply content, 44px controls and 16px form text, seven form dialogs at a short viewport, project dialog scrolling/Escape/focus return, a persisted touch-created inventory category, table swiping, sticky navigation/drawer close, dark mode and desktop dialog size. Existing stock, messaging-responsive, and project/report workflow browser tests passed. All 19 unit tests and TypeScript/production build passed. Fixtures are local and cleaned up; no hosted deployment was performed.

Limits: browser checks use touch-enabled Edge/Chromium emulation; they do not prove physical iOS/Safari behavior, software-keyboard behavior or native-app support. The simulator's custom canvas/editor interactions are not part of this pass. Next mobile follow-up: physical iPhone/Safari and Android validation of keyboard/focus, safe areas, dialogs and horizontal table gestures after deploying the frontend. Previously pending hosted transaction/role validation remains separate.

## Calendar date duplication after resizing — December 22, 2026

Fixed duplicate month-cell dates after resizing from compact/mobile to desktop. FullCalendar retained React-rendered compact date content when the hook switched back to its native text renderer. Both layouts now return React elements through the same dayCellContent hook, allowing the old compact nodes to be removed correctly. No calendar remount, schedule changes, dependency or database migration is required; current month, filters and event interactions remain intact.

`npm run test:calendar:resize` passes for public and authenticated calendars across repeated 390/1440 transitions, the 650/651 compact breakpoint, the 899/900 legend breakpoint, short desktop heights, a non-default navigated month, event/agenda visibility, week/list-week switching and dark mode. It asserts exactly one visible date per cell and no stale compact markup on desktop. All 19 unit tests, TypeScript and production build pass. The change is local until frontend redeployment.

## Empty Office Simulator roster recovery - December 23, 2026

The Set up office state displayed a deliberately empty starter roster, and Use supplied layout saved that empty roster. Added a visible empty-state explanation and a manager-only Create employee avatars action. Both this action and Use supplied layout now populate the office from active CIAS directory records, linking stable employee IDs and using existing staff appearance presets where names match exactly. The two known executive occupants receive their default executive desks when available. Unknown staff receive editable neutral appearances.

Recovery only accepts an empty roster, preserves the supplied or saved design/default design, checks workstation capacity, and saves through the existing permission-enforced, optimistic-version RPC. It does not replace populated offices or change standalone-import behavior. No migration is required. This does not establish why a particular deployed shared office record is missing; resetting all workspace data also requires setting up the shared office again.

Validation: 27 simulator tests (including four new roster recovery tests), all 19 unit tests, TypeScript and the production build pass. No separate lint command is configured. Live Supabase persistence and browser integration could not be rerun: Docker Desktop's Linux engine is unavailable, so the local Supabase stack cannot be reached. No hosted data was changed.

Manual verification after frontend deployment: as a calendar manager, create avatars from an empty office, reload and confirm linked staff persist; confirm approved leave/holiday/overtime attendance; verify an ordinary employee cannot initialize the roster; verify importing an existing office preserves its avatars and seats. The recovery creates new default avatars, not a restoration of deleted custom appearances. Next verification: run local simulator browser integration with Docker/Supabase running, then deployed-role verification. The broader next enhancement milestone remains as previously documented.

## Knowledge Repository - December 23, 2026

Added Office > Knowledge Repository for employee-owned file sharing, title search, shared/my/archive views and paginated results. Employees download a private file and explicitly acknowledge reading it; receipts retain one server timestamp per employee. Detail views show read/pending status and paginated employee receipts. Publication creates a linked notification, opening it marks that notification read, and authors or notices managers can archive/restore resources. Files stay immutable after publication; a revision is a new upload with its own receipts. Interrupted uploads are recoverable through Finish your uploads.

Migration 202611190078 creates two RLS-protected tables, the private cias-knowledge Storage bucket (20 MB/file), restricted RPCs and storage policies. Pending uploads are owner-only; publication verifies actual object size/MIME metadata. Server validation checks filename extension, MIME and size. Row locks serialize publication against storage removal; no employee can overwrite/delete published objects or forge acknowledgment identities/timestamps. Existing disabled attachment storage is unchanged. Existing workspace resets retain repository files/receipts and their confirmation text now discloses this.

Local verification: migration applied successfully; npm run test:knowledge passes API and real browser checks for ordinary employee uploads, privacy, incomplete upload rejection/recovery, immutable published content, concurrent publication/discard, inactive/gated accounts, idempotent acknowledgment timestamps, notifications, archive/restore authorization, download, reload persistence, search, and desktop/320/390 layouts and dark mode. All 24 unit tests and TypeScript/production build pass. No separate lint script is configured. Tests clean up only their own local users/files/notifications. Hosted database and Vercel remain unchanged.

Deployment and limits: docs/KNOWLEDGE_REPOSITORY.md contains migration/deployment steps and manual checks. Apply migration 078 to the intended Supabase project, then deploy the frontend. No new service, Edge Function, environment variable or package dependency is required. Acknowledgment is an employee declaration, not evidence of comprehension. Antivirus scanning, permanent repository purge and physical-device download validation are outside this milestone. Next step: hosted two-account verification of upload/download/acknowledgment, notification deep links and archive permissions after migration/deployment.

Repository follow-up validation: route-authorization and announcement-acknowledgment browser regressions also pass. The announcement keyboard test now accounts for the existing My profile shortcut before Settings; production menu behavior is unchanged. Final production build and diff whitespace checks pass.
