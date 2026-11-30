# Barangay Health Center Resident Profiling and Masterlist System

A three-tier web system that replaces paper forms and spreadsheets for resident profiling and masterlists at the fictional **Barangay Tinago Health Center, Naga City, Camarines Sur**.

> **Privacy.** This system keeps resident health information, which is sensitive personal information under the Data Privacy Act of 2012 (RA 10173). Real resident data lives only in production. Code, tests, seeds, fixtures, and screenshots in this repository use generated data only, and real data must never be loaded into it. Households are read the privacy notice at the first screen of the encode wizard (see [`docs/PRIVACY.md`](docs/PRIVACY.md)). If you suspect a leak, follow [`docs/BREACH_RESPONSE.md`](docs/BREACH_RESPONSE.md).

![Login screen of the Barangay Tinago Health Center system](docs/screenshots/login.png)

## Contents

1. [Features](#1-features)
2. [Architecture](#2-architecture)
3. [Demo accounts and roles](#3-demo-accounts-and-roles)
4. [Quick start (Podman)](#4-quick-start-podman)
5. [Configuration](#5-configuration)
6. [Local development](#6-local-development)
7. [API overview](#7-api-overview)
8. [Testing](#8-testing)
9. [Backup and restore](#9-backup-and-restore)
10. [Security and privacy](#10-security-and-privacy)
11. [Troubleshooting](#11-troubleshooting)
12. [Project layout and documentation](#12-project-layout-and-documentation)
13. [License](#13-license)

---

## 1. Features

- **Household encoding wizard** that follows the DOH Household Profiling Form.
- **Resident directory** with search, filters, and family grouping (`group_by=household`).
- **Masterlists** for maternal, pediatric, senior, and PWD residents, computed by the database and print-friendly.
- **Role-based access** (BHW, Admin) enforced by the API on every request, with purok (zone) scoping for BHWs.
- **No deletes.** Residents, households, and users are deactivated, never removed.
- **Archive and restore.** Deactivated residents appear in the Archive tab with who archived them, when, and why. BHWs can restore residents in their own puroks.
- **Audit trail.** Database triggers stamp `created_by` / `updated_by` and write every change to `change_log`. Each resident has a change history view.
- **Account security.** bcrypt password hashing, server-side sessions, and self-service password change.

## 2. Architecture

| Tier | Folder | Technology | Exposure |
| :--- | :--- | :--- | :--- |
| 1. Presentation | `web/`, `nginx/` | React 18, Vite, Tailwind CSS, React Router, served by nginx | HTTPS on port **443** (the only published port) |
| 2. Application | `api/` | Node.js 20+, Express, Zod, JWT, bcryptjs, helmet, express-rate-limit | Internal, port 3000 |
| 3. Data | `database/` | PostgreSQL 16 | Internal, port 5432 |

Podman Compose runs three containers: `nginx`, `api`, and `db`. The browser never talks to the database.

```mermaid
graph TD
    Client["Browser<br/>(BHW / Admin)"]

    subgraph Host["Podman host"]
        Nginx["nginx<br/>HTTPS :443 (TLS)<br/>Static SPA + /api/* proxy"]
        subgraph Net["Internal network"]
            API["api<br/>Express REST, :3000<br/>JWT + RBAC + Zod"]
            DB[("db<br/>PostgreSQL 16, :5432<br/>role bhc_api, triggers, change_log")]
        end
    end

    Client -->|HTTPS 443| Nginx
    Nginx -->|/api/*| API
    API -->|parameterized SQL| DB
```

How the tiers behave:

- **nginx** serves the built SPA and proxies `/api/*` to the API.
- **api** validates input with Zod, checks role and purok scope, then runs SQL through `withTransaction()`, which sets `app.current_user_id` so triggers can stamp the audit columns.
- **db** connects the API as `bhc_api`, a least-privilege role with no DDL rights. Constraints enforce demographic validation, and the `masterlist(category)` function builds the masterlists.

## 3. Demo accounts and roles

With `BHC_ENV=test` in `.env`, the first database start loads `database/seed/03_demo_seed.sql`, which creates these synthetic accounts. With `BHC_ENV=production` nothing is seeded, and the API refuses to run if any demo account exists. In production, create the first Admin with `podman exec -it bhc-api node scripts/create-admin.js`. Password for all of them: `Demo#12345`

| Username | Role | Zones | What it can do |
| :--- | :--- | :--- | :--- |
| `admin1` | ADMIN | System-wide | Manages user accounts and zone assignments. Read-only view of residents, masterlists, the archive, and change history in every purok. Cannot create, edit, deactivate, or restore. |
| `bhw1` | BHW | Purok 1 | Creates, reads, updates, deactivates, and restores residents in Purok 1. Records in other zones return `404`. |
| `bhw2` | BHW | Puroks 2 and 3 | Same as `bhw1`, for Puroks 2 and 3. |

Every role can change **its own password** from the account menu (top right) > **Change password** (`POST /api/auth/password`). The current password is required and the user's other sessions are signed out. Only `admin1` can change a username, role, zones, or active status.

> Change these passwords before using the system anywhere other than a local demo.

## 4. Quick start (Podman)

**Prerequisites:** [Podman](https://podman.io/) with `podman compose` (Podman Desktop on Windows and macOS), `openssl` for the certificate script (included with Git for Windows / Git Bash), and [Git](https://git-scm.com/). Node.js 20+ is only needed to run tests or develop locally.

1. **Create your environment file** and replace every placeholder value (see [Configuration](#5-configuration)):

   ```bash
   cp .env.example .env
   ```

2. **Generate a self-signed HTTPS certificate** into `certs/` (run in Git Bash or any POSIX shell):

   ```bash
   sh scripts/gen-cert.sh
   ```

3. **Build and start the full stack:**

   ```bash
   podman compose --profile app up --build -d
   ```

4. **Open https://localhost:8443**, accept the self-signed certificate warning, and sign in with a [demo account](#3-demo-accounts-and-roles).

5. **Stop the stack:**

   ```bash
   podman compose --profile app down
   ```

   To wipe the database volume and re-run the SQL files (schema, role, seed):

   ```bash
   podman compose --profile app down -v
   ```

The SQL files in `database/` run **only on the first start of an empty volume**. After editing them, wipe the volume with `down -v`.

## 5. Configuration

Settings live in `.env` (copied from `.env.example`). Never commit `.env` or `certs/`.

| Variable | Purpose |
| :--- | :--- |
| `POSTGRES_DB` | Database name |
| `POSTGRES_USER` | Database owner account (used only to initialize the database) |
| `POSTGRES_PASSWORD` | Password for the owner account |
| `BHC_API_PASSWORD` | Password for the least-privilege `bhc_api` role the API uses |
| `JWT_SECRET` | Long random string used to sign tokens, for example `openssl rand -hex 32`. Required in production. |
| `SESSION_HOURS` | Session lifetime in hours (default `8`) |

In production mode the API refuses to start without `JWT_SECRET` and `DATABASE_URL`. Podman Compose builds `DATABASE_URL` for you from the variables above.

## 6. Local development

Run the tiers on your machine with only the database in Podman:

```bash
# 1. Database only (runs database/*.sql on first start)
podman compose up -d db migrate

# 2. API on http://localhost:3000
cd api
npm install
npm start

# 3. Web dev server on http://localhost:5173
cd ../web
npm install
npm run dev
```

Open a `psql` shell in the database container:

```bash
podman compose exec db psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"
```

If you need a schema change, add `database/migrations/NNN_description.sql` and update the docs. Do not invent tables or columns outside the schema.

## 7. API overview

The REST API speaks JSON and has 14 operations. The full contract, with schemas and error shapes, is [`docs/openapi.yaml`](docs/openapi.yaml). If behavior changes, update that file in the same change.

| Area | Endpoints |
| :--- | :--- |
| Auth | `POST /api/auth/login`, `POST /api/auth/logout`, `POST /api/auth/password` |
| Households | `GET/POST /api/households`, `GET/PATCH /api/households/{id}` |
| Residents | `GET/POST /api/residents`, `GET/PATCH /api/residents/{id}`, `POST /api/residents/{id}/reactivate`, `GET /api/residents/{id}/history` |
| Masterlists | `GET /api/masterlists` |
| Users (admin) | `GET/POST /api/users`, `GET/PATCH /api/users/{id}` |

See `docs/openapi.yaml` for exact methods and status codes. Conventions for errors, validation, and transactions are in [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md).

## 8. Testing

### 8.1 API tests (Node.js test runner and supertest)

Needs the database running (`podman compose up -d db migrate`).

```bash
npm --prefix api test
```

The suite covers every endpoint with success and failure cases (400, 401, 403, 404), role and zone rules, error mapping, and transaction integrity. The test files share one database, so they run one at a time (`--test-concurrency=1`).

Current status: **93 tests passing** across 11 files in `api/test/`.

### 8.2 Bruno collection (`tests/bruno/`)

```bash
bru run tests/bruno --env Local             # local API
bru run tests/bruno --env Docker --insecure # Podman HTTPS stack
```

See [`tests/bruno/README.md`](tests/bruno/README.md) for details and the graphical setup.

### 8.3 Load testing (`tests/load/`)

```bash
npm --prefix api run load-test                              # built-in Node.js runner
k6 run tests/load/k6-script.js                              # Grafana k6
locust -f tests/load/locustfile.py --host http://localhost:3000   # Locust
```

Result: **700+ requests/s with 0.00% errors at 50 concurrent virtual users.** Method, tables, and the comparison with paper and two-tier systems are in [`docs/LOAD_TEST.md`](docs/LOAD_TEST.md).

## 9. Backup and restore

Backups are encrypted with [age](https://github.com/FiloSottile/age): `scripts/backup.sh` pipes `pg_dump` straight into `age` with the public key in `BACKUP_AGE_RECIPIENT`, so no plain copy touches the disk. Only the holder of the private key can restore, so keep it off the server. Files are `backups/bhc_backup_YYYYMMDD_HHMMSS.sql.age`. Each run keeps 14 daily and 12 monthly copies (`scripts/backup-prune.sh`). Keep one copy on an external drive, and run `sh scripts/backup-test.sh --log` every quarter on an isolated machine. Restore needs `BACKUP_AGE_IDENTITY=/path/to/backup-key.txt`. For production on Neon, set `BACKUP_TARGET=neon` in `.env` (it reads the owner URL, uses the direct host, and runs `pg_dump` 18 in a container if the host has an older one). Schedule it nightly with `sh scripts/schedule/install-systemd.sh` (Linux) or `scripts\schedule\install-task.ps1` (Windows). Each run adds a line to `backups/backup.log`. Every quarter, on an isolated machine, run `BACKUP_AGE_IDENTITY=backup-key.txt sh scripts/restore-drill.sh --strict --log`: it decrypts the newest backup, restores it into the local Podman database, runs `scripts/migrate.js`, runs the API checks, drops the copy, and exits 0 only if every step passed.

```bash
# Back up
sh scripts/backup.sh          # Linux / macOS / Git Bash
.\scripts\backup.ps1          # Windows PowerShell

# Restore
BACKUP_AGE_IDENTITY=backup-key.txt sh scripts/restore.sh backups/bhc_backup_YYYYMMDD_HHMMSS.sql.age
.\scripts\restore.ps1 -BackupFile backups\bhc_backup_YYYYMMDD_HHMMSS.sql
```

A verified recovery run is recorded in [`docs/BACKUP_RECORD.md`](docs/BACKUP_RECORD.md).

## 10. Security and privacy

- HTTPS only, with port 8443 (mapped to 443 in the nginx container) as the sole published port. The API and database are reachable only on the internal Podman network.
- The API connects as `bhc_api` (least privilege), never as the database owner.
- All SQL is parameterized (`pg`, no ORM, no string-built SQL). Input is validated with Zod.
- Passwords are hashed with bcrypt. Passwords, tokens, and hashes are never logged.
- Raw database errors are never returned to clients, because they can contain resident data. Errors are mapped to a fixed shape.
- Login is rate limited, and `helmet` sets security headers.
- ADMIN accounts cannot read resident health data. BHWs are limited to their assigned puroks.

Data handling and the RA 10173 (Data Privacy Act) notes are in [`docs/PRIVACY.md`](docs/PRIVACY.md).

**Out of scope:** offline entry, SMS, integration with government systems, clinical records, and real deployment.

## 11. Troubleshooting

| Symptom | Likely cause and fix |
| :--- | :--- |
| Browser warns about the certificate | Expected with the self-signed certificate. Accept it for `localhost`. |
| nginx container exits or restarts | `certs/server.crt` and `certs/server.key` are missing. Run `sh scripts/gen-cert.sh`. |
| `.env` changes or SQL edits have no effect | The database was already initialized. Run `podman compose --profile app down -v` to recreate it. |
| API cannot connect to the database | Check that `BHC_API_PASSWORD` in `.env` matches the one used when the volume was first created. Recreate the volume if you changed it. |
| API exits at startup in production | `JWT_SECRET` or `DATABASE_URL` is not set. |
| Port 8443 already in use | Stop the other service using it (IIS, another web server, another container stack). |
| API tests fail with connection errors | Start the database first: `podman compose up -d db migrate`. |
| Too many login attempts | The login rate limiter is active. Wait and retry. |

## 12. Project layout and documentation

```
bhc-system/
├── api/                  Tier 2: Express REST API (src/, test/)
├── web/                  Tier 1: React + Vite single-page app
├── nginx/                Tier 1: reverse proxy config and Containerfile
├── database/             Tier 3: 01_schema.sql, 02_api_role.sql, (no demo seed here),
│                         migrations/, seed/ (demo data, BHC_ENV=test only). scripts/migrate.js applies them all
├── docs/                 Specification and project documents (below)
├── scripts/              gen-cert, backup, restore (.sh and .ps1)
├── tests/                bruno/ (API collection) and load/ (k6, Locust, Node runner)
├── compose.yaml          nginx, api, db (compose.test.yaml publishes the test database)
└── LICENSE               MIT
```

| Document | Contents |
| :--- | :--- |
| [`docs/openapi.yaml`](docs/openapi.yaml) | API contract |
| [`docs/CONVENTIONS.md`](docs/CONVENTIONS.md) | API, database, and security conventions |
| [`docs/DATA_DICTIONARY.md`](docs/DATA_DICTIONARY.md) | ER diagram and data dictionary |
| [`docs/PRIVACY.md`](docs/PRIVACY.md) | Data privacy statement |
| [`docs/LOAD_TEST.md`](docs/LOAD_TEST.md) | Load test report and architecture comparison |
| [`docs/BACKUP_RECORD.md`](docs/BACKUP_RECORD.md) | Backup and restore verification |

## 13. License

Released under the [MIT License](LICENSE).

## Hosting config check

`web/vercel.json` holds the same-origin `/api/*` rewrite, the SPA fallback, and the cache and security headers (including a Content Security Policy that allows only this origin). To run the whole end-to-end suite with those headers before deploying: `cd web && npm run test:e2e:vercel`. It uses `scripts/vercel-mirror.mjs`, a small local stand-in that applies `vercel.json` to `dist/`. It is not Vercel itself. The rewrite destination `https://bhc-api.vercel.app` must match the real API project name chosen in T44.
