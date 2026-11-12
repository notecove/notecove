---
allowed-tools:
  - Bash(nc_canary=1 git *)
  - Bash(nc_canary=1 pnpm *)
  - Bash(nc_canary=1 ./scripts/release.sh *)
  - Bash(nc_canary=1 ./scripts/release-linux-container.sh *)
  - Bash(nc_canary=1 ./scripts/build-release-headless.sh *)
  - Bash(nc_canary=1 ./scripts/upload-release.sh *)
  - Bash(nc_canary=1 ./scripts/upload-headless-release.sh *)
  - Bash(nc_canary=1 cd website && ./deploy.sh *)
  - Bash(nc_canary=1 notecove task *)
  - Bash(nc_canary=1 curl *)
  - Bash(nc_canary=1 ls *)
  - Bash(nc_canary=1 cp *)
  - Bash(nc_canary=1 node -p *)
  - Bash(nc_canary=1 node -e *)
  - Bash(nc_canary=1 open *)
  - Bash(nc_canary=1 npx @electron/fuses *)
---

# NoteCove Release Skill

Automates the NoteCove release process. Detects the current release state and offers the appropriate next action.

**Usage:** `/release [patch|minor|major|x.y.z] [rc]`

- If a bump-type argument is given, it is treated as the version bump type for a new release.
- If `rc` is also given (e.g. `/release patch rc`), run Mode 1 in **RC mode** — see the "RC mode" note under 1.1 and step 1.7.8a. Use RC mode to get a headless build published for a version that hasn't shipped on desktop yet, so it can be tested with `notecove headless-install` on another machine before committing to a full release.
- If no argument is given, the skill checks for an in-progress release first.

---

## Step 1: Detect release state

Run the following to understand current state:

```bash
# Get all release/* branches
nc_canary=1 git branch --list 'release/*' --sort=-creatordate

# Get last git tag
nc_canary=1 git describe --tags --abbrev=0 2>/dev/null || echo "(no tags)"

# Check for existing release artifacts
nc_canary=1 ls desktop-release/ 2>/dev/null || echo "(no release dir)"
```

Based on the output, classify state as one of:

| State                           | Condition                                                           |
| ------------------------------- | ------------------------------------------------------------------- |
| **A: No release in progress**   | No `release/*` branch                                               |
| **B: Branch cut, no artifacts** | `release/vX.Y.Z` branch exists, no artifacts dir for that version   |
| **C: Built, not deployed**      | `release/vX.Y.Z` branch + artifacts in `desktop-release/{version}/` |
| **D: Ready to finalize**        | All of C, plus verify with user that deploy is complete             |

**If `$ARGUMENTS` is present** → assume state A (user wants to cut a new release), but warn if a release branch already exists.

**If `$ARGUMENTS` is absent** → check state before assuming anything. Most likely resuming.

Present findings to the user and offer the appropriate action:

- **State A or $ARGUMENTS given** → Offer: "Cut a new release (Mode 1)"
- **State B** → Offer: "Resume build from existing branch, or restart"
- **State C** → Offer: "Deploy release vX.Y.Z (Mode 2)"
- **State D** → Offer: "Finalize release — tag and merge to main (Mode 3)"

**Wait for user confirmation before proceeding.**

---

## Mode 1: Cut Release

_Used when: no release in progress, or user wants to start fresh._

### 1.1 Determine version bump type

If `$ARGUMENTS` contains `patch`, `minor`, `major`, or a semver like `1.2.3`, use it directly.

Otherwise, ask: **"What type of release? (patch / minor / major / x.y.z)"** and wait for the answer.

**RC mode:** If `$ARGUMENTS` contains `rc`, set `RC_MODE=true` for this run. RC mode exists for testing a headless build against a desktop build that hasn't shipped yet — e.g. installing the freshly-built (but not-yet-deployed) macOS `.dmg` on a second Mac and running `notecove headless-install` there, which only works if a matching headless release has been published to `notecove.io/updates/headless/` for that exact version. Mode 1 runs the same way in RC mode through step 1.7.7; step 1.7.8a (RC-only) then publishes just the headless artifacts and pauses for a manual cross-machine test before continuing to 1.9/1.10. The desktop artifacts themselves are still only installed manually (by copying the `.dmg`) — they are not deployed or auto-update-visible until Mode 2.

