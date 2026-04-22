---
description: Run the slow CI suite, fix all failures, and repeat until clean
---

# CI Fix Loop

Run `pnpm ci-local-slow-as-fuck`, fix every failure found, and repeat until the
suite passes clean.

## Rules

- Follow ALL instructions in CLAUDE.md throughout — canaries, shared-build order,
  TDD, etc.
- **Never** claim a failure is pre-existing without verifying against the previous
  commit.
- **Never** skip a test or disable a lint rule to make CI pass.
- Fix the root cause, not the symptom.

## Loop

Repeat the following until CI passes with no errors:

### Step 1 — Run CI

```bash
nc_canary=1 pnpm ci-local-slow-as-fuck > /tmp/ci-fix-out.log 2>&1
```

Note the exit code. If it is 0, CI is clean — report success and stop.

### Step 2 — Parse failures

Read `/tmp/ci-fix-out.log` and identify every failure. Categorise each one:

- **Lint error** — file path, line, rule name
- **Type error** — file path, line, TS diagnostic
- **Test failure** — test suite name, test name, assertion message, stack trace
- **Build error** — package, error message
- **Format error** — file path (run `pnpm format` to auto-fix these)
- **Other** — anything else

For tests, also note whether the failing test is in a file that was recently
modified (check `git diff --name-only HEAD`) — this guides root-cause analysis.

### Step 3 — Fix failures

Work through every failure. For each:

1. Read the relevant source file(s) before editing.
2. Apply the minimal fix that addresses the root cause.
3. For **test failures on non-test code**: write a failing test first if one does
   not already exist that captures the bug, then fix the production code.
4. For **test failures on test code** (the test itself is wrong): fix the test to
   match the correct behaviour, but make sure you understand _why_ it was wrong.
5. If you edit anything under `packages/shared/src/`, rebuild shared before
   proceeding:
   ```bash
   nc_canary=1 pnpm --filter @notecove/shared build
   ```
6. When fixing a lint `no-unused-vars` / `require-await` / similar style issue,
   verify the surrounding logic is still correct — don't just delete code blindly.

After fixing all failures found in this iteration, move to Step 1 and run CI again.

### Step 4 — Report

When CI passes, summarise what was fixed:

- List every file changed with a one-line description of what was wrong and how
  it was fixed.
- Note how many CI iterations were needed.
- If any failures were ambiguous or required judgement calls, explain your
  reasoning.
