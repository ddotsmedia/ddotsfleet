# SRS fine-tuning log (v1.1 -> v1.2 working baseline)

Source: FleetOS_SRS_v1.1.docx (15 Oct 2026). Source kept unchanged; deltas below are binding for implementation.

1. Task list numbering fixed: TASK 01–12 (source auto-numbered 13–24).
2. Auth gaps closed: add POST /api/v1/auth/login, POST /api/v1/auth/mfa/verify, POST /api/v1/auth/invitations/accept.
3. Missing list/read endpoints added: GET /api/v1/drivers/:id, GET/POST /api/v1/documents, GET/POST /api/v1/maintenance/work-orders, GET /api/v1/shifts, GET /api/v1/checkouts, GET /api/v1/trips, GET /api/v1/approvals. All list endpoints use cursor pagination.
4. Idempotency keys (header `Idempotency-Key`) required on: POST shifts/events, checkouts, trips, jobs/:id/events, expenses, webhooks, PWA sync.
5. Money precision: unit prices and fuel rates use NUMERIC(18,3); totals/tax NUMERIC(18,2). Currency default AED; VAT 5% configurable per tenant.
6. Inspections: S27 (P1 list) is merged into S50 (P0). P0 scope is S50 only.
7. Timezone: tenant timezone default Asia/Dubai; all storage UTC TIMESTAMPTZ.
8. Tooling baseline fixed: pnpm workspaces, Node 26, TypeScript strict, ESLint flat config, Prettier, NestJS 10, Next.js 14 (App Router), Prisma, Jest, Playwright.
9. Task 01 acceptance: pnpm install, lint, typecheck, unit tests, Docker compose up, /health/live and /health/ready return 200 on api and web, CI green.
10. Each task ships code + migration + tests + README note; no cross-module refactor in a single task.
11. Open decisions (section 18) remain open; none blocks Task 01–02.

## Expenses ledger (Task 12 gap)
- `POST/GET /api/v1/tenants/:tenantId/expenses` and `GET .../expenses/:id`. Idempotent on `clientRef` (replay returns the stored entry). Fuel entries require `litres` and `unitPrice`. Drivers may record only for trips or jobs they run.

## Task 09 follow-ups
- `POST /api/v1/internal/scan-results` (shared secret `SCANNER_TOKEN`, 32+ chars, header `X-Scanner-Token`): records the malware verdict once. Keep it off the public proxy.
- Renewal cycle runs for all active tenants on an interval when `RENEWAL_SCHEDULER_ENABLED=true` (`RENEWAL_SCHEDULER_INTERVAL_MS`, default 6h). Scheduler runs have no audit actor; the renewal and reminder rows are the record.

## Shared login limiter (Redis)
- Login lockout (10 failures per email per 15 min) is stored in Redis when `REDIS_URL` is set, so it holds across API replicas. Without `REDIS_URL` it uses the in-process store. If Redis is unreachable the limiter fails open and logs a warning.

## Members cursor pagination
- `GET /api/v1/tenants/:tenantId/members` now returns `{ items, nextCursor }` (cursor = membership id, `limit` default 50, max 100). Breaking change for the old bare-array response; no in-repo consumer.

## Exports (CSV, XLSX, PDF)
- `GET /api/v1/tenants/:tenantId/exports/expenses?format=csv|xlsx|pdf` (expense:read; same filters as the expense list). `GET .../exports/vehicles?format=csv|xlsx` (vehicle:read). Up to 5,000 rows; larger requests return 422 `export_too_large`. Each export is audited. CSV and XLSX cells starting with `= + - @` are prefixed with an apostrophe. PDF uses a built-in Latin font, so non-Latin text needs an embedded font first.
