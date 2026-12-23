# Security and permissions

## Personal account activity

The account activity function uses the active authenticated session and matches audit rows by the affected account ID. It accepts no caller-supplied account ID. It returns up to 20 IDs, approved descriptions and timestamps. Audit details and actor identifiers stay in Administration.

## Office information

The public office information function exposes the office display name and locality. An active Superadmin session is required to save changes, and the existing table grants still require the save function for writes. The activity log records who updated the setting and when.

## Administration activity log

Administration shows the activity log to the Superadmin. The record-type function executes with the caller's permissions and uses the same `security:logs` row-level policy as the entries. The screen requests the actor ID, record type, action and time, plus the ID for pagination.

## Administration health

Both probes require an active Superadmin session. The database probe uses the caller's existing profile policy. The accounts probe uses the existing Auth and profile validation. Successful replies contain only a check timestamp.

## Personal sign-in sessions

An active CIAS session can list only its owner's sign-ins. The database derives ownership and the current session from the authenticated token. Revocation excludes the current session and deletes refresh tokens through the existing Auth foreign key. Protected CIAS reads use the existing session-row check. The list omits IP addresses, user-agent strings, and tokens. The account audit log records only the actor, action, and count.

## Phase 2

- Attendance writes require event edit permission, a valid original occurrence, a completed effective time window, and a current completion revision. The server rejects forged, cancelled, stale and future occurrences. Only invited participants can be marked present or absent. People can see their own attendance when they can see the source event. Organizers can see the roster.
- Event announcements require event edit permission. Publication resolves the active invitees who can access the event and writes their notification deliveries atomically. An announcement body is readable by current event editors or recipients who still have invitation and event access. Notifications contain a generic title and record link.
- Search, replies, edits, pins, previews and reactions require conversation access. Replies and pins must refer to a message in the same conversation. Members can edit their own messages. Pinning a group message requires group management rights.
- Project and audit conversations also require current source workspace membership. Membership comes from the project or audit team. The group editor cannot add members to a linked conversation. Removed members lose reads and writes, and new messages no longer generate notifications for them. New members can see existing team history. Workspace leads and creators can pin messages.
- Message mentions require current conversation and workspace membership for the author and eligible recipients. A muted conversation suppresses mention alerts. Alerts contain a generic title and message link, and opening the link still requires conversation access.
- Drafts, unreleased announcements and acknowledgment rosters are visible to the authorized publisher. A selected audience sees the notice after release. Expired or archived notices stay available to the publisher for history.
- Active signed-in employees can read category choices. Only system administrators and the super administrator can add, rename, archive, or restore them. Category administration requires its own server-side check even when an employee can publish notices or manage calendar categories.
- Notification bodies contain generic titles and record links. Message previews are available only within the member’s inbox. The private storage bucket stays closed pending scoped attachment policies and approved retention configuration.

## Phase 1

- Supabase Auth supplies the session. Existing database functions and RLS enforce record access.
- Calendar and Dashboard query the current employee’s task assignments and workspace membership. Joined tables retain their existing RLS checks. Opening a calendar link still requires source-record access.
- Availability and office leave counts use readable calendar blocks. Private leave reasons stay in the access-controlled Leave module.
- ICS export uses calendar entries visible to the signed-in user with the selected filters. It contains titles, dates and locations and omits descriptions, participant lists and meeting credentials.
- Role-gated quick actions reuse existing forms and backend checks. Project and task creation require the existing task capability. Announcement publishing requires the existing notices capability. Task review and leave approval remain subject to the corresponding backend rules.
- Dashboard layout saves widget visibility and order locally. This stores no underlying dashboard records.
- The local API suite verifies restricted calendar access, private conversation membership, leave visibility and concurrent credit reservation, notification ownership, role limits, and revoked sessions.

Future changes to retention, confidential document storage, audit references, and personnel policy require the corresponding office-approved configuration and access rules.

## Notification preferences

Active employees can read only their own preferences and save them through an authenticated RPC bound to their account. Only explicit optional categories are configurable. Required calendar alerts, high-priority and acknowledgment-required announcements, task and leave approval requests, and security alerts bypass the optional preference check. Existing notification history and source-record access remain intact. Message delivery still checks per-conversation mute and membership.

## Calendar rescheduling

The rescheduling RPC uses the existing event editing permission, validates the recurring date, and rejects stale or already-verified dates. Leave and schedule projections remain managed by their source modules. Overlap warnings use existing read policies and disclose only calendar records the editor can already read.

## Project milestones

Active project members can read milestones. The creator, lead, and members with task creation permission can create, edit, complete, reopen, and remove them. The RPC checks membership and project type, rejects stale edits, and records changes in the activity log.

## Task dependencies

Active project members can read prerequisite titles and status. Task details still require task access. The lead, project creator, or activity creator with task creation permission can change dependencies. The server rejects self-links, cross-project links, and cycles, and records changes in the activity log.

## Workflows

Active staff can read stage settings. Administrators can update stage names and the initial task stage. Project leads, creators and authorized members can set project stages. Assignees and independent reviewers retain their existing transition rights. Authorized task creators can hold, resume and cancel active work. Dependencies and revision comments are enforced by the server.

