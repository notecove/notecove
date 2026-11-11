# GH #33 (narrowed): `notecove install-headless` service installer

**Overall Progress:** `~85%` (Phases 1-5 done — packaging, platform detection, build-on-demand, service unit generation, the `install-headless` command itself, and the docs rewrite. Only Phase 6, real-target E2E verification, remains.)

**Source ADR:** `ADR/architecture/headless-disconnected-mode.md` — "Deferred Components" section,
lines 601-608. That ADR deliberately split the old monolithic `notecove serve --install-headless`
flow into two pieces:

- Provisioning (CLI + Node onto the remote) → already shipped as `notecove install-cli --ssh host`.
- SD sync → already shipped as `notecove link --ssh host` / `notecove sync-agent` (standalone, no
  daemon dependency).
- **Remaining, narrower scope (this plan):** "only the service-installer half (systemd/launchd
  unit, headless Electron startup) — it would call `install-cli` as its own first step rather than
  reimplementing provisioning."

This plan does **not** reimplement provisioning or SD sync. It builds the one piece that's
genuinely missing: get the prebuilt headless SEA bundle onto a remote machine and keep it running
as a service.

## Why the existing docs page is wrong and must be rewritten (Phase 5)

`website/src/content/howto/set-up-headless-daemon.md` currently describes the deferred monolithic
flow: platform-detected download from a release server, `--with-auth` config copy, rsync SD
bootstrap, all bundled into one `serve --install-headless` step. None of that matches the ADR or
this plan:

- There's no headless release server/download cache (`~/.local/lib/notecove-releases/`) — doesn't
  exist and isn't being built here.
- SD bootstrap is `notecove link`'s job, not this command's.
- The Electron/GTK runtime library prerequisite section is **stale** — the headless daemon was
  rewritten to Node SEA (no Electron dependency at all; see `build-headless-sea.ts`'s own doc
  comment and the bare-`debian:bookworm-slim`-container validation in
  `scripts/headless-sea-linux-build.sh`, which proves zero system dependency, not just zero Node).
- The claimed install path `~/.notecove.d/notecove-desktop` appears nowhere in actual code.

## Design decisions (documented here so they're reviewable/editable, not buried in code)

1. **Command name:** `notecove install-headless --ssh user@host`. Standalone verb-first command,
   matching the existing `install-cli` naming convention — not a flag on `serve` (that framing was
   specifically the deferred design the ADR moved away from).
2. **What's already self-contained:** `build-headless-sea.ts` already builds the CLI SEA binary
   into the _same_ output directory as the daemon (see its step 6 / `build-sea.ts`). The shipped
   bundle needs **no system Node on the remote at all** — for either the daemon or the CLI. So
   `install-headless` ships a fully self-contained bundle; it does not depend on `install-cli` for
   the headless daemon itself to run.
