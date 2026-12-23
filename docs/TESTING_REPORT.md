# Testing report

## Hosted public verification

- On December 14, 2026, `npm run test:staging -- --preflight` passed in Edge against the user-supplied Vercel deployment. The signed-out Simulator deep link loaded, the app successfully read public office information from the supplied Supabase origin, and the accounts function accepted the browser preflight. Both hosted Word templates returned readable DOCX content. Authenticated hosted workflows and a separate staging environment remain unverified.

## Hosted staging smoke test preparation

- The staging browser runner passed against a local production build with a temporary staff account. It verified the protected Simulator deep link, username sign-in, session restoration on refresh, the 3D canvas, and both DOCX downloads without saving a report. The actual Vercel preview and staging Supabase remain unverified.

## Local production-build verification

- The route, Simulator employee, and Reports browser suites passed in Edge against a compiled build and local Supabase. They verified protected direct routes, permissions, sign-in and session restoration, lazy-loaded Simulator rendering, report review and attendance, and Annex A and B downloads with saved draft content. Hosted routing and configuration remain to be checked in staging.
- The Simulator viewport baseline also passed on the development server. Eight unit tests, 23 simulator tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Office Simulator viewport verification

- `npm run test:simulator:employee` passed in Edge at 320 Ã— 568 and 1280 Ã— 480. It verified canvas sizing, primary control fit, settings and directory access, and retention of the canvas, paused clock, progress, playback speed and employee selection when resizing. Fullscreen, graphics, employee links, and the Message shortcut also passed.
- The Leave cancellation regression, eight unit tests, 23 simulator tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Responsive leave management

- `npm run test:leave:cancellation` passed in Edge at 320 Ã— 568 and 1280 Ã— 900. It verified horizontal containment of the request form, status filters, and supervisor controls, filed a request and confirmed its cancellation on the phone viewport, and verified that the final request appears under Cancelled. The existing Calendar, Simulator, and one-time credit return checks also passed.
- The responsive Projects baseline, eight unit tests, TypeScript, production build, and Git whitespace checks passed. No lint command is configured.

## Responsive project planning

- The project report Edge suite opened the same project card and timeline activity at 320 px and 1280 px, verified keyboard scrolling inside the narrow timeline without page overflow, and submitted an activity assigned to two employees from the narrow form. Both assignments persisted in Supabase.
- The responsive Reports baseline, 48 API checks, eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Responsive report editing

- `npm run test:reports` passed in Edge at 320 Ã— 568 and 1280 Ã— 900. It checked reporting period controls, Annex A task and Annex B activity fields, draft saving and reopening, and both Word downloads. The controls fit their cards without horizontal page overflow. The suite inspected the generated Word XML for the saved report content.
- The responsive Messages baseline, existing report review and recurring attendance cases, eight unit tests, TypeScript, production build, and Git whitespace checks passed. No lint command is configured.

## Responsive Messages

- `npm run test:messages:responsive` passed in Edge at 320 Ã— 568 and 1440 Ã— 900. It exercised a long private group name, switching between the conversation list and chat, sending and receiving, message search, group management, mute, archive and restore, and keeping the selected chat during resize. The controls stayed within the Messages card and the page had no horizontal overflow at the checked widths.
- The Calendar keyboard baseline, 48 API checks, eight unit tests, TypeScript, production build and Git whitespace checks passed. No lint command is configured. The browser suite used local Supabase and cleaned up its fixtures.

## Calendar event keyboard accessibility

- The workspace Edge suite verified visible focus, Enter and Space activation, Escape dismissal, and focus restoration for timed and all-day events at 1440 px and 390 px. Coverage includes the desktop Month grid, the mobile Month agenda, and both List layouts. Existing drag-and-drop and calendar editing cases also passed.
- The header keyboard baseline, eight unit tests, TypeScript, production build, and Git whitespace checks passed. No lint command is configured. Screen reader testing remains open.

## Header panel keyboard accessibility

- The announcement Edge suite verified Notifications and Account shortcuts at 1280 px and 390 px. It exercised Enter and Space opening, Tab and Shift+Tab, Escape focus restoration, notification link activation, and retained focus after marking all notifications as read.
- The project task-dialog keyboard baseline, workspace browser suite, eight unit tests, TypeScript, production build and Git whitespace checks passed. No lint command is configured.

## Task dialog keyboard accessibility

- The project report browser suite exercised keyboard opening, reviewer search, disabled assignee choices, arrow and Enter selection, visible focus, Escape dismissal, modal focus restoration after save and dismissal, and keyboard review and approval at 390 px.
- The standalone audit baseline, workspace browser regression suite, eight unit tests, TypeScript, production build and Git whitespace checks passed. No lint command is configured. Screen reader testing was outside this check.

## Standalone audit coordination

