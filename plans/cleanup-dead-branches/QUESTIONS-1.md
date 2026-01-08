# Questions - Round 1

## Current State Analysis

I found **83 local branches** in this repo. After checking:

- **80+ branches** are already merged into `main`
- Very few branches have remote tracking (most are local-only)
- Branches marked with `+` are worktrees (e.g., `ios-app`, `notecove-4`, `playing-with-knip`)

## Questions

### 1. Scope of cleanup

Should the script handle:

- **a)** Only local merged branches
- **b)** Local merged branches + prune stale remote-tracking refs
- **c)** Also delete remote branches on origin (if they exist and are merged)

a

### 2. Protected branches

Which branches should **never** be deleted? I assume at minimum:

- `main`
- Current branch (whatever is checked out)
- Worktree branches (`+` prefixed)

Any others to protect? (e.g., `notecove-3` which has a remote tracking branch?)

no.

### 3. Dry-run mode

Should the script:

- **a)** Default to dry-run (show what would be deleted), require a flag to actually delete
- **b)** Default to delete, require a flag to dry-run
- **c)** Always interactive (prompt before each deletion)

b

### 4. Location

Where should the script live?

- **a)** `scripts/cleanup-branches.sh` (committed to repo)
- **b)** Just give you a one-off script to run (not committed)

a

### 5. Unmerged branches

What about branches that are NOT merged into main but look abandoned? Should the script:

- **a)** Ignore them entirely
- **b)** List them separately for manual review
- **c)** Offer to delete them with a separate flag/confirmation

b
