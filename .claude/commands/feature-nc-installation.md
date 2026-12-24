---
allowed-tools:
  - Write
  - Read
  - Bash(nc_canary=1 notecove agent-instructions*)
  - Bash(nc_canary=1 notecove folder *)
  - Bash(nc_canary=1 notecove project *)
  - Bash(nc_canary=1 mkdir -p ~/.claude/skills/*)
  - Bash(nc_canary=1 ln -sf * ~/.claude/skills/feature-nc/SKILL.md)
  - Bash(nc_canary=1 cp * ~/.claude/skills/feature-nc/SKILL.md)
  - Bash(nc_canary=1 rm ~/.claude/skills/feature-nc/SKILL.md)
  - Bash(nc_canary=1 readlink *)
---

# Feature-NC Skill Installation

Configures the `feature-nc.md` skill for this Notecove instance by verifying or creating the required projects and folder, and writing a gitignored `.claude/feature-nc.local.json` with the resolved values. `feature-nc.md` itself stays generic (no personal IDs are ever written into it) — it reads this file at runtime.

Run this once before first use, or again to reconfigure for a different project setup.

---

## Steps

### 1. Check CLI

```bash
notecove agent-instructions
```

Confirm the CLI is reachable before proceeding.

### 2. List projects

```bash
notecove project list --json
```

The skill uses two projects:

| Role                     | Default `slugPrefix` | Description                                                      |
| ------------------------ | -------------------- | ---------------------------------------------------------------- |
| **Ticket source**        | `NOTE`               | Where feature tickets live (read-only; you show tasks from here) |
| **Implementation tasks** | `CLAU`               | Where the skill creates plan tasks during a session              |

### 3. Resolve ticket-source project

Find the project that contains feature/engineering tickets. If `NOTE` exists, use it. If not:

- List the available projects and ask the user: "Which project contains the feature tickets the skill should read? (default: NOTE)"
- Record the confirmed slug prefix as `{ticketProjectPrefix}`.

### 4. Resolve implementation-task project

Find or create the project where the skill will create plan tasks.

- If `CLAU` exists, use it.
- If not, ask the user: "Should I create a new project for implementation tasks, or use an existing one? (I'll create 'Claude' with slug CLAU by default.)"
  - If creating: `notecove project create "Claude" --json` — record the returned `slugPrefix` as `{implementationProjectPrefix}`.
  - If using an existing one: record the user-provided `slugPrefix` as `{implementationProjectPrefix}`.

### 5. Resolve or create the Claude parent folder

```bash
notecove folder list --json
```

Look for a root-level folder named `Claude` (no parent). This is where the skill creates per-feature subfolders.

- If found, record its `id` as `{claudeFolderId}`.
- If not found, ask the user: "No root-level 'Claude' folder found. Create one now?" If yes, `notecove folder create "Claude" --json` (omit `--parent` so it's created at root) and record the returned `id` as `{claudeFolderId}`. This must exist before `/feature-nc` can run — unlike the folder's per-feature subfolders (which `/feature-nc` creates itself each session), the top-level folder is resolved once here and stored in the rc file.

### 6. Write `.claude/feature-nc.local.json`

If the file already exists, read it first and tell the user its current values before overwriting (reconfiguration should be visible, not silent).

Write (from the repo root, alongside `.claude/commands/`):

```json
{
  "ticketProjectPrefix": "{ticketProjectPrefix}",
  "implementationProjectPrefix": "{implementationProjectPrefix}",
  "claudeFolderId": "{claudeFolderId}"
}
```

This file is gitignored (`.claude/feature-nc.local.json` — see `.gitignore`) — it holds personal Notecove IDs and must never be committed. `feature-nc.md` is never edited by this step; it stays identical across every installation.

### 7. Offer to make `/feature-nc` available globally

`feature-nc.md` (this repo's copy, at `.claude/commands/feature-nc.md`) only works as a slash command when the current directory is inside this repo, because that's how Claude Code discovers project-level commands. To use `/feature-nc` from any directory, it needs to also exist as a Skill at `~/.claude/skills/feature-nc/SKILL.md`.

First check current state: `readlink ~/.claude/skills/feature-nc/SKILL.md` (if it errors, the path doesn't exist or isn't a symlink — check with `Read` whether a plain file is there instead). Report what you find, then ask the user to choose:

- **Symlink (recommended)**: `~/.claude/skills/feature-nc/SKILL.md` becomes a symlink to this repo's `.claude/commands/feature-nc.md` (absolute path). Always in sync with this repo's copy — edits here are picked up immediately, no re-install needed. If the target already points here, say so and skip re-linking (idempotent). If something else is there (a different file, or a symlink elsewhere), show the user what it is and confirm before replacing it.
  ```bash
  mkdir -p ~/.claude/skills/feature-nc
  ln -sf "$(pwd)/.claude/commands/feature-nc.md" ~/.claude/skills/feature-nc/SKILL.md
  ```
- **Copy**: same target, but a one-time copy instead of a symlink. Warn the user this snapshot will drift the next time `feature-nc.md` changes in this repo — they'd need to re-run this copy step to pick up updates.
  ```bash
  mkdir -p ~/.claude/skills/feature-nc
  cp .claude/commands/feature-nc.md ~/.claude/skills/feature-nc/SKILL.md
  ```
- **Leave it repo-local**: do nothing. `/feature-nc` only works when run with this repo as the working directory.

### 8. Report

Tell the user:

- Ticket-source project: slug prefix + name
- Implementation-task project: slug prefix + name (note if created)
- Claude parent folder: id (note if created)
- Whether `.claude/feature-nc.local.json` was created or updated, and with what values
- Which of symlink / copy / repo-local-only was chosen for global availability, and the resulting state of `~/.claude/skills/feature-nc/SKILL.md`