- `npm run test:audit:workflow` passed in Edge. The lead created an audit, assigned a task with an eligible reviewer, and added a milestone. The member opened the task and milestone from Calendar, submitted the task, and saw progress reach 100% after approval. A nonmember could not open the engagement, task, or milestone, even with task review capability.
- The announcement baseline, project report browser regression, 48 API checks, eight unit tests, TypeScript, production build, and Git whitespace checks passed. No lint command is configured.

## Targeted announcement acknowledgment

- `npm run test:announcements` passed in Edge. The browser suite verified publication to one employee, notice links from Notifications and Dashboard, persisted read and acknowledgment state, the publisherâ€™s updated summary after reload, and denial of direct access for an excluded employee.
- The project activity baseline, 48 API checks, eight unit tests, TypeScript, the production build and Git whitespace checks passed. No lint command is configured. The local checks ran using the existing Supabase containers after a fresh start could not pull the requested PostgREST image tag.

## Project activity and accomplishment reports

- `npm run test:project:reports` passed in Edge. The manager created and assigned the activity, the assignee opened the same record from My Tasks and the Calendar deadline, and the independent reviewer approved it on a mobile viewport. Progress stayed at zero and the draft excluded the activity before approval. After approval, progress reached 100% and the assignee could save and reopen the monthly draft with the recorded work date.
- The approved-leave cancellation baseline, 48 API checks, eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured. The browser suite uses live local Supabase and removes its fixtures.

## Approved-leave cancellation

- `npm run test:leave:cancellation` passed in Edge. The employee submitted leave and requested cancellation. The Supervising Administrative Officer confirmed from the linked notice. The calendar entry and simulator availability remained on leave before confirmation and cleared afterward. The balance and ledger showed exactly one credit return, and a replay was rejected.
- The test uses live local Supabase for leave and availability and a browser-only linked avatar fixture. The shared simulator layout remains outside fixture writes. Fixture cleanup completed on the passing run.
- The attendance-to-report baseline, 48 API checks, eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Recurring attendance and accomplishment reports

- The report Edge suite verified that accepting an RSVP creates no draft activity and that recording attendance as organizer adds the verified occurrence. After moving the series to a different weekday and renaming it, the attendee's new and saved drafts retained the verified date and title. The downloaded Annex B contained exactly one matching activity row on that date.
- The route authorization baseline, 48 API checks, eight unit tests, TypeScript, production build and Git whitespace checks passed. No lint command is configured. The milestone adds browser coverage and uses existing persistence and permissions.

## Route and Administration authorization

- `npm run test:routes` passed in Edge against local Supabase. Signed-out deep links loaded the sign-in calendar without requesting protected records. Employees could open staff pages and were redirected from Administration. Project members could open their project while nonmembers received the unavailable state and no row from Supabase.
- Calendar managers saw Calendar categories, Admins could also see configuration panels, and Superadmins could open staff account controls. The Admin API checks confirmed that the account roster and activity log were restricted. Fixtures and temporary sessions were cleaned up after testing.
- The existing workspace browser suite, 48 API checks, eight unit tests, TypeScript, production build and Git whitespace checks passed. No lint command is configured.

## Desktop sidebar collapse

- The workspace Edge suite verified the expanded default, keyboard collapse and navigation, accessible link names, current-page state, restored width, reload persistence, and tab synchronization. At 390 px it verified visible drawer labels, Escape dismissal, link navigation, and drawer dismissal on resizing to desktop. Interface density passed before and after the change.
- Eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Interface density

- The workspace Edge suite verified the Comfortable default, reduced Compact card spacing at 1440 px and 390 px, preserved control height, reload persistence, tab synchronization, and signed-out isolation. Theme selection passed before and after the change.
- Eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured. This change uses browser storage without a database migration.

## Theme selection

- The workspace Edge suite verified explicit Light and Dark, live operating-system changes in System mode, reload persistence, synchronization across two tabs, and the existing quick toggle. Recent account activity passed before and after the change.
- All 48 API checks, eight unit tests, 23 simulator unit tests, and the simulator employee browser suite passed. The full simulator import and editing browser suite requires an empty shared-layout table. The local table already contained a shared layout.
- TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Personal account activity

- Migration 063 applied locally. All 48 API checks passed, including affected-account ownership, anonymous and restricted-session access, approved descriptions, hidden audit details, and the 20-entry limit.
- The workspace browser suite verified the empty state, immediate refresh after signing out another session, Philippine timestamps, and persistence after reload. The previous Administration and office information browser checks also passed.
- Eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Office information

- Migration 062 applied locally. The focused Edge suite verified required values, trimming, persistence after reload, stale-save rejection, and the activity log. It also verified signed-out branding at desktop and mobile sizes and the default branding when the public read fails.
- All 47 API checks and eight unit tests passed. The API checks verified that anonymous visitors receive only the display fields and that anonymous callers and employees cannot change them. The workspace browser suite verified that the public calendar fetches only the public office information before sign-in. TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Administration activity log

