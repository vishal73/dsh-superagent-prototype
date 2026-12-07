# Logs memory

An example memory file for the ScraperV3 deployment (`vishal73/product-finder-v2`). Copy it to the Logs
Source's memory path on the Windows host and replace every `<...>`. The Source injects this file into every
candidate, and each diagnosing worker appends what it learns under "Discovered facts". Keep credentials out
of it.

## Service scope

- Service: ScraperV3 — one Node.js app (`app` role) and one Node.js worker (`worker` role), on Windows.
- Runs on: native Windows install, scheduled tasks `ScraperV3-<runtime>-app`, `-worker` and `-database`;
  app on `127.0.0.1:3000`; runtime root `C:/ProgramData/ScraperV3/<runtime>`.
- Repository: `vishal73/product-finder-v2`, fixed by pull requests merged to `main`.
- Related Sources: the GitHub Source (agent account `vis-yadav`); Telegram replies come through the agent.

## Where the logs are

- Directory: `C:/ProgramData/ScraperV3/<runtime>/logs/`
- App: `app-<YYYY-MM-DD>.log`; worker: `worker-<YYYY-MM-DD>.log` (daily files, 14-day retention).
- Format: pino JSON, one object per line. Fields include `level` (30 info, 40 warn, 50 error), `time`,
  `role` and `app_version`; the product's own records name `event`, `outcome` and `reason_code` and often
  carry no `msg`, so a repeated warning is identified by its event and reason. The logger redacts `err`,
  tokens, cookies and connection URLs.
- Read with:
  `Get-Content C:\ProgramData\ScraperV3\<runtime>\logs\app-<today>.log -Tail 200`
  and `-Wait` to follow it.

## Database

- Engine: PostgreSQL 18.6 with TimescaleDB 2.30.2, provided by the native install.
- Connection: `127.0.0.1:<port>/scraperv3` as the `scraperv3` login. The port and password are in
  `C:/ProgramData/ScraperV3/<runtime>/native.env`; never copy the password anywhere.
- Query with: `C:/ProgramData/ScraperV3/packages/pgsql-18.6/pgsql/bin/psql -h 127.0.0.1 -p <port> -U scraperv3 -d scraperv3`
- Migrations: the app applies them under a PostgreSQL advisory lock at startup; `MIGRATION_DATABASE_URL`
  and `EXPLORER_DATABASE_URL` stay out of the worker environment.

## Reproduction

- Start: `npm run native:start -- output/native.json` from the checkout (or `schtasks /Run /TN
  ScraperV3-<runtime>-app`), then read its log.
- Reproduce: call the failing HTTP route on `127.0.0.1:3000` with the session token, or run the matching
  `backend/tests/*` case; the worker's jobs come from schedules and manual acquisition.
- Verify a fix: the command or query that reproduces, then the same signature is absent from the new log
  file, and `/api/ready` reports no warning.

## Discovered facts

<!-- The agent appends one dated bullet per durable fact, for example: 2026-12-08 (ticket 3f2a): the
worker log names the failing job_id only at level info, so read it before the error line. -->
