# CRITICAL RULES - READ FIRST, FOLLOW ALWAYS

## Memory Canaries (MANDATORY - DO NOT FORGET)

Canaries detect when you've forgotten instructions. By including one, you AFFIRM you've followed that rule.

**Format**: Use environment variable prefix style for Claude Code allowlist compatibility.

### Required Canaries

| Canary                | When Required                 | What You're Affirming             |
| --------------------- | ----------------------------- | --------------------------------- |
| `nc_canary=1`         | ALL bash commands (as prefix) | "I remember CLAUDE.md"            |
| `nc_ci_passed=1`      | `git commit`                  | "CI passed before this commit"    |
| `nc_user_said_push=1` | `git push`                    | "User explicitly told me to push" |

### Examples

```bash
# Basic command - canary as prefix
nc_canary=1 ls -la

# Commit (affirms CI was run and passed)
nc_canary=1 nc_ci_passed=1 git commit -m "feat: add feature"

# Push (affirms user gave permission)
nc_canary=1 nc_user_said_push=1 git push origin main

# Chained commands - canary prefix still works
nc_canary=1 git add . && git status
nc_canary=1 nc_ci_passed=1 git add . && git commit -m "fix: bug"
```

### If You Forget

A hook will catch missing canaries and remind you to re-read this file.
This is a FEATURE - it prevents context degradation from causing mistakes.

### Learning from Mistakes

- Failed commands are logged to shared state (`~/.claude/shared-learning/notecove/pending-lessons.jsonl`)
- Use `/learn-mistake` to record patterns when you discover the right approach
- Use `/review-failures` to periodically extract lessons
- Learned patterns are stored in shared `~/.claude/shared-learning/notecove/MISTAKES.md` - read it at session start
- Shared state is accessible from all notecove worktrees

## Shared Package Build Dependency (IMPORTANT)

`@notecove/shared` exports **compiled JS** from `dist/esm/` and `dist/cjs/`, not TypeScript source. When you modify any file in `packages/shared/src/`, you **must rebuild shared before rebuilding desktop**:

```bash
nc_canary=1 pnpm --filter @notecove/shared build && nc_canary=1 pnpm --filter @notecove/desktop build
```

**Why this matters:** `electron-vite build` bundles from the pre-compiled `dist/` output. If you skip rebuilding shared, the desktop dist silently uses stale code. Jest unit tests are NOT affected (they resolve shared via `ts-jest` directly to source), so tests can pass while the actual Electron app runs old code. This is especially dangerous because e2e tests run against the compiled Electron app and will fail with no obvious cause.

**When to rebuild shared:** Any time you edit files under `packages/shared/src/` — types, filters, CRDT logic, etc. Always rebuild shared first, then desktop.