- Migration 061 applied locally. The focused Edge suite verified persisted record types, inclusive Philippine midnight boundaries, invalid and empty filters, clearing filters, and two pages without duplicate or skipped entries when a newer entry was inserted between requests. The controls fit a 390 px mobile viewport.
- All 46 API checks and eight unit tests passed. The API checks covered anonymous access, employee row filtering, and denial of employee log writes. The workspace browser suite, TypeScript, production build, and Git whitespace check passed. No lint command is configured.

## Administration health

- The focused Edge suite verified both live probes as Superadmin, per-service timestamps, independent simulated failures, and recovery at a mobile viewport.
- All 45 API checks passed, including rejection of anonymous and non-Superadmin callers. Eight unit tests, the workspace browser suite, TypeScript, and the production build passed. No lint command is configured.

## Personal sign-in sessions

- Migration 059 applied locally. All 44 API checks passed, including owner-only access, anonymous and temporary-password restrictions, single and bulk revocation, preservation of the current session, refresh-token invalidation, and audit entries.
- The workspace Edge suite verified a second browser context, cancellation, bulk sign-out, and the revoked browser returning to sign-in. The prior simulator legend suite also passed.
- Eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Simulator employee status legend

- The focused Edge suite verified the complete activity list and colors, scheduled availability labels, fullscreen access, Escape dismissal, and keyboard focus restoration.
- The workspace browser suite, 43 API checks, 23 simulator tests, eight unit tests, TypeScript, the production build, and Git whitespace checks passed. The workspace fixture now uses a unique display name and selects Month before dragging an event. No lint command is configured.

## Simulator fullscreen

- The focused Edge suite verified entering and exiting native fullscreen, browser-initiated exit, the accessible button state, canvas continuity, zoom controls, paused playback, employee selection, and no page-width overflow at the mobile viewport.
- The workspace browser suite, 43 API checks, 23 simulator tests, eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured. The focused suite used a browser-only layout fixture.

## Simulator employee search and locate

- The focused Edge suite verified case-insensitive linked-name and designation search, empty results, search state after closing the panel, a workstation fallback for an employee on leave, centering a visible avatar, and camera reset.
- The workspace browser suite, 43 API checks, 23 simulator tests, eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured. The browser fixture preserved the shared office layout.

## Simulator low graphics

- The focused Edge suite verified that Low graphics reduces the canvas drawing resolution on the same element, preserves the paused clock, survives reload, and restores standard resolution when disabled. It also rechecked employee links, upcoming work, and the Message shortcut.
- The workspace browser suite, 43 API checks, 23 simulator tests, eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured. Rendering performance was not benchmarked on physical devices.

## Simulator employee actions

- The focused Edge suite verified authorized events and open deadlines, omission of private events and restricted or completed tasks, task links, and the selected colleague in the Message composer.
- The workspace browser suite, 43 API checks, 23 simulator tests, eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured. The browser fixture preserved the shared office layout.

## Simulator employee information panel

- The focused Edge suite verified linked and unlinked selections, scheduled leave, and profile and schedule links on desktop and mobile. It used a browser-only layout fixture and the local Supabase directory and calendar.
- The report notification baseline, workspace browser suite, 43 API checks, 23 simulator tests, eight unit tests, TypeScript, and the production build passed. No lint command is configured.
- The simulator import browser suite requires an empty shared office. The local shared layout was preserved.

## Accomplishment review notifications

- Migration 058 applied locally. All 43 API checks passed, including assignment, reassignment, resubmission, and single delivery for competing return and approval attempts.
- The Reports browser suite followed reviewer and owner notifications to their exact reports and checked that a returned report was unavailable from the old reviewer link. The full workspace suite also passed.
- Eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Printable accomplishment review summary

- The Reports browser suite checked the print layout with Edge print media emulation. Period counts included both matching reports, the Approved filter printed only the approved row, and the app and report contents stayed out of the print view.
- Both browser suites, 43 API checks, eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Accomplishment review summary

- The Reports browser suite verified status counts, filters, inclusive period boundaries, invalid ranges, and clearing dates at a 390-pixel viewport. Approval, workflow history, and both Word exports passed.
- The workspace browser suite, all 43 API checks, eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Accomplishment report workflow history

- Migration 057 applied locally. All 43 API checks passed, including workflow ordering, client write denial, access after reassignment and permission revocation, private returned reports, and one event per successful transition.
- The Reports browser suite verified fresh approval history for the reviewer and the complete timeline after the owner reopened the report. Word exports and the full workspace browser suite passed.
- Eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Accomplishment report approval

- Migration 056 applied locally. All 43 API checks passed, including early, stale, unauthorized, and competing approval attempts, plus approved content and read access.
- The Reports browser suite verified cancel and confirm approval, the date and status after reopening with both accounts, read-only report fields, and Word downloads. The full workspace browser suite passed.
- Eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Accomplishment report revisions

