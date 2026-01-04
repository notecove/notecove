# Test Failure Baseline

**Created:** 2026-01-03
**Total Failing Tests:** 41

## Failure Categories

Based on sampling representative tests from each category, I've identified distinct failure patterns:

### Category 1: Cross-Machine Sync (16 tests)

**Pattern:** UI doesn't update within timeout after file sync
**Root Cause:** ActivitySync detects changes, but UI doesn't reflect them in time
**Sample Test:** `cross-machine-sync-updates.spec.ts:90`

```
Error: expect(locator).toBeVisible({ timeout: 60000 }) failed
Locator: locator('[data-testid="notes-list"]').locator('li:has-text("Updated3292")')
```

**Status:** Consistent failure - fails every attempt

### Category 2: Note Switching (4 tests)

**Pattern:** Title/content not appearing in notes list after editing
**Root Cause:** Either ProseMirror `fill()` not triggering CRDT updates, or notes list not updating
**Sample Test:** `note-switching.spec.ts:66`

```
Error: expect(locator).toBeVisible({ timeout: 5000 }) failed
Locator: locator('#middle-panel').locator('text=Updated Title').first()
```

**Status:** Consistent failure - timeout too short (5s vs 60s for sync tests)

### Category 3: Scroll Position (4 tests)

**Pattern:** Scroll position not being set correctly
**Root Cause:** `setScrollPosition` returns 0 - either content isn't tall enough to scroll, or scroll API not working
**Sample Test:** `scroll-position-recall.spec.ts:148`

```
Error: expect(received).toBeGreaterThan(expected)
Expected: > 100
Received: 0
```

**Status:** Consistent failure - scroll setup issue

### Category 4: Profile Picker (1 test)

**Pattern:** Electron app crashes/closes before window opens
**Root Cause:** App fails to start with `--profile` flag
**Sample Test:** `profile-picker.spec.ts:172`

```
Error: electronApplication.firstWindow: Target page, context or browser has been closed
```

**Status:** Consistent failure - app crash

### Category 5: Web Server (1 test)

**Pattern:** Page content too short (React app not fully rendered)
**Root Cause:** Page returns HTML skeleton but React doesn't mount/render
**Sample Test:** `web-server.spec.ts:237`

```
Error: expect(received).toBeGreaterThan(expected)
Expected: > 1000
Received: 358
```

**Status:** Consistent failure - render issue

### Category 6: Multi-SD Cross-Instance (8 tests)

**Pattern:** Similar to Category 1 - sync timing issues
**Root Cause:** ActivitySync/UI timing without FileSyncSimulator
**Status:** Not sampled yet - expected similar to Category 1

### Category 7: Other Sync Tests (7 tests)

**Pattern:** Mix of sync timing and UI update issues
**Includes:** cross-sd-\*, folder-bugs, cross-instance-bugs, note-sync
**Status:** Not sampled yet - expected similar to Category 1

## Summary Table

| Category                | Count | Pattern            | Root Cause        | Priority |
| ----------------------- | ----- | ------------------ | ----------------- | -------- |
| Cross-machine sync      | 16    | UI timeout         | Sync→UI timing    | High     |
| Multi-SD cross-instance | 8     | UI timeout         | Sync→UI timing    | High     |
| Other sync tests        | 7     | UI timeout         | Sync→UI timing    | High     |
| Note switching          | 4     | Title not updating | Editor/CRDT issue | Medium   |
| Scroll position         | 4     | Scroll=0           | Scroll API issue  | Medium   |
| Profile picker          | 1     | App crash          | --profile flag    | Low      |
| Web server              | 1     | Short content      | React render      | Low      |

## Recommended Priority Order

1. **Sync Infrastructure (31 tests)** - Phase 1-3
   - Build barrier mechanism
   - Fix ~75% of failures

2. **Note Switching (4 tests)** - Phase 4
   - Investigate `fill()` vs `type()` for ProseMirror
   - May be simple fix

3. **Scroll Position (4 tests)** - Phase 5
   - Debug scroll API
   - Likely content height or timing issue

4. **Miscellaneous (2 tests)** - Phase 6
   - Profile picker: check --profile flag handling
   - Web server: check React mounting

## Test Isolation Verification

All sampled tests:

- ✅ Use unique temp directories
- ✅ Clean up after themselves
- ✅ Use unique instance IDs
- ⚠️ Some share `beforeAll`/`afterAll` within describe blocks

## Artifact Preservation

✅ Playwright config correctly saves:

- Screenshots on failure
- Video on first retry
- Trace on first retry
- Output to `test-results/` directory