3. **Why call `install-cli` anyway:** per the ADR's explicit instruction, so that `notecove link
--ssh host` / `notecove serve --ssh host` _also_ work against this remote afterward without a
   separate manual step — those code paths use the plain `cli.cjs` + system-Node provisioning,
   which is a different mechanism from the self-contained SEA bundle. Calling it is a convenience,
   not a hard runtime dependency of the daemon.
4. **Packaging:** new `.tar.gz` of the `headless-release/{version}/{platform}-{arch}/` directory.
   Doesn't exist yet — current scripts leave it as a plain directory.
5. **Build-on-demand:** if the required `{platform}-{arch}` build isn't already present locally,
   `install-headless` builds it:
   - `darwin-arm64` target → `tsx packages/desktop/scripts/build-headless-sea.ts` (native build;
     works from a `darwin-arm64` host; cross-arch to `darwin-x64` is rejected everywhere upstream).
   - `linux-x64` / `linux-arm64` target → `scripts/headless-sea-linux-build.sh <arch>` (needs
     `podman`; fails with a clear "install podman" error if missing, no silent fallback).
   - Anything else (notably `darwin-x64`) → fails fast with the existing
     `assertCrossArchBuildSupported` error text.
   - `--binary <dir-or-tarball>` flag skips detection/build entirely (mirrors the old docs' escape
     hatch for local/beta builds, kept because it's still useful for dev testing).
6. **Remote layout:**
   - `~/.notecove/headless/releases/{version}-{platform}-{arch}.tar.gz` (uploaded, kept for
     rollback)
   - `~/.notecove/headless/versions/{version}/` (extracted)
   - `~/.notecove/headless/current` → symlink to the active version dir (atomic swap on upgrade)
   - `~/.notecove/headless/data/` (daemon `--data-dir`)
7. **Service unit — user-level, not system-level.** Both systemd and launchd units are installed
   at the **user** level (`systemctl --user`, `~/Library/LaunchAgents/`), not system-level
   (`systemctl` as root, `/Library/LaunchDaemons/`). Rationale: this command only has SSH access as
   whatever user it logged in as — no assumption of passwordless sudo. Documented tradeoffs:
   - **Linux:** a user-level systemd unit does not persist after the user's last session ends
     unless lingering is enabled. `install-headless` runs `loginctl enable-linger $USER` as part of
     install (this itself needs the user to have polkit permission, which is the normal default for
     a non-root login user on most distros; if it fails, surface the error rather than silently
     continuing — the daemon would otherwise die the moment the SSH session that installed it
     closes).
   - **macOS:** a LaunchAgent only runs while the user is logged in (console or SSH-kept-alive
     session), unlike a LaunchDaemon which runs system-wide pre-login. A LaunchDaemon needs root
     (`sudo launchctl bootstrap system/...`), which this command does not assume it has. This is a
     known, documented limitation for the Mac-mini-as-headless-remote case — call it out plainly in
     the rewritten docs page rather than silently under-delivering on "runs even after reboot before
     login."
8. **Idempotent re-run / upgrade:** re-running `install-headless` against a remote that already has
   a version installed: uploads the new version alongside the old, stops the service, swaps the
   `current` symlink, restarts. Old version dirs are _not_ auto-deleted (rollback safety) — pruning
   old versions is out of scope for v1.

## Tasks

### Phase 1: Packaging — `.tar.gz` of a `headless-release/{version}/{platform}-{arch}/` dir

- [x] 🟩 **Step 1: Failing test for the packaging function**
  - [x] 🟩 New module `packages/cli/src/headless-install/package-release.ts` exporting
        `packageHeadlessRelease(dir: string, outTarball: string): Promise<void>`.
  - [x] 🟩 Write `packages/cli/src/headless-install/__tests__/package-release.test.ts`: build a
        fixture dir with a fake binary + `node_modules/` + `package.json`, call
        `packageHeadlessRelease`, assert the tarball exists and `tar -tzf` lists the expected
        entries with paths relative to the dir root (no absolute-path leakage), and that file modes
        (executable bit on the binary) survive round-trip through extraction into a temp dir.
  - [x] 🟩 Test fails (module doesn't exist yet — RED). Confirmed.
  - [x] 🟩 Update PLAN.md
- [x] 🟩 **Step 2: Implement packaging**
  - [x] 🟩 Implemented via shelling out to the system `tar -czpf` (matches the project's existing
        convention of shelling out to `tar`/`curl` in `resolve-node-binary.ts` rather than adding a
        new npm tar dependency). `-p` preserves the executable bit through the round trip.
  - [x] 🟩 Test from Step 1 passes (GREEN): 4/4 tests pass.
  - [x] 🟩 Update PLAN.md

### Phase 2: Remote platform/arch detection + build-on-demand orchestration — DONE

- [x] 🟩 **Step 1+2: platform detection (mocked SSH)**
  - [x] 🟩 `packages/cli/src/headless-install/detect-remote-platform.ts`: `detectRemotePlatform`.
        Exported `sshExec`, `scpCopy`, `lastLine`, `nodeBootstrapTarget` from
        `remote-cli-provision.ts` (behavior-unchanged visibility edits, re-verified its 49 existing
        tests still pass) instead of reimplementing SSH plumbing/uname normalization.
  - [x] 🟩 4/4 tests pass: darwin/arm64, linux/x64, linux/arm64 normalization, unrecognized-platform
        error.
  - [x] 🟩 Update PLAN.md
- [x] 🟩 **Step 3+4: build-on-demand resolution**
  - [x] 🟩 `packages/cli/src/headless-install/build-release.ts`: `resolveLocalBuildDir` (pure fs
        check) + `buildHeadlessRelease` (dispatches to `pnpm run build:headless-sea` for
        darwin/arm64, `scripts/headless-sea-linux-build.sh` for linux/x64 or linux/arm64 after a
        podman-availability pre-check; rejects darwin/x64 and non-darwin-host darwin targets before
        shelling out, via the CLI's own `assertCrossArchBuildSupported`).
  - [x] 🟩 8/8 tests pass (mocked `execFileSync`; real builds are covered by existing build-script
        CI, not re-tested here).
  - [x] 🟩 Update PLAN.md

### Phase 3: systemd unit + launchd plist generation (pure functions, no I/O) — DONE

- [x] 🟩 **Step 1+2: unit-file content generation**
  - [x] 🟩 `packages/cli/src/headless-install/generate-service-unit.ts`:
        `generateSystemdUnit(opts): string` and `generateLaunchdPlist(opts): string`, where `opts`
        is `{ binaryPath, dataDir, profile }`. Both installed at user level per design decision 7.
  - [x] 🟩 4/4 golden-string tests pass: exact systemd unit content (`ExecStart` double-quoting,
        `Restart=on-failure`, `WantedBy=default.target`), a space-in-path/profile quoting case,
        exact plist `ProgramArguments`/`RunAtLoad`/`KeepAlive` content, and an XML-escaping case
        (`&` in a path) to catch a broken plist.
  - [x] 🟩 Update PLAN.md

### Phase 4: `notecove install-headless` command (orchestration, mocked-SSH tests) — DONE

- [x] 🟩 **Step 1: Failing integration-style test (mocked SSH) for the full command**
  - [x] 🟩 New lib orchestrator `packages/cli/src/headless-install/orchestrate.ts`
        (`installHeadlessOnRemote`) plus command file `packages/cli/src/commands/install-headless.ts`
        (`findRepoRoot` + Commander wiring), registered in `packages/cli/src/index.ts`.
  - [x] 🟩 `headless-install/__tests__/orchestrate.test.ts` mocks `detectRemotePlatform` and the
        SSH/scp boundary (`sshExec`/`scpCopy`/`installCliOnRemote` from `remote-cli-provision.ts`)
        while running the real `resolveLocalBuildDir`/`packageHeadlessRelease`/
        `generateSystemdUnit`/`generateLaunchdPlist` against a fixture local release dir. Covers:
        linux/x64 fresh install (packages, scp's, extracts, chmods, stops any existing service,
        swaps the `current` symlink, writes+enables the systemd unit, runs `loginctl