- Migration 055 applied locally. All 42 API checks passed, including private returned content, required feedback, stale and competing transitions, and resubmission to the assigned reviewer.
- The Reports browser suite verified reviewer feedback, owner edits, resubmission, reopening for review, and both Word exports. The full workspace browser suite also passed.
- Eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Accomplishment report review queue

- Migration 054 applied locally. All 41 API checks passed, including eligibility, private reads, reassignment, permission revocation, stale revisions, and concurrent start attempts.
- The Reports browser suite verified assignment by the owner, opening and starting review on a 390-pixel viewport, and status persistence for the owner. The full workspace browser suite and both Word exports passed.
- Eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Accomplishment report submission

- Migration 053 applied locally. All 40 API checks passed, including ownership, anonymous access, stale revisions, concurrent submissions, and database enforcement of read-only submitted content.
- The Reports browser suite verified confirmation, cancelling confirmation, gating submission on saved edits, reopening a submitted report, and downloading both Word annexes. The full Edge workspace regression suite also passed.
- Eight unit tests, TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Audit workspace tabs

- The Edge suite verified all six sections, browser Back and reload, calendar and ICS milestone links, return to Schedule after closing a milestone, and workload and schedule links on a 390-pixel viewport.
- All 39 API checks and eight unit tests passed. TypeScript, the production build, and Git whitespace checks passed. No lint command is configured.

## Audit team workload

- All 39 API checks passed, including shared assignments, restricted task counts, outsider access, and loss of assignment access after membership removal.
- The Edge browser suite verified the due-soon cutoff, overdue counts, undated and closed tasks, and opening a task from the workload on a 390-pixel viewport. It also reran the audit schedule, milestone links, and ICS export after the mobile overflow fix.
- Eight unit tests, TypeScript, the production build, and Git whitespace checks passed. The project has no configured lint command.

## Audit engagement schedule

- 38 API checks passed, including engagement-only event and exception reads, loss of access after team removal, and preservation of task-specific access inside the team.
- The Edge browser suite verified the previous phase and milestone workflows, ICS export, month navigation, the overdue filter, task deep links, and a moved recurrence opening the original occurrence on a 390-pixel viewport.
- Eight unit tests, TypeScript, the production build, and Git whitespace checks passed. The project has no configured lint command.

## Announcement categories

- Migration 033 applied locally. All 17 API tests passed, including administrator permissions, case-insensitive duplicates, stale edits, archived category restrictions, and preserved historical labels.
- Edge verified the full administrator category lifecycle on desktop and confirmed on mobile that publishers can filter historical drafts by an archived category without selecting it for a new draft.
- Eight unit tests, the browser regression suite, TypeScript, and the production build passed.

## Message mentions

- Migration 032 applied locally. All 16 API tests passed, including mention validation, deduplication after edits, mute behavior, read state, and loss of access after workspace removal.
- Edge verified keyboard mention selection on desktop and followed the alert on mobile to a message older than the latest 35-message history page.
- Eight unit tests, the browser regression suite, TypeScript, and the production build passed.

## Project and audit conversations

- Migration 031 applied locally. All 15 API tests passed, including concurrent conversation creation, administrator access restrictions, removed-member reads and sends, notification behavior, and access gained through project activity assignment.
- Edge verified opening the audit conversation on desktop, reading a team message on mobile, losing audit access after removal, and opening the separate project conversation on mobile.
- Eight unit tests, the browser regression suite, TypeScript, and the production build passed.

## Event requirements and organizer announcements

- Migration 030 applied locally. All 14 API tests passed, including requirement persistence across legacy saves, organizer authorization, moved and invalid occurrence checks, duplicate retries, and announcement access when invitees change.
- Edge verified a desktop organizer setting attendance requirements and sending an announcement for a moved occurrence. An invited employee opened the announcement from the mobile Calendar notification history and saw the correct occurrence and instructions.
- Eight unit tests, the browser regression suite, TypeScript, and production build passed.

## Recurring attendance

- Migration 029 applied locally. The 13 API tests include separate records for dates in one series, organizer authorization, cancelled and fabricated occurrences, overlapping submissions, and reporting on the actual date after a series edit.
- Compared 498 SQL recurrence decisions with the calendar engine across Philippine-time daily, weekly, monthly, and yearly schedules, including interval, position, count, end-date, and leap-day cases.
- A targeted Edge check verified organizer attendance entry on a moved occurrence and the employeeâ€™s mobile completion history after the series edit removed the original date.
- The default Edge browser suite, eight unit tests, TypeScript, and production build passed.

## Phase 2 communication

- Local Supabase applied migrations 025â€“028. The API suite passed all 12 tests, including attendance eligibility, targeted publication and acknowledgment, scheduler idempotence, message membership, author edits, reply scope, mute, pins and reactions.
- Targeted Edge checks verified event completion, publishing a targeted notice, opening it through the filtered notification history and acknowledging it. A 390 px browser check verified replying, editing, reacting, pinning, searching, muting and archiving. Rechecked mobile search after correcting the pinned message layout.
- The existing browser suite, eight unit tests, TypeScript and production build passed. Printer output and production scheduling still need environment-specific verification.

