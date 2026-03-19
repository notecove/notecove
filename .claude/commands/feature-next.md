---
allowed-tools:
  - Bash(nc_canary=1 notecove task list *)
  - Bash(nc_canary=1 notecove task show *)
  - Read(/Users/drew/devel/notecove-3/.claude/commands/feature-nc.md)
---

# Feature Next — Pick the next ticket

Pick the highest-value next ticket to work on, minimizing overlap with work currently in progress, then hand off to the feature-nc workflow.

**Optional argument:** `$ARGUMENTS`

- If a number (1–3): skip presentation, auto-select that choice
- If a type name (e.g. `ios`, `cli`): filter candidates to that type only
- If a slug (e.g. `NOTE-abc`): skip scoring entirely, go straight to feature-nc with that slug
- If empty: score and present choices as normal

---

## Step 1: Handle direct slug passthrough

If `$ARGUMENTS` matches the pattern `NOTE-*` or `NB-*`, skip all scoring steps and jump directly to Step 5 with that slug.

---

## Step 2: Get currently In Progress tasks

```bash
nc_canary=1 notecove task list --project NOTE --state "Doing" --json
nc_canary=1 notecove task list --project NB --state "Doing" --json
```

Collect `typeName` and `slug.short` from each result. These define the **occupied zones**.

---

## Step 3: Get the candidate queue

```bash
nc_canary=1 notecove task list --project NOTE --state "Next Up" --json
nc_canary=1 notecove task list --project NOTE --state "To Do" --json
nc_canary=1 notecove task list --project NB --state "Next Up" --json
```

Pre-filter: remove any task where `hasUncompletedBlockers` is `true`.

If `$ARGUMENTS` is a type name, further filter to only candidates matching that type.

---

## Step 4: Score candidates

For each candidate, compute a score starting at 0:

**Overlap rules (applied first):**
| Condition | Score |
|-----------|-------|
| Candidate type is `crdt` AND any In Progress task is also `crdt` | **Exclude entirely** |
| Candidate type matches any occupied type | −2 |
| Candidate type is `tests` or `docs` | +2 (always safe) |
| Candidate type is unset/null AND anything is in flight | −1 |

**Priority bonus:**
| State | Score |
|-------|-------|
| Next Up | +1 |
| To Do | 0 |

Sort by score descending. Take top 3.

---

## Step 5: Present choices

If `$ARGUMENTS` was a number, skip presentation and use that choice.

Otherwise, display a table of the top 3:

```
  #  Slug        Type        State     Score  Why
  1  NOTE-xyz    ios         Next Up     +1   No iOS work in flight
  2  NOTE-abc    desktop-ui  To Do        0   No overlap detected
  3  NB-jqe      cli         To Do       +1   No CLI work in flight
```

If fewer than 3 candidates exist after filtering, show what's available and note any constraint (e.g. "crdt task excluded — NB-foo is in progress").

Ask: **"Pick 1, 2, or 3 (or type a slug directly). Default: 1."**

Wait for the user to respond before proceeding.

---

## Step 6: Hand off to feature-nc

Read the file at `/Users/drew/devel/notecove-3/.claude/commands/feature-nc.md` and execute it in full, substituting the chosen slug everywhere `$ARGUMENTS` appears.

Do not summarize or abbreviate the feature-nc workflow — execute it completely from Setup through to the Phase 1 checkpoint.
