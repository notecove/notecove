# Verification Strategy

## Automated Testing

| Strategy            | Tests                                       | Status   |
| ------------------- | ------------------------------------------- | -------- |
| **Unit Tests**      | CRDT operations (create, update, save)      | 🟥 To Do |
| **Unit Tests**      | Activity logging                            | 🟥 To Do |
| **Unit Tests**      | Sequence number generation                  | 🟥 To Do |
| **Unit Tests**      | Project operations (create, configure)      | 🟥 To Do |
| **Unit Tests**      | Relationship operations (parent, blockers)  | 🟥 To Do |
| **XCTest UI Tests** | Task creation flow                          | 🟥 To Do |
| **XCTest UI Tests** | Task editing (state, priority, type, color) | 🟥 To Do |
| **XCTest UI Tests** | Relationship management UI                  | 🟥 To Do |
| **XCTest UI Tests** | Project creation and configuration          | 🟥 To Do |
| **XCTest UI Tests** | Kanban board display                        | 🟥 To Do |
| **XCTest UI Tests** | Drag-and-drop in Kanban                     | 🟥 To Do |
| **XCTest UI Tests** | Comment creation                            | 🟥 To Do |
| **Playwright E2E**  | Bidirectional sync (iOS ↔ Desktop)          | 🟥 To Do |
| **Playwright E2E**  | Conflict resolution                         | 🟥 To Do |
| **Playwright E2E**  | Task creation sync                          | 🟥 To Do |
| **Playwright E2E**  | Relationship sync                           | 🟥 To Do |

## Manual Verification

Manual testing is required for aspects that cannot be easily automated.

| Check                              | Why Manual?                                        | Status   |
| ---------------------------------- | -------------------------------------------------- | -------- |
| Visual layout on iPhone SE         | Smallest screen size, requires human assessment    | 🟥 To Do |
| Visual layout on iPhone 16 Pro Max | Largest screen size, edge cases                    | 🟥 To Do |
| Visual layout on iPad              | Tablet-specific layout, different aspect ratio     | 🟥 To Do |
| Landscape orientation              | Rotation handling, requires visual inspection      | 🟥 To Do |
| VoiceOver navigation               | Accessibility requires screen reader testing       | 🟥 To Do |
| Dynamic Type at largest size       | Text scaling, layout reflow, requires manual check | 🟥 To Do |
| High contrast mode                 | Visual accessibility, color choices                | 🟥 To Do |
| Performance with 1000+ tasks       | Stress testing, requires subjective assessment     | 🟥 To Do |
| Drag gesture feel                  | UX quality, requires human judgment                | 🟥 To Do |

## Verification Checklist

Before marking feature complete:

### Phase 7A: Task Editing

- [ ] All unit tests for CRDT operations pass
- [ ] All UI tests for task creation pass
- [ ] All UI tests for task editing pass
- [ ] Task created on iOS appears on desktop within 5 seconds
- [ ] Task edited on iOS syncs to desktop
- [ ] Task created on desktop appears on iOS
- [ ] Task edited on desktop syncs to iOS
- [ ] Concurrent edits merge correctly (CRDT conflict resolution)
- [ ] Activity log entries are written correctly
- [ ] Sequence numbers match between CRDT logs and activity logs

### Phase 7B: Relationship Management

- [ ] All unit tests for relationship operations pass
- [ ] All UI tests for relationship UI pass
- [ ] Parent task set on iOS syncs to desktop
- [ ] Blocker added on iOS syncs to desktop
- [ ] Relationship removed on iOS syncs to desktop
- [ ] Circular blocker detection works (if implemented)
- [ ] Child task count updates correctly
- [ ] Blocker count updates correctly

### Phase 7C: Project Management

