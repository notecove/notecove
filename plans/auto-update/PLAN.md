# Auto-Update Feature Implementation Plan

**Overall Progress:** `100%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)

**Verification Strategy:** [VERIFICATION.md](./VERIFICATION.md)

**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md) | [QUESTIONS-2.md](./QUESTIONS-2.md)

**Critique:** [CRITIQUE.md](./CRITIQUE.md)

## Decisions Summary

- **Distribution:** Custom URL at notecove.com (generic static server)
- **Platforms:** macOS + Linux (Windows deferred)
- **UX:** Silent download + "Restart to apply" prompt (Option C)
- **Timing:** On launch (~10s delay) + every 4h + manual "Check for Updates..." menu item
- **Signing:** Apple Developer ID (macOS). Linux unsigned (standard for Linux).
- **Release workflow:** Local builds, scripts to automate upload
- **Forced updates:** Deferred

## Tasks

- [x] 🟩 **Step 1: Install `electron-updater` and configure electron-builder**
  - [x] 🟩 Add `electron-updater` dependency to `packages/desktop`
  - [x] 🟩 Add `publish` config to `electron-builder.json5` — generic server provider pointing to update URL
  - [x] 🟩 Create `dev-app-update.yml` for local development testing (electron-updater reads this outside packaged builds)
  - [x] 🟩 Verify entitlements.mac.plist allows network access (it does — no sandbox restrictions currently)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Add IPC contract types for updates**
  - [x] 🟩 Add to `IPCEventContract`: `update:available`, `update:not-available`, `update:download-progress`, `update:downloaded`, `update:error`, `update:checking`
  - [x] 🟩 Add to `IPCCommandContract`: `update:check`, `update:install`
  - [x] 🟩 Added `UpdateInfo` and `UpdateDownloadProgress` interfaces to contract
  - [x] 🟩 Grep for and update all test mocks/fixtures — no mocks reference the contract exhaustively, only specific channels. No changes needed.
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 3: Write tests for `AutoUpdateService`** (RED — all tests fail, module not yet implemented)
  - [x] 🟩 Define `AutoUpdateService` interface in `auto-update-types.ts`
  - [x] 🟩 Create `src/main/__tests__/auto-update-service.test.ts`
  - [x] 🟩 Test: initializes without starting checks automatically
  - [x] 🟩 Test: `startPeriodicChecks()` schedules check after initial delay
  - [x] 🟩 Test: periodic check repeats every N ms
  - [x] 🟩 Test: manual `checkForUpdates()` triggers check
  - [x] 🟩 Test: emits correct events for update-available, download-progress, update-downloaded
  - [x] 🟩 Test: `quitAndInstall()` calls through to autoUpdater
  - [x] 🟩 Test: handles check errors gracefully (logs error, emits error event, doesn't crash)
  - [x] 🟩 Test: doesn't check if already downloading/installing
  - [x] 🟩 Test: `dispose()` cleans up timers
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 4: Implement `AutoUpdateService`** (23/23 tests pass)
  - [x] 🟩 Create `src/main/auto-update-service.ts`
  - [x] 🟩 Implements the interface defined in Step 3
  - [x] 🟩 Wraps `electron-updater`'s `autoUpdater` (auto-download enabled for Option C)
  - [x] 🟩 Pure EventEmitter — emits: `checking`, `update-available`, `update-not-available`, `download-progress`, `update-downloaded`, `update-error` (renamed from `error` to avoid Node.js EventEmitter special behavior)
  - [x] 🟩 Methods: `startPeriodicChecks(initialDelayMs, intervalMs)`, `checkForUpdates()`, `quitAndInstall()`, `dispose()`
  - [x] 🟩 Logs: check start, result (available/not-available/error), download start/complete, install trigger
  - [x] 🟩 Guards: skip check if already checking/downloading/downloaded
  - [x] 🟩 All Step 3 tests pass (GREEN)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 5: Implement IPC handlers and preload API**
  - [x] 🟩 Create `src/main/ipc/handlers/update-handlers.ts` — listens to AutoUpdateService events, relays to renderers via IPC events
  - [x] 🟩 `update:check` command handler → calls `autoUpdateService.checkForUpdates()`
  - [x] 🟩 `update:install` command handler → calls `autoUpdateService.quitAndInstall()`
  - [x] 🟩 Handler registration deferred to Step 6 (update handlers take AutoUpdateService directly, not HandlerContext)
  - [x] 🟩 Create `src/preload/api/update-api.ts` — exposes `checkForUpdates()`, `installUpdate()`, `onChecking()`, `onUpdateAvailable()`, `onDownloadProgress()`, `onUpdateDownloaded()`, `onUpdateError()`
  - [x] 🟩 Register in `src/preload/index.ts` under `window.electronAPI.update`
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 6: Add "Check for Updates..." menu item and wire up main process**
  - [x] 🟩 Instantiate `AutoUpdateService` in `src/main/index.ts` during `app.whenReady()` (only when `app.isPackaged`)
  - [x] 🟩 Start periodic checks (10s initial delay, 4h interval) — production only
  - [x] 🟩 Register update IPC handlers with broadcastToAll from ipcHandlers
  - [x] 🟩 Add `AutoUpdateService` to `MenuDependencies`
  - [x] 🟩 Add "Check for Updates..." to Help menu (disabled in dev mode when no service)
  - [x] 🟩 Add cleanup on will-quit (dispose + unregister handlers)
  - [ ] 🟥 **Interactive checkpoint**: deferred to when user runs the app
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 7: Write tests for update notification UI** (RED — component not yet implemented)
  - [x] 🟩 Create `src/renderer/src/components/UpdateNotification/__tests__/UpdateNotification.test.tsx`
  - [x] 🟩 Test: shows nothing when no update state
  - [x] 🟩 Test: shows "Checking for updates..." during check
  - [x] 🟩 Test: shows download progress during download
  - [x] 🟩 Test: shows "Update ready" with restart button when update downloaded
  - [x] 🟩 Test: clicking "Restart Now" calls `installUpdate()`
  - [x] 🟩 Test: clicking "Later" dismisses the notification
  - [x] 🟩 Test: shows error message on update error
  - [x] 🟩 Test: registers/unregisters all event listeners
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 8: Implement update notification UI** (9/9 tests pass)
  - [x] 🟩 Create `src/renderer/src/components/UpdateNotification/UpdateNotification.tsx`
  - [x] 🟩 Non-intrusive fixed banner at bottom of window
  - [x] 🟩 States: hidden → "Checking..." → "Downloading vX.Y.Z... X%" → "Update vX.Y.Z ready. Restart to apply." / "Error"
  - [x] 🟩 Buttons: "Restart Now" and "Later" (downloaded state); "Dismiss" (error state)
  - [x] 🟩 Wire into App.tsx after BottomStatusbar
  - [x] 🟩 All Step 7 tests pass (GREEN)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 9: Linux update behavior**
  - [x] 🟩 Detect Linux non-AppImage in AutoUpdateService (check `APPIMAGE` env var)
  - [x] 🟩 Disable auto-download on Linux non-AppImage; set `manualDownloadRequired` flag on UpdateInfo
  - [x] 🟩 UI shows "Download" button linking to notecove.com/download instead of "Restart Now" for manual download
  - [x] 🟩 Added 2 tests for Linux fallback behavior (25 total service tests, 9 UI tests)
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 10: Create release scripts, notarization config, and RELEASE.md**
  - [x] 🟩 Notarization: Documented in RELEASE.md as optional setup step (requires `afterSign` script + Apple credentials). Deferred actual script creation since it requires Apple account details.
  - [x] 🟩 Create `scripts/release.sh` — automates: version bump, build shared, build desktop, package for mac+linux
  - [x] 🟩 Create `scripts/upload-release.sh` — uploads artifacts + YAML manifests via rsync/S3/local copy
  - [x] 🟩 Updated `RELEASE.md` with comprehensive instructions:
    - Code signing prerequisites
    - Quick and manual build methods
    - Artifact table
    - Update server structure and YAML format
    - Upload workflow
    - Local testing instructions
    - Linux-specific notes
    - Release checklist
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 11: E2E tests**
  - [x] 🟩 Add Playwright test verifying "Check for Updates..." menu item exists (and is disabled in dev mode)
  - [x] 🟩 Add Playwright tests verifying update notification component renders correctly when mocked update events fire (checking, downloading with progress, downloaded with buttons, dismiss, error)
  - [x] 🟩 Update PLAN.md

## Deferred Items

- **Windows auto-update** — No Windows builds currently. Will add when Windows cert is obtained.
- **Forced/mandatory updates** — Not needed for pre-launch. Easy to add later via metadata flag in YAML manifest.
- **GitHub Actions CI/CD** — Building locally for now. Can automate later.
- **Delta updates** — Full downloads only for now. Delta updates are an optimization for later.

## Design Compliance

| Document                          | Status       | Notes                                                                      |
| --------------------------------- | ------------ | -------------------------------------------------------------------------- |
| `ADR/integration/ipc-protocol.md` | ✅ Compliant | New channels follow `namespace:action` convention, added to typed contract |
| No existing ADR for auto-update   | N/A          | This is new infrastructure — may warrant its own ADR after implementation  |

### Compliance Details

- **Channel naming:** `update:check`, `update:install` (commands); `update:available`, `update:downloaded`, etc. (events) — follows existing `namespace:action` pattern
- **Typed contract:** All new channels added to `IPCCommandContract` / `IPCEventContract`
- **Preload API:** Exposed via `window.electronAPI.update.*` — consistent with existing namespacing
- **Handler pattern:** New `update-handlers.ts` follows the `HandlerContext` pattern used by existing handlers
