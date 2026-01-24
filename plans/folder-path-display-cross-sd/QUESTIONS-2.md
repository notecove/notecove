# Questions - Phase 2 (Architectural)

Based on the plan critique, I need clarification on three architectural decisions before finalizing the implementation plan.

## Q1: Runtime SD/Folder Changes

**Context:** When users create/rename/delete SDs or folders while the app is running, the context might have stale data.

**Question:** How should the context handle these runtime changes?

**Option A:** Auto-refresh on SD/folder changes (requires event listeners)

- Pro: Always up-to-date, no user action needed
- Con: More complex, more API calls, need to wire up event listeners

**Option B:** Manual refresh only (via refresh() method when needed)

- Pro: Simpler, predictable performance
- Con: Might show stale data between manual refreshes
- Note: Components can call refresh() after creating/renaming/deleting

**Option C:** Stale until app restart

- Pro: Simplest implementation
- Con: User might see old SD names after rename until they restart the app

**My Recommendation:** Option B - Manual refresh. Call refresh() after SD/folder mutations in relevant components.

## A

## Q2: Error Handling UX

**Context:** If `sd.list()` or `folder.listAll()` fails at startup, the context won't have the data it needs.

**Question:** How should the app handle this failure?

**Option A:** Show error dialog and prevent app from loading

- Pro: Clear user feedback that something is wrong
- Con: App is completely blocked until issue is resolved

**Option B:** Log error and gracefully degrade (show folder IDs as fallback)

- Pro: App still usable, error logged for debugging
- Con: User might not notice the issue (sees IDs instead of names)

**Option C:** Show non-blocking notification and retry

- Pro: Balance of UX and functionality
- Con: More complex to implement

**My Recommendation:** Option B - Graceful degradation. This matches the current behavior (showing IDs when names aren't available) and keeps the app functional.

## B

## Q3: NoteBreadcrumb Refactoring Scope

**Context:** The NoteBreadcrumb component (lines 42-50 of NoteBreadcrumb.tsx) currently loads SD names directly via `window.electronAPI.sd.list()`. With the new StorageDirectoryContext, we could use that instead.

**Question:** Should we refactor NoteBreadcrumb to use the new context?

**Option A:** Leave NoteBreadcrumb as-is (already works, direct API call is fine)

- Pro: Less change, no risk of regression, smaller scope
- Con: Inconsistent approach (some components use context, some use direct API calls)

**Option B:** Refactor NoteBreadcrumb to use context (consistency)

- Pro: Single source of truth, no duplicate API calls, consistent pattern
- Con: Larger scope, more changes, more testing needed

**Option C:** Defer to future refactor (track as technical debt)

- Pro: Focus on the bug fix only
- Con: Leaves inconsistency, creates technical debt

**My Recommendation:** Option A - Leave it as-is. The bug is in NotesListPanel, and NoteBreadcrumb already works correctly. We can refactor later if we decide to standardize on context usage.

## A

## Summary of Recommendations

If you agree with my recommendations:

- **Q1:** Manual refresh (Option B)
- **Q2:** Graceful degradation (Option B)
- **Q3:** Leave NoteBreadcrumb as-is (Option A)

Then I'll proceed to create the revised plan with proper TDD ordering.

If you disagree with any recommendations or want different options, please indicate your choices.
