# CIAS

CIAS is a private office workspace for City Internal Audit Services, Cagayan de Oro. It uses React, Vite, TypeScript, Tailwind, shadcn-style components, Supabase Auth, PostgreSQL, Realtime, and FullCalendar. The office calendar uses Asia/Manila.

## Run locally

Use Node.js 24, npm, and Docker Desktop or Docker Engine 28 or later. Start Docker, then run:

```shell
npm ci
npm run supabase:start
npm run dev
```

Open [CIAS on this computer](http://127.0.0.1:5173). On startup Supabase applies pending migrations. The startup script verifies that the API and PostgreSQL are bound to loopback and writes the public frontend settings to the ignored `.env.local` file. The ports are 5173 for Vite, 56321 for the API, and 56322 for PostgreSQL. If the stack is already running and you add a migration, use `npm run supabase:migrate`. To stop the stack while retaining local records, run `npx --yes supabase@2.122.1 stop`. [Docker port publishing](https://docs.docker.com/engine/network/port-publishing/)

### Bootstrap and staff provisioning

The local workspace has an ignored roster at `scripts/roster.local`. In a fresh database, a trusted operator provisions it from a terminal. The script creates confirmed internal Auth identities and associated profiles. It creates the Superadmin first, skips existing profiles on subsequent runs, and preserves their passwords and roles.

```powershell
$ciasStatus = npx --yes supabase@2.122.1 status -o json | ConvertFrom-Json
$env:SUPABASE_URL = $ciasStatus.API_URL
$env:SUPABASE_SERVICE_ROLE_KEY = $ciasStatus.SERVICE_ROLE_KEY
$env:CIAS_ROSTER_FILE = 'scripts/roster.local'
$env:CIAS_TEMP_PASSWORD = Read-Host 'Enter the local temporary password' -MaskInput
try {
  npm run provision
} finally {
  Remove-Item Env:CIAS_TEMP_PASSWORD, Env:SUPABASE_SERVICE_ROLE_KEY, Env:SUPABASE_URL, Env:CIAS_ROSTER_FILE
}
```

`-MaskInput` is available in PowerShell 7. Use an equivalent masked prompt or an approved secret store if using a different shell. The roster JSON is a list of objects with `username`, `full_name`, `designation`, and `access`. Supported access values are `superadmin`, `head`, `supervisor`, `admin`, `office_admin`, `lead`, and `auditor`. Use dummy personnel for a test or staging project.

The roster can sign in immediately. Staff can change their password from **Settings → Account security**.

| Office assignment                  | System role and capabilities                                                                                   |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Superadmin                         | One active account. Manages accounts and audited settings. Private workspace access still requires membership. |
| Supervising Administrative Officer | Admin slot 1, with leave review.                                                                               |
| Administrative Officer             | Admin slot 2, with leave review.                                                                               |
| CIAS Head                          | Employee with engagement and task creation, task review, leave review, and reports.                            |
| Lead Auditor                       | Employee with engagement and task creation and task review.                                                    |
| Administrative Staff               | Employee with calendar and notice management, directory name updates, and reports.                             |
| Auditor                            | Employee with access to assigned work and shared office features.                                              |

Sign-in uses normalized lowercase usernames in the app and confirmed username-based identities under the reserved `identity.cias.invalid` domain in Supabase. Protected modules require an active profile, a current Auth session, and completion of any required password change. The Admin and Superadmin limits are database-enforced. The Superadmin can provision, deactivate, reactivate, reset passwords, and revoke sessions under Administration. Account recovery is staff-assisted.

In **Administration → Add account**, enter the staff member’s first and last names. CIAS generates the username from the lowercase surname, joins the parts of a compound surname with hyphens, and adds a number if the username is already taken. The account function reads the initial password from the server-side `CIAS_NEW_ACCOUNT_PASSWORD` setting. Set it in `supabase/functions/.env` for local use or in Edge Function Secrets for a hosted project. The password must meet the project's Auth policy.

## Office workflows

- **Projects.** Open a project card to see its activity status and timeline. Several employees can share one activity. Choose any active employee who is independent of the assignment as reviewer, or choose **No review required** so assignees can mark their work complete directly. Selected reviewers join the project team. Project leads and creators can assign active staff directly, which adds them to the team. Team members see activity summaries. Access to activity details follows the existing creator, reviewer, and assignee rules. Audit engagements still restrict activity summaries to staff who can see those tasks.

- **Home page.** Calendar is at `/` and existing `/calendar` links lead there. Office Simulator (`/office-simulator`), Messages (`/messages`), and My Tasks (`/tasks`) have their own pages. Calendar managers can enable **Show on signed-out calendar** on an office event to publish its title and schedule beside staff sign-in. Existing events stay staff-only until published. Clear **Show recurring events** to display only one-time events.
- **Calendar.** Month, week, day and list views share the same bounded recurrence expansion. Office managers can import CSV using the in-app template and review duplicates before submitting. Short months skip dates that do not exist. February 29 birthdays appear in leap years. Editing or cancelling an individual date preserves the rest of the series. Changing a series start or recurrence pattern clears its prior exceptions, responses, and reminders. Reminder delivery uses the `cias-calendar-reminders` PostgreSQL cron job.
- **Leave.** Staff see their available credits by leave type. Leave reviewers can maintain types and employee credits, add or edit requests, and cancel requests while preserving their history. Applications reserve credit immediately and a denial or cancellation returns it. A full leave day uses eight hours for each weekday in the range. Hourly leave uses the time and duration entered for one date. Approved leave appears on the calendar and in the simulator. Reviewers see a dashboard notice for requests they can approve or deny. Reasons remain visible to the requester and authorized reviewers.
- **Tasks and engagements.** Authorized users create engagements, choose members, and assign standalone or engagement tasks. Subtasks support up to eight levels, including the root. An assignee supplies the work completion date when submitting. An independent reviewer approves or returns the work, and CIAS records the approval date separately. Approved tasks appear in the accomplishment period that covers their work completion date. An engagement member must also be the task creator, assignee, or reviewer to see a particular task.
- **Communications.** Direct messages and private groups use persisted message history, cursor pagination, read states and Realtime. Group owners manage their groups. Announcements support acknowledgements and persisted in-app notifications.
- **Directory and reports.** Staff can opt in to sharing only the month and day of their birthday. In **Reports**, choose a reporting period, edit and save your own accomplishment draft, and download Annex A (monthly summary) or Annex B (dated activities) as a Word file. New drafts start with approved tasks you can see. Office CSV reports still require report permissions.
- **Prototype boundaries.** Attachments and document uploads are disabled. The private bucket denies client-side object access. The calendar supports editing one occurrence or the entire series. A split-series operation is outside the current prototype. The starter database contains the ten calendar categories, and the integration tests create and remove their own fixtures. Actual prior calendar records can be imported after the office supplies an approved CSV.

## Set up the shared Office Simulator

1. Open `export-office.html` on the **same origin and browser profile** as the existing standalone simulator. Use the same scheme, hostname, and port. The export page is included in the standalone project's `public` folder and production build. Click **Download office export**.
2. Sign in to CIAS as a Superadmin or a user with calendar management access. Open **Office Simulator**, choose the downloaded JSON under **Office export**, then click **Import**. Import is available while the shared office is empty. The source browser data stays in place. Use **Use supplied layout** to start from the bundled floor plan with an empty roster.
3. Open **Employee links** to review avatars that still need a CIAS employee. Import links unique exact full-name matches automatically. For the rest, select the correct CIAS employee and save. Each link uses the CIAS employee's stable ID and keeps the avatar's appearance and workstation.

Staff can use **My avatar** in the simulator to open their profile. The same link works for every signed-in employee at `/office-simulator?employee=me`. **View avatar** in the Employees directory opens the selected colleague's simulator profile.

Use **Call meeting** when employees are present in the simulation. They sit by the executive table, using nearby chairs first. Avatars marked **Man** fetch spare chairs when available, with other attendees helping if needed. **End meeting** returns the borrowed chairs to the stack. The meeting runs in the current simulator session.

**Attendance date** defaults to today in Philippine time. The simulator uses approved leave, office-wide events in the Calendar's **Holiday** category, and overtime scheduled for linked employees. A calendar manager can assign one overtime shift per employee per date under **Overtime**. Regular-day overtime extends the 5:00 PM workday until the recorded end time. On a holiday, only assigned employees can appear during the recorded overtime hours. Approved leave takes precedence. Use **Preview time** to jump to a specific time and inspect the expected attendance, then resume the repeating 24-hour animation if needed.

Signed-in active staff can view the shared floor plan. Staff with calendar management access can edit it. Shared saves use a version check. If someone saves first, the other editor can reload the current shared office.

## Verify

```shell
npm test
npm run test:simulator
npm run build

npm run test:api
npm run test:browser
npm run test:routes
npm run test:leave:cancellation
npm run test:project:reports
npm run test:announcements
npm run test:audit:workflow
npm run test:messages:responsive
npm run test:simulator:browser
npm run test:reports
```

The API tests require a running local stack and a fresh build. They create temporary fixture accounts, test live Auth, RLS, leave, task review and message delivery, and clean up afterward. The browser test requires the running Vite server and Microsoft Edge. Set `CIAS_BROWSER_CHANNEL=chrome` to use Chrome. Optional `CIAS_TEST_SCREENSHOTS` points to a folder for desktop and mobile screenshots using a dummy account.

The route checks require the local app and local Supabase stack with an active Admin and Superadmin. They use temporary sign-in sessions and remove the temporary employee accounts and project after the run.

The leave cancellation check requires a local Supervising Administrative Officer with leave approval access and an active Vacation Leave type. It uses live leave and calendar data and supplies an isolated avatar fixture to the browser.

The project report check uses temporary manager, assignee and reviewer accounts against the local app and Supabase. It creates and reviews a project activity through the app, then verifies the assignee's saved accomplishment draft.

The announcement check uses temporary publisher, recipient and excluded employee accounts. It verifies targeted publication, notification and dashboard links, acknowledgment, and the publisher's summary against local Supabase.

The standalone audit check uses temporary lead, member and nonmember accounts. It creates an engagement, assigns and reviews a task, and checks milestone links and access in the browser against local Supabase.

The responsive Messages check uses two temporary accounts to verify navigation, sending, searching and conversation actions at 320 px and desktop widths against local Supabase.

The report browser test saves and reopens a private draft and verifies the two Word downloads. Set `CIAS_REPORT_QA_DIR` to retain the generated test documents in a chosen folder.

The simulator browser test requires a local stack with an empty shared office and a running CIAS app. It imports a temporary office through the UI, uses temporary accounts to check access, and removes its fixtures afterward.

Run `npm run test:production` against the running local Supabase stack with the accounts function available and active local Admin and Superadmin accounts. It type-checks, builds into a temporary directory with local Supabase settings, and serves the build on a temporary loopback port. The browser checks cover direct routes and permissions, sign-in and session restoration, the Office Simulator, and both Word exports. The command closes its preview server and removes the temporary build after the checks finish.

`npm run qa:office` exercises the local roster in Edge using forms, menus, and other browser controls. Set `CIAS_QA_PASSWORD` for the test roster. It leaves clearly labeled synthetic data in the two previous full months. `CIAS_QA_PHASE` can select individual checks, such as `calendar,reports`. Verified Word downloads go to the temporary output folder printed after the run.

The operator can run `node tests/local-roster.mjs` with `CIAS_ROSTER_FILE` and `CIAS_TEMP_PASSWORD` set. The test verifies each local account's role and access to the protected calendar.

## Host on approved Supabase and Cloudflare Pages projects

1. Use a dedicated CIAS Supabase project and separate test project. Enable the email/password provider while turning off **Allow new users to sign up** and anonymous sign-ins. Enable email confirmation and configure the password policy and access-token lifetime. The initial password comes from the server-side `CIAS_NEW_ACCOUNT_PASSWORD` secret. Review Auth and gateway rate limits and validate generic login errors against that exact project. The Edge Function additionally limits attempts per normalized username. [Supabase Auth configuration](https://supabase.com/docs/guides/auth/general-configuration)
2. Link the project using the Supabase CLI. Apply the migrations with `supabase db push` and deploy `supabase functions deploy accounts --no-verify-jwt`. Login is a public entry point. Other operations validate the user through GoTrue and check the scoped profile before performing privileged changes. The Supabase runtime supplies its server-side connection settings. Enable and verify pg_cron and Realtime for the migrated tables. Check that the private bucket access policy is present. [Supabase RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
3. Provision the staff roster with `CIAS_ALLOW_REMOTE=approved` and set `CIAS_TEMP_PASSWORD` to the initial password for the roster. A row can use `password_env` to select a different password from the environment. Verify username-only sign-in, revocation, deactivation, and the disabled signup endpoint. Keep roster data and server keys in approved storage. [Supabase production security checklist](https://supabase.com/docs/guides/security/production-checklist)
4. In Cloudflare Pages, connect the private GitHub repository, use `npm run build`, and publish `dist`. Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` or `VITE_SUPABASE_PUBLISHABLE_KEY` for the intended environment. Use a staging Supabase project for previews. Set only the public frontend credentials in Pages. Test direct SPA links and redirects on the deployed address. [Cloudflare Pages build configuration](https://developers.cloudflare.com/pages/configuration/build-configuration/)

### Vercel

Link the CLI to the existing CIAS Supabase project and apply all pending migrations. Deploy the `accounts` Edge Function so the hosted frontend can sign staff in. The simulator uses CIAS Auth and the existing frontend Supabase connection. [Supabase migration workflow](https://supabase.com/docs/guides/local-development/database-migrations)

```powershell
npx supabase@latest login
npx supabase@latest link --project-ref YOUR_PROJECT_REF
npx supabase@latest db push --remote
npx supabase@latest functions deploy accounts --no-verify-jwt
```

For a fresh hosted deployment, provision the private staff roster using the instructions above. For an existing hosted project, the Superadmin can add **Kim Lao** in **Administration → Add account** with the designation **Assistant CIAS Head**, the **Employee** system role, and `task:create`, `task:review`, `engagement:create`, `leave:approve`, and `reports:view`. With Cherrybelle Lao already using `lao`, the next available surname username is `lao2`.

In Vercel, select Vite, set the build command to `npm run build`, and use `dist` as the output directory. Set `VITE_SUPABASE_URL` and either `VITE_SUPABASE_PUBLISHABLE_KEY` or `VITE_SUPABASE_ANON_KEY` to the existing CIAS project. The included `vercel.json` enables direct links to workspace pages. Deploy, then verify sign-in and open `/office-simulator`, `/messages`, and `/tasks` directly in a new tab. [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite)

### Verify a Vercel staging preview

Use a preview connected to a separate staging Supabase project with the CIAS migrations applied, the `accounts` function available, and a dedicated ordinary staff test account. Configure these environment variables in the shell running the check:

| Variable | Value |
| --- | --- |
| `CIAS_STAGING_APP_URL` | Origin of the approved Vercel preview |
| `CIAS_STAGING_SUPABASE_URL` | Origin of the Supabase project configured for that preview |
| `CIAS_STAGING_USERNAME` | Dedicated staging staff username |
| `CIAS_STAGING_PASSWORD` | Dedicated staging staff password, supplied through a local secret store or masked prompt |

Run `npm run test:staging -- --preflight` to check the signed-out deep link, Supabase connection, and accounts CORS using only the two URLs. Run `npm run test:staging` with the dedicated account variables for the signed-in checks. The browser permits requests to the two configured origins. It signs in through the app and checks the Simulator deep link and refresh, then downloads and reads both Word files without saving a report. If Vercel asks for preview access before serving the app, use an approved browser session to perform the same checks manually.

## Operations before an office pilot

- Obtain the LGU IT and privacy approvals required by the specification. Complete the office privacy impact assessment and agree on hosting, access, records retention, incident response, and who can restore or export data. Keep audit evidence and confidential personnel records outside the prototype pending approval.
- Record the owners and review dates for Supabase and Cloudflare plans, quotas, and monitoring. Review provider terms and the plan’s backup and uptime coverage before relying on the service. [Supabase production checklist](https://supabase.com/docs/guides/deployment/going-into-prod)
- Set an approved backup cadence and recovery objectives. Export PostgreSQL data with the supported Supabase database dump workflow over a trusted connection. Encrypt the backup with an office-controlled key, store it in approved off-site storage, and record the date and checksum. Test restoration to an isolated project, including Auth identities, profile roles, RLS, Realtime, cron, and private bucket configuration. Document the restore time and verify that restored sessions cannot be reused. Plan separate private object backups if attachments are later enabled. [Supabase database backup guidance](https://supabase.com/docs/guides/platform/backups)
- Periodically verify the Superadmin recovery procedure and revoke sessions promptly after access changes or a suspected incident. Review audit logs, failed-login rates, cron execution, database use, and Realtime and Edge Function limits.
