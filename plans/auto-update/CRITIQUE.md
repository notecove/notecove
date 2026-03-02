# Plan Critique

## Issue 1: Ordering — IPC contract must come before service implementation

**Problem:** Step 3 (AutoUpdateService) says "Broadcasts update state to all renderer windows via IPC events" — but the IPC contract isn't defined until Step 4. The service shouldn't directly send to renderers; that's the handler layer's job.

**Fix:**

- Define the IPC contract types (Step 4, just the contract additions) BEFORE Step 2-3
- The AutoUpdateService should be a pure EventEmitter — it emits `update-available`, `download-progress`, etc.
- The IPC handlers (Step 4) listen to those service events and relay them to renderers
- This keeps the service testable without IPC mocking

## Issue 2: TDD violation — E2E test for menu item comes after implementation

**Problem:** Step 11 (E2E test for menu item) comes after Step 8 (implement menu item). This violates TDD — the test should be written first.

**Fix:** Move E2E menu test before Step 8, or merge it into a single RED-GREEN step.

## Issue 3: Feedback loop — We can't interactively test until very late

**Problem:** The first thing we can manually see working is Step 7 (UI notification) + Step 9 (initialization). That's 9 steps in before we can even verify the check runs.

**Fix:** Reorder so wiring (main process init + menu item) comes right after the service + IPC layer. This lets us verify "Check for Updates" triggers a real HTTP request to the update URL (which will 404, but that's fine — we'll see the error in console, confirming the plumbing works). UI comes after.

Suggested order:

1. Install electron-updater + electron-builder config (no notarization yet)
2. Add IPC contract types
3. Write service tests → Implement service (TDD)
4. Implement IPC handlers + preload API
5. Add menu item + initialize in main process ← **now we can interactively test**
6. Write UI tests → Implement UI (TDD)
7. Release scripts + RELEASE.md
8. Notarization config (part of release prep)

## Issue 4: Notarization bundled too early

**Problem:** Step 1 includes "Add macOS notarization config (`afterSign` hook)" — this is needed for production distribution but NOT for auto-update code development. It's a separate concern that adds complexity to the first step.

**Fix:** Move notarization to Step 10 (release scripts) where it logically belongs alongside the release workflow.

## Issue 5: Missing — Service should define an interface for testability

**Problem:** No mention of creating an `AutoUpdateService` interface/type. The service needs to be injectable/mockable for handler tests and renderer tests.

**Fix:** Add explicit sub-step to define the interface before implementation.

## Issue 6: Missing — Dev mode testing strategy

**Problem:** electron-updater needs a `dev-app-update.yml` file to work in development mode (it can't read electron-builder config outside packaged app). Without this, we can't test locally at all.

**Fix:** Add a sub-step in the config step to create `dev-app-update.yml` pointing to the update URL. This is how electron-updater resolves the feed URL during development.

## Issue 7: Missing — Logging

**Problem:** No mention of logging update check results. When debugging "why didn't my users get the update?", logs are critical.

**Fix:** Add logging to the service — log check start, result (available/not-available/error), download progress, install trigger.

## Issue 8: Risk — Linux AppImage auto-update

**Problem:** electron-updater's Linux support for AppImage works differently from macOS. The AppImage must be started from a specific location and the user needs write access. DEB/RPM don't support auto-update at all. This isn't called out as a risk.

**Fix:** Document this constraint. For Linux, "Check for Updates" should at minimum show a "download the new version" link rather than silently failing. Consider whether to even attempt AppImage auto-update or just point users to the download page.

## Design Compliance Check

**`ADR/integration/ipc-protocol.md`:**

- ✅ New channels follow `namespace:action` convention (`update:check`, `update:install`, `update:available`, etc.)
- ✅ Commands return Promises (renderer → main)
- ✅ Events broadcast to all renderers (main → renderer)
- ✅ Typed contract additions follow existing pattern
- ✅ Preload API follows `window.electronAPI.update.*` pattern

**No other ADRs are relevant** — this feature doesn't touch sync, storage, CRDT, or cross-SD operations.

## Summary of Required Changes

1. **Reorder**: IPC contract → service tests → service → handlers + preload → menu + init → UI tests → UI → release scripts
2. **Move notarization** to release scripts step
3. **Add** `dev-app-update.yml` for local testing
4. **Add** service interface definition for testability
5. **Add** logging requirements
6. **Address** Linux AppImage constraints
7. **Fix TDD** for E2E menu test (before menu implementation)