### 1.2 Verify starting point

```bash
nc_canary=1 git branch --show-current
nc_canary=1 git status --short
```

- If not on `main`, warn: "You're on branch `{branch}`. Release should be cut from `main`." Ask whether to continue or switch to main.
- If there are uncommitted changes, warn and ask whether to continue.

### 1.3 Confirm

Show the user:

- Current version: `node -p "require('./package.json').version"`
- Bump type: `{patch|minor|major|x.y.z}`
- What will happen: create `release/vX.Y.Z` from `main`, run CI, build artifacts

**Ask: "Proceed? (yes/no)"** — wait for confirmation.

### 1.4 Create release branch

```bash
nc_canary=1 git checkout main
nc_canary=1 git pull
nc_canary=1 git checkout -b release/vX.Y.Z
```

Replace `vX.Y.Z` with the computed next version. To preview the new version:

```bash
nc_canary=1 node -e "
const v = require('./package.json').version.split('.').map(Number);
const bump = '{BUMP_TYPE}';
if (bump === 'patch') v[2]++;
else if (bump === 'minor') { v[1]++; v[2] = 0; }
else if (bump === 'major') { v[0]++; v[1] = 0; v[2] = 0; }
else { process.stdout.write(bump); process.exit(0); }
process.stdout.write(v.join('.'));
"
```

### 1.5 Run CI (excluding iOS)

```bash
nc_canary=1 pnpm ci-local --skip-ios > /tmp/release-ci.log 2>&1
```

Redirect output to file. If the command fails (exit code non-zero), read the log and report the failure — **do not proceed**. Show the user which check failed and the relevant error output.

If CI passes, tell the user and continue.

### 1.6 Generate changelog

Do this **before** running the release build so the changelog is included in the release commit.

**Step 1: Compute new version (without bumping yet)**

```bash
nc_canary=1 node -e "
const v = require('./package.json').version.split('.').map(Number);
const bump = '{BUMP_TYPE}';
if (bump === 'patch') v[2]++;
else if (bump === 'minor') { v[1]++; v[2] = 0; }
else if (bump === 'major') { v[0]++; v[1] = 0; v[2] = 0; }
else { process.stdout.write(bump); process.exit(0); }
process.stdout.write(v.join('.'));
"
```

**Step 2: Get the last tag timestamp**

```bash
nc_canary=1 git tag --sort=-version:refname | head -1
nc_canary=1 git log -1 --format=%at {LAST_TAG}
```

**Step 3: Fetch all Done tasks from NOTE project**

```bash
nc_canary=1 notecove task list --project NOTE --state Done --json > /tmp/release-done-tasks.json 2>&1
```

**Step 4: Filter and review candidates**

Filter tasks whose `modified` timestamp (ms) is after the last tag timestamp (seconds × 1000). Present the list to the user and ask them to confirm which tasks belong to this release — some Done tasks may be stale leftovers from a previous release that weren't cleaned up.

Exclude internal/meta tasks (CI improvements, skill changes, tooling-only changes). Use user-facing language.

**Step 5: Create the changelog file**

Write `website/src/content/changelog/v{NEW_VERSION}.md` using the Write tool:

```markdown
---
title: 'v{NEW_VERSION}'
version: '{NEW_VERSION}'
date: '{TODAY_DATE}'
---

### New Features

- **Feature name** — What this enables for the user.

### Bug Fixes

- **Bug summary** — What was broken and how it's fixed.
```

Group items into "New Features", "Bug Fixes", and optionally "Data Integrity" or other categories as appropriate. Use user-facing language — describe the change from the user's perspective, not implementation details.

**Step 6: Build the website to verify**

```bash
nc_canary=1 pnpm --filter @notecove/website build > /tmp/release-website-build.log 2>&1
```

If it fails, read the log and report.

**Step 7: Wait for user approval**

Present the changelog to the user and **wait for them to review and approve** before proceeding to the build. They may want to edit it first.

### 1.7 Run release build

Remind the user that `release.sh` requires Apple notarization credentials:

- `APPLE_ID` env var must be set
- `APPLE_APP_SPECIFIC_PASSWORD` env var must be set

If either is missing, warn and abort — the build will fail during notarization.

