# Questions 1: CLI Auth to Database Migration

## Analysis Summary

The CLI auth system has 5 layers:

1. **Persistence** (`cli-auth-store.ts`) — JSON file read/write. **This is what we're replacing.**
2. **Approval** (`cli-auth-handler.ts`) — Shows native dialog, generates secret, calls `storeCLIAuthorization`
3. **Validation** (`cli-scope-validation.ts`) — Pre-dialog validation, paths→IDs
4. **Resolution** (`cli-scope-resolver.ts`) — Per-request scope→concrete IDs
5. **Enforcement** (`cli-server.ts` middleware) — Bearer token check + scope enforcement

### Current callers of cli-auth-store functions:

- `cli-server.ts` — `getCLIAuthorization(secret)` in auth middleware (every request)
- `cli-auth-handler.ts` — `storeCLIAuthorization(auth)` on approval (lines 141, 170)
- `cli-auth-handlers.ts` (IPC) — `listCLIAuthorizations()` and `revokeCLIAuthorization(cwd)` for Settings UI
- `CLIAuthSettings.tsx` (renderer) — reads via IPC `cli-auth:list`, revokes via `cli-auth:revoke`

### Key design constraint:

The `cli-auth-handler.ts` calls `storeCLIAuthorization()` directly but currently has **no database reference**. After migration, it needs a DB handle to store auths. Two options:

- Pass DB reference to handler functions
- Make the store a class/module that's initialized with DB

The CLI server already has `handlerContext.database`. The IPC handlers have access via their handler context too.

## Questions

1. **Migration of existing auths**: When the app upgrades to v31, should we migrate existing entries from `cli-authorizations.json` into the database? Or is it acceptable to require users to re-run `notecove init`?
   - Leaning toward: migrate existing entries during v31 migration for seamless upgrade
   - But: the migration runs per-profile, and the JSON file is global. We'd need to decide which profile gets which entries (or all profiles get all entries).

2. **Delete the JSON file after migration?** Or leave it as a dead file?

3. **The `cwd` field**: Currently auths are upserted by `cwd` — same working directory replaces old auth. This makes sense per-profile. No question here, just noting it works fine.

## Relevant Design Documents

- `ADR/architecture/data-flow.md` — DB as read layer / source of truth pattern. CLI auth fits this: DB is the source of truth, read on every request.
- `ADR/testing/README.md` — Testing strategy catalog for verification plan.

No other ADRs directly apply (no CRDT, no sync, no cross-SD, no IPC protocol changes).

## Website Documentation

The CLI feature is documented at `website/src/content/features/cli.md`. This change is an internal implementation detail — no user-facing documentation changes needed. The CLI auth flow (user runs `notecove init`, approves in dialog) stays identical.

## Verification Strategy

This feature:

- Does NOT involve sync/CRDT operations
- Does NOT involve cross-machine scenarios
- Does NOT change storage format or CRDT structure
- Is NOT primarily a UI feature (Settings tab unchanged, just data source changes)
- Does NOT affect iOS (CLI is desktop-only)

### Recommended strategies:

1. **Unit tests** — Replace existing `cli-auth-store.test.ts` tests with DB-backed equivalents (CRUD, upsert by cwd, v1 filtering no longer needed)
2. **E2E tests** — Update `cli-auth-settings.spec.ts` to remove JSON file manipulation (the whole point — tests become naturally isolated via temp DB)
3. **Integration test** — Schema migration v31 test (table creation, optional JSON→DB migration)

No manual verification needed — this is fully automatable.
