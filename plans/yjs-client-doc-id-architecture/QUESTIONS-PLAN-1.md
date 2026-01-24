# Plan Critique Questions

## Ordering

### Q1: Documentation vs Investigation order

The current plan writes documentation first (Phase 1), then investigates/fixes (Phase 2).

Alternative: Investigate first, then document what we learn.

**Which order do you prefer?**

- (A) Documentation first, then fix (current plan)
- (B) Investigation/fix first, then document (might produce better docs since we'll understand more)

B sounds better. But could be guided by uncolored opinions about how it _should_ work, versus _does_ work now. I'd rather have it work the way it _should_.

## Scope

### Q2: Web client documentation

You mentioned "desktop, iOS, web client" in scope. The plan covers desktop and iOS but doesn't explicitly cover the web client sync architecture.

**Should the architecture doc include web client sync?**

- (A) Yes, include it
- (B) No, web client can be deferred (just focus on desktop main/renderer and iOS)

A

### Q3: Debugging tools

There are existing debug scripts (debug-769-update.js, debug-769-mystery.js).

**Should we:**

- (A) Formalize these into a debugging guide in the architecture doc
- (B) Leave them as-is (ad-hoc scripts)
- (C) Delete them after the fix (they've served their purpose)

A

## Risk

### Q4: Risky code comment

The code in useNoteSync.ts has this comment:

```
// REMOVED: We need to send TipTap's initialization updates to main even during loading
// so that main's state vector includes renderer's client ID. Without this, subsequent
// typing updates from renderer won't apply because main doesn't know about renderer's client.
```

This suggests filtering out initialization updates might break typing. My hypothesis is this comment may be incorrect or based on a misunderstanding - Yjs should be able to apply updates from any clientID regardless of state vector. But we need to verify.

**How cautious should we be?**

- (A) Very cautious - extensive testing before any change to this area
- (B) Moderately cautious - E2E tests should catch issues
- (C) Trust the investigation - if the code is wrong, fix it

Trust your investigation. Testing will prove whether it's correct or not. And this is an easy check. In previous testing, changes wouldn't persist at all if it was broken. I imagine we have an existing e2e test that should cover it, or you can write one.

## Implementation Approach

### Q5: Approach for preventing spurious updates

Based on my analysis, there are several potential approaches:

1. **Filter by timing**: Mark a window of time after load as "initialization" and don't update timestamps during that window
2. **Filter by content change**: Before updating timestamp, check if the content actually changed (compare before/after)
3. **Filter by origin**: Add a special 'init' origin marker for TipTap initialization updates
4. **Don't send during loading**: Re-enable the removed code that ignored updates during `isLoadingRef.current`

**Which approach(es) seem most promising to investigate?**

1. is always going to be fragile, so absolutely not.
2. is a good backstop - theoretically could skip a "valid" update, but if the doc doesn't change, I'm fine with that not having a record in the crdt data.
3. this sounds like what _should_ fix things for real if my understanding of how it's supposed to work is correct. (and why I'm having you write the doc!)
4. another good backstop. Like keep the editor readonly, and only once the editor is loaded and make read-write should edits be recorded.

---

Please answer these so I can finalize the plan.