```bash
nc_canary=1 ./scripts/release.sh {BUMP_TYPE} > /tmp/release-build.log 2>&1
```

This takes several minutes. Tell the user the build is running.

If it fails, read `/tmp/release-build.log`, report the failure, and abort.

After success, read the new version:

```bash
nc_canary=1 node -p "require('./package.json').version"
```

### 1.7.5 Verify Electron fuses on the built app

After the build succeeds, locate the built `.app` and verify that fuses were applied correctly.

**Step 1: Find the built app**

```bash
nc_canary=1 find "$REPO_ROOT/desktop-release/{NEW_VERSION}/mac-arm64" -name "NoteCove.app" -maxdepth 1 | head -1
```

Where `$REPO_ROOT` is the repository root and `{NEW_VERSION}` is the version just built (from step 1.7). Always use `mac-arm64` (Apple Silicon), never the plain `mac` directory (x64/Intel) — the dev machine is Apple Silicon, and the x64 build would run under Rosetta instead of testing natively.

**Step 2: Read the fuse state**

```bash
nc_canary=1 npx @electron/fuses read --app "/path/to/NoteCove.app"
```

**Step 3: Assert expected values**

The output must show:

| Fuse                                    | Expected     | Notes                                         |
| --------------------------------------- | ------------ | --------------------------------------------- |
| `RunAsNode`                             | Enabled      | Required for CLI                              |
| `EnableCookieEncryption`                | Disabled     | Intentional — avoids spurious Keychain prompt |
| `EnableNodeOptionsEnvironmentVariable`  | **Disabled** | Critical                                      |
| `EnableNodeCliInspectArguments`         | **Disabled** | Critical                                      |
| `EnableEmbeddedAsarIntegrityValidation` | Enabled      |                                               |
| `OnlyLoadAppFromAsar`                   | Enabled      |                                               |
| `LoadBrowserProcessSpecificV8Snapshot`  | Disabled     |                                               |
| `GrantFileProtocolExtraPrivileges`      | Enabled      | Required for ASAR `file://` support — see ADR |

If either of the bolded critical fuses (`EnableNodeOptionsEnvironmentVariable`, `EnableNodeCliInspectArguments`) show as **Enabled**, **abort the release** and investigate. This means `electronFuses` in `electron-builder.json5` may have been changed or electron-builder did not apply them.

For reference, see `ADR/security/electron-hardening.md` for rationale on each fuse.

### 1.7.6 Run the production binary and smoke-test

After fuse verification passes, launch the built app and verify it works before committing.

**Step 1: Launch the app**

Reuse the `.app` path found in step 1.7.5:

```bash
nc_canary=1 open "/path/to/NoteCove.app"
```

Tell the user: **"The app is launching — wait for it to fully load before going through the checklist."** (`open` returns immediately; the app may still be starting.)

**Step 2: Smoke-test checklist**

Ask the user to verify each item:

- [ ] App launches without crash
- [ ] Profile loads / data appears
- [ ] Can open or create a note
- [ ] Sync indicator is visible
- [ ] No error dialogs on startup

**Step 3: Confirm**

**Ask: "Does the app pass the smoke test? (yes/no)"**

If **no**: abort the release. Do not proceed further. Ask the user to investigate and re-run the build.

If **yes**: continue.

---

### 1.7.65 Build Linux desktop release artifacts

Builds from `git archive HEAD` inside a podman/docker container — **not** the working tree — so this step only produces the right version if the version-bump + changelog has already been committed on the release branch. If you haven't committed yet (e.g. you're running this before step 1.7.8), either commit first or expect this to build the wrong (pre-bump) version and fail or produce mismatched output.

```bash
nc_canary=1 ./scripts/release-linux-container.sh > /tmp/release-build-linux.log 2>&1
```

Requires podman (or docker) with the machine running. Takes several minutes — it builds a container image, installs deps, and runs `release-linux.sh` inside, cross-building x64 and arm64. Output lands directly in `desktop-release/{NEW_VERSION}/` alongside the macOS artifacts.

