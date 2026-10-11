# Baze provider reconciliation

React, TypeScript and Vite workspace for consumption reports, provider ownership, monthly revenues, performance analytics and reviewed provider statements.

## Run and verify

Use Node.js 24 or newer and pnpm.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm dev
pnpm lint
pnpm test
pnpm build
```

A fresh development checkout starts with an empty workspace. On the original workstation, ignored local seed/history files remain available for development. IndexedDB saves are preserved independently of Git.

Production builds always use authenticated cloud mode. Configure the browser-safe values in `.env.example` in Vercel. With missing configuration, the site shows a setup-pending screen. Supabase URL, publishable key and workspace ID are required. Never expose a service-role key or personal access token.

The production workspace is provisioned in Supabase with member-only access. Administrators can provision workspace roles under **Workspace access**. Administrators can change workspace data; view-only reviewers can inspect and export it. Role checks are enforced by the database save function as well as the interface. Provisioning an email does not create an Auth user or send an invitation: an administrator must still generate the one-time setup link in Supabase Authentication. Applied schema migrations are tracked in `supabase/migrations/`; `supabase/schema.sql` documents the schema. Browser-safe environment values are configured in Vercel. Custom SMTP is not configured, so password recovery requires an administrator-generated setup link.

## Data protection

Reports, workbook extracts, workspace backups, credentials, screenshots and local tools are excluded from version control. Repository privacy protects source access; hosted application access is enforced separately by Supabase authentication and row-level policies.

Production bundles use empty seed placeholders. Authenticated users load a shared workspace from Supabase. Revision checks reject stale writes instead of overwriting another session. Failed saves require backing up unsaved changes before reloading. Workbook history is loaded separately from protected database storage.

The original prototype remains locally for reference and is excluded from this repository. The active app starts at `src/main.tsx` and `src/SettlementApp.tsx`.

## Monthly workflow

1. Upload each original consumption CSV and review new, duplicate and conflicting records.
2. Assign unmatched titles to providers, review aliases, and add new providers or titles.
3. Enter actual distributable monthly revenue. Missing revenue remains unknown; zero is a valid value. Confirm report completeness.
4. Select a reporting period and provider. Review allocations and export CSV or PDF.
5. Save a reviewed statement to freeze its source inputs. Record a transaction reference after paying outside the app.
6. Keep workspace backups. Restoring replaces the current workspace; shared cloud restores affect the team.

Allocation uses uploaded qualified views across the entire calendar month to distribute the full pool. Unassigned content remains in the denominator. Provider and date filters never redistribute that pool. Integer-cent apportionment keeps totals exact. Missing revenue does not prevent view-based analytics.

Analytics compare a calendar month with the previous calendar month, or a custom date range with the previous equal-length period. Provider/title filters, weighted qualification rates, unassigned titles and missing coverage remain explicit.

## Verification

`pnpm test` always runs fictional-fixture calculation, deduplication, lifecycle and analytics checks. If the ignored original seed and workbook history are present, it also runs the original-source regression suites. Those private fixtures are intentionally absent from fresh checkouts.

## Implementation

- `src/services/settlementEngine.ts`: monthly allocation, deduplication and paid overlap checks.
- `src/services/settlementValidation.ts`: workspace and frozen-input validation.
- `src/services/settlementStorage.ts`: local/cloud storage routing.
- `src/services/cloudStorage.ts`: authenticated load and revision-checked save.
- `src/services/performanceAnalytics.ts`: provider/title comparisons.
- `src/components/settlement/`: operational screens, analytics and history.
- `supabase/schema.sql`: membership, RLS, snapshots and statement protections.
- `vercel.json`: deployment configuration.
