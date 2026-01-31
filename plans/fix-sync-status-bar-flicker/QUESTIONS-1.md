# Questions - Phase 1

## Relevant Design Documents

- `ADR/storage/yjs-sync-architecture.md` - Understanding sync architecture and how activity sync works
- No other ADRs appear directly relevant (this is a UI/UX fix, not architectural)

## Analysis Summary

I've analyzed the sync status bar implementation and found the root causes of both issues:

### Issue 1: Frequent flickering (showing ~once per second)

**Root Cause:**
The status bar appears frequently because `addActiveSyncs()` and `removeActiveSyncs()` are called in **immediate sequence** in `sd-watcher-manager.ts:412-424`:

```typescript
// Track active syncs for UI (only when actual changes detected)
if (reloadedItems.size > 0) {
  this.addActiveSyncs(sdId, reloadedItems); // ← Shows indicator
}

// ... mark entries as polled ...

// Remove from active syncs after processing
if (reloadedItems.size > 0) {
  this.removeActiveSyncs(sdId, reloadedItems); // ← Hides indicator
}
```

This happens in `runPollingGroupTick()` which runs every **500ms** (line 230). When a note has changes:

1. Add to active syncs → indicator shows
2. Process sync immediately (synchronous)
3. Remove from active syncs → indicator hides
4. Minimum display time (1000ms) keeps it visible
5. 500ms later, if there are still changes, repeat

This creates a pattern where the indicator shows for 1 second, hides briefly, then shows again for 1 second, creating the flickering effect.

**The Actual Problem:**
The current implementation treats sync as an instantaneous event (add→remove immediately), but the indicator is designed to show ongoing activity. The add/remove pattern doesn't match the semantic intent of "syncing is happening."

### Issue 2: Status bar height pushing up the slider

**Root Cause:**
The `SyncStatusIndicator` component has **duplicate border styling** that increases its height:

1. `BottomStatusbar` has: `borderTop: 1px solid` (BottomStatusbar.tsx:28)
2. `SyncStatusIndicator` ALSO has: `borderTop: 1px solid` (SyncStatusIndicator.tsx:125)

Additionally, the padding on `SyncStatusIndicator` (`py: 0.75` = 6px top/bottom) combined with the text height may exceed the `minHeight: 24` constraint of the status bar.

**Layout Analysis:**

- Status bar container: `minHeight: 24`
- Sync indicator padding: `py: 0.75` (6px top + 6px bottom = 12px)
- Text size: `fontSize: '0.7rem'` (approximately 11.2px at 16px base)
- Icon size: `fontSize: 14` (14px)
- Total height: ~12px padding + ~14px icon + duplicate borders = **exceeds 24px minimum**

When the indicator appears/disappears, the status bar expands/contracts, causing the layout shift that pushes the slider.

## Questions for Clarification

### Question 1: Desired sync indicator behavior

When should the sync indicator show? I see three possible approaches:

**Option A: Show only during actual I/O operations (current broken attempt)**

- Show when actively reading/writing files
- Hide immediately when done
- Problem: Current implementation tries this but the add/remove happens so fast it creates flickering

**Option B: Show when there are pending changes to sync (recommended)**

- Show when notes have remote changes detected (when `reloadedItems.size > 0`)
- Keep showing until all pending syncs complete
- Accumulate multiple notes if they're detected during ongoing sync
- Hide only when the active sync queue is truly empty

**Option C: Show during polling activity**

- Show whenever the polling loop is actively checking for changes
- Would show more frequently but be more "honest" about what's happening

Which behavior matches your expectation? I recommend **Option B** as it shows "there is work being done" rather than "work was done instantly."

B

### Question 2: Minimum display time

The current 1000ms minimum display time prevents flickering but creates a disconnect: the indicator shows "Syncing 1 note" for 1 second even after the sync completed in milliseconds.

Should we:

- **Keep the 1000ms minimum** (prevents flicker but may show stale state)
- **Remove the minimum** and fix the flickering by accumulating syncs properly (Option B above)
- **Reduce the minimum** to something like 300ms (compromise)

I recommend removing the minimum display time IF we fix the underlying issue (Option B from Question 1), as there won't be rapid flickering when syncs are properly accumulated.

agree

### Question 3: Status bar height fix approach

For the height issue, should I:

**Option A: Remove duplicate border from SyncStatusIndicator** (recommended)

- Keep border only on `BottomStatusbar` container
- Removes visual redundancy and reduces height
- Simpler, cleaner

**Option B: Reduce padding on SyncStatusIndicator**

- Change `py: 0.75` to `py: 0.5` or `py: 0.25`
- Keeps borders but makes indicator more compact
- May feel too cramped

**Option C: Set explicit height on BottomStatusbar**

- Change `minHeight: 24` to `height: 24` (fixed height)
- Prevents expansion but may clip content
- Not recommended as it could cause visual issues

I recommend **Option A** (remove duplicate border) as it's the cleanest fix.

Agree

## No More Questions

Based on your answers to the above, I can create a detailed implementation plan.
