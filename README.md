# IRONGRID Hardware POS (PWA)

React + Tailwind PWA · FastAPI · PostgreSQL · ERPNext sync worker · Docker.
The original single-file prototype is kept in `legacy/` as the reference for the port.

**Deploying to a live server and setting up ERPNext: see [DEPLOY.md](DEPLOY.md).**

## Run (production-like)
```sh
cp .env.example .env        # then edit secrets
docker compose up --build
```
- App: http://localhost:8080
- API docs: http://localhost:8080/api/docs

## Run (dev, hot reload)
```sh
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```
- Vite: http://localhost:5173 · API: http://localhost:8000/api/docs · Postgres: localhost:5432

If port 8080 is taken, set `WEB_PORT` in `.env` (this machine uses 8088).

## Tests
```sh
docker compose exec api python -m pytest -q
```
Unit tests always run. API tests create, migrate and drop a separate `<db>_test` database,
so they never touch real data. `tests/fixtures/legacy_totals_cases.json` holds outputs of the
legacy JS `calculateTotals()`; the Python port must match them exactly.

Check that migrations match the models: `docker compose exec api alembic check`.

Frontend (from `frontend/`): `npm test` runs the TypeScript totals port against the same legacy fixture.

## API (v1)
Every endpoint except `health` and `auth/login` needs `Authorization: Bearer <token>` from login.
Sales and account payments also need an open shift. First manager: `docker compose exec api python -m app.cli create-user <name> --role manager`.

| Method | Path | Notes |
|---|---|---|
| GET | `/api/v1/health` | DB check |
| POST | `/api/v1/auth/login` | `{username, password}` → token, user, open shift (if any). 5 wrong tries = 5 min lock |
| GET | `/api/v1/auth/me` | User + open shift |
| POST | `/api/v1/shifts/open` · `/shifts/close` | Opening cash count · closing count → expected / counted / over-short |
| GET | `/api/v1/shifts/current` · `/shifts` | Live shift totals · history (manager) |
| POST | `/api/v1/shifts/{id}/close` | Manager closes a shift someone left open |
| GET / POST / PATCH | `/api/v1/users` · `/users/{id}` | Manager: cashier accounts, roles, password reset, disable |
| GET | `/api/v1/items` | `q`, `group`, `in_stock`, `sort` (`name_asc`, `price_asc`, `price_desc`, `stock_asc`) |
| GET | `/api/v1/items/{code}` · `/items/by-barcode/{ean}` | |
| POST / PATCH | `/api/v1/items` · `/items/{code}` | Queues an ERPNext Item sync job |
| GET | `/api/v1/items/next-sku?group=` · `/items/new-barcode` | Auto-SKU / EAN-13 |
| GET | `/api/v1/pos-profiles` · `/item-groups` | Reference data |
| GET / POST | `/api/v1/customers` | List (with credit `balance` / `available_credit`) · register (queues ERPNext Customer) |
| PATCH | `/api/v1/customers/{name}` | Edit contact, terms, `credit_limit` (queues Customer update) |
| GET | `/api/v1/customers/{name}/account` | Balance, unpaid credit invoices, payment history |
| POST | `/api/v1/customers/{name}/payments` | Receive a payment; applied oldest invoice first; queues Payment Entry. Idempotent on `client_uuid` |
| POST | `/api/v1/invoices` | Checkout: server recomputes totals, deducts stock, queues a submitted Sales Invoice (`is_pos` when paid; the `Charge to Account` part stays outstanding). Idempotent on `client_uuid` |
| GET | `/api/v1/invoices/{id}` | Saved invoice |
| GET | `/api/v1/reports/sales?date_from=&date_to=` | Totals, by day, by payment mode, top items, invoices. Defaults to today; max 366 days |
| GET | `/api/v1/reports/credit?date_from=&date_to=&customer=` | Per customer: opening balance, charged, paid, closing balance; every charge and payment |
| GET / PUT | `/api/v1/settings` | API secret is encrypted and never returned |
| POST | `/api/v1/settings/test-connection` | Token login + checks Company / Warehouse / POS Profile exist. Body fields optional (fall back to stored) |
| GET | `/api/v1/sync/jobs` | ERPNext outbox |
| POST | `/api/v1/sync/run` | Push due jobs now (the worker also does this every `WORKER_POLL_SECONDS`) |
| POST | `/api/v1/sync/jobs/{id}/retry` · `/sync/retry-failed` | Requeue failed jobs |

Amounts are stored and returned in base currency (PHP); the client converts for display.

## ERPNext sync
Writes go to the `sync_jobs` outbox in the same transaction as the POS change; the `worker` service pushes them.
- **Demo mode**: jobs are marked synced without calling ERPNext.
- **Live mode**: `Authorization: token <api_key>:<api_secret>` against `<site_url>/api/resource/<DocType>`.
  `python -m app.erpnext.bootstrap` creates the ERPNext records, the API user and its keys (see DEPLOY.md).
- Jobs for the same record go in order. Item create/update fall back to each other (409 → PUT, 404 → POST), so replays are safe.
- Network errors, 429 and 5xx retry with backoff (30s doubling, max 1h, 8 attempts). Validation (417), auth (401/403)
  and other 4xx fail at once and show the ERPNext message in the Sync Queue; fix the cause and press Retry.
- ERPNext is called from the server, so no CORS setup is needed on the Frappe site.

## Customer credit
- A customer with `credit_limit > 0` can pay part or all of a sale with the **Charge to Account** mode. The sale is
  refused if the charged amount is more than `credit_limit - balance`. The walk-in customer is always cash only.
  Credit works in PHP only.
- The charged part stays on the invoice as `outstanding_amount`, due after the customer's terms (NET 30 → 30 days).
- **Receive Payment** (Account button next to the customer) applies money to the oldest unpaid invoices first.
- ERPNext: new customers → `Customer` with `credit_limits`; every sale → submitted `Sales Invoice` (`is_pos` with the
  paid part, or a plain credit invoice when fully charged); payments → submitted `Payment Entry` against those invoices.
  The deposit account comes from the Mode of Payment's default account for the company, so set that in ERPNext.
  Jobs that depend on another record (a sale for a new customer, a payment for an invoice) wait until it has synced.

## Layout
- `backend/` FastAPI app (`app/`), Alembic migrations, ERPNext worker (`app/erpnext/worker.py`)
- `frontend/` Vite + React + TS, Tailwind tokens in `src/index.css` / `tailwind.config.js`, PWA via `vite-plugin-pwa`
- `legacy/` original HTML prototype
