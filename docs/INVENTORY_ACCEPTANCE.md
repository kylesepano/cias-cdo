# Inventory acceptance and deployment readiness

Status on December 22, 2026: **local production acceptance and authenticated hosted read-only inventory checks passed**. Five hosted CSV reports were verified. The employee-issuance CSV was empty even across all recorded dates, so its hosted download remains unverified. Hosted transaction workflows and additional account roles remain pending; this is not certification of every CIAS module.

## Repeatable local gate

Run `npm run test:inventory:acceptance`.

Prerequisites: dependencies installed, Docker/local Supabase running, migrations through `202611190077_equipment_maintenance.sql` applied, Edge installed (or set `CIAS_BROWSER_CHANNEL`), and active provisioned local admin/superadmin accounts. The local database must include those roles; the gate does not change existing account roles or passwords.

The command type-checks, runs the 15 unit tests, builds to a generated temporary directory and starts a loopback production preview. It runs these suites sequentially against that build:

| Suite | Coverage |
| --- | --- |
| `inventory-acceptance` | Role matrix, direct-write restrictions, all reset scopes and cancellation UI |
| `inventory-movements` | Opening/receipt/issue/correction persistence, negative-stock/stale/concurrent guards, ledger retention, history CSV |
| `equipment-maintenance` | Condition/inspection/service dates, stale/concurrent guards, due queue, assignment preservation and returned history |
| `equipment-reports` | Equipment register and maintenance-history filters, all-page CSV, retained snapshots and failure guards |
| `supply-summary` | Two transaction months, exact decimal consumption, category/unit separation and current-stock reorder comparisons |
| `supply-issuance` | Recipient/category/date/purpose filters, snapshot retention and complete issuance CSV |

Browser suites cover responsive layouts and dark mode. Temporary accounts and inventory records are cleaned up. The preview/build directory is closed and removed after the run. A separate superadmin control session verifies that test cleanup does not revoke unrelated sessions. Existing root/admin test sessions sign out with local scope only.

The runner refuses hosted Supabase via the existing local-config check. Do not repoint these fixture/reset tests at a hosted database. A separate dev server is unnecessary: the runner supplies its own local production preview URL.

## Role acceptance

| Account state | Inventory/history read | Stock/maintenance write | Reset |
| --- | --- | --- | --- |
| Ready employee | Yes | No | No |
| Ready employee with `directory:edit` | Yes | Yes | No |
| Ready system admin | Yes | Yes | No |
| Ready superadmin | Yes | Yes | Explicit confirmed scope only |
| Inactive or first-sign-in-gated fixture | No | No | No |
| Anonymous | No | No | No |

Ready roles cannot directly update stock quantities or alter/delete ledger entries through normal table APIs. The UI hides creation controls from read-only staff and exposes reset controls to the superadmin only.

## Reset acceptance

All reset probes run inside PostgreSQL transactions that explicitly roll back. Even permission-denial probes roll back if an unexpected reset were allowed. No UI reset is submitted: the test checks the typed confirmation and cancels.

| Scope | Checked effect inside rollback |
| --- | --- |
| Inventory | Categories, items, equipment, stock/issuance ledger and equipment history cleared; leave/calendar preserved |
| Leave | Leave records/credits cleared; linked leave calendar entries removed; ordinary calendar events and inventory preserved |
| Calendar | Ordinary saved calendar events cleared; managed leave entries, leave records and inventory preserved |
| All | Inventory histories, inventory, leave and calendar cleared; accounts, employee directory, office settings and type/category configuration preserved |

Each successful reset must add its audit event. Wrong confirmation is rejected. Non-superadmin roles are denied every scope. These checks verify inventory boundaries and reset behavior using local data; they do not replace the independent end-to-end tests of other modules.

## Fixes made during review

- The stock regression runner previously signed out the actual local superadmin globally. It now signs out only its generated session, including on test failure. The production acceptance runner checks session preservation after each suite.
- Inventory and All-data reset confirmations now explicitly disclose deletion of stock/issuance and equipment maintenance history, matching the existing reset implementation. No reset behavior or database schema changed.