## Project templates

Users with task creation permission can save templates from projects they belong to, using only activities they can open. Only the owner can view, instantiate, or archive a template. A new project requires its own team and assignment choices. The snapshot omits existing personnel, comments, completion and review history, and conversations.

## Standalone task templates

Saving requires task creation permission and access to a standalone source task. Only the owner with current task creation permission can read or archive the template. Personnel, absolute dates, status, and task history are omitted from snapshots.

## Recurring tasks

Creating a recurring schedule requires task creation permission, active assignees, and an independent authorized reviewer. Schedule reads and stopping are scoped to the creator. The scheduler checks the owner and participant permissions before creating assignments. Invalid schedules are flagged for attention while other schedules continue. Generated task records retain existing read policies, assignment notifications, and review rules.

## Task deadline reminders

The private delivery function checks current assignment, active profile status, current workspace membership, and the individual reminder preference. Reminders contain a generic title and link to the original task or project activity. Required review requests remain independently deliverable.

## Task effort

Employees who can open a task can see its estimate. The task creator with task creation permission can edit it, with stale changes detected. Only current assignees can read and modify their own voluntarily recorded effort. Actual effort is independent of task transitions and omitted from shared reports and templates.

## Project archival

Project leads, creators, and current project members with task creation permission can archive and restore. Existing membership controls access to history. Archival prevents new activities, milestone changes, dependency changes, and project stage changes at the database. Existing task and review actions remain available to authorized employees.

## Employee directory

Active staff can view office profile details and reporting lines. Only users with directory editing permission can change them. A version check rejects stale edits, and a transaction lock prevents concurrent changes from creating a cycle. The directory exposes office contact details and excludes account and leave information.

## Employee availability

The directory uses employee-visible calendar blocks and existing overtime read policies. It shows scheduled availability and source dates without reading leave requests, balances, or reasons. The displayed status does not represent verified attendance.

## Employee profile work tabs

Profile access grants no extra task or workspace access. The shared source queries only return records readable by the signed-in viewer and cache profile results by viewer and employee. Private task details, leave, and actual effort are excluded from the work lists.

## Employee schedule and accomplishments

Profile schedule queries use the viewer's existing rights to events, invitation rows, and assignments. Accomplishments require the employee account or reports access, and the report source function still checks access to each underlying record. The profile view omits draft contents and reviewer notes.

## Employee leave history

The employee can view their own history, and users with leave approval rights can view authorized employee histories. A Supervising Administrative Officer with cancellation-only access receives only requests awaiting cancellation confirmation. The summary query omits private reasons, supporting documents, and balances, and existing leave row policies still apply.

## Employee training and certificates

Employees can read and maintain their own training and certificate records. Directory editors can read and maintain records for active employees. The write function rejects stale edits and logs changes. Records store certificate metadata. File storage remains subject to the office attachment and retention decisions.

## Employee activity history

The timeline checks current task, workspace, and calendar access on every query. Profile and training change summaries are visible only to the employee or directory editors. The projection excludes private notes, leave events, messages, account and security events, and raw audit details.

## Leave overlap warnings

The employee and authorized leave reviewers can check overlaps. The RPC returns dates, times and status, with reasons and balances omitted. The existing submission and approval permissions remain in force. Overlap confirmation is advisory and does not enforce a database exclusion rule.

## Leave credit ledger

The employee and users with leave approval permission can read authorized credit history. Clients cannot write ledger rows directly. Existing balance and request routines record ledger entries only when credits change. Reasons and supporting documents stay in the Leave workflow and are excluded from the ledger.

## Leave type policies

Users with leave approval permissions can configure leave type policies. Active staff can read policy settings. The server validates employee classification, hourly allowance, required credit, and current policy when processing requests. Existing approval and credit ledger permissions continue to apply.

## Printable leave summaries

The management summary is available to users with leave approval permission and uses existing leave request row policies. The report projection omits reasons, balances, and supporting documents. Supervisors with only cancellation scope continue to use the scoped review queue.

## Audit engagement phases

System administrators can edit the phase catalog. Phase assignment requires current engagement membership, engagement creation permission, and the lead or creator role. Revision checks reject stale changes. Current engagement members can read phase history through its scoped RPC.

## Audit engagement milestones

Current engagement members can read milestones. The lead or creator with engagement creation permission can edit them. Writes are audited and checked against the original version. The calendar reuses the same visibility rules and links to the authorized engagement.

## Audit team workload

The workload query joins task assignments to their source tasks under existing row-level policies. Engagement membership and task visibility govern the counts and drill-downs. Removed members lose access on subsequent reads. The task dialog checks source-task access separately.

## Accomplishment report submission

Only a ready session can submit its own report. The database verifies the current draft revision in the same update that records submission. Direct edits remain restricted. The save operation permits owner edits in Draft and Returned for revision.

## Accomplishment report review queue

The owner can assign an active, eligible reviewer other than themselves while the report is Submitted. Reports permission and the explicit assignment are both required to read or start review on another employee's report. Reassignment and permission revocation remove reviewer access on subsequent reads. Starting review locks the assignment, checks the current revision, and preserves the saved content.

