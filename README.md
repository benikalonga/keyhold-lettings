# Keyhold

**Offline-first residential lettings management.** Letting agents see every unit on an
**occupancy board**, start tenancies with **capped deposits**, run the monthly **rent roll**, receive
payments that are allocated **oldest-first**, and charge **late fees** automatically. Managers schedule
**capped rent increases**, recharge tenant-caused **repairs**, and settle the **deposit at move-out**
with itemised deductions. It keeps working on a tablet during viewings and inspections with no signal.

![stack](https://img.shields.io/badge/stack-TypeScript%20·%20React%20·%20Node.js%20·%20MariaDB-b4532a)
![offline](https://img.shields.io/badge/offline--first-PWA-e9a23b)
![license](https://img.shields.io/badge/license-MIT-blue)

## Features

### Occupancy board
* Unit tiles: vacant (dashed), let (green edge) or in arrears (red edge, amount shown).
* Let a vacant unit: tenant code, start date, term in months, rent, due day and deposit. The deposit is
  **capped at two months' rent**; overlapping tenancies on the same unit are refused.

### Rent ledger
* **Rent run** per month: one rent charge per active tenancy and month (idempotent), due on the tenancy's
  due day clamped to the month length (31 → 28/29/30).
* The same run adds a **late fee** (5 % of the overdue rent, capped) on rent still unpaid 5 days after its due date.
* **Payments** settle the oldest charges first; overpayments stay as credit and are applied to the next charges.
* **Rent increase** (`MANAGER`): at most +5 %, once every 12 months, with a future effective date.

### Repairs
* Report repairs by unit with a category and priority: emergency (1 day), urgent (3 days) or routine (14 days).
* Overdue repairs are flagged. Completing a repair records the contractor code and cost; a tenant-caused
  repair is **recharged** to the active tenancy.

### Move-out
* Itemised deductions (cleaning, damage, rent arrears, keys, utilities) with arrears pre-filled from the ledger.
* Live preview: refund or **shortfall** still owed by the tenant. Arrears taken from the deposit settle the oldest charges.

### Reports (online)
* `GET /api/reports/rent-roll`: units, let units, rent roll and arrears per portfolio.

## Roles and scope

| Role | Can |
| --- | --- |
| `AGENT` | start tenancies, run rent, receive payments, log and complete repairs |
| `MANAGER` | rent increases, move-out settlements |

The device **sync scope** is a list of portfolio codes (`PF_01`). Units are codes (`U_101`), tenants are
codes (`TENANT_0042`): no addresses, names or phone numbers are stored.

## Domain commands

| Command | Rules enforced server-side |
| --- | --- |
| `tenancy.start` | `AGENT`, unit in scope, deposit ≤ 2 months, no overlapping tenancy |
| `rent.run` | `AGENT`, one rent charge per tenancy and month, late fees after the grace period, credit applied |
| `payment.receive` | not in the future, oldest-first allocation, remainder to credit |
| `rent.increase` | `MANAGER`, future date, ≤ +5 %, ≥ 12 months since the last change |
| `repair.log` / `repair.complete` | unit in scope, target date from priority, recharge needs an active tenancy |
| `moveout.settle` | `MANAGER`, active tenancy, arrears deduction ≤ what is owed, refund / shortfall |

## Data model (MariaDB)

| Table | Purpose |
| --- | --- |
| `units` | unit code, portfolio, bedrooms, asking rent |
| `tenancies` | tenant code, term, rent, last rent change, deposit, due day, credit, status |
| `charges` | rent, late-fee and repair charges with amount paid |
| `rent_payments` | received payments and their allocation (JSON) |
| `repairs` | repair requests, target dates, contractor, cost, tenant-caused flag |
| `deposit_settlements` | move-out deductions, refund and shortfall |
| `sync_mutations`, `sync_change_log` | exactly-once command log and the change feed devices pull |

## Architecture

```
apps/
  web/      React 18 + Vite PWA (TypeScript). Dexie (IndexedDB) holds every synced row and the outbox.
  server/   Node.js 20 + Express API (TypeScript). MariaDB through the official `mariadb` driver.
packages/
  shared/   Domain rules, validation schemas (zod) and money helpers used by both sides, with unit tests.
```

### Offline-first sync

1. **Every write is a command.** The app never edits server rows directly. It writes an optimistic
   local row (flagged *pending sync*) and appends a command with a client-generated `mutationId` to an
   IndexedDB **outbox**, in the same local transaction.
2. **Push.** When the device is online the outbox is sent in order to `POST /api/sync/push`. Each
   command runs in its own MariaDB transaction and is recorded in `sync_mutations`, so a replayed
   command returns its first result: commands are applied **exactly once**.
3. **Validate on the server.** Business rules are enforced against authoritative data. A broken rule
   rejects the command; the device shows it under *Sync issues* where it can be retried or discarded
   (discarding also removes the optimistic row).
4. **Pull.** Applied commands append row snapshots to `sync_change_log`. Devices pull them incrementally
   by sequence number (`GET /api/sync/pull?since=`), filtered by the device's **sync scope**.
5. **Background loop.** Sync runs on start, when the network returns, when the app becomes visible and
   every 15 seconds, with exponential back-off on failure. The service worker caches the app shell only;
   API data never goes through the HTTP cache.

Reports marked *online* in the app are computed by the server and need a connection; every other
screen reads IndexedDB and works offline.

## Getting started

Requirements: **Node.js 20.11+** and **MariaDB 10.6+** running locally or on your network. No Docker needed.

```bash
npm install
cp apps/server/.env.example apps/server/.env   # then replace every CAPITALISED placeholder
npm run db:migrate                              # creates the database and applies migrations/
npm run db:seed                                 # optional demo reference data (codes only)
npm run dev                                     # API on :4000, PWA on :5173 (proxied /api)
```

Open `http://localhost:5173`, then use **Settings** to choose the operator code, roles and sync scope
of this device. Install the app from the browser menu to use it as a standalone PWA.

| Script | What it does |
| --- | --- |
| `npm run dev` | API (tsx watch) and web (Vite) together |
| `npm run build` | Production build of the API (`apps/server/dist`) and the PWA (`apps/web/dist`) |
| `npm run typecheck` | Strict TypeScript check of every workspace |
| `npm test` | Unit tests of the shared domain rules (Vitest) |
| `npm run db:migrate` / `db:seed` | Apply SQL migrations / load demo reference data |

## Configuration

All configuration lives in `apps/server/.env` (see `.env.example`). Every value in the example is a
`CAPITALISED_PLACEHOLDER`; nothing real is committed.

| Variable | Meaning |
| --- | --- |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | MariaDB connection |
| `CORS_ORIGIN` | Comma separated list of allowed browser origins |
| `ORG_NAME`, `ORG_CONTACT` | Placeholders printed on documents |

## Security and privacy

* **No personal data.** People, sites and counterparties are identified by opaque codes
  (`USER_001`, `SITE_001`…). Names, addresses, phone numbers and e-mails are deliberately not modelled;
  labels in the seed are `CAPITALISED_PLACEHOLDERS`.
* **No passwords or API keys.** The API expects an identity-aware proxy (OIDC, mTLS…) in front of it
  that injects verified `X-Actor-Id`, `X-Actor-Roles` and `X-Sync-Scope` headers. The headers set by the
  Settings screen are for local development only. Never expose the API directly.
* Every command is validated with zod and by server-side rules, runs in a transaction, and is
  audit-logged with actor, device and result in `sync_mutations`.

## License

[MIT](LICENSE): free to use, modify and distribute.
