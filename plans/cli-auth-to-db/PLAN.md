# CLI Auth to Database Migration

**Overall Progress:** `85%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Decisions

- No migration of existing JSON entries — users re-run `notecove init`
- Keep `cwd` as convenience dedup key (not security)
- Add `last_used_at` timestamp, updated on each successful auth check
- `notecove init` works even when `.notecove` already exists (re-init)
- iOS not affected (CLI is desktop-only)
- No website doc changes (internal implementation detail)

## Design Compliance

- **`ADR/architecture/data-flow.md`**: Fully aligned. DB becomes the read layer for auth data (replacing a JSON file). CLI auth is local-only config (no CRDT, no sync), so this is simpler than the general data flow pattern — just a regular DB table.
- **`ADR/testing/README.md`**: Using unit tests (primary) + e2e (for Settings UI). Appropriate for a business logic change with UI touchpoints.

## Tasks

- [x] 🟩 **Step 1: Add `cli_authorizations` table to shared schema**
  - [x] 🟩 Add `cliAuthorizations` SQL to `SCHEMA_SQL` in `packages/shared/src/database/schema.ts`
  - [x] 🟩 Bump `SCHEMA_VERSION` to 31
  - [x] 🟩 Rebuild shared package

- [x] 🟩 **Step 2: Add v31 migration to schema-repository**
  - [x] 🟩 Add `migrateToVersion31()` in `packages/desktop/src/main/database/schema-repository.ts`
  - [x] 🟩 Add migration call in `runMigrations()`

- [x] 🟩 **Step 3: Write tests for DB-backed auth store, then implement (TDD)**
  - [x] 🟩 Rewrite `cli-auth-store.test.ts` for DB-backed CRUD operations (12 tests)
  - [x] 🟩 Implement `cli-auth-store.ts` with DB queries (accepting `DatabaseAdapter` param)
  - [x] 🟩 Remove all file I/O code
  - [x] 🟩 All 12 tests pass

- [x] 🟩 **Step 4: Update callers to pass database reference**
  - [x] 🟩 `cli-server.ts` — pass DB adapter, call `touchCLIAuthorizationLastUsed()` on success
  - [x] 🟩 `cli-auth-handler.ts` — accept DB parameter
  - [x] 🟩 `cli-auth-handlers.ts` (IPC) — lazy `getDb` getter pattern
  - [x] 🟩 `index.ts` — pass `() => database?.getAdapter() ?? null`
  - [x] 🟩 Updated all test mocks/fixtures
  - [x] 🟩 Updated `cli-types.d.ts` (removed `version`, added `lastUsedAt`)

- [x] 🟩 **Step 5: Fix `notecove init` to allow re-initialization**
  - [x] 🟩 Changed early-exit to warning in `packages/cli/src/commands/init.ts`

- [x] 🟩 **Step 6: Update e2e test `cli-auth-settings.spec.ts`**
  - [x] 🟩 Removed all JSON file backup/restore/seed logic (`backupAuthFile`, `seedAuthFile`, `restoreAuthFile`)
  - [x] 🟩 Seed auth data via `better-sqlite3` directly into test DB's `cli_authorizations` table
  - [x] 🟩 Removed serial constraint (`test.describe.configure({ mode: 'serial' })`)
  - [x] 🟩 Removed `authFilePath`, `originalAuthContent`, `backedUp` variables and `homedir` import

- [ ] 🟥 **Step 7: CI and review**
  - [ ] 🟥 Run full CI (format, lint, typecheck, test)
  - [ ] 🟥 Self code review
  - [ ] 🟥 Update PLAN.md with final status

## Deferred Items

- None