## Baseline and first workspace-productivity slice

| Check | Outcome |
| --- | --- |
| `npm test` | 8 tests passed |
| `npm run test:simulator` | 23 tests passed |
| `npm run test:api` | 12 tests passed against local Supabase |
| `npm run test:browser` | Passed in Edge with local Supabase |
| `npm run build` | TypeScript and production bundle passed |
| `git diff --check` | Passed |

Browser coverage includes signed-out calendar privacy, authenticated recurrence and event management, calendar search and filtered ICS download, direct opening of assigned tasks, the due-today queue, project filter retention during view changes, dashboard preference persistence and reset, and mobile navigation and overflow checks.

Verification covers this implementation slice. The full briefâ€™s attachment, workflow, data-retention, and operational acceptance tests are pending the corresponding features. Production deployment and production data verification remain separate from local checks.

## Phase 2 notification preferences

- Applied migration `202611190034` to local Supabase. All 18 API checks passed. The delivery test covers self-only access, opt-outs for existing categories, conversation mute, preserved notification history, and required invitations, announcements, reminders, and review queues.
- The browser suite passed with the Settings check at 390 px. It verified changing a setting, reloading to confirm persistence, and restoring it without horizontal overflow. All 8 unit tests and the production build passed.

## Phase 1 calendar rescheduling

Migration 035 was applied locally. The API suite checks allowed moves, rejected stale and unauthorized moves, recurrence identity, and preserved RSVP and attendee records. The browser suite exercises dragging, changing the proposed date, surfacing a conflict and confirming the move. Unit checks and the production build pass.

## Phase 1 calendar date-range filters

- Browser checks covered invalid date order, URL persistence after reload, mobile layout and clearing, plus export of recurring dates beyond the previous 95-day expansion window alongside task deadlines and project targets. The unit suite and production build passed. No migration or runtime configuration is needed for this slice.

## Phase 1 project milestones

- Applied migration 036 locally. All 20 API checks passed, including project membership, blocked direct writes, completion, reopening, removal, and stale edits.
- Browser checks passed for milestone creation, timeline display, calendar filtering and deep linking, completion updating project progress, and removal. All 8 unit tests and the production build passed.

## Phase 1 task dependencies

- Applied migration 037 locally. All 21 API checks passed, including role restrictions, cross-project and self-link rejection, multi-step cycles, concurrent opposing edits, and starting work after prerequisite completion.
- The browser suite verified adding and removing a dependency and disabling or enabling Start work accordingly. All 8 unit tests and the production build passed.

## Phase 1 project and task workflows

- Applied migration 038 locally. All 22 API checks passed, including settings permissions, stale saves, the Assigned default and history, project overrides, hold and resume, review and revision permission, mandatory revision comments, and cancellation.
- The browser suite verified project overrides and returning to automatic stages, holding and resuming work, and continued dependency enforcement. All 8 unit tests and the production build passed.

## Phase 1 project templates

- Applied migration 039 locally. All 23 API checks passed, including privacy, archived templates, rollback on invalid assignments, shifted dates, fresh completion states, and remapped subtasks and prerequisites.
- The browser suite passed on saving a template, selecting it from New project, and archiving it. All 8 unit tests and the production build passed.

## Phase 1 standalone task templates

- Applied migration 040 locally. All 24 API checks passed, including standalone scope, private access, duplicate names, archive authorization, and source data preservation.
- Browser checks passed for saving a template, applying it to New task, suggesting a due date, preserving a manually edited due date, and archiving. All 8 unit tests and the production build passed.

## Phase 1 recurring tasks

- Applied migration 041 locally. All 25 API checks passed, including repeated scheduling requests, overlapping generators, date offsets, regular assignment alerts, access restrictions, and stopping a schedule.
- Browser checks covered the repeat controls and stopping schedules. All 8 unit tests and the production build passed.

## Phase 1 task deadline reminders

- Applied migration 042 locally. All 26 API checks passed, including reminder windows, concurrent deduplication, task and project links, membership changes, task state, and independent notification preferences.
- Browser checks verified that the reminder preference saves and survives reload on mobile. All 8 unit tests and the production build passed.

## Phase 1 task effort

- Applied migration 043 locally. All 27 API checks passed, including personal effort privacy, range validation, zero and cleared values, stale estimates, recurring estimates, and task completion without actual effort.
- Browser checks verified saving estimates and actual effort, persistence after reload, and clearing the personal entry. All 8 unit tests and the production build passed.

## Phase 1 project archival

- Applied migration 044 locally. All 28 API checks passed, including permission checks, stale archive changes, preserved work, blocked planning writes and restored activity creation.
- Browser checks covered archiving, locating the project with the archived filter, and restoring it. All 8 unit tests and the production build passed.

