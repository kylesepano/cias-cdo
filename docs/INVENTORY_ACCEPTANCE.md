# Inventory acceptance and deployment readiness

Status on December 22, 2026: **local production-build acceptance passed; hosted release verification is pending**. This is an inventory acceptance result, not certification of every CIAS module or the hosted deployment.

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

## Deployment steps still required

1. Confirm the intended hosted Supabase project and review its applied/pending migrations. Apply all required pending migrations in order through 077 before deploying this frontend. Do not seed or reset hosted data as part of deployment.
2. Confirm Vercel's build environment uses the hosted `VITE_SUPABASE_URL` and the matching public `VITE_SUPABASE_ANON_KEY` or `VITE_SUPABASE_PUBLISHABLE_KEY`. Server service-role credentials must stay out of frontend variables. No new variables are introduced by this milestone.
3. Preserve the existing SPA rewrite in `vercel.json` and deploy the frontend after database migrations. Confirm the existing `accounts` Edge Function and its account configuration are deployed; the inventory gate does not deploy or test that function's username sign-in flow.
4. On the hosted app, use an approved test identity to verify username sign-in, refreshing `/inventory`, inventory read versus edit permissions, existing records and selected-filter exports. If an approved staging space is available, verify a controlled receipt/issue/correction, equipment inspection/return and report refresh there. Remove only the identified test fixtures afterward.
5. Check Inventory/All reset dialog descriptions and cancellation only. Do not exercise actual hosted reset scopes as a smoke test.

## Limits and next milestone

Hosted schema/configuration, username resolution through the Edge Function, deployed sign-in, Vercel routing and real office data remain unverified by this local gate. No hosted database was migrated, reset or populated during this milestone.

The next incomplete milestone is **authenticated hosted inventory smoke verification after the Supabase migrations and frontend deployment**. Actual purchasing approvals, reminders, forecasts and historical stock reconstruction remain outside the delivered inventory scope.
