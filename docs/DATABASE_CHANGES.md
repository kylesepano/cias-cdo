# Database changes

## Signed-out calendar

Migration `202611190065_public_calendar.sql` adds an opt-in publication flag to office events and a public read function that returns event titles, category colors, recurrence information, and schedule exceptions. Existing events are unpublished. Apply the migration before deploying the signed-out calendar.

## Personal account activity

Migration `202611190063_personal_account_activity.sql` adds a read-only function over existing account audit entries. It uses the current activity log index and adds no tables or records. Apply migration 063 before deploying the updated frontend.

## Office information

Migration `202611190062_office_information.sql` adds the display name, locality and revision to the existing `app_settings` row. Existing deployments receive the names previously used by the frontend. The public read function returns the two display fields. The save function validates the values, checks the revision and writes an audit entry in the same transaction. Apply migration 062 before deploying the updated frontend.

## Administration activity log

Migration `202611190061_administration_activity_log.sql` adds a read-only function that lists distinct record types visible to the caller under the existing activity-log policy. It uses the existing rows and primary key for pagination. Apply migration 061 before deploying the updated frontend.

## Administration health

Migration `202611190060_administration_health.sql` adds a read-only database probe for the Superadmin. Apply it and redeploy the existing `accounts` Edge Function before deploying the frontend. Checks do not store telemetry.

## Personal sign-in sessions

Migration `202611190059_personal_sessions.sql` adds owner-scoped listing and revocation functions. It uses the existing Supabase Auth session and refresh-token records and the CIAS activity log. Apply migration 059 before deploying the updated frontend.

## Phase 2

| Migration | Changes |
| --- | --- |
| `202611190025_event_attendance.sql` | Organizer-verified attendance and event completion. Accomplishment drafts can read verified participation. |
| `202611190026_conversation_tools.sql` | Conversation mute/archive, replies, edits, previews, and deduplicated message notifications. |
| `202611190027_announcement_publication.sql` | Publication metadata, recipient snapshots, access policies and a minute-based publication job. Existing announcements are backfilled as published. |
| `202611190028_message_reactions_and_pins.sql` | Private reactions and a pin per conversation. Preserves announcement author read access for legacy inserts and removes recipient links when a profile is deleted. |
| `202611190029_recurring_event_attendance.sql` | Attendance and completion are keyed by event plus original occurrence time. The database validates the Calendar recurrence rules and event exceptions. Verified records retain their actual start, end and title through later edits. |
| `202611190030_event_organizer_announcements.sql` | Attendance requirements and instructions on calendar events. Adds event announcements, invitee delivery records, and an idempotent publish operation with notification links. |
| `202611190031_workspace_conversations.sql` | Adds one optional conversation per project or audit workspace. Workspace membership changes synchronize participant rows, while access checks still consult current workspace membership. Existing conversations retain their membership model. |
| `202611190032_message_mentions.sql` | Adds normalized mention recipients per message and hooks for sending, editing, and reading mentions. Generic message alerts run at transaction commit so targeted mention alerts replace the generic alert for that message. |
| `202611190033_announcement_category_catalog.sql` | Seeds a category catalog from the eight previous choices and backfills every announcement with a stable category ID. The existing label stays on each notice as its historical display value. The save path validates active choices for new assignments and records catalog changes in the activity log. |

Existing one-time attendance is backfilled. Older records had a verified date but lacked a snapshot of the time and title. When the event has since moved to a different date, the migration keeps the verified date and uses its midnight in Philippine time as the historical timestamp. New verifications retain the exact effective occurrence time. Historical rows remain attached to the original event and follow its existing record access and deletion rules.

Deployment order is Supabase migrations first, then the frontend. Older client paths for creating announcements and sending messages still work with the new schema. A frontend rollback can keep the additive schema in place to preserve attendance and communication records. If publication itself must pause during a rollback, disable the `cias-announcement-publication` cron job until the feature is restored.

## Phase 1

The first workspace-productivity slice uses the existing schema. Apply the repository’s existing migrations for a new environment. This slice adds no migration, seed data, dependency or new runtime configuration.

| Display | Source |
| --- | --- |
| Personal deadlines | `task_assignees` joined to `tasks` |
| Project and audit target dates | `audit_engagement_members` joined to `audit_engagements` |
| Calendar and approved leave | `calendar_events` and visible `event_exceptions` |
| Project completion | Completed activities and milestones divided by all activities and milestones. A project with neither has zero percent progress. |
| Unread announcements | Unread announcement notifications for the signed-in user |
| Dashboard layout | Current browser storage keyed by account ID |