If it fails, read `/tmp/release-build-linux.log`, report the failure, and abort. A common failure mode if run before committing: the script reports the working-tree version (e.g. "Version: 1.4.1 (from committed HEAD)" even though HEAD doesn't actually have that version yet) and warns `uncommitted changes are NOT included in the container build`, then the final `cp` from the container's actual (older-versioned) output directory into `desktop-release/{NEW_VERSION}/` fails or silently does nothing because the paths don't match. If you see that warning, stop, commit (step 1.7.8), and re-run this step.

After success:

```bash
nc_canary=1 ls -lh desktop-release/{NEW_VERSION}/ | grep -iE "linux|AppImage|\.deb|\.rpm"
```

### 1.7.7 Build headless daemon release artifacts

The headless daemon (`notecove-headless`) ships as a separate set of SEA tarballs, downloaded on demand by `notecove install-headless` (see `packages/cli/src/headless-install/download-release.ts`). Build them now so Mode 2 can upload them alongside the desktop artifacts.

```bash
nc_canary=1 ./scripts/build-release-headless.sh > /tmp/release-build-headless.log 2>&1
```

This builds `darwin-arm64` natively and cross-builds `linux-x64`/`linux-arm64` via podman containers (see `scripts/headless-sea-linux-build.sh`) — it takes several minutes and requires podman to be running. If it fails, read the log, report the failure, and abort.

After success, confirm the tarballs exist:

```bash
nc_canary=1 ls -lh headless-release/{NEW_VERSION}/tarballs/
```

### 1.7.8 Commit and push the version bump and changelog

`release.sh` modifies `package.json` files and other version references but does NOT commit them. Commit now, right after the builds succeed and **before** any RC test or any wait on an external build (e.g. the Windows build, built separately — see Mode 2 — which needs to check out this branch to get the right version/changelog):

```bash
nc_canary=1 git add -A
nc_canary=1 nc_ci_passed=1 git commit -m "release: v{NEW_VERSION}"
nc_canary=1 nc_user_said_push=1 git push -u origin release/v{NEW_VERSION}
```

Pushing requires the same confirmation as any other push (`nc_user_said_push=1`) — ask first if it hasn't already been given for this release. Pushing early means `release/v{VERSION}` is now resumable/checkoutable from anywhere (the Windows VM, another worktree) with the correct version baked in.

### 1.7.8a RC mode only: publish headless and run the cross-machine test

Skip this step entirely unless `RC_MODE=true` (see step 1.1).

**Step 1: Publish just the headless artifacts**

Do **not** run this yourself — print the command for the user to run (same reasoning as Mode 2's uploads: it touches production):

```
Run this to publish the headless release for v{NEW_VERSION} (desktop is NOT deployed yet — this only affects `notecove install-headless` run from a CLI already on v{NEW_VERSION}):

  ! ./scripts/upload-headless-release.sh {NEW_VERSION} andycsillag@thecsillags.com:notecove.io/updates/headless/
```

Wait for the user to confirm it succeeded.

**Step 2: Hand off the desktop build for manual install**

Tell the user the arm64 `.dmg` is at `desktop-release/{NEW_VERSION}/NoteCove-{NEW_VERSION}-arm64.dmg` and that they'll copy it to the test machine manually (no auto-update path exists for it yet, since Mode 2 hasn't run).

**Step 3: Wait for the test result**

Ask: **"Did the headless install/test on the other machine succeed? (yes/no)"**

If **no**: stop here. Ask the user what needs to change. If they fix something and rebuild, step 1.7.7 and this step's publish will need to be re-run before trying again (re-running `upload-headless-release.sh` for the same version is safe — it just overwrites the published manifest/tarballs).

If **yes**: continue to step 1.9. The release branch is already committed and pushed (step 1.7.8); nothing else needs to change before resuming the normal flow.

### 1.9 Delete released Done tasks

Delete the Done tasks from NOTE project that were included in this release. Ask the user to confirm before deleting:

```bash
nc_canary=1 notecove task delete {SLUG} --project NOTE --yes
```

If there are no done tickets to include, skip this step.

### 1.10 Present summary and pause

Show:

1. Changelog file created: `website/src/content/changelog/v{NEW_VERSION}.md`
2. Artifact list: `ls -lh desktop-release/{NEW_VERSION}/` (macOS + Linux; Windows is still missing at this point — see Mode 2 step 2.1.5)
3. Reminder: if the Windows build hasn't been started yet, now is the time — it needs to check out the already-pushed `release/v{NEW_VERSION}` branch (step 1.7.8) to get the right version/changelog, and drops its output in `~/Documents/NoteCove-release/` for Mode 2 to pick up
4. Next step: run `/release` (no args) to deploy

**Wait for user to review before finishing Mode 1.**

---

## Mode 2: Deploy

_Used when: release branch exists and artifacts are built._

### 2.1 Detect version

```bash
nc_canary=1 git branch --list 'release/*' --sort=-creatordate | head -1
```

Extract version from branch name (e.g. `release/v0.4.0` → `0.4.0`).

### 2.1.5 Pick up the Windows build

Windows artifacts are built separately (on a Windows VM, via Parallels) from `scripts/release-windows.sh`, which must be run against the already-committed `release/v{VERSION}` branch (step 1.7.8). They land in a shared drop folder, `~/Documents/NoteCove-release/`, which **accumulates across releases** — e.g. an old `NoteCove Setup 1.3.0.exe` can still be sitting next to the new `NoteCove Setup 1.4.0.exe`. Never assume "the newest file" or "the only `.exe`" is the right one — match by exact version and validate before copying.

**Step 1: Check the drop folder**

```bash
nc_canary=1 ls -la ~/Documents/NoteCove-release/
nc_canary=1 cat ~/Documents/NoteCove-release/latest.yml
```

**Step 2: Validate**

- Confirm `latest.yml`'s `version:` field equals `{VERSION}` exactly. If it doesn't match, **stop** — the Windows build for this release hasn't been dropped in yet (or the folder has a stale `latest.yml` from a previous release). Ask the user to run the Windows build and drop its output there before continuing.
- Confirm a file named exactly `NoteCove Setup {VERSION}.exe` exists in that folder.

**Step 3: Copy into desktop-release**

```bash
nc_canary=1 mkdir -p desktop-release/{VERSION}
nc_canary=1 cp "$HOME/Documents/NoteCove-release/NoteCove Setup {VERSION}.exe" desktop-release/{VERSION}/
nc_canary=1 cp "$HOME/Documents/NoteCove-release/NoteCove Setup {VERSION}.exe.blockmap" desktop-release/{VERSION}/ 2>/dev/null || true
nc_canary=1 cp ~/Documents/NoteCove-release/latest.yml desktop-release/{VERSION}/latest-win.yml
```

The `.blockmap` is optional (electron-builder may or may not produce one depending on config) — don't fail the release if it's missing, just note it.

### 2.2 Verify artifacts

Check that all expected artifacts are present in `desktop-release/{VERSION}/`:

```bash
nc_canary=1 ls -lh desktop-release/{VERSION}/
```

Required files (fail if any are missing):

- macOS: at least one `*.dmg`, at least one `*-mac.zip`, `latest-mac.yml`
- Linux: at least one `*.AppImage`, `latest-linux.yml`
- Windows: `*.exe` (named `NoteCove Setup VERSION.exe`), `latest-win.yml`

Optional (warn if missing but don't block):

- Linux: `*.deb`, `*.rpm`
- Windows: `*.exe.blockmap`

Also check the headless daemon tarballs built in step 1.7.7:

```bash
nc_canary=1 ls -lh headless-release/{VERSION}/tarballs/
```

Required: `notecove-headless-{VERSION}-darwin-arm64.tar.gz`, `notecove-headless-{VERSION}-linux-x64.tar.gz`, `notecove-headless-{VERSION}-linux-arm64.tar.gz`. If any are missing, go back and run `./scripts/build-release-headless.sh` before continuing.

### 2.3 Confirm deploy

Show the user:

- Version: `{VERSION}`
- Destination: `andycsillag@thecsillags.com:notecove.io/updates`
- Files to upload (from the `ls` output above)

**Ask: "Deploy v{VERSION} to production? (yes/no)"** — wait for confirmation.

### 2.4 Upload

Do **not** run the upload yourself. Print the commands for the user to run:

```
Run this to upload the desktop release artifacts:

  ! ./scripts/upload-release.sh {VERSION} andycsillag@thecsillags.com:notecove.io/updates

Run this to upload the headless daemon artifacts:

  ! ./scripts/upload-headless-release.sh {VERSION} andycsillag@thecsillags.com:notecove.io/updates/headless/
```

If this release went through RC mode (step 1.7.8a), the headless artifacts may already be published for this exact version. Re-running `upload-headless-release.sh` is safe either way (it just overwrites with the same or updated tarballs/manifest) — ask the user if they want to skip it only if they're confident nothing changed since the RC publish.

Tell the user to paste those into the prompt (the `!` prefix runs it in the terminal session). Wait for them to confirm both succeeded before proceeding.

### 2.5 Deploy website

Do **not** run the website deploy yourself. Print the command for the user to run:

```
Run this to deploy the website:

  ! cd website && ./deploy.sh
```

Tell the user to paste that into the prompt. Wait for them to confirm it succeeded before proceeding.

### 2.6 Verify

After the user confirms both deploys succeeded, verify the manifests are live:

```bash
nc_canary=1 curl -sf https://notecove.io/updates/latest-mac.yml | head -5
nc_canary=1 curl -sf https://notecove.io/updates/latest-linux.yml | head -5
nc_canary=1 curl -sf https://notecove.io/updates/latest-win.yml | head -5
nc_canary=1 curl -sf https://notecove.io/updates/downloads.json | python3 -m json.tool
nc_canary=1 curl -sf https://notecove.io/updates/headless/headless-latest.json | python3 -m json.tool
```

If any `curl` fails (exit code non-zero), warn the user — the file may not have propagated yet.

Report: "v{VERSION} is live. Auto-update manifest and website download manifest are accessible."

Tell the user the next step: run `/release` (no args) to finalize (tag + merge to main).

---

## Mode 3: Finalize

_Used when: release has been deployed and verified. Tags the release and merges the version bump back to main._

### 3.1 Detect version

```bash
nc_canary=1 git branch --list 'release/*' --sort=-creatordate | head -1
```

### 3.2 Confirm

Show the user:

- Release branch: `release/v{VERSION}`
- Tag to create: `v{VERSION}`
- Will merge version bump commit back to `main`

**Ask: "Finalize v{VERSION}? This will create the git tag and push to main. (yes/no)"** — wait.

### 3.3 Tag

```bash
nc_canary=1 git checkout release/v{VERSION}
nc_canary=1 git tag v{VERSION}
```

### 3.4 Merge back to main

Rebase the release branch on top of the latest main (brings in any new commits that landed while the release was being built), then fast-forward main:

```bash
# Rebase release branch onto latest main
nc_canary=1 git checkout release/v{VERSION}
nc_canary=1 git pull origin main --rebase

# Fast-forward main to include the version bump commit
nc_canary=1 git checkout main
nc_canary=1 git merge --ff-only release/v{VERSION}
```

If the rebase has conflicts, stop and ask the user to resolve them manually before continuing.

After merging:

```bash
nc_canary=1 git log --oneline -5
```

Show the user the resulting commit history and confirm it looks right.

### 3.5 Push

**Ask: "Push main and tags to origin? (yes/no)"** — wait.

```bash
nc_canary=1 nc_user_said_push=1 git push origin main
nc_canary=1 nc_user_said_push=1 git push origin v{VERSION}
```

### 3.6 Cleanup

Ask: "Delete the release branch `release/v{VERSION}`? (yes/no)"

If yes:

```bash
nc_canary=1 git branch -d release/v{VERSION}
nc_canary=1 nc_user_said_push=1 git push origin --delete release/v{VERSION}
```

### 3.7 Done

Report:

- Tag `v{VERSION}` pushed
- `main` is up to date
- Release is complete

---

## Notes

- `release.sh` requires `APPLE_ID` and `APPLE_APP_SPECIFIC_PASSWORD` env vars for macOS notarization
- `release.sh` (step 1.7) only builds macOS. Linux is built locally via `release-linux-container.sh` (step 1.7.65, needs podman/docker). Windows is built separately on a Windows VM and dropped in `~/Documents/NoteCove-release/` (picked up in step 2.1.5)
- The full build (Mode 1) takes 10–20 minutes
- Deploy (Mode 2) requires SSH access to `andycsillag@thecsillags.com`
- All destructive steps (tag, push, deploy) require explicit confirmation
- RC mode (`/release patch rc`) publishes a headless build for a version ahead of its desktop release, to test `notecove headless-install` on another machine by manually installing the not-yet-deployed `.dmg` there first — see step 1.1 and 1.7.8a
