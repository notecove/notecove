# Plan Critique - Staff Engineer Review

## Overall Assessment

The plan is solid and comprehensive, but has some ordering issues that don't fully follow TDD principles. Here's my detailed critique:

---

## 1. Ordering Issues

### Current Order Problem

The current plan writes iOS-specific tests in **Step 5** (after implementation), but implements iOS changes in **Steps 3-4**. This violates TDD principles where we should write failing tests first, then implement to make them pass.

### Recommended Reordering

**Suggested order for true TDD:**

1. ✅ Create shared normalization utility with tests (foundational, independent)
2. ✅ Add Base32 tests to link-extractor (verify shared pattern already works)
3. **NEW: Write failing iOS-specific tests** (tests what we're about to implement)
4. Update iOS editor to use shared pattern (makes tests pass)
5. Update iOS autocomplete pattern (makes tests pass)
6. Verify all tests now pass
7. Run CI
8. Manual verification in iOS app

**Rationale:** Steps 3-5 become a proper TDD cycle: write failing tests, implement, verify tests pass.

---

## 2. Feedback Loop

### Current Issue

We don't get to something interactively testable until after Step 6 (CI run). For a UI bug like this, we should mention manual testing.

### Recommendation

Add an explicit step after CI for **manual verification in iOS app**:

- Open iOS app
- Create/open a note with a Base32 ID link
- Verify link renders as note title, not raw `[[id]]`
- Tap link to verify navigation works
- Test autocomplete with pasted Base32 ID

This gives us rapid feedback if something isn't working as expected.

---

## 3. Debug Tools

### Assessment

We're relying purely on unit tests, which is good but might not catch rendering issues.

### Recommendations

- **Good news**: The fix is simple enough that unit tests should be sufficient
- **Safety net**: The manual verification step (point 2 above) serves as our debug tool
- **Optional**: Could add a debug mode that logs which pattern is being used, but probably overkill for this fix

**Verdict**: Current approach is acceptable with manual verification step added.

---

## 4. Missing Items

### Found Issues

1. **Pattern verification complete**: I confirmed both places that need updating:
   - Line 38: `INTER_NOTE_LINK_PATTERN` (main issue)
   - Line 584: `uuidPattern` in autocomplete (secondary issue)

2. **Shared pattern is exported**: ✅ Confirmed `LINK_WITH_HEADING_PATTERN` is exported from `link-extractor.ts`

3. **No other iOS patterns found**: ✅ Grepped for UUID patterns in iOS editor, only found these two

### Potential Additions

**Should we add:**

1. **Comment update in link-extractor.ts?**
   - Line 5 comment says "Pattern: [[note-id]] where note-id is a UUID (full or compact format)"
   - Should update to mention Base32 format
   - **Recommendation**: Yes, add a micro-task to update this comment

2. **Check for similar issues in Android code?**
   - If Android has similar editor code, it might have the same bug
   - **Question for user**: Does Android have similar inter-note link rendering code that might need the same fix?

3. **Migration/cache concern?**
   - User confirmed: cache invalidation happens on note switch, no special handling needed
   - **Recommendation**: Add a note in the plan confirming this assumption

---

## 5. Risk Assessment

### Identified Risks

| Risk                                      | Likelihood | Impact | Mitigation                                          |
| ----------------------------------------- | ---------- | ------ | --------------------------------------------------- |
| Shared pattern import breaks something    | Low        | Medium | Comprehensive tests will catch this                 |
| Base32 regex performance issue            | Very Low   | Low    | Pattern is efficient, three-way alternation is fine |
| Cache doesn't invalidate properly         | Low        | Medium | Manual testing will verify                          |
| Breaking existing 22/36 char ID support   | Very Low   | High   | Existing tests cover these formats                  |
| iOS app doesn't rebuild pattern correctly | Low        | Medium | Manual testing required                             |

### Additional Tests to Consider

**Current coverage is good, but could add:**

1. **Stress test**: Document with 100+ links of mixed formats
   - Verify performance is acceptable
   - Verify all links render correctly
   - **Recommendation**: Skip unless performance concerns arise

2. **Edge case**: Adjacent links with different ID formats
   - `[[base32id]][[uuidid]][[compactid]]`
   - **Recommendation**: Add to link-extractor tests (quick win)

3. **Integration test**: Full iOS editor flow
   - Type `[[`, select note, verify insertion
   - Already covered by manual testing
   - **Recommendation**: Manual testing is sufficient

---

## 6. Plan Structure Issues

### Current Issues

1. **Step granularity**: Some steps are very detailed (good), others are vague ("verify fix works")
2. **Progress tracking**: Plan says 0% but should update after each step
3. **Rollback strategy**: No mention of what to do if tests fail after implementation

### Recommendations

1. **Add sub-tasks for "verify tests pass"**: After Steps 4-5, explicitly verify the iOS tests now pass
2. **Clarify Step 7**: "Verify fix works automatically" is vague - make it explicit:
   - Cache invalidation is automatic
   - No migration script needed
   - Existing links will work on next render
3. **Add contingency**: If CI fails, what's the rollback plan?
   - Answer: Fix the issues (obvious, but good to state)

---

## 7. Documentation Updates

### Comment Updates Needed

The plan mentions updating comments in ios-editor.ts but should also:

1. **link-extractor.ts line 5**: Update comment to mention Base32 format
2. **ios-editor.ts line 36**: Current comment says "Supports: [[note-id]]..." - update to mention Base32
3. **ios-editor.ts line 583**: Add comment documenting that pattern matches all three ID formats

---

## Final Recommendations

### Critical Changes

1. **Reorder Steps 3-5**: Write iOS tests before implementing (TDD)
2. **Add manual verification step** after CI
3. **Add comment update tasks** to relevant steps

### Nice-to-Have Changes

1. Ask about Android code (similar bug?)
2. Add edge case test for adjacent links
3. Clarify Step 7 with explicit cache invalidation notes

### Questions for User

1. **Does Android have similar inter-note link rendering code that might have the same bug?**
   - If yes, should we fix it in the same PR?
   - If no, skip this concern

---

## Verdict

**Overall**: Plan is solid and comprehensive. With the ordering fix (TDD) and manual verification step, it's ready to execute.

**Estimated Risk**: Low
**Estimated Complexity**: Low-Medium (mostly test writing and pattern updates)
