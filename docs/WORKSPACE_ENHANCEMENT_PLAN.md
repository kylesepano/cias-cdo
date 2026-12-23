# CIAS Office Workspace enhancement plan

## Current implementation

CIAS is a Vite, React and TypeScript app using React Query, React Router, Supabase Auth, PostgreSQL, Realtime, and Vercel. FullCalendar handles schedules and React Three Fiber renders the lazy-loaded simulator. Existing migrations and account functions implement capabilities, record-level access, session checks, and security-definer operations. Existing UI controls, branding, and navigation are the foundation.

| Module | Existing foundation | Enhancement work |
| --- | --- | --- |
| Dashboard | Schedule, assignment and review cards, activity | Accurate metrics, linked daily agenda, shortcuts and saved layout |
| Calendar | Responsive views, recurrence, exceptions, reminders, RSVP, CSV | Search, legend, ICS, linked deadlines, conflict warnings, rescheduling, and date-range filtering delivered. |
| Projects | Cards, activity-derived progress, teams, timeline | Portfolio views, filters, milestones, dependencies and private project templates delivered. Project archival and restoration are delivered. |
| My Tasks | List, board, multi-assignee work, review, comments and subtasks | Personal queues, deadline filters and configurable stage names and standalone task templates delivered. Recurring standalone tasks are delivered. Deadline reminders and optional effort tracking are delivered. |
| Events | Calendar-backed records and RSVP | Verified attendance, printable sheets and reporting eligibility |
| Messages | Private direct and group chats, realtime and unread counts | Replies, search, reactions, scoped files and conversation controls |
| Announcements | Publishing, notifications, acknowledgments | Publication lifecycle, targeting and acknowledgment summaries |
| Knowledge Repository | Private employee file uploads and downloads | Published resources, search/pagination, employee reading receipts, notifications, archive/restore and interrupted-upload recovery delivered. Hosted verification remains open. |
| Leave | Credits, hourly and daily applications, supervisor cancellation review | Overlap warnings, the credit ledger, and configurable leave-type eligibility and charging are delivered. Printable management summaries are delivered. Entitlement and accrual remain open. |
| Employees | Employee directory and account-linked identity | Office profile details and permission-aware reporting hierarchy delivered. Date-based availability and permissions-aware work, schedule, accomplishment, leave history, training, and activity history tabs are delivered. |
| Audit Engagements | Team, scoped tasks and dates | Configurable phases, phase history, calendar-linked milestones, monthly schedules with overdue filtering, permission-scoped team workload, and six workspace tabs delivered. Confidential file storage remains open. |
| Reports | Accomplishment drafts, Word export and office reports | Owner submission, assigned review, return for revision, approval, workflow history, printable review summaries, and report review notifications delivered. |
| Office Simulator | Interactive avatars, schedule and leave behavior, office editor | Linked employee panel, scheduled availability, messaging, upcoming work, low graphics, directory search and locate, fullscreen, and the employee status legend delivered. |
| Administration | Accounts, capabilities and existing logs | Superadmin database and account-service health checks, activity log filtering and pagination, and public office information settings are delivered. |
| Settings | Theme, password and birthday visibility | Personal notification preferences, sign-in session management, recent account activity, explicit theme selection, interface density, and persistent desktop sidebar collapse are delivered. |

## Delivery phases

0. Assess the repository and run baseline checks.
1. Improve workspace productivity and link calendar and dashboard displays to source tasks and project records.
2. Improve office communication, event attendance and notification workflows.
3. Expand directory, leave and availability with approved personnel policies.
4. Expand standalone audit coordination. AGIS work is deferred.
5. Extend accomplishment reporting and review.
6. Extend simulator interactions and performance controls.
7. Extend administration and settings.
8. Verify integrated workflows, privacy, accessibility and production build. Route authorization, attendance-to-report, approved-leave cancellation, project activity-to-report, targeted announcement acknowledgment, standalone audit, keyboard checks, responsive Messages, Reports, Projects, Leave and Office Simulator checks, and local production-build smoke checks are delivered. Hosted staging verification is next.

Each slice must use existing permissions and preserve existing data. Validate source-of-truth links, server authorization, data persistence, responsive controls and failure handling before marking a phase complete. Dashboard layout uses per-account browser storage. Account notification preferences use Supabase with self-only access. Future workflow data and files require scoped migrations and RLS. Confirm approved terminology, leave rules, retention, and storage authorization when implementing dependent features. Continue from the exact next step in IMPLEMENTATION_PROGRESS.md.