Deadlines and target dates are generated for display and export. Writes still use the source modules. A frontend rollback can restore the preceding build directly. No SQL rollback is required for this slice.

Future schema changes need additive migrations, access controls, record validation and documented rollback behavior. Milestones, task dependencies, shared preferences and private file metadata are still pending.

## Notification preferences

Migration `202611190034_notification_preferences.sql` adds `notification_opt_outs`. Each row disables one optional category for one employee. A missing row means delivery is enabled. Apply the migration to the target Supabase project before deploying the frontend. The existing notification producers evaluate the preference when they deliver, including scheduled releases and reminders. This migration requires no backfill, cron changes, or new runtime configuration.

## Calendar rescheduling

Apply migration `202611190035_calendar_rescheduling.sql` before deploying the updated Calendar. The new RPC locks the original event, verifies the expected schedule and occurrence identity, then updates the existing event or its occurrence exception. It preserves attendee and RSVP data and clears the reminder for the previous time. No new tables, backfill or runtime configuration are required.

## Project milestones

Migration `202611190036_project_milestones.sql` adds project-owned milestone records and a version-checked write RPC. Calendar and ICS entries are projections of the target date. Progress counts completed activities and completed milestones equally, divided by the total number of activities and milestones. A project with no activities or milestones has zero percent progress. Apply the migration before deploying the frontend.

## Task dependencies

Migration `202611190037_task_dependencies.sql` adds edges between project activities. A project-scoped advisory lock serializes edge changes before checking for cycles. Existing status transitions enforce completion of direct prerequisites in a trigger. Completed prerequisites stay linked for reference. Apply the migration before deploying the updated frontend. No backfill is needed.

## Project and task workflows

Migration `202611190038_workflows.sql` adds shared stage names, a task starting-stage preference, project stage overrides, and held-task resume state. Existing tasks keep their status. Existing projects default to stage calculation from progress. Cancelled activities are excluded from project progress. Apply migration 038 before deploying the frontend.

## Project templates

Migration `202611190039_project_templates.sql` adds private, version-independent project snapshots and transactional creation from a template. The planned start anchors activity and milestone offsets. If the source has no planned start, the earliest included date anchors the snapshot. New records use current task workflow defaults. Apply the migration before deploying the frontend.

## Standalone task templates

Migration `202611190040_task_templates.sql` adds private task snapshots and audited save and archive functions. A snapshot stores title, description, priority, and an optional duration in days. Applying it prefills the existing task form. New tasks use the normal creation RPC, workflow defaults, and assignment checks. Apply the migration before deploying the frontend.

## Recurring tasks

Migration `202611190041_recurring_tasks.sql` adds standalone task schedules and a unique occurrence ledger keyed by schedule and Philippine date. The migration registers the minute-based `cias-recurring-tasks` pg_cron job. The job locks due schedules and generates one missing date per schedule per run. Short months clamp monthly dates to month end. A stopped schedule retains existing tasks. Apply the migration before deploying the frontend.

## Task deadline reminders

Migration `202611190042_task_reminders.sql` adds the optional `task_reminders` preference and registers the `cias-task-reminders` pg_cron job. The job runs hourly from 08:15 to 17:15 Philippine time with UTC cron configuration. It considers deadlines tomorrow, today, and yesterday, and deduplicates by recipient, task, deadline, and reminder stage. Apply the migration before deploying the frontend.

## Task effort

Migration `202611190043_task_effort.sql` adds nullable estimates in whole minutes, copies estimates into generated recurring tasks, and stores one private actual-effort entry per task assignee. A missing estimate or entry represents unset effort. Existing records need no backfill. Apply the migration before deploying the frontend.

## Project archival

Migration `202611190044_project_archival.sql` adds an optional archive timestamp and an audited, version-checked archive and restore operation. Archival preserves all source records, activity workflows, conversations, and membership links. The project target and milestones leave the planning calendar. Assignment deadlines continue to appear for assigned employees.

## Employee directory and reporting hierarchy

Migration `202611190045_employee_directory.sql` adds office profile metadata and an optional immediate supervisor keyed by the existing employee ID. The separate employee-directory RPC lists active staff and leaves shared staff pickers unchanged. Existing employees start without assigned supervisors. Apply this migration before deploying the frontend.

## Employee availability

Availability reads existing managed leave blocks, office holidays, recurrence exceptions, and scheduled overtime. No migration is required.

## Employee profile work tabs

The tabs reuse task assignment and workspace membership records. Existing policies enforce viewer access. No migration is required.

## Employee schedule and accomplishment tabs