## Phase 3 employee directory and reporting hierarchy

- Applied migration 045 locally. All 29 API checks passed, including editor permissions, staff-only reads, stale updates, and simultaneous circular reporting changes.
- Browser checks verified editing an employee profile and opening the organization view at mobile width. All 8 unit tests and the production build passed.

## Phase 3 employee availability

- Browser checks verified filtering by partial-day leave, showing a holiday and scheduled overtime alongside leave, and linking to the visible calendar entry at mobile width.
- All 8 unit tests and the production build passed. No database migration is required.

## Phase 3 employee profile work tabs

- All 30 API checks passed, including source record access for assigned employees, creators, and unauthorized viewers.
- Browser checks covered each tab at mobile width, task and project links, and the empty audit list. All 8 unit tests and the production build passed. No migration is required.

## Phase 3 employee schedule and accomplishments

- All 31 API checks passed, including schedule invitation privacy and report access for the employee, an authorized reviewer, and an unauthorized viewer.
- Mobile browser checks covered schedule deadlines and the selected-month report link. All 8 unit tests and the production build passed. No migration is required.

## Phase 3 employee leave history

- All 31 API checks passed, including summary access for the request owner and reviewer, denied access for another employee, and omission of the reason field.
- Mobile browser checks covered partial-day history, cancellation filtering, a link to the original request, and reason privacy. All 8 unit tests and the production build passed. No migration is required.

## Phase 3 employee training and certificates

- Applied migration 046 locally. All 32 API checks passed, including owner and editor access, denied writes and reads, expiry validation, stale edits, record ownership, and archiving.
- Mobile browser checks covered adding a certificate, its expired label, filtering, and archiving. All 8 unit tests and the production build passed.

## Phase 3 employee activity history

- Verified the previous training milestone with the browser suite before implementation. Applied migration 047 locally. All 33 API checks passed, including current source permissions, hidden notes, profile visibility, and invalid filters.
- Mobile browser checks verified category filtering, profile and training activity, and date filtering. All 8 unit tests, standalone TypeScript checking, the production build, and whitespace checks passed. No linter is configured.

## Phase 3 leave overlap warnings

- The previous employee activity history milestone passed the baseline browser suite. Migration 048 was applied locally. All 34 API checks passed, including hourly boundaries, pending and approved states, denied requests, self-exclusion, weekday charging, and permission checks.
- Mobile browser verification covered a warning for overlapping hours and successful submission after moving the request to an adjacent window. All 8 unit tests, TypeScript checking, the production build, and whitespace checks passed. No linter is configured.

## Phase 3 leave credit ledger

- Verified the previous overlap milestone with the baseline browser suite. Applied migration 049 locally. All 34 API checks passed, including ledger access, reservation deduplication under concurrent requests, reservation edits, denial, and supervisor-confirmed cancellation.
- The mobile browser suite verified filtering credit history, the recorded balance after a reservation, and opening the linked request. All 8 unit tests, TypeScript checking, the production build, and whitespace checks passed. No linter is configured.

## Phase 3 configurable leave type policies

- Verified the previous leave credit ledger milestone with the baseline browser suite. Applied migration 050 locally. All 35 API checks passed, including policy write permissions, stale edits, classification eligibility, requests in hours, applying changed rates, unchanged-request charges, and ledger reconciliation.
- Mobile browser checks verified policy controls and preserved default values. All 8 unit tests, TypeScript checking, the production build, and whitespace checks passed. No linter is configured.

## Phase 3 printable leave summaries

- Verified the previous leave policy milestone with the baseline browser suite. All 35 API checks passed, including summary projection access, date intersection, and omission of confidential reasons.
- Mobile browser checks verified filters, awaiting-cancellation status, the print action and print styles, and privacy of leave reasons. All 8 unit tests, TypeScript checking, the production build, and whitespace checks passed. No linter is configured.

## Phase 4 audit engagement phases

- The previous printable leave summary passed the baseline browser suite. Applied migration 051 locally. All 36 API checks passed, including administrator catalog access, engagement assignment permissions, stale phase changes, archived phase restrictions, and historical labels.
- Mobile browser checks verified changing a phase, persistence after reload, phase history and list filtering. All 8 unit tests, TypeScript checking, the production build, and whitespace checks passed. No linter is configured.

## Phase 4 audit milestones

- The preceding audit phase milestone passed baseline browser verification. Applied migration 052 locally. All 37 API checks passed, including milestone visibility, edit roles, audit-only scope, stale saves, completion, and removal.
- Mobile browser checks created an audit milestone, exported it in ICS, opened it from the filtered calendar, and verified completion persisted. Existing project milestone checks, all 8 unit tests, TypeScript checking, production build, and whitespace checks passed. No linter is configured.

## Inventory stock movement verification — December 21, 2026

Run `npm run test:inventory` with local Supabase running and the app at `http://127.0.0.1:5182` (or set `CIAS_APP_URL` to another local origin). The runner creates temporary editor/employee accounts and inventory records and removes its fixtures afterward.