## Deployment maintenance and remaining verification

1. Authenticated reads succeeded for inventory columns/tables required through migration 077. The migration-history table itself was not inspected. Review the intended project and applied/pending migrations before future deployments; no migration is added by this smoke-test milestone. Do not seed or reset hosted data as part of deployment.
2. Confirm Vercel's build environment uses the hosted `VITE_SUPABASE_URL` and the matching public `VITE_SUPABASE_ANON_KEY` or `VITE_SUPABASE_PUBLISHABLE_KEY`. Server service-role credentials must stay out of frontend variables. No new variables are introduced by this milestone.
3. Preserve the existing SPA rewrite in `vercel.json` and deploy the frontend after database migrations. Confirm the existing `accounts` Edge Function and its account configuration are deployed; the inventory gate does not deploy or test that function's username sign-in flow.
4. On the hosted app, use an approved test identity to verify username sign-in, refreshing `/inventory`, inventory read versus edit permissions, existing records and selected-filter exports. If an approved staging space is available, verify a controlled receipt/issue/correction, equipment inspection/return and report refresh there. Remove only the identified test fixtures afterward.
5. Check Inventory/All reset dialog descriptions and cancellation only. Do not exercise actual hosted reset scopes as a smoke test.

## Hosted read-only check ? December 22, 2026

Verified the user-supplied app at `https://cias-cdo.vercel.app` against `https://nhemwaqdybzhzekydjtm.supabase.co` using the previously supplied staff login. No credentials or downloaded office records are stored in this guide.

| Check | Observed result |
| --- | --- |
| Signed-out `/inventory` deep link and account-service CORS | Passed |
| Actual username/password sign-in | Passed |
| Authenticated inventory columns/history reads | Passed |
| Refreshing `/inventory` restores the session | Passed |
| Creation controls agree with the tested account's system role/capabilities | Passed |
| Stock history CSV | Passed |
| Equipment register CSV | Passed |
| Equipment maintenance-history CSV | Passed |
| Monthly consumption CSV | Passed |
| Reorder-planning CSV | Passed |
| Employee issuance CSV | Empty for the default period and all recorded dates; disabled export verified, actual download unverified |
| Desktop/tablet/mobile widths and theme toggle | Passed |
| Test-session cleanup with local logout | Passed |

No hosted categories, supplies, issues, maintenance entries or reset records were created or changed. Normal authentication/session activity is inherent to sign-in and scoped logout. Report content was parsed in memory without logging records or saving CSV copies to the workspace.

## Repeat the hosted smoke

Use `npm run test:inventory:hosted` with `CIAS_STAGING_APP_URL`, `CIAS_STAGING_SUPABASE_URL`, `CIAS_STAGING_USERNAME` and `CIAS_STAGING_PASSWORD` set in the process environment for the explicitly approved account/origins. No username/password is hard-coded. Use `-- --preflight` to check only the signed-out deep link and CORS without credentials. These are test-runner variables, not new Vercel runtime settings.

The browser allows reads only to the two configured origins, one login request per execution, and the three named public-information/calendar/directory read RPCs. Business writes, reset RPCs, other account actions and browser logout requests are blocked. Cleanup uses a single explicitly constructed local-scope Auth logout. The runner never invokes the fixture/reset suites against hosted data. A disabled CSV is accepted as empty only when the UI actually shows an empty state; nonempty tables must enable the export. Returned CSVs must parse and include their required columns. Empty reports are explicitly reported as unverified downloads.

## Limits and next milestone

Only the supplied account's hosted role was checked; the full role matrix was verified locally. Hosted stock/maintenance writes, receipt/issue/correction persistence, actual employee-issuance CSV and other CIAS modules are not claimed verified by this read-only run. No hosted migration, reset or test fixtures were performed.

The next incomplete milestone is **controlled staging transaction/role validation, including an actual employee issue and its CSV**. Use an approved test identity and a confirmed staging database or explicitly authorized isolated test records; the read-only smoke runner intentionally cannot create them. Purchasing approvals, reminders, forecasts and historical stock reconstruction remain outside the delivered scope.