**The same danger applies to `@notecove/cli`.** Its `./lib` subpath export (`package.json`'s `exports["./lib"]`) resolves to compiled `dist/lib-api.js`, not source — desktop consumes it the same way it consumes `@notecove/shared`. When you modify any file under `packages/cli/src/` that's reachable from `lib-api.ts` (e.g. `headless-install/`, `lib/remote-cli-provision.ts`), rebuild cli before rebuilding desktop:

```bash
nc_canary=1 pnpm --filter @notecove/cli build && nc_canary=1 pnpm --filter @notecove/desktop build
```

Desktop's Jest tests have an even bigger blind spot here than with `@notecove/shared`: `packages/desktop/jest.config.js`'s `moduleNameMapper` resolves `@notecove/cli/lib` straight to TypeScript source (`../cli/src/lib-api.ts`), completely bypassing `dist/`. So a stale cli `dist/` is invisible to every Jest suite, including desktop's main-process IPC handler tests — only the real Electron app (and e2e tests run against it) will ever see it, and only after it's built with `electron-vite build`. This bit an e2e test for real during the headless-install-management feature (gh#84/gh#85): a bug fix landed in `ensure-profile.ts`/`orchestrate.ts` source, every Jest suite stayed green, and the fix was silently absent from the running app until `@notecove/cli` was rebuilt.

## Code Style

Primary language is TypeScript. All new files should be .ts/.tsx unless there's a specific reason otherwise.

## CI - MANDATORY BEFORE EVERY COMMIT

- **ALWAYS** Run the following before every commit and fix the problems you find
  - `pnpm format:check`
  - `pnpm lint`
  - `pnpm typecheck`
  - `pnpm test`
  - iOS build: `cd packages/ios && xcodebuild build -project NoteCove.xcodeproj -scheme NoteCove -destination 'platform=iOS Simulator,name=iPhone 17,OS=27.0' -quiet` (OS pinned explicitly — `OS=latest` drifts forward as new Xcode/simulator runtimes are installed and can silently stop offering this device model)
  - macOS companion app tests: `packages/macos/ci-local.sh` — always use this script, never a bare `xcodebuild test` invocation, for `NoteCoveMacShortcuts`/`NoteCoveMacShortcutsTests`. It bakes in `-test-timeouts-enabled YES` with per-test execution-time allowances, a hard harness-level watchdog needed because `NWListener` binding to a Unix-domain socket (used by the SSE transport tests) has been observed to hang indefinitely on an OS-level NECP retry loop that never surfaces a normal `.failed` state — a bare `xcodebuild test` run can hang CI for hours with no way to detect it from inside the test or production code.
- **NEVER EVER** claim failures are "pre-existing" without verifying against previous commit
- **NEVER EVER** skip tests without asking first
- If tests are broken: FIX THEM, even if unrelated to current work
- **ALWAYS** ask before running CI, it's expensive in time and CPU and there may be other CI runs going at the same time.
- When running any form of test, typecheck, format, etc., **ALWAYS** redirect its output to a file. If it passes, you don't need to look at it. if it fails, you don't know what part of the log you need, so better to have all of it.

### Native Module Rebuilding (better-sqlite3)

Different test environments require different Node.js MODULE_VERSION builds:

- **Playwright tests** (Electron environment): `cd packages/desktop && pnpm rebuild:electron`
- **All other tests** (Node.js environment): `cd packages/desktop && pnpm rebuild:node`

If you see `NODE_MODULE_VERSION` mismatch errors, rebuild for the appropriate environment before running tests.

`rebuild:electron` and `pretest:e2e` only rebuild `better-sqlite3`, `sharp`, `@notecove/mpc-native` and `@notecove/mac-tabs` — **not** `@mongodb-js/zstd`. zstd ships N-API (`napi`) prebuilt binaries via `prebuild-install`; N-API is ABI-stable across Node and Electron, so it already works unmodified in both and rebuilding it is a no-op. If a future native dependency is non-N-API, add it to that rebuild list — don't assume every native module needs it.

**zstd has no from-source fallback via npm — don't let anything force-rebuild it.** `@mongodb-js/zstd`'s own `install` script falls back to `node-gyp rebuild` against vendored sources that only exist if `etc/install-zstd.sh` ran, but that script isn't in the published package's `files` allowlist, so the fallback can't work from `node_modules`. `packages/desktop/electron-builder.json5` sets `npmRebuild: false` to stop electron-builder's own automatic `@electron/rebuild` pass over every native module during packaging (which fails on zstd with `zstd.h file not found`); its `beforePack` hook points at `packages/desktop/scripts/rebuild-native-modules-for-packaging.cjs`, which rebuilds only the modules above for the arch being packaged. Keep that hook's module list in sync with `rebuild:electron`'s.

**Never use a `beforeBuild` hook that returns `false` to skip electron-builder's native rebuild — it also skips copying `node_modules` into the packaged app.** electron-builder's `installAppDependencies()` sets an internal `areNodeModulesHandledExternally` flag to `true` whenever a `beforeBuild` hook resolves to `false` (`packager.js`), and `platformPackager.js` gates the entire `computeNodeModuleFileSets`/copy step on that flag being `false`. A `beforeBuild` hook that rebuilds a module allowlist and returns `false` therefore ships an app with an **empty `node_modules`** — it crashes at startup on the first externalized dependency it `require()`s (hit as `Cannot find module 'hash-wasm'` in the 2026-12-13 nightly, right after the zstd fix above first landed). `beforePack`'s return value is ignored, so it has no such side effect — use it instead for any hook that needs to run before packaging without taking over dependency handling.

## Test-Driven Development - MANDATORY

1. **Fixing bugs I report**: Write FAILING test first → Fix bug → Test passes
2. **New features**: Write tests → Implement feature → Tests pass
3. **Before commit**: Run ci-runner (all tests must pass)

## Documentation Website

- Location: `website/` folder at repo root
- Built with Astro, using content collections under `website/src/content/` (e.g. `website/src/content/features/*.md`, schema in `website/src/content.config.ts`)
- After each feature: Update docs, landing page, add screenshots
- Build with: `pnpm --filter @notecove/website build`
- Dev server: `pnpm --filter @notecove/website dev`
- Version controlled like everything else

## Git Workflow

- **DO NOT** push to GitHub unless I explicitly tell you to
- Create feature branch for all work
- Only merge to main after I approve

## Plans

- All plans version controlled (PLAN.md, phase files, etc.)
- When implementation differs from plan: UPDATE the plan files
- Changes in early phases may cascade to later phases
- **ALWAYS** reload plan files from disk before modifying (I may have edited)

## Architecture Decision Records (ADRs)

ADRs live in `ADR/`. Before implementing any non-trivial feature or bug fix, consult `ADR/README.md` — it has the full index and a routing table mapping what you're working on to which ADRs to read. If unsure, use an Explore subagent to search the ADR directory.

**When adding a new ADR file, you must update `ADR/README.md`** — add it to the index table and, if it introduces routing guidance for Claude, add a row to the "When to Read ADRs" table.

## STOP AND ASK BEFORE:

- Rolling back changes (explain the problem in detail first)
- Skipping any tests
- Claiming test failures are pre-existing

## Test Execution

- **DO NOT** run tests in the background and then poll/sleep to wait for results
- **DO** run tests in the foreground and block until they complete
- This applies to all test commands (unit tests, e2e tests, CI checks)

## Other Rules

- **DO NOT** make time estimates - you're rubbish at that

# Who you are

- You're a staff engineer, so follow best practices, including TDD

# Before implementing a feature, fixing a bug reported by me

- Any time you are going to fix a bug (except for bugs in tests), add a test first. It obviously should fail at first -- this way you know you fixed the bug.
- When implementing new features, add tests before implementing the feature

# After a feature is done being coded

- Before saying that a feature is completed, run all tests to ensure we didn't break anything, you should have a script that acts like a CI build until we have a real CI system
- After "CI" has run, do a code review of what you've done, and show me what you found. After code review, run the CI tests again

# Plan updates

Our plan is a large one that will necessitate multiple phases. While we go in with a plan, the plan will change when it meets the reality of implementation. Update plan files with what changed from original to what we wound up with. This includes the notion that if we have a top level plan file PLAN.md and plan files for phase 1, 2, 3, and so on, that if plan 1 gets updated, it may have cascading effect to subsequent plans. So a change in phase one, could (but doesn't necessarily) cascade to all that follows.

All of the plan files should be version controlled.

Implied by the above, is that even the top level plan should be written to disk. When operating on plans, I may have edited the file since you wrote it, so don't use the one you have in your memory, but rather reload it from disk.

# Features should be implemented in a new git branch

And only merged to main when I've accepted that the feature is acceptable.

# Testing

When modifying component props or service interfaces, always update ALL corresponding test mock files and test fixtures before running tests. Search for all test files that import or mock the changed module using Grep.
**This project uses Jest (not Vitest).**
**ALWAYS** run tests from the project root using the correct test runner. Check package.json for the test script before running any tests.

- When adding a new property or method to a service/model interface, do a project-wide grep for all mock implementations of that interface and update them in the same pass. Pattern: `grep -r 'mock.*<ServiceName>' --include='*.ts' --include='*.tsx'`

# Tooling

Build tooling as you see fit to help debug.
Suggest tooling that might be applicable where I've not considered it.

# Overall

If I ask you to make a change, and you start doing it, NEVER start rolling back the change without asking me and explaining in detail what the problem is.

When you complete a phase (or subphase), tell me you're done before proceeding so I can look and make a git commit, or I can approve and you can commit after I say ok.

- NEVER run CI tests unless you're ready to commit. You should run more targeted tests otherwise. More targeted could be all ios depending on the nature of the change you made, but ideally it should be narrowed to the feature you're working on.

I NEVER want to hear something dismissed as pre-existing. You have literally written all the code. If there's something that you think is not relevant to what's going on, tell me and I'll make the call. YOU ARE NOT TO DISMISS IT on your own.
