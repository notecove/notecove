# Phase 15: Implement Activity Log Compaction

**Status:** Complete

## Overview

Implement automatic activity log compaction triggered at 100,000 entries per the Storage Implementation Tenets algorithm. Previously, desktop had a `compact()` method called only on a 5-minute timer, and iOS had no compaction at all.

## What Changed

### 1. Extracted Pure Function (`activity-logger.ts`)

Extracted `compactActivityLogContent(content, maxEntries)` as a standalone exported function:

- **Input**: Raw activity log content (newline-separated entries), max entries to retain
- **Output**: `{ compacted: string; lineCount: number }` or `null` if no compaction needed
- **Algorithm**: Parse entries → deduplicate by `(itemType, itemId)` keeping last → sort by original line number → trim to maxEntries
- Handles both old format (`noteId|profileId|seq`) and new format (`itemType|itemId|seq`)
- Skips malformed lines (not exactly 3 pipe-separated parts)

This pure function is shared between desktop `ActivityLogger.compact()` and iOS bridge `compactActivityLog()`.

### 2. Desktop Auto-Compaction (`activity-logger.ts`)

Added count-based auto-compaction to `ActivityLogger`:

- **New exports**: `DEFAULT_COMPACTION_THRESHOLD` (100,000), `DEFAULT_COMPACTION_MAX_ENTRIES` (10,000), `ActivityLoggerOptions` interface
- **Constructor**: Accepts optional `ActivityLoggerOptions` with `compactionThreshold` and `compactionMaxEntries`
- **`findOrCreateLogFile()`**: Now calls `initializeLineCount()` to count existing lines
- **`appendLine()`**: Increments `lineCount`; triggers `compact()` when `lineCount >= compactionThreshold && !compacting`
- **`compact()`**: Uses `compactActivityLogContent()` pure function; sets `compacting = true` in try/finally to prevent concurrent compaction
- **`getLineCount()`**: New getter for testing/diagnostics

### 3. iOS Bridge Function (`ios-bridge.ts`)

Added `compactActivityLog(content, maxEntries?)` to the bridge object:

- Wraps `compactActivityLogContent()` pure function
- Returns `{ compacted: string; lineCount: number } | null`
- iOS Swift handles file I/O; bridge handles the algorithm

### 4. iOS Swift Compaction (`ActivityLogger.swift`)

Added compaction support:

- **`lineCount`**: `private(set) var` initialized from existing file in `loadSequenceNumbers()`
- **`isCompacting`**: Prevents concurrent compaction
- **`compactionThreshold`**: Static constant = 100,000 (matches desktop)
- **`recordActivity()`**: Increments `lineCount`; triggers `compact()` at threshold
- **`compact()`**: Reads file → calls bridge `compactActivityLog(content)` → writes result atomically
- **`resetForTesting()`**: Resets `lineCount` and `isCompacting`

### 5. Removed 5-Minute Timer (`index.ts`)

Removed the periodic `setInterval` compaction timer from `packages/desktop/src/main/index.ts`:

- Removed `compactionInterval` variable
- Removed `setInterval(compact, 5 * 60 * 1000)` call
- Removed `clearInterval(compactionInterval)` cleanup
- Count-based trigger inside `ActivityLogger.appendLine()` replaces the timer

### 6. iOS Bridge Bundle Rebuilt

Rebuilt `dist/ios/ios-bridge-bundle.js` to include the new `compactActivityLog` bridge function.

## Tests

### Desktop (`activity-logger.test.ts`) — 33 tests total

New `describe('auto-compaction')` block with 8 tests:

- lineCount initialized from existing file
- lineCount starts at 0 for new file
- lineCount increments on each recordActivity
- auto-compaction triggered at threshold
- no trigger below threshold
- lineCount reset after compaction
- dedup reduces lineCount
- no double-compact (concurrent protection)

### Bridge (`ios-bridge-activity-compaction.test.ts`) — 9 tests

- Returns null when under maxEntries
- Returns null for empty content
- Deduplicates keeping last per (itemType, itemId)
- Preserves chronological order after dedup
- Trims to maxEntries after dedup
- Handles mixed old/new format entries
- Handles all item types
- Skips malformed lines
- Handles content without trailing newline

### iOS Swift (`ActivityLoggerTests.swift`) — 2 new tests

- lineCount starts at 0 after reset
- compactionThreshold equals 100,000

## Files Modified

| File                                                                   | Change                                                  |
| ---------------------------------------------------------------------- | ------------------------------------------------------- |
| `packages/shared/src/storage/activity-logger.ts`                       | Extracted pure function, added lineCount + auto-compact |
| `packages/shared/src/storage/__tests__/activity-logger.test.ts`        | 8 new auto-compaction tests                             |
| `packages/shared/src/ios-bridge.ts`                                    | Added `compactActivityLog()` bridge function            |
| `packages/shared/src/__tests__/ios-bridge-activity-compaction.test.ts` | 9 new bridge compaction tests                           |
| `packages/shared/dist/ios/ios-bridge-bundle.js`                        | Rebuilt with new bridge function                        |
| `packages/ios/NoteCove/Storage/ActivityLogger.swift`                   | Added lineCount, isCompacting, compact()                |
| `packages/ios/NoteCoveTests/ActivityLoggerTests.swift`                 | 2 new compaction state tests                            |
| `packages/desktop/src/main/index.ts`                                   | Removed 5-minute compaction timer                       |
| `plans/storage-tenets-audit/PLAN.md`                                   | Marked Phase 15 complete                                |
| `plans/storage-tenets-audit/PLAN-PHASE-15.md`                          | This file                                               |