Checks include opening balances; receipts/issues/corrections; source, recipient, reason and date validation; decimals and insufficient stock; atomic failure and concurrent stale requests; authenticated read and write restrictions; immutable ledger snapshots; equipment exclusion; real browser transactions; quantity editor guard; filtered CSV content; date-range validation; history pagination and refresh persistence; employee read-only access; desktop/mobile overflow and dark mode. Inventory reset is exercised inside a SQL transaction that rolls back, preserving pre-existing data.

Manual checks: receive supplies from a source, issue them to an employee, correct a physical count with a reason, check reorder indicators and exported history, and verify the view with office-specific category names and large notes. Existing historical transactions before migration are unavailable. Hosted behavior still needs verification after applying migration 076 and deploying the frontend.

## Equipment maintenance verification — December 21, 2026

`npm run test:equipment` uses local Supabase and a local app (default `http://127.0.0.1:5182`, override with `CIAS_APP_URL`). Temporary fixtures are cleaned up. It tests automatic registration/return history, condition inspections, completed maintenance, required notes, invalid/future dates, preservation of an overdue inspection schedule, concurrent/stale saves, assignments unaffected by maintenance, history immutability and RLS, read-only employees, actual browser saves, condition filters, due/overdue queue, schedule clearing, reload persistence, pagination, archive history, desktop/mobile overflow and dark mode.

Manual checks: mark equipment For repair through Maintenance & history, complete its maintenance as Working, set or clear its next due date, verify repair/available totals and the maintenance queue, return it and open its archived history. Confirm existing units' actual physical condition after migration; Working is an initial default. There are no automatic maintenance notifications or cost records in this milestone. Hosted verification requires migration 077 and frontend deployment.

## Equipment report verification — December 21, 2026

Run `npm run test:equipment:reports` against local Supabase and the local app (default `http://127.0.0.1:5182`, configurable via `CIAS_APP_URL`). Temporary accounts/items/history are cleaned up. It checks reader-accessible register/history exports; 12-unit and 15-event exports across paginated views; category, condition, event and inclusive date filters; Philippine return-date handling; snapshots after source rename/reclassification/deletion; multiline formula escaping; empty/invalid/read-error download guards; switching between stock history and reports; signed-out access; desktop/tablet/mobile overflow and dark mode.

`tests/csv.test.ts` validates the actual shared download helper with multiline formula-like cells, quotes, commas, ordinary values, all-row completeness and download cleanup. Manual checks: open Inventory > Equipment reports, preview each tab, select its date/category filters, download CSV and compare the records with equipment details/history. Confirm returned equipment is included when requested. Historical categories and pre-tracking events are unavailable. No hosted verification is claimed.

## Monthly supply summary verification — December 21, 2026

Run `npm run test:inventory:summary` with local Supabase and the local app (`CIAS_APP_URL`, default `http://127.0.0.1:5182`). Temporary accounts and inventory fixtures are removed afterward. The runner creates real RPC receipts/issues/corrections in two months and checks exact totals, category/unit changes, unused/deleted supplies, equipment exclusion, current-stock planning, threshold equality/zero/null behavior, filtered full-page CSV, formula escaping, invalid/future/empty month and read-failure guards, signed-out/read-only access, module switching, desktop/tablet/mobile overflow and dark mode.

`tests/inventory-summary.test.ts` checks integer-hundredth aggregation, consumption separated from corrections/receipts/openings, grouping and snapshot selection, zero-activity rows, equipment exclusion, current-unit usage across category changes, and reorder/coverage arithmetic. Manual checks: open Inventory > Supply summaries, compare the selected month's issued totals with Stock history, change categories/months, preview Reorder planning and download both CSVs. Past months still compare against current stock. Gaps are references only; no automatic purchase quantities or orders are generated.

## Employee issuance verification — December 22, 2026

Run `npm run test:inventory:issuance` against local Supabase and the local app (`CIAS_APP_URL`, default `http://127.0.0.1:5182`). The runner creates temporary employees/categories/supplies and stock transactions and cleans them up afterward. Tests cover current/prior-month issues, exclusion of receipts/corrections, pagination and all matching CSV rows, recipient/category/text-purpose/actor filters, retained snapshots following employee/item/category rename or deletion, decimal issued quantities, mixed units without aggregation, safe multiline formula text, inclusive dates, empty/invalid/read-error export guards, refresh persistence, signed-out protection, read-only staff, switching summary tabs, desktop/tablet/mobile overflow and dark mode.

Manual checks: Inventory > Supply summaries > Employee issuance, choose an employee and period, search a purpose, and compare the CSV with Stock history filtered to Stock out. Include a former employee or deleted supply if available. Before/after balances are stored recording-order values; pre-tracking issues are unavailable. No hosted verification is claimed.

## Inventory production acceptance — December 22, 2026

