---
allowed-tools:
  - Bash(nc_canary=1 notecove task list *)
  - Bash(nc_canary=1 notecove task show *)
  - Bash(nc_canary=1 notecove task change *)
  - Bash(nc_canary=1 notecove note list *)
  - Bash(nc_canary=1 notecove note show *)
  - Read(.claude/commands/feature-nc.md)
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

If `$ARGUMENTS` matches the pattern `NOTE-*` or `NB-*`, skip all scoring steps and jump directly to Step 6 with that slug.

---

## Step 2: Read today's daily note

Find today's daily note in the Daily folder (`xnmkbpc836kv322v3h5gtwznk7`):

```bash
nc_canary=1 notecove note list --folder xnmkbpc836kv322v3h5gtwznk7 --json
```

Find the note whose title matches today's date. Read its content:

```bash
nc_canary=1 notecove note show <id> --format markdown
```

Extract all task slugs and task link IDs (`[[T:<id>|...]]`) mentioned in the note. These form the **daily set** — tasks Drew already has in mind for today.

If today's note can't be found, skip this step and proceed with an empty daily set.

---

## Step 3: Get currently In Progress tasks

```bash
nc_canary=1 notecove task list --project NOTE --state "Doing" --json
```

Collect `typeName`, `slug.short`, and `parentTaskId` from each result. These define the **occupied zones**.

For `ios`-typed tasks, the occupied zone is the **parent task**, not the type alone — see Step 5.

---

## Step 4: Get the candidate queue

```bash
nc_canary=1 notecove task list --project NOTE --state "Next Up" --limit 200 --json
nc_canary=1 notecove task list --project NOTE --state "To Do" --limit 200 --json
```

Pre-filter (in order):

1. Remove any task where `hasUncompletedBlockers` is `true`.
2. Remove any task where `assigneeId` is set to a value other than `null` or `"claude"` — tasks explicitly assigned to a human (e.g. `@drew`) are not for Claude to pick up.

If `$ARGUMENTS` is a type name, further filter to only candidates matching that type.

---

## Step 5: Score candidates

For each candidate, compute a score starting at 0:

**Overlap rules (applied first):**

| Condition                                                                                                | Score                                                     |
| -------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- |
| Candidate type is `crdt` AND any In Progress task is also `crdt`                                         | **Exclude entirely**                                      |
| Candidate type is `ios` AND an In Progress task is also `ios` AND they share the same `parentTaskId`     | −2 (same iOS sub-area)                                    |
| Candidate type is `ios` AND an In Progress task is also `ios` AND they have **different** `parentTaskId` | no penalty (different iOS sub-areas, safe to parallelise) |
| Candidate type matches any occupied type (non-`ios`)                                                     | −2                                                        |
| Candidate type is unset/null                                                                             | −2 (untyped = untriaged, deprioritise)                    |

**Strategic focus bonus (only apply when the zone is NOT already occupied):**

| Condition                                                                 | Score                                            |
| ------------------------------------------------------------------------- | ------------------------------------------------ |
| Candidate type is `cli` and `cli` is not occupied                         | +2 (advances rich agent interaction story)       |
| Candidate type is `ios` and candidate's `parentTaskId` is not occupied    | +2 (advances iOS public beta)                    |
| Candidate type is `tests` or `docs` AND both `cli` and `ios` are occupied | +2 (safe fallback when primary buckets are full) |
| Candidate type is `tests` or `docs` otherwise                             | 0                                                |

> **ios "occupied" definition:** an ios parent group is occupied if any In Progress task is `ios`-typed AND shares the same `parentTaskId` as the candidate. A candidate whose parent group is free still earns the +2 bonus even if a different ios group is in progress.

**Daily note bonus:**

| Condition                               | Score                              |
| --------------------------------------- | ---------------------------------- |
| Candidate appears in today's daily note | +2 (Drew already has this in mind) |

**Priority bonus:**

| State   | Score |
| ------- | ----- |
| Next Up | +2    |
| To Do   | 0     |

Sort by score descending. Take top 3.

---

## Step 6: Present choices

If `$ARGUMENTS` was a number, skip presentation and use that choice.

Otherwise, display a table of the top 3:

```
  #  Slug        Type        State     Score  Title                                      Why
  1  NOTE-jqe    cli         Next Up     +6   Implement new CLI auth model               In daily note (+2) + Agent story (+2) + Next Up (+2)
  2  NOTE-xyz    ios         Next Up     +4   Fix emoji input on iOS                     iOS beta (+1) + Next Up (+2) + daily note (+1 if present)
  3  NOTE-abc    desktop     To Do        0   Folder drag and drop drops in wrong place  No overlap, no strategic bonus
```

If fewer than 3 candidates exist after filtering, show what's available and note any constraint (e.g. "crdt task excluded — NB-foo is in progress").

Ask: **"Pick 1, 2, or 3 (or type a slug directly). Default: 1."**

Wait for the user to respond before proceeding.

---

## Step 7: Assign to Claude and hand off to feature-nc

Before handing off, mark the chosen task as Claude's:

```bash
nc_canary=1 notecove task change <chosen-slug> --assignee claude --project NOTE
```

Then read the file at `.claude/commands/feature-nc.md` and execute it in full, substituting the chosen slug everywhere `$ARGUMENTS` appears.

Do not summarize or abbreviate the feature-nc workflow — execute it completely from Setup through to the Phase 1 checkpoint.
