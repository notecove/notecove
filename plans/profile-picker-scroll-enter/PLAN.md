# Feature Implementation Plan: Profile Picker Scroll & Enter

**Overall Progress:** `83%`

**Original Prompt:** [PROMPT.md](./PROMPT.md)
**Questions:** [QUESTIONS-1.md](./QUESTIONS-1.md)

## Tasks

- [x] 🟩 **Step 1: Fix e2e tests to run headless**
  - [x] 🟩 Investigated: windows had `show: false` and `E2E_HEADLESS` guards, but macOS dock icon was still appearing — added `app.dock?.hide()` in `src/main/index.ts` when `E2E_HEADLESS=1` or `NODE_ENV=test`
  - [x] 🟩 Verified tests run without visible dock icon or windows
  - [x] 🟩 Update PLAN.md

- [x] 🟩 **Step 2: Write failing e2e test for scroll-to-selected**
  - [x] 🟩 Added `data-testid="profile-list-container"` to scrollable div for test targeting
  - [x] 🟩 Created test that pre-populates profiles.json with 12 dev profiles (last has highest `lastUsed`)
  - [x] 🟩 Asserts selected profile is within scroll container's visible bounds via `evaluate()`
  - [x] 🟩 Verified test fails before implementation

- [x] 🟩 **Step 3: Implement scroll-to-selected**
  - [x] 🟩 Added `useEffect` with `requestAnimationFrame` + `scrollIntoView({ block: 'nearest' })` after initial load
  - [x] 🟩 Used `initialLoadDone` ref to prevent re-scrolling on subsequent selection changes
  - [x] 🟩 Used `scrollIntoView?.()` (optional method chaining) to handle jsdom in unit tests
  - [x] 🟩 E2e test passes; all unit tests pass

- [x] 🟩 **Step 4: Write failing e2e test for Enter key launch**
  - [x] 🟩 Created test that waits for auto-created Development profile, presses Enter, asserts main app launches
  - [x] 🟩 Verified test fails before implementation (timeout waiting for window event)

- [x] 🟩 **Step 5: Implement Enter key launch**
  - [x] 🟩 Converted `handleSelect` to `useCallback` with `[selectedId, skipPicker]` deps
  - [x] 🟩 Added `useEffect` with document-level `keydown` listener for Enter
  - [x] 🟩 Guards: skips when no `selectedId`, `showWizard`, `deletingProfileId`, or `renamingProfileId` active
  - [x] 🟩 E2e test passes

- [ ] 🟨 **Step 6: Run full CI checks**
  - [ ] 🟥 Run format, lint, typecheck, unit tests, e2e tests
  - [ ] 🟥 Fix any issues
  - [ ] 🟥 Code review
  - [ ] 🟥 Update PLAN.md with final status

## Code Review (self)

### Files changed:

1. `packages/desktop/src/main/index.ts` — Added `app.dock?.hide()` for headless mode (4 lines)
2. `packages/desktop/src/renderer/profile-picker/ProfilePicker.tsx` — Added scroll-to-selected + Enter key handler (~25 lines)
3. `packages/desktop/e2e/profile-picker.spec.ts` — Added 2 new e2e tests (~65 lines)

### Findings:

- **Good:** Both features are minimal and focused
- **Good:** Enter key handler properly guards against all overlays (wizard, delete, rename)
- **Good:** `scrollIntoView?.()` gracefully handles jsdom environment
- **Note:** The rename input's Enter handler doesn't call `stopPropagation()`, but the document-level `keydown` listener guards via `renamingProfileId` check, so no conflict

## Design Compliance

No design documents are relevant to this change. Confirmed in [QUESTIONS-1.md](./QUESTIONS-1.md).

## Deferred Items

None