enable-linger`, calls the mocked `install-cli` provisioning), darwin/arm64 (launchd plist +
        `launchctl bootstrap`/`enable` instead, no systemd/loginctl calls), and idempotent re-run
        (uploads the new version, swaps the symlink, never calls `rm`).
  - [x] 🟩 `commands/__tests__/install-headless.test.ts` covers `findRepoRoot`'s directory walk,
        flag wiring (`--ssh` required, `--ssh-opts`/`--profile` default `'default'`/`--yes`), and
        the action handler's delegation + error/exit-code handling (orchestrator itself mocked).
  - [x] 🟩 11/11 new tests pass (GREEN); targeted + esm-import-extensions + typecheck + lint +
        format all clean for the touched files.
  - [x] 🟩 Update PLAN.md
- [x] 🟩 **Step 2: Implement the command**
  - [x] 🟩 Reuses `install-cli`'s provisioning directly (`installCliOnRemote` imported from
        `remote-cli-provision.ts`), not by shelling out to the `install-cli` subcommand. Its failure
        is caught and warned about, not fatal (design decision 3).
  - [x] 🟩 Update PLAN.md
- [x] 🟩 **Step 3: `--binary` escape hatch** — DONE
  - [x] 🟩 `installHeadlessOnRemote` takes `binaryPath?: string`; `resolveTarballPath` in
        `orchestrate.ts` ships a `.tar.gz` path through unchanged, packages a dir path through
        `packageHeadlessRelease` unchanged, and in both cases never calls
        `resolveLocalBuildDir`/`buildHeadlessRelease`. The command exposes `--binary <dir-or-tarball>`.
  - [x] 🟩 Two new orchestrator tests (dir case asserts `resolveLocalBuildDir`/
        `buildHeadlessRelease` are never called via `jest.spyOn`; tarball case asserts the tarball
        path is shipped unchanged) plus command-level flag-wiring/passthrough tests. 5/5 new tests
        pass (GREEN).
  - [x] 🟩 Update PLAN.md

### Phase 5: Docs rewrite — DONE

- [x] 🟩 Rewrote `website/src/content/howto/set-up-headless-daemon.md` to match this design:
      `notecove install-headless --ssh host` (not `serve --install-headless`), no release-server
      download/cache language, no rsync SD bootstrap or `--with-auth` config-copy step (the daemon
      and `notecove link` are documented as two independent pieces, with `notecove link --ssh