`npm run test:inventory:acceptance` type-checks/runs unit tests, builds an isolated local production preview and runs six inventory suites sequentially. All six passed. The role matrix covers employee, capability editor, admin, superadmin, inactive/first-sign-in-gated fixtures and anonymous access. Four reset scopes are verified in rolled-back SQL transactions, including permission/confirmation guards, audit insertion, inventory boundaries and protected account/directory/configuration counts. The browser opens/types/cancels the superadmin confirmation without executing deletion.

The runner verifies that a separate superadmin control session survives every suite. The older stock test's global sign-out was corrected to local sign-out and failure cleanup. Reset descriptions now include both stock/issuance and maintenance histories. All 15 unit tests, TypeScript/production build and local schema lint passed. No new database migration is required. Full deployment/hosted limitations and the next verification milestone are in `INVENTORY_ACCEPTANCE.md`.

## Hosted inventory smoke — December 22, 2026

`npm run test:inventory:hosted` passed read-only checks on the supplied Vercel/Supabase origins using the previously supplied staff login. Actual username sign-in, inventory schema reads, session restoration after a deep-link refresh, tested-role UI controls, report navigation, responsive sizes and theme switching passed. Five nonempty CSV exports parsed and had the expected columns. Employee issuance remained empty even with all dates selected, so no actual hosted issuance CSV was verified. Both runs ended with successful test-session-only logout. No hosted business records, migrations or resets were performed.

New request-policy unit cases cover bare-origin validation, allowlisted reads/read RPCs, a single login, and rejection of business mutations, resets, account changes and browser logout. All 19 unit tests and the TypeScript/production build passed. The runner distinguishes confirmed empty reports from disabled/incomplete reads and does not mark empty downloads passed. See `INVENTORY_ACCEPTANCE.md` for the remaining hosted transaction/role-validation milestone.

## Mobile usability verification — December 22, 2026

Run `npm run test:mobile:usability` with local Supabase and the local app (`CIAS_APP_URL`, default `http://127.0.0.1:5182`). Temporary fixture profiles, a long project/activity and a supply record stress populated layouts. Fifteen routes are checked at 320/390 physical pixels. The test verifies touch-target/form text sizing, scrolling long dialogs and keeping Close reachable, short-height forms for tasks/audits/leave/notices/messages/calendar/inventory, Escape and opener focus, table swiping, a touch-created category persisted through the normal API, sticky top navigation/drawer actions, dark mode and desktop dialog width. Project/task and inventory fixtures are removed at cleanup.

The initial long-title case exposed layout-viewport expansion, which had masked overflow when comparing only to innerWidth. The final check compares against the actual configured viewport. Shared row wrapping fixes the task-name overflow. Local stock-movement, messaging-responsive and project/report browser regressions pass with the shared dialog change. Unit tests (19), TypeScript and production build pass.

Manual checks after deployment: use actual iPhone Safari and Android Chrome to open a long form, focus a lower text field with the software keyboard visible, reach Close/Save, scroll tables sideways and use the navigation drawer. Emulation validates layout and DOM interactions but does not establish real iOS zoom/keyboard or safe-area behavior. Simulator controls are outside this pass. No hosted business data was changed by mobile QA.

## Calendar resize regression — December 22, 2026

`npm run test:calendar:resize` reproduces the original React/native-renderer transition and checks the fixed shared CalendarBoard for signed-out and signed-in users. A temporary public event on a non-default month verifies event retention and mobile day-agenda interaction. Repeated compact/desktop width changes, legend/height breakpoints, dark mode and week/list-week transitions preserve the month and render one date per cell. Fixture event, account and related audit/notification records are cleaned up. The test requires local Supabase and the local app (default 5182, override CIAS_APP_URL). All 19 unit tests and the production build/type check pass. No migration is needed; publish the frontend to make the fix available on the hosted app.

## Knowledge Repository verification - December 23, 2026

npm run test:knowledge passes against local Supabase and Edge: pending upload ownership, anonymous/reader storage denial, invalid metadata and incomplete uploads, publication, immutable files, concurrent publication/discard, inactive/gated users, self-only idempotent acknowledgments, linked/read notifications, archive/restore authorization and recovery cleanup. Browser checks upload through the employee UI, download the original filename, explicitly acknowledge, reload persisted receipts, search/filter, exercise owner controls and validate 320/390/1440 layouts/dark mode. Fixtures are removed through the Storage API and scoped database cleanup.

All 24 unit tests, TypeScript and production build pass. Route-authorization and announcement-acknowledgment browser regressions pass using CIAS_APP_URL=http://127.0.0.1:5182 and the local accounts Edge Function. The existing announcement keyboard check was brought up to date to include the already-present My profile link before Settings. No production account-menu behavior changed. No separate lint script is configured. Migration 078 was applied locally; hosted migration/deployment and physical-device download checks remain outstanding. See KNOWLEDGE_REPOSITORY.md.
