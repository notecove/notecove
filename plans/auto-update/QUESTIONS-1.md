# Auto-Update: Phase 1 Questions

## Current State Summary

- Electron 38.4.0, electron-builder 26.7.0
- **No** auto-update infrastructure exists (`electron-updater` not installed, no update IPC handlers)
- **No** publish configuration in electron-builder.json5
- **No** GitHub Actions or release workflows
- **No** code signing configured (entitlements template exists but no certs)
- Builds are local-only via `pnpm build:mac/win/linux`
- Version at 0.3.3, managed via `pnpm version:bump` + `pnpm version:sync`

## Relevant Design Documents

- `ADR/integration/ipc-protocol.md` — Any update IPC handlers must follow the typed IPC contract pattern
- No existing ADRs cover distribution, auto-update, or release infrastructure

## Questions

### Q1: Distribution Channel

electron-builder supports several publish targets:

- **GitHub Releases** — simplest, free, well-integrated with electron-updater. Requires repo to be public (or GitHub token for private)
- **S3/DigitalOcean Spaces/generic server** — more control, costs money, more setup
- **Custom URL** — point to any static file server

Which do you want? GitHub Releases is the path of least resistance for electron-builder + electron-updater.

Custom url -- pointing to our website

### Q2: Code Signing

Auto-update on macOS **requires** code signing (Gatekeeper will block unsigned apps, and Squirrel.Mac won't apply unsigned updates). Windows strongly benefits from signing too (SmartScreen warnings).

- Do you have an **Apple Developer ID certificate** (or plan to get one)?
- Do you have a **Windows code signing certificate** (or plan to get one)?
- If neither: we can still build the infrastructure and test it locally, but real updates won't work for end users on macOS without signing.

I have an apple developer id. I don't have a windows signing certificate -- we have no windows builds at this time. But when I have a windows build, I'll get a cert

### Q3: Platform Scope

Should we implement auto-update for:

- **macOS only** (most common first target for Electron apps)
- **macOS + Windows**
- **All three platforms** (macOS + Windows + Linux — note: Linux AppImage auto-update works differently, DEB/RPM don't auto-update)

Mac and linux for now. With windows added sometime later.

### Q4: Update UX

What behavior do you want when an update is available?

- **A) Notification bar/toast** — Non-intrusive banner in the app saying "Update available — click to install". User can dismiss and continue working.
- **B) Modal dialog** — "A new version is available. Download now?" with Download/Later buttons.
- **C) Silent download + prompt to restart** — Download happens in background, then "Update downloaded. Restart to apply?"
- **D) Something else?**

Related: Should there be a way to **force** an update for critical security/data-integrity versions?

What do you recommend?

### Q5: Update Check Timing

When should the app check for updates?

- On app launch (most common)
- Periodically while running (e.g., every 4 hours)
- Manual check only (menu item "Check for Updates...")
- Some combination?

what do you recommmend?

### Q6: Current Distribution Status

Is NoteCove currently distributed to users, or is this pre-launch preparation? This affects:

- Whether we need migration/rollout planning
- Whether we can iterate on the UX before shipping

This is pre-launch prep.

### Q7: Release Workflow

Do you want to set up GitHub Actions to automate the build + publish step? Or keep building locally and manually uploading release artifacts?

Automated workflow would:

1. Trigger on git tag (e.g., `v0.3.4`)
2. Build for all platforms in CI
3. Code sign
4. Upload to GitHub Releases (or wherever)
5. electron-updater clients pick it up automatically

I'm continuing to buildl lcally

### Q8: Website Documentation

Should auto-update be documented as a feature on the website? It's more of infrastructure than a user-facing feature people evaluate, but the "Check for Updates" menu item is user-visible. My inclination is **no** — this doesn't warrant a feature page.

## Verification Strategy

Given this feature's characteristics:

- **Not sync/CRDT related** — no multi-instance sync testing needed
- **Not cross-machine** — though update delivery is cross-machine, the mechanism is well-tested by electron-updater
- **Primarily main process + some UI** — unit tests for the update service logic, e2e for the UI notification

Suggested strategies:

1. **Unit tests** — Update service (check logic, version comparison, state machine)
2. **E2E tests** — Verify update notification UI renders correctly (can mock the update events)
3. **Manual verification** — Actually downloading and applying an update requires a real published release; this can't be fully automated in CI

Agree on strategies

See `ADR/testing/e2e-playwright.md` and `ADR/testing/unit-tests.md` for patterns.