## Accomplishment report revisions

An assigned reviewer with Reports permission can return the current Under review revision with a nonblank note. Returned text and feedback stay owner-only until resubmission. Saving and resubmitting check the owner and current revision, and resubmission restores the assigned reviewer's access.

## Accomplishment report approval

Approval requires the current Under review revision, an assigned reviewer, and active Reports permission. Approval preserves report content and closes the workflow. Approved reports remain readable by the owner and assigned reviewer under existing session and permission checks.

## Accomplishment report workflow history

History reads inherit the parent report's row-level access. The database records actions, names, revisions, and timestamps without copying report text or revision notes. Clients cannot add or edit events. Report removal cascades to its history.

## Accomplishment review notifications

Only the intended recipient can read the notification. Titles omit employee names, report contents, and feedback. Following a link uses the existing owner or assigned-reviewer row policy. Old reviewer links cannot reopen a report when it is returned or reassigned.

## Office Simulator employee actions

The upcoming work preview uses the same calendar, invitation, and task queries as the employee schedule. Existing row policies apply to all records. The Message shortcut opens the existing composer with the linked colleague selected.

## Inventory stock movement accountability

Ready authenticated staff can view/export stock movements, consistent with inventory read access. Only staff with `directory:edit` can record transactions. The server derives the actor from the authenticated session and validates active recipients, supply classification, quantities, dates, and reasons. Each movement and balance update commits or rolls back together. A row lock and expected timestamp protect concurrent changes. Clients cannot insert, edit or delete ledger entries through the API. The legacy direct-quantity API is blocked, while unchanged-quantity metadata edits remain supported. Only the existing explicit superadmin inventory/all reset removes ledger history. Source/recipient/actor/category/item snapshots survive ordinary record deletion.

## Equipment condition and maintenance

Ready authenticated staff can read equipment history under the same access as the inventory directory. `directory:edit` is required to record inspections or completed maintenance. The server validates active equipment, condition, notes, dates, and expected version while locking the equipment row; condition/date updates and history commit atomically. The actor is derived from the authenticated session. Registration and return triggers also capture history. There are no client insert/update/delete policies on the history table. Snapshot names/IDs intentionally survive source deletion; only explicit superadmin Inventory/All reset clears the history. Returned units are read-only for maintenance.

## Equipment report exports

Equipment reports retain existing ready-staff inventory and equipment-history read permissions. The report adds no security-definer function or broader database access. Export waits for all required current inventory/employee reads and complete history results, and is disabled on read failure or invalid date ranges. CSV export uses the shared formula-escaping helper, corrected to handle formula-like cells containing newlines. Condition, notes, actor, serial and source-item history snapshots remain immutable through the normal API.

## Monthly supply reporting

Ready staff can preview/export supply summaries using existing inventory and movement read policies. The feature is read-only and introduces no broader permission or write endpoint. Exports wait for complete current-data and monthly-ledger reads; error, invalid-month and empty-result states cannot download misleading partial reports. Existing CSV formula escaping is retained. User-selected past months affect recorded transactions, not current stock/threshold snapshots.

## Employee issuance reporting

The employee-issuance report introduces no write API or additional database privileges. Ready staff use existing inventory-ledger read policies for preview/CSV, including issues to other employees as already visible in Stock history. Signed-out users cannot read the ledger. Recipient/category filters use stable snapshot IDs; current directory changes do not change historical names. CSV download is disabled until complete successful reads and a valid range produce matching records. The existing formula-safe CSV helper is reused.

## Inventory acceptance safeguards

The local production acceptance runner tests the existing read/edit/reset role matrix, including inactive and gated accounts, direct table-write restrictions, and all reset authorization/confirmation guards. Reset probes always roll back. System admin/superadmin sessions created by QA sign out locally; a separate control session verifies that other root sessions remain valid. Hosted credentials and service-role secrets are not passed to the browser build: the preview uses only the local public API URL/key. No production reset or new permission is introduced.

## Hosted inventory smoke safeguards

The hosted smoke requires explicit approved app/Supabase origins and credentials supplied through the process environment. No credentials are embedded in test source. Page routing allows only reads to those origins, a single username login, and three named read RPCs; business mutations, account changes and resets are blocked. Authenticated schema probes are fixed GET requests. CSV contents remain in memory and are not logged or copied into the workspace. Cleanup explicitly logs out only the newly created Auth session with `scope=local`; existing user sessions are not globally revoked. This does not broaden app permissions or verify every hosted role.

## Knowledge Repository

The separate private cias-knowledge bucket admits only reserved owner upload paths. Only published, unarchived files can be downloaded by ready employees; pending file reads belong to the uploader. Published files cannot be replaced or deleted through employee Storage permissions. File publication and pending storage changes serialize on the same metadata row. Ready staff acknowledge only themselves, once, using a server timestamp; direct receipt writes are revoked. Authors and notices managers can archive/restore, retaining receipts and content. The acknowledgment count uses current active employees, with historical inactive receipts separately listed. Existing cias-private attachments remain disabled. See KNOWLEDGE_REPOSITORY.md.
