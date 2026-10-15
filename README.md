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

The production workspace is provisioned in Supabase with member-only access. Administrators manage accounts and roles under **Workspace access** and can assign Administrator, Editor, or View only. Editors can update reports, providers, titles, revenues, and payment records, but cannot open Workspace access or manage accounts. View-only reviewers can inspect and export data. These permissions are enforced by both the interface and database save function. An administrator can create an account with a password from Workspace access. Applied schema migrations are tracked in `supabase/migrations/`; `supabase/schema.sql` documents the schema. Browser-safe environment values are configured in Vercel. Custom SMTP is not configured, so password recovery requires an administrator-generated setup link.

## Data protection

Reports, workbook extracts, workspace backups, credentials, screenshots and local tools are excluded from version control. Repository privacy protects source access; hosted application access is enforced separately by Supabase authentication and row-level policies.

Production bundles use empty seed placeholders. Authenticated users load a shared workspace from Supabase. Revision checks reject stale writes instead of overwriting another session. Failed saves require backing up unsaved changes before reloading. Workbook history is loaded separately from protected database storage.

The original prototype remains locally for reference and is excluded from this repository. The active app starts at `src/main.tsx` and `src/SettlementApp.tsx`.

## Monthly Workflow & Operations

The navigation is organized into 3 sequential workflow groups:

1. **Monthly Workflow**:
   - `1. Uploaded reports`: Upload consumption CSVs; deduplicate and validate row integrity.
   - `2. Monthly revenues`: Set actual distributable monthly pool (KES); confirm monthly completeness.
   - `3. Reconciliation`: Reconcile unassigned titles to providers and manage aliases.
   - `4. Provider reports`: Filter by period/provider, review allocations, and export CSV/PDF.
   - `5. Saved statements`: Freeze reviewed statements with SHA-256 input digests.
   - `6. Provider payments`: Track disbursement status, record payment references and balances.
   - `7. Monthly close`: 5-step operational checklist gating monthly close status.

2. **Reports & Analytics**:
   - `Executive Overview`: Quick metrics, active workflow steps, and unassigned title warnings.
   - `Performance Analytics`: Period-over-period view trends, qualification rates, and title comparisons.
   - `Revenue Summaries`: Combined summaries bridging historical actuals and new upload workflows.
   - `Workbook Actuals`: Immutable historical financial actuals (July 2021 – August 2026).

3. **Workspace Admin**:
   - `Providers & Titles`: Provider catalog, contract revenue shares (%), and alias mapping.
   - `Workspace Access`: Cloud RBAC management (Administrator, Editor, View-only).

Allocation uses uploaded qualified views across the entire calendar month to distribute the full pool. Unassigned content remains in the denominator. Provider and date filters never redistribute that pool. Integer-cent apportionment (Hare-Niemeyer largest-remainder method) keeps totals exact to the cent. Missing revenue does not prevent view-based analytics.

## Performance Engineering

- **Partitioned Staleness Checking (`statementIsStale`)**: Replaced deep recursive JSON serialization with fast reference equality and hierarchical checks (`monthlyPools` -> `providers` -> `titles` -> `reports`), eliminating tens of megabytes of redundant JSON allocations per render.
- **WeakMap Record Memoization (`uniqueRecords`)**: Pre-deduplicated consumption records are cached by report array reference, avoiding repeated $O(N)$ stringification loops across monthly checklist iterations.
- **Decorated Schwartzian Sort (`getSortedUniqueRecords`)**: Pre-computes record keys and signatures once ($O(N)$) before sorting instead of re-stringifying inside the comparator ($O(N \log N)$), speeding up sort operations by >10x.
- **Sticky Table Columns & Headers**: Responsive CSS (`position: sticky`) keeps table headers and primary entity columns visible during vertical and horizontal scrolling across wide data tables.

## Verification

```sh
bun test
# or
pnpm test
```

43 automated tests verify exact financial apportionment, workbook history isolation, provider lifecycle actions, performance comparisons, statement staleness invariants, date boundary math, and CSV injection prevention.

## Architecture

- `src/types/settlement.ts`: Unified domain types (`VideoRecord`, `SettlementWorkspace`, etc.).
- `src/utils/`: Centralized domain foundations:
  - `dateUtils.ts`: Safe ISO date math, month ranges, and display formatters.
  - `formatters.ts`: Strict currency (`money`, `formatMoney`, `centsToDecimal`) and number formatting.
  - `csv.ts`: RFC 4180 CSV builder with formula injection (`=+@-`) protection.
- `src/services/settlementEngine.ts`: Monthly allocation, deduplication and paid overlap checks.
- `src/services/settlementValidation.ts`: Workspace integrity and frozen-input validation.
- `src/services/settlementStorage.ts`: Local/cloud storage routing with IndexedDB backup fallback.
- `src/services/cloudStorage.ts`: Authenticated load and revision-checked save.
- `src/services/performanceAnalytics.ts`: Provider and title comparative performance analytics.
- `src/components/settlement/`: Decompressed, typed, accessible operational UI modules.
- `supabase/schema.sql`: Membership, RLS policies, immutable backups and statement protections.
- `archive/legacy-prototype/`: Isolated legacy prototype and sample files.
