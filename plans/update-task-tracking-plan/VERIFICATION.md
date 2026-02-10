# Verification Strategy

## Automated Testing

| Strategy                          | Tests                                            | Status   |
| --------------------------------- | ------------------------------------------------ | -------- |
| **E2E Tests (Playwright)**        | Project window lifecycle, multi-window behavior  | 🟥 To Do |
| ├─ `project-window.spec.ts`       | Window open/close, focus, persistence            | 🟥 To Do |
| ├─ `task-list-view.spec.ts`       | List view, drag-reorder, auto-sort completed     | 🟥 To Do |
| └─ Update existing tests          | Fix tests that assume middle pane shows projects | 🟥 To Do |
| **Unit Tests**                    | Component and class tests                        | 🟥 To Do |
| ├─ `ProjectWindowManager.test.ts` | Window lifecycle, state tracking                 | 🟥 To Do |
| ├─ `ProjectWindow.test.tsx`       | Component rendering, layout                      | 🟥 To Do |
| ├─ `TaskListView.test.tsx`        | List rendering, drag-drop                        | 🟥 To Do |
| ├─ `TaskCardExpanded.test.tsx`    | Enhanced card display                            | 🟥 To Do |
| └─ `BoardRepository.test.ts`      | Position management (extend existing)            | 🟥 To Do |

### E2E Test Coverage

**project-window.spec.ts:**

- ✅ Click project in sidebar → window opens
- ✅ Click same project again → window focuses (not duplicate)
- ✅ Multiple project windows can be open simultaneously
- ✅ Window position persists across app restart
- ✅ Window size persists across app restart
- ✅ View mode (Kanban/List) persists per-project
- ✅ Close window → project deselected in main window sidebar
- ✅ Main window middle pane always shows notes list
- ✅ Task selection in project window → detail appears in right pane

**task-list-view.spec.ts:**

- ✅ Switch from Kanban to List view using toggle
- ✅ List view shows tasks in correct order (manual positioning)
- ✅ Drag-to-reorder tasks works
- ✅ Reordering persists after app restart
- ✅ Completed tasks auto-move to bottom section
- ✅ Uncompleting task moves it back to active section
- ✅ Manual reordering works within completed section
- ✅ Enhanced cards show description preview
- ✅ Enhanced cards show relationship info
- ✅ Enhanced cards show comment count

**Existing tests to update:**

- Any tests that click projects expecting middle pane to change
- Tests that assume `selectedProjectId` state exists in App.tsx

### Unit Test Coverage

**ProjectWindowManager.test.ts:**

- Window creation
- Window focus (existing window)
- Window close cleanup
- State persistence
- Multiple windows tracking

**Component Tests:**

- ProjectWindow renders correctly
- TaskListView renders tasks in order
- TaskCardExpanded shows all metadata
- Empty state shows project stats

---

## Manual Verification

Items that cannot be easily automated and require human testing:

| Check                               | Why Manual?                                                                     | Status   |
| ----------------------------------- | ------------------------------------------------------------------------------- | -------- |
| Multi-monitor window placement      | Requires physical multi-monitor setup, OS-specific behavior                     | 🟥 To Do |
| Window manager compatibility        | Different window managers (Spectacle, Rectangle, etc.) may interact differently | 🟥 To Do |
| Keyboard navigation between windows | Subtle UX behavior, focus management hard to test                               | 🟥 To Do |
| Screen reader accessibility         | Requires manual screen reader testing (VoiceOver, NVDA)                         | 🟥 To Do |
| Visual polish                       | Window animations, transitions, visual feedback need human judgment             | 🟥 To Do |
| Performance with many windows       | Need to subjectively assess performance with 10+ windows open                   | 🟥 To Do |

### Multi-Monitor Testing Checklist

- [ ] Window opens on primary monitor by default
- [ ] Window opens on monitor where main window is located (alternative behavior)
- [ ] Window remembers monitor placement across restarts
- [ ] Window doesn't get "lost" off-screen if monitor is unplugged
- [ ] Drag window between monitors works correctly

### Accessibility Checklist

- [ ] Tab navigation works within project window
- [ ] Cmd+Tab (Alt+Tab on Windows) switches between windows correctly
- [ ] Screen reader announces window title (project name)
- [ ] Screen reader can navigate task list
- [ ] Keyboard shortcuts work (if implemented)

### Performance Checklist

- [ ] Opening 10+ project windows simultaneously doesn't slow down app
- [ ] Switching between windows is fast (<100ms perceived latency)
- [ ] Drag-reorder in long task lists (100+ tasks) is smooth
- [ ] Memory usage is reasonable with many windows open

---

## Verification Workflow

### Before Committing Each Phase

1. Run affected unit tests: `pnpm test --filter @notecove/desktop <test-file>`
2. Run affected E2E tests: `pnpm test:e2e --filter @notecove/desktop <spec-file>`
3. Manual smoke test of changed functionality

### Before Marking Feature Complete

1. **Run Full CI:**

   ```bash
   pnpm format:check
   pnpm lint
   pnpm typecheck
   pnpm test
   ```

2. **Run All E2E Tests:**

   ```bash
   pnpm --filter @notecove/desktop test:e2e
   ```

3. **Manual Verification:**
   - [ ] Complete multi-monitor checklist (if available)
   - [ ] Complete accessibility checklist
   - [ ] Complete performance checklist
   - [ ] User reviews and approves the feature

4. **Documentation:**
   - [ ] Website docs updated with screenshots
   - [ ] All PLAN.md tasks marked complete
   - [ ] Feature demo-able to user

---

## Test Execution Notes

Per CLAUDE.md requirements:

- **Always redirect test output to file** when running tests
  - Example: `pnpm test:e2e 2>&1 | tee test-output.log`
  - If it passes: Don't need to look at output
  - If it fails: Have full log to review

- **Never run tests in background and poll** - Always foreground/blocking

- **Rebuild native modules if needed:**
  - Playwright (Electron): `cd packages/desktop && pnpm rebuild:electron`
  - Node tests: `cd packages/desktop && pnpm rebuild:node`

- **Fix broken tests immediately** - Don't dismiss as "pre-existing"

---

## Success Criteria

The feature is complete when:

✅ All automated tests pass (100% coverage of planned tests)
✅ CI passes (format, lint, typecheck, test)
✅ Manual verification completed (multi-monitor, accessibility, performance)
✅ User has tested and approved the feature
✅ Website documentation updated
✅ No new test flakiness introduced
✅ Existing E2E tests updated and passing