The tabs reuse calendar visibility, attendance invitations, task assignments, and the existing accomplishment source RPC. The owner report link initializes the reporting period from the selected month. This slice needs no migration.

## Employee leave history

The profile tab selects summary fields from existing leave requests and reads the leave type catalog. The original Leave module owns review, cancellation, and balance operations. No migration is required.

## Employee training and certificates

Migration `202611190046_employee_training.sql` adds employee-linked training and certificate metadata. Records support a provider or issuer, completion or issue date, and optional certificate expiry and reference. Archiving retains the record and hides it from active profile reads. Apply the migration before deploying the frontend.

Migration `202611190064_self_service_training.sql` lets signed-in active employees create, edit, and archive their own records through the existing write function. Apply it before deploying My profile. Existing records require no backfill.

## Employee activity history

Migration `202611190047_employee_activity_history.sql` adds a read-only timeline RPC and indexes for existing task and audit log lookups. It does not copy activity records or require a backfill. Apply the migration before deploying the frontend.

## Leave overlap warnings

Migration `202611190048_leave_overlap.sql` adds an indexed, read-only overlap check for existing leave requests. It checks pending and approved requests, excludes the request being edited or approved, and treats adjacent hourly windows as separate. Day-based requests follow existing weekday credit rules. No balances or requests are changed by the check. Apply the migration before deploying the frontend.

## Leave credit ledger

Migration `202611190049_leave_credit_ledger.sql` captures opening balances and adds a ledger table. The existing leave RPCs write changes and the related ledger entries in the same transaction. Each entry includes the signed change and resulting balance, with actor and request identifiers where applicable. Earlier changes are represented by the opening balance. Apply the migration before deploying the frontend.

## Leave type policies

Migration `202611190050_leave_type_policies.sql` adds daily credit charge, hourly allowance, eligible classifications and a policy version to leave types. Defaults match the previous workflow. The server applies the current policy to new or rescheduled requests and keeps the recorded charge for unchanged leave windows. Policy edits are version-checked and audited. Apply the migration before deploying the frontend.

## Printable leave summaries

The report reads existing requests and leave type and employee directories. It includes requests that intersect the selected dates and reports credits for the whole request. No database migration or data duplication is required.

## Audit engagement phases

Migration `202611190051_audit_phases.sql` adds an ordered phase catalog, optional phase and revision fields for engagements, and a restricted history query using existing activity logs. Previous engagements begin unassigned. There is no default catalog. Archived phases remain linked, and history preserves the names recorded at the time. Apply the migration before deploying the frontend.

## Audit engagement milestones

Migration `202611190052_audit_milestones.sql` adds audit-owned milestones and a version-checked write RPC. Calendar and ICS entries are calculated from these records. Apply the migration before deploying the frontend. There is no backfill.

## Audit engagement schedule

The schedule uses existing engagement dates, tasks, milestones, calendar events, and occurrence exceptions. It requires migration 052 for milestones. This milestone adds no migration, copied records, or configuration.

## Audit team workload

The workload view derives its counts from existing engagement membership, task, and task assignment records. It adds no migration or configuration.

## Accomplishment report submission

Migration `202611190053_accomplishment_submission.sql` adds status and a submission timestamp. Existing saved reports remain Draft. Apply migration 053 before deploying the frontend. Submission increments the existing revision and preserves the saved content.

## Accomplishment report review queue

Migration `202611190054_accomplishment_review_queue.sql` adds an assigned reviewer, a review start timestamp, the Under review status, and a queue index. Existing submitted reports can be assigned by their owner. Apply migration 054 before deploying the frontend.

## Accomplishment report revisions

Migration `202611190055_accomplishment_revisions.sql` adds the Returned for revision status, latest feedback and return timestamp, and a version-checked reviewer operation. It extends existing owner save and submission operations. Existing reports retain their current status. Apply migration 055 before deploying the frontend.

## Accomplishment report approval

Migration `202611190056_accomplishment_approval.sql` adds the Approved status, its timestamp, and a version-checked approval operation. It extends the existing reviewer read policy to approved reports. Apply migration 056 before deploying the frontend.

## Accomplishment report workflow history

Migration `202611190057_accomplishment_workflow_history.sql` records workflow events in the same transaction as each report change. It does not reconstruct past events. Existing reports begin recording changes when the migration is applied. Apply migration 057 before deploying the frontend.

## Accomplishment review notifications

Migration `202611190058_accomplishment_review_notifications.sql` links future report workflow events to the existing notifications table. Delivery and deduplication happen in the report transaction. Apply migration 058 before deploying the frontend.

## Inventory stock movements