host` as its own step), dropped the stale Electron/GTK runtime library prerequisite section
      entirely (replaced with the real build-on-demand prerequisites: podman for Linux targets,
      must run from a Mac for darwin/arm64), corrected the remote install path to
      `~/.notecove/headless/`, documented what the daemon binary itself actually is (same local
      CLI-server stack as the desktop app, over a Unix socket, no embeddings/OCR/interactive SD
      prompts), and added a dedicated section on the systemd-lingering (`loginctl enable-linger`)
      and launchd-login-session (LaunchAgent-only, no root LaunchDaemon) caveats from design
      decision 7 above. Verified via `pnpm --filter @notecove/website build` (73 pages, clean) and
      `prettier --check`.
  - [x] 🟩 Update PLAN.md

### Phase 6: End-to-end verification

- [x] 🟩 Found via investigation before the real E2E run (not something mocked SSH tests could
      catch): `orchestrate.ts` always wired `--profile default` into the generated systemd
      unit/launchd plist but never created a profile by that name on the remote.
      `selectHeadlessProfile` (packages/desktop/src/main/headless-profile-selection.ts:74-79)
      throws when the named profile doesn't exist and no TTY is attached — exactly the case for a
      service-managed start — so every fresh install would crash-loop forever
      (`Restart=on-failure`/`RestartSec=5` on Linux, `KeepAlive=true` on macOS). Fixed with TDD
      (failing test first, confirmed RED, then implemented, confirmed GREEN):
  - [x] 🟩 Added `ensureRemoteProfileExists` (`packages/cli/src/headless-install/ensure-profile.ts`)
        — reads/parses `{dataDir}/profiles.json` on the remote (same path and shape
        `ProfileStorage` uses, since `appDataDir = dataDir` there), creates the named profile if
        missing, and never touches profiles already present. 4 unit tests
        (`__tests__/ensure-profile.test.ts`).
  - [x] 🟩 Wired into `installHeadlessOnRemote` right after `dataDir` is created and before the
        service is enabled. 1 new orchestrate.test.ts assertion covering ordering + content.
  - [x] 🟩 Updated the how-to doc (`website/src/content/howto/set-up-headless-daemon.md`) to
        mention the auto-created profile step and correct the flags table's "Profile id" → "Profile
        name" wording.
- [x] 🟩 Manual (not mocked-SSH) verification against a real local target: a podman container
      (debian:bookworm-slim, systemd as PID 1, sshd, key-based auth, `policykit-1` for
      `loginctl`), built for `linux/arm64` and run on an unused local port, standing in for a real
      remote. Running the actual `install-headless` CLI (not the mocked-SSH unit tests) against it
      found three real bugs the mocked tests structurally could not catch, because they assert on
      the SSH command strings issued, not on whether the local build/package output or the
      generated unit/plist content are actually _correct_:
  - **Bug: `loginctl enable-linger` → "Access denied".** Root cause: the container's base image
    had no `policykit-1`, so there was no polkit daemon to authorize the self-service loginctl
    action. Fix: added `policykit-1` to the test container's `Containerfile` (a test-infra fix, not
    a product fix — a real target host is far more likely to already have polkit, but it documents
    the dependency).
  - **Bug: Linux release packaging shipped the binary one directory level too deep.**
    `scripts/headless-sea-linux-build.sh` intentionally nests its build output under
    `headless-release/{version}/linux-{arch}/run/` (the `run/` subdir is what it bind-mounts into
    its own bare-container smoke-test step), but `resolveLocalBuildDir`/`buildHeadlessRelease`
    (`build-release.ts`) assumed the binary sat directly at `linux-{arch}/`, true only for darwin.
    Every real Linux install's remote `chmod +x` step failed because the extracted tarball's binary
    was actually one level deeper. Fixed `resolveLocalBuildDir` to resolve the `run/` subdirectory
    for `platform === 'linux'` (darwin unchanged, already flat). TDD: updated
    `build-release.test.ts`'s fixtures to the real nested layout first (confirmed they'd now catch
    this), then fixed. Also updated `orchestrate.test.ts`'s fixture helper the same way, so its
    linux-path tests exercise the real local layout through packaging end-to-end.
  - **Bug: the generated systemd unit / launchd plist used a literal `~`, which is never
    expanded.** `orchestrate.ts` built `remoteBinaryPath`/`dataDir` as `~/.notecove/headless/...`
    and passed them straight into `generateSystemdUnit`/`generateLaunchdPlist`. Every other command
    in this flow goes through `sshExec`'s `ssh host "<cmd>"`, where a real remote shell expands
    `~` — but systemd's `ExecStart=` and launchd's `ProgramArguments` are parsed directly by the
    service manager, not through a shell, so the literal `~` was never expanded and the service
    failed with "bad unit file setting" the moment it tried to start. Fixed by resolving the
    remote's actual home directory once (`echo $HOME` over `sshExec`, so it _does_ get shell
    expansion) and substituting it for `~` only in the paths handed to the unit/plist generators;
    the `~`-based paths are kept everywhere else (`sshExec` commands, the CLI's own
    human-readable output) since those are fine. TDD: added failing tests to
    `orchestrate.test.ts` asserting the written unit/plist contain an absolute path and no `~`,
    confirmed RED against the unfixed code, then fixed.
  - All three fixes verified against the real container: `install-headless` now completes with
    exit 0, and `systemctl --user status notecove-headless` shows `active (running)`, `NRestarts=0`,
    with the daemon's own logs confirming "Daemon ready" on its CLI socket.
  - [x] 🟩 Update PLAN.md

## Post-v1 addition: release hosting/download (v1.4.0)

Reversing the "out of scope" call below: without a repo checkout, `install-headless` was
completely unusable for an installed end-user CLI — `findRepoRoot()` threw fatally, and even
past that, version resolution (`readDesktopPackageVersion`) itself required reading
`packages/desktop/package.json` from inside a checkout. Both are now fixed, shipped as part of
the 1.4.0 release:

- `findRepoRoot()` failure in `install-headless.ts` is no longer fatal — falls back to
  `repoRoot: null`.
- Version source switched from reading `package.json` to the baked-in `CLI_VERSION` constant
  (`packages/cli/src/version.ts`), which works identically with or without a checkout.
- New `packages/cli/src/headless-install/download-release.ts`: downloads a published release
  tarball from `https://notecove.io/updates/headless/headless-latest.json`, verifies its sha256,
  and caches it under `~/.notecove/headless-cache/{version}/{platform}-{arch}/`.
- Resolution order in `orchestrate.ts`'s `resolveTarballPath`: `--binary` override → local
  `headless-release/` build-dir cache (requires a checkout) → download from notecove.io (works
  without one) → build-on-demand (requires a checkout + podman/Xcode) → clear `--binary` error.
  A checksum mismatch on a release the manifest claims to have throws rather than silently
  falling back — only "no matching release" cases return `null`.
- New `scripts/build-release-headless.sh` (builds all 3 targets into
  `headless-release/{version}/tarballs/`) and `scripts/upload-headless-release.sh` (uploads them
  - generates `headless-latest.json`), wired into the `/release` skill's Mode 1/2.

## Explicitly out of scope (not re-litigating the ADR's deferral)

- SD bootstrap/rsync — `notecove link --ssh host`'s job, already shipped.
- Auth config copy (`--with-auth`) — not needed; the headless daemon reads auth the same way any
  other NoteCove instance does (existing profile/auth mechanism), nothing new to copy.
- System-level (root) systemd/launchd daemons — see design decision 7.
- Windows — not in GH #33's scope and not addressed here.
