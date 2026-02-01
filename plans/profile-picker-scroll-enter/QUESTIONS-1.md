# Questions - Profile Picker Scroll & Enter

## Relevant Design Documents

No ADRs are relevant to this change. This is a purely UI-level improvement to the profile picker component — no storage, sync, IPC protocol, or cross-SD architecture is affected.

## Analysis

### Feature 1: Scroll to pre-selected profile

The profile list lives inside `scrollableMiddle` (a flex child with `overflowY: auto`). After `loadProfiles()` sets `selectedId`, nothing scrolls the list to show that item. With enough profiles, the pre-selected one could be off-screen.

**Approach:** Use a React ref + `scrollIntoView()` in a `useEffect` that fires when `selectedId` is first set after loading.

### Feature 2: Enter key launches selected profile

Currently, double-click on a profile item launches immediately, but there's no keyboard shortcut. The Launch button exists in the footer.

**Approach:** Add a `keydown` listener on the container (or `document`) that triggers `handleSelect()` when Enter is pressed, `selectedId` is set, and no overlay (wizard, delete confirmation, rename) is active.

**Edge case:** The rename input already handles Enter (to save the rename). The keydown handler must not conflict — it should skip when `renamingProfileId` is set.

### Feature 3: E2E tests

Will add tests for:

- Scroll-to-selected: Create enough profiles that the list scrolls, verify the selected one is visible
- Enter key: Select a profile, press Enter, verify the main app launches (same as clicking Launch)

### Feature 4: Headless e2e tests

The test helper already sets `E2E_HEADLESS=1` and the picker window's `ready-to-show` handler respects it. If windows are still showing during test runs, I need to investigate whether:

- The main app window (opened after profile selection) also respects `E2E_HEADLESS`
- There's a race condition where the window briefly shows before the env var is checked

## Questions

None — the requirements are clear. The website docs do not need updating since this is a minor UX polish on an existing feature, not a new feature.

## Website Documentation

Not applicable — this is a UX improvement (scroll-to-selected, Enter to launch) on the existing profile picker, not a new user-facing feature.
