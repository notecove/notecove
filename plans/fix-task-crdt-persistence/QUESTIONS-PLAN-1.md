# Phase 3 Plan Critique - Questions

## Critical Issues Found During Plan Review

### Issue 1: Ordering Problem

The console error (A4) crashes the UI during testing, blocking our ability to test A1-A3. It should be fixed first.

**Proposed fix:** Move console error fix to A1 (before other work).

### Issue 2: Missing Debug Logging

No visibility into CRDT operations when things fail silently.

**Proposed fix:** Add A0 step for debug logging before starting main work.

### Issue 3: Missing Transaction Handling

If SQL update succeeds but CRDT save fails (disk full, permissions), we have inconsistent state.

**See Question 1 below.**

### Issue 4: Legacy Tasks with No CRDT Metadata

Existing tasks have no CRDT metadata. When we try to update them, what happens?

**See Question 2 below.**

### Issue 5: Relationship Cleanup on Hard Delete

Plan mentions this in notes but no concrete step.

**Proposed fix:** Add explicit step in B3 to scan all tasks and remove references to deleted task.

### Issue 6: Missing CRDT File Verification Tests

Tests verify SQL and UI but don't verify CRDT files are actually written to disk.

**Proposed fix:** Add to T1 - test CRDT log files exist and contain correct data.

---

## Questions for You

### Q1: Transaction Strategy ⭐ REQUIRED

When updating a task, we modify both SQL database and CRDT. What should happen if one operation fails?

**Option A: CRDT first, then SQL**

- Write to CRDT
- If CRDT fails → abort, nothing changed ✓
- If CRDT succeeds → write to SQL
- If SQL fails → we have orphaned CRDT data (will sync to other instances but won't show in local queries) ✗

**Option B: SQL first, then CRDT**

- Write to SQL
- If SQL fails → abort, nothing changed ✓
- If SQL succeeds → write to CRDT
- If CRDT fails → SQL has changes but other instances won't see them (cross-instance sync broken) ✗

**Option C: CRDT first, rollback SQL on failure**

- Start SQL transaction
- Write to CRDT
- If CRDT fails → rollback SQL, abort ✓
- If CRDT succeeds → write to SQL
- If SQL fails → rollback SQL, keep CRDT changes
- Most complex but safest ✓

**My recommendation:** Option C (CRDT first with SQL rollback)

**Your answer:**

<!-- Choose A, B, or C and explain if you have concerns -->

C

### Q2: Legacy Task Handling ⭐ REQUIRED

You said you'll manually recreate your 3 existing tasks, but should the code handle tasks with no CRDT metadata gracefully?

**Option A: Lazy initialization**

- When updating a legacy task, detect missing CRDT metadata
- Automatically initialize CRDT from SQL database values
- One-time conversion per task on first update
- Future users (if any) won't have issues
- Code: ~20 lines in taskRepo.updateTask()

**Option B: Error on update**

- Throw error "Task has no CRDT metadata, please recreate"
- Force user to manually delete and recreate task
- Simpler code (no migration logic)
- Acceptable since you're the only user

**My recommendation:** Option A (lazy initialization) - not much code and more robust

**Your answer:**

<!-- Choose A or B -->

A

### Q3: Debug UI (OPTIONAL)

Should we add a debug panel showing CRDT sync status? Would help during development and troubleshooting.

Features:

- List all tasks with CRDT metadata status (✓ has metadata / ✗ missing)
- Show last sync timestamp
- Show CRDT file sizes
- "Force re-sync" button to rebuild CRDT from SQL (or vice versa)

**Option A: Add debug panel now**

- Helps with testing and development
- Useful for diagnosing future issues
- ~100 lines of UI code

**Option B: Defer, use console logging**

- Console logs are sufficient for development
- Can add debug UI later if needed
- Less code to write now

**My recommendation:** Option B (defer) - console logging is sufficient

**Your answer:**

<!-- Choose A or B, or say "your call" if you don't care -->

I think we have something akin to what you're describing in tools>advanced>note info, and we have "reload item from CRDT" I think -- though it might be notes only?

## But if there's more you're thinking, then yes, add the debug panel, these things are worth their weight in gold.

## Proposed Plan Changes Summary

Based on your answers, I will update the plan with:

1. **Revised ordering:**
   - A0: Add debug logging (NEW)
   - A1: Fix console error (moved from A4)
   - A2: Fix task updates + handle legacy tasks (answer to Q2)
   - A3: Add relationships to CRDT (moved from A1)
   - A4: Fix relationship management (moved from A3)
   - A5: Verify iOS/CLI (unchanged)

2. **Transaction handling:** Based on Q1 answer

3. **Legacy task handling:** Based on Q2 answer

4. **Additional steps:**
   - Add relationship cleanup to B3 (hard delete)
   - Add CRDT file verification to T1 (tests)

5. **Optional:** Debug UI based on Q3 answer

---

## Your Answers

Please answer Q1 and Q2 (Q3 is optional), then I'll write the finalized plan.