Apply `202611190076_inventory_movements.sql` before deploying this frontend. It adds `inventory_movements`, the `record_inventory_movement` RPC, a quantity-change audit trigger, and reset compatibility. No new environment variables or paid services are required. Use the normal Supabase migration deployment (`supabase db push` against the linked project after reviewing pending migrations), then deploy the frontend on Vercel.

Existing office supplies receive a migration-time opening balance. This is a starting snapshot, not a reconstruction of historical receipts/issues. Equipment units retain their existing registration/assignment/return behavior. Existing supply quantities must subsequently change through stock transactions, including callers of older item-save or one-unit adjustment functions. Item metadata edits with the unchanged balance remain supported.

Movement names, units, categories, actors and recipients are snapshots. Their IDs deliberately have no foreign keys, preserving history when source records are removed. Explicit superadmin inventory/all reset truncates movement history along with inventory; ordinary item deletion retains the ledger. Backdated dates are supported but before/after balances reflect recording order. History is readable under the existing inventory read permission; writes are performed only by the database trigger and transaction RPC.

## Equipment condition and maintenance

Apply `202611190077_equipment_maintenance.sql` before deploying the updated frontend. It adds Working / For repair condition and maintenance dates to `inventory_equipment`, the snapshot table `inventory_equipment_history`, automatic registration/return history, and the permission/version-checked `record_equipment_maintenance` RPC. Explicit superadmin Inventory/All resets include this history. No environment variables or external services are added.

Existing active units default to Working, with a starting entry that explicitly asks staff to confirm the physical condition. Existing returned units start with Returned history. Previous maintenance cannot be reconstructed. Completed maintenance changes the last-service date; inspections preserve it and may retain an existing overdue schedule. Returned units cannot receive new inspection/maintenance entries. Ordinary equipment assignments and returns retain their existing APIs and optimistic concurrency checks.

## Equipment register and maintenance reports

This milestone changes no database schema. It uses `inventory_equipment`, current item/category/employee data, and `inventory_equipment_history` under existing RLS. Deploy the frontend after migrations through `202611190077_equipment_maintenance.sql` are applied. No new environment variables are required.

Report category means the current category, not the category at the time of a historical event. Deleted source items retain their existing history snapshots and appear under Unavailable / deleted item. Register date filters apply only to the chosen maintenance or return date; no registration/purchase dates are invented. These are current-register/event-history reports, not historical inventory balance reports.

## Monthly supply summaries

No migration is added. Consumption reads `inventory_movements` by transaction month; planning also reads current inventory/category/equipment data. Existing migrations through 077 remain the frontend prerequisites. Historical rows group by saved item ID, category ID and exact unit. Planning sums issues for the current item/unit without conversion; quantities and thresholds are current rather than historical. Current supplies with no recorded activity show zero recorded usage, not a claim that actual consumption was zero before tracking. No historical opening/closing stock is reconstructed.

## Employee supply issuance report

No database migration is added. The report reads existing `inventory_movements` rows with kind `out`, using the stored recipient ID/name, item/category snapshots, purpose, issuing actor, dates and balances. Existing migrations through 077 remain the app prerequisites. Date/category/recipient filters do not rely on live source records; removed employees/supplies/categories remain represented by their snapshots. Before/after balances follow transaction recording order, including backdated issues, and are not reconstructed historical balances. No environment changes are required for deployment.

## Inventory release acceptance

This milestone adds no schema or migration. The acceptance runner validates existing migrations through 077 against local Supabase and rolls back all reset probes. Reset UI text now accurately includes both stock/issuance and equipment maintenance history. Hosted applied migrations are still to be verified before deployment; the local gate does not apply them remotely. See `INVENTORY_ACCEPTANCE.md`.

## Hosted inventory smoke

No migration or hosted database configuration was changed. Authenticated reads confirmed availability of the inventory tables/columns needed by the current UI through migration 077, but remote migration-history records were not inspected. The new hosted test uses existing read APIs and account sign-in/session cleanup; it intentionally cannot create stock/equipment/reset test records. Test-only `CIAS_STAGING_*` process variables are reused and introduce no Vercel runtime settings.

## Knowledge Repository

Migration 202611190078_knowledge_repository.sql adds employee file metadata, immutable reading acknowledgments, and the private cias-knowledge Storage bucket. Apply this migration before the frontend. Publication checks the actual uploaded object; restricted RPCs/RLS enforce owner-only pending uploads, ready-staff reads, self-only acknowledgments and author/notices-manager archival. Existing workspace reset scopes preserve repository files and receipts. See KNOWLEDGE_REPOSITORY.md for deployment, storage limits, recovery and tests.
