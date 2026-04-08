# Safe Merge to Main

Safely merge the current feature branch into `main` via fast-forward, without rewriting `main`'s history.

---

## Rules (NEVER violate these)

- **NEVER** run `git rebase <anything>` while on `main` — this rewrites main's history and causes push conflicts
- **NEVER** run `git merge` without `--ff-only` — we want fast-forward only
- If the branch cannot be fast-forward merged, rebase the **feature branch** onto main (not the other way around), then retry
- **NEVER** push unless the user explicitly says to

---

## Steps

1. **Verify you are on a feature branch** (not `main`). If already on `main`, stop and ask the user what they want to merge.

2. **Check that no other worktree has `main` checked out.**

   Run:

   ```bash
   nc_canary=1 git worktree list
   ```

   Parse the output. Each line looks like:

   ```
   /path/to/worktree  <sha>  [branch-name]
   ```

   If any line (other than the current worktree) ends with `[main]`, stop immediately and tell the user:

   > Another worktree at `<path>` already has `main` checked out. Please switch that worktree to a different branch before running `/merge-to-main` again.

   Do **not** proceed until the user resolves this.

3. **Check for uncommitted changes and untracked files.**

   Run:

   ```bash
   nc_canary=1 git status --porcelain
   ```

   Parse the output into two categories:

   - **Tracked changes**: any line where the first two characters are **not** `??` — staged additions, modifications, deletions, renames
   - **Untracked files**: lines starting with `??`

   If either category is non-empty, stop immediately and show them clearly, e.g.:

   ```
   Tracked changes not committed:
     M  src/foo.ts
     D  src/bar.ts

   Untracked files (not in .gitignore):
     WIP-feature.md
     makedev1
   ```

   For each non-empty category, ask the user what to do:

   - **For tracked changes** — choose one:
     - **Commit**: stage all tracked changes and commit (ask for a commit message)
     - **Discard**: revert them with `git restore <files>` — warn this is destructive and confirm before acting
     - **Leave**: proceed with the merge and leave the changes in place

   - **For untracked files** — choose one:
     - **Commit**: `git add <files>` then commit (ask for a commit message; can be combined with tracked-change commit if both are being committed)
     - **Delete**: `rm <files>` — confirm the full list before deleting
     - **Leave**: proceed with the merge and leave the files in place

   Do **not** proceed to step 4 until the user has given a choice for every non-empty category and any chosen actions have been carried out.

4. **Rebase the feature branch on top of `main`** — replays your feature commits on top of `main`'s current tip. This rewrites only the feature branch commits; nothing at or below `main`'s tip is touched:

   ```bash
   nc_canary=1 git rebase main
   ```

   - If conflicts arise, resolve them, then `git rebase --continue`. Report conflicts to the user.

5. **Switch to main:**

   ```bash
   nc_canary=1 git checkout main
   ```

6. **Fast-forward merge only:**

   ```bash
   nc_canary=1 git merge --ff-only <feature-branch>
   ```

   - If this fails with "not a fast-forward", something went wrong in step 4. Stop and report to the user — do NOT fall back to a regular merge or rebase of main.

7. **Verify the result:**

   ```bash
   nc_canary=1 git log --oneline -5
   nc_canary=1 git status
   ```

8. **Clean up the feature branch and restore the worktree:**

   Delete the (now-merged) feature branch:

   ```bash
   nc_canary=1 git branch -d <feature-branch>
   ```

   Restore the worktree to its own-name branch so it shows green in `wt-status` and is available for the next `begin-change`:

   ```bash
   nc_canary=1 git checkout "$(basename "$PWD")"
   ```

9. **Report to the user**: show them the new tip of `main` and confirm it matches the feature branch tip. Ask if they want to push.