- [ ] All unit tests for project operations pass
- [ ] All UI tests for project creation pass
- [ ] All UI tests for project configuration pass
- [ ] Project created on iOS appears on desktop
- [ ] State configuration on iOS syncs to desktop
- [ ] Type configuration on iOS syncs to desktop
- [ ] Archive/restore on iOS syncs to desktop
- [ ] Slug prefix validation prevents duplicates
- [ ] Project deletion (soft delete) works correctly

### Phase 7D: Kanban View

- [ ] All UI tests for Kanban board pass
- [ ] All UI tests for drag-and-drop pass
- [ ] Kanban board renders correctly
- [ ] Task counts per column are accurate
- [ ] Dragging task between columns changes state
- [ ] State change on iOS syncs to desktop immediately
- [ ] Drag gesture feels smooth and responsive
- [ ] Board switcher works correctly
- [ ] Swimlanes group tasks correctly

### Phase 7E: Comments and Polish

- [ ] All unit tests for comment operations pass
- [ ] All UI tests for comments pass
- [ ] Comment added on iOS appears on desktop
- [ ] Reply added on iOS syncs to desktop
- [ ] Reaction added on iOS syncs to desktop
- [ ] Loading states display correctly
- [ ] Error toasts show for failed operations
- [ ] Animations are smooth (60 FPS)
- [ ] VoiceOver labels are accurate
- [ ] Dynamic Type scales correctly
- [ ] High contrast mode works

### Phase 7F: E2E and Documentation

- [ ] All Playwright E2E tests pass
- [ ] Bidirectional sync verified with simultaneous iOS + desktop
- [ ] Conflict resolution verified
- [ ] Performance with 1000+ tasks is acceptable (<2s load time)
- [ ] Visual layout correct on all device sizes
- [ ] Website documentation updated
- [ ] Feature page includes iOS screenshots
- [ ] Changelog updated

### CI/CD

- [ ] `pnpm format:check` passes
- [ ] `pnpm lint` passes
- [ ] `pnpm typecheck` passes
- [ ] `pnpm test` passes (all packages)
- [ ] iOS unit tests pass (`xcodebuild test`)
- [ ] iOS UI tests pass (`xcodebuild test -scheme NoteCoveUITests`)

## Testing Approach

### TDD Workflow (Per User Requirement)

For each feature:

1. **Write Failing Test First**
   - Write unit test for CRDT operation
   - Run test, verify it fails
   - Commit test

2. **Implement Minimum Code**
   - Implement just enough to pass the test
   - Run test, verify it passes
   - Commit implementation

3. **Refactor**
   - Clean up implementation
   - Ensure tests still pass
   - Commit refactor

4. **Add UI Test**
   - Write XCTest UI test for feature
   - Run test, verify feature works end-to-end
   - Commit UI test

5. **Verify Sync**
   - Run desktop + iOS simultaneously
   - Verify changes sync bidirectionally
   - Document any issues

### Test File Organization

```
packages/ios/NoteCoveTests/
├── CRDT/
│   ├── TaskCRDTTests.swift         # CRDT write operations
│   ├── ProjectCRDTTests.swift      # Project operations
│   └── CommentCRDTTests.swift      # Comment operations
├── Storage/
│   ├── ActivityLoggerTests.swift  # Activity logging
│   └── SequenceGeneratorTests.swift # Sequence numbers
└── Models/
    └── KanbanBoardTests.swift      # Kanban models

packages/ios/NoteCoveUITests/
├── TaskEditingUITests.swift        # Task CRUD UI
├── RelationshipUITests.swift       # Relationship management
├── ProjectManagementUITests.swift  # Project CRUD UI
├── KanbanUITests.swift             # Kanban board
└── CommentUITests.swift            # Comments

packages/desktop/e2e/
└── ios-task-sync.spec.ts           # Bidirectional sync tests
```

## Sync Testing Strategy

### Bidirectional Sync Test Pattern

For each operation, test both directions:

```typescript
// Example E2E test structure
describe('Task Sync', () => {
  it('should sync task creation from iOS to desktop', async () => {
    // 1. Create task on iOS (via XCTest or direct DB)
    // 2. Wait for sync (max 5 seconds)
    // 3. Verify task appears on desktop
    // 4. Verify all metadata matches
  });

  it('should sync task creation from desktop to iOS', async () => {
    // 1. Create task on desktop
    // 2. Wait for sync
    // 3. Check iOS database
    // 4. Verify task appears with correct metadata
  });

  it('should resolve concurrent edits via CRDT', async () => {
    // 1. Create task on desktop
    // 2. Wait for sync to iOS
    // 3. Edit task on both platforms simultaneously
    // 4. Wait for sync
    // 5. Verify CRDT merged changes correctly
    // 6. Verify no data loss
  });
});
```

### Running Sync Tests

To run bidirectional sync tests:

```bash
# Terminal 1: Start desktop app
cd packages/desktop
pnpm dev

# Terminal 2: Start iOS simulator
cd packages/ios
xcodebuild test -scheme NoteCove -destination 'platform=iOS Simulator,name=iPhone 16 Pro'

# Terminal 3: Run E2E tests
cd packages/desktop
pnpm test:e2e:ios
```

## Performance Benchmarks

Target performance metrics:

| Metric                         | Target  | Measurement                       |
| ------------------------------ | ------- | --------------------------------- |
| Task list load (100 tasks)     | < 500ms | Time to render TaskListView       |
| Task list load (1000 tasks)    | < 2s    | Time to render TaskListView       |
| Task creation                  | < 200ms | Time from button tap to UI update |
| Task state change              | < 100ms | Optimistic UI update              |
| CRDT write                     | < 50ms  | Time to write log file            |
| Kanban board render (50 tasks) | < 1s    | Time to render KanbanBoardView    |
| Drag-and-drop responsiveness   | 60 FPS  | Frame rate during drag            |
| Sync latency (iOS → desktop)   | < 5s    | Time for change to appear         |

## Accessibility Requirements

Must pass:

- [ ] VoiceOver can navigate all views
- [ ] All interactive elements have labels
- [ ] Form fields announce errors
- [ ] State changes are announced
- [ ] Dynamic Type supported (all sizes)
- [ ] High contrast mode uses sufficient contrast ratios (4.5:1 minimum)
- [ ] Color is not the only indicator (e.g., state shown via text + color)

## Coverage Goals

| Test Type  | Coverage Goal            |
| ---------- | ------------------------ |
| Unit Tests | 80%+ for CRDT operations |
| UI Tests   | 100% of user flows       |
| E2E Tests  | 100% of sync scenarios   |

## Risk Areas

High-risk areas requiring extra testing attention:

1. **Sequence Number Synchronization**
   - Risk: Activity log and CRDT log sequence mismatch
   - Mitigation: Unit tests verify they match on every write

2. **Concurrent Edits**
   - Risk: CRDT merge loses data or creates conflicts
   - Mitigation: E2E tests for all conflict scenarios

3. **Large Task Lists**
   - Risk: Performance degradation with 1000+ tasks
   - Mitigation: Performance testing with synthetic data

4. **Drag-and-Drop Edge Cases**
   - Risk: Tasks get stuck, state doesn't update
   - Mitigation: Comprehensive UI tests for drag scenarios

5. **Activity Log Compaction**
   - Risk: Entries lost during compaction
   - Mitigation: Unit tests for compaction logic

## Success Criteria

The feature is considered complete when:

1. ✅ All automated tests pass (unit, UI, E2E)
2. ✅ All manual verification items completed
3. ✅ CI passes (format, lint, typecheck, test)
4. ✅ Performance meets benchmarks
5. ✅ Accessibility requirements met
6. ✅ User can create, edit, and manage tasks entirely from iOS
7. ✅ Bidirectional sync works reliably
8. ✅ No data loss in conflict scenarios
9. ✅ Website documentation updated
10. ✅ User approval received
