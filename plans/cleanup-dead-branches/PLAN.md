# Feature Implementation Plan: Git Branch Cleanup Script

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Questions & Answers:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Summary

Create a shell script at `scripts/cleanup-branches.sh` that:

- Deletes local branches already merged into `main`
- Protects: `main`, current branch, worktree branches, worktree directory names (safe branches)
- Defaults to delete mode (with `--dry-run` flag available)
- Lists unmerged branches for manual review (no deletion)

## Tasks

- [x] 🟩 **Step 1: Create the script**
  - [x] 🟩 Create `scripts/` directory if needed
  - [x] 🟩 Write `scripts/cleanup-branches.sh` with:
    - Parse `--dry-run` flag
    - Detect protected branches (main, current, worktrees, safe branches)
    - Find and delete merged branches
    - List unmerged branches for review
  - [x] 🟩 Make script executable
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Test the script**
  - [x] 🟩 Run with `--dry-run` to verify correct branches identified
  - [x] 🟩 Verify protected branches are not listed for deletion
  - [x] 🟩 Verify unmerged branches are listed separately
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Run the actual cleanup**
  - [x] 🟩 Execute script without `--dry-run`
  - [x] 🟩 Verify branches were deleted (84 branches deleted)
  - [x] 🟩 Update PLAN.md

## Results

- **Deleted:** 84 merged branches
- **Protected:** main, cleanup-dead-branches, ios-app, notecove, notecove-2, notecove-3, notecove-4, playing-with-knip
- **Unmerged (for manual review):** auto-select-note-on-delete, note-info-window

## Deferred Items

- None
