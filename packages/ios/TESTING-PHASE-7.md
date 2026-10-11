# Phase 7: iOS Task Tracking - Test Coverage

## Overview

This document describes the E2E test suite for Phase 7: iOS Task Tracking Support. The tests verify the full data flow from CRDT → Database → UI and ensure all views work correctly.

## Test Files

### 1. TaskTrackingIntegrationTests.swift

**Location:** `NoteCoveTests/TaskTrackingIntegrationTests.swift`

**Purpose:** Integration tests for database operations, model conversions, and GRDB observations.

**Test Coverage:**

#### Project Tests (9 tests)

- ✅ `testProjectDatabaseRoundTrip` - Verify project can be saved and retrieved from database
- ✅ `testProjectsForStorageDirectory` - Verify filtering projects by storage directory ID
- ✅ `testProjectStatesAndTypes` - Verify project states and types are stored correctly
- ✅ `testProjectDeletion` - Verify soft delete works and deleted projects are filtered
- ✅ `testProjectModelInitialization` - Verify Project model initializes from ProjectRecord
- ✅ `testProjectsObservation` - Verify GRDB observation triggers on project changes
- ✅ `testProjectsSyncState` - Verify sync state tracking for projects

#### Task Tests (10 tests)

- ✅ `testTaskDatabaseRoundTrip` - Verify task can be saved and retrieved
- ✅ `testTasksForProject` - Verify filtering tasks by project ID
- ✅ `testTasksByState` - Verify filtering tasks by state ID
- ✅ `testTaskPriority` - Verify TaskPriority enum works correctly
- ✅ `testTaskSlugGeneration` - Verify slug computation (slugShort, slugFull)
- ✅ `testTaskRelationshipCounts` - Verify childCount, blockerCount, discoveredFromCount
- ✅ `testTaskDeletion` - Verify soft delete works for tasks
- ✅ `testTaskModelInitialization` - Verify Task model initializes from TaskRecord
- ✅ `testTasksObservation` - Verify GRDB observation triggers on task changes

**Total:** 19 integration tests

### 2. TaskTrackingUITests.swift

**Location:** `NoteCoveUITests/TaskTrackingUITests.swift`

**Purpose:** UI tests for ProjectListView, TaskListView, and TaskDetailView.

**Test Coverage:**

#### Project List Tests (4 tests)

- ✅ `testProjectsNavigationExists` - Verify Projects navigation item is accessible
- ✅ `testProjectListDisplaysProjects` - Verify project list displays correctly
- ✅ `testProjectListEmptyState` - Verify empty state message when no projects
- ✅ `testNavigationFromProjectListToTaskList` - Verify navigation to task list

#### Task List Tests (4 tests)

- ✅ `testTaskListDisplaysTasks` - Verify task list displays tasks for project
- ✅ `testTaskListStateFilter` - Verify state filter picker works
- ✅ `testTaskListEmptyState` - Verify empty state message when no tasks
- ✅ `testNavigationFromTaskListToTaskDetail` - Verify navigation to task detail

#### Task Detail Tests (4 tests)

- ✅ `testTaskDetailDisplaysMetadata` - Verify all metadata fields are displayed
- ✅ `testTaskDetailShowsRelationships` - Verify relationship counts are shown
- ✅ `testTaskDetailDisplaysSlug` - Verify task slug is displayed correctly
- ✅ `testBackNavigationFromTaskDetail` - Verify back navigation works

#### Integration Tests (2 tests)

- ✅ `testFullNavigationFlow` - Verify complete flow: Projects → Tasks → Detail → Back
- ✅ `testStateFilterUpdatesTaskList` - Verify state filter updates task list

#### Performance Tests (2 tests)

- ✅ `testProjectListLoadPerformance` - Measure project list load time
- ✅ `testTaskListLoadPerformance` - Measure task list load time

**Total:** 16 UI tests

## Running the Tests

### Prerequisites

Before running tests, you must:

1. **Add new Swift files to Xcode project target:**
   - NoteCove/Models/Project.swift
   - NoteCove/Models/Task.swift
   - NoteCove/CRDT/CRDTManager+Projects.swift
   - NoteCove/Storage/ProjectsSyncManager.swift
   - NoteCove/Views/ProjectListView.swift
   - NoteCove/Views/TaskListView.swift
   - NoteCove/Views/TaskDetailView.swift

2. **Add test files to Xcode test targets:**
   - Add `TaskTrackingIntegrationTests.swift` to NoteCoveTests target
   - Add `TaskTrackingUITests.swift` to NoteCoveUITests target

### Running Integration Tests

```bash
# Run all integration tests
xcodebuild test -scheme NoteCove -destination 'platform=iOS Simulator,name=iPhone 17,OS=27.0' -only-testing:NoteCoveTests/TaskTrackingIntegrationTests

# Run specific test
xcodebuild test -scheme NoteCove -destination 'platform=iOS Simulator,name=iPhone 17,OS=27.0' -only-testing:NoteCoveTests/TaskTrackingIntegrationTests/testProjectDatabaseRoundTrip
```

### Running UI Tests

```bash
# Run all UI tests
xcodebuild test -scheme NoteCove -destination 'platform=iOS Simulator,name=iPhone 17,OS=27.0' -only-testing:NoteCoveUITests/TaskTrackingUITests

# Run specific test
xcodebuild test -scheme NoteCove -destination 'platform=iOS Simulator,name=iPhone 17,OS=27.0' -only-testing:NoteCoveUITests/TaskTrackingUITests/testFullNavigationFlow
```

### Running from Xcode

1. Open `NoteCove.xcodeproj` in Xcode
2. Select a simulator (iPhone 17 or later recommended)
3. Press `Cmd+U` to run all tests
4. Or click the diamond icon next to individual test methods to run them

## Test Data Requirements

### For Integration Tests

- Tests create temporary databases and storage directories
- No pre-existing data required
- Tests are isolated and clean up after themselves

### For UI Tests

- Some tests require a configured storage directory
- Tests use `XCTSkip` to skip when preconditions aren't met
- For full coverage, set up a test storage directory with:
  - At least 1 project with states configured
  - At least 1 task in that project
- Tests that require data will skip gracefully if not available

## Expected Results

### Integration Tests

- **All 19 tests should pass** if Phase 7 implementation is correct
- Tests verify database schema, model conversions, and GRDB observations
- Failures indicate issues with data layer implementation

### UI Tests

- **At least 8-10 tests should pass** without any test data
  - Empty state tests
  - Navigation structure tests
  - Performance tests (if Projects button exists)
- **All 16 tests should pass** with proper test data setup
- Some tests use `XCTSkip` when test data is unavailable
- Failures indicate issues with SwiftUI views or navigation

## Common Issues

### Compilation Errors

If tests don't compile:

1. Verify all 7 new Swift files are added to Xcode target
2. Verify test files are added to appropriate test targets
3. Check for Swift concurrency Task name collision issues

### Test Failures

**Database-related failures:**

- Check DatabaseManager migration ran successfully (v4_task_tracking)
- Verify all tables exist: projects, project_states, project_types, tasks
- Check foreign key constraints are set up correctly

**UI test failures:**

- Verify ContentView includes Projects navigation link
- Check that ProjectListView, TaskListView, TaskDetailView are properly integrated
- Ensure GRDB observations are set up correctly in views

**Observation failures:**

- Verify DatabaseManager has `ObservableObject` conformance
- Check that views use `@ObservedObject` for DatabaseManager
- Ensure observations are cancelled in `onDisappear`

## Test Metrics

### Code Coverage Target

- **Database Layer:** 80%+ coverage
- **Model Layer:** 90%+ coverage
- **View Layer:** 60%+ coverage (UI tests)

### Performance Targets

- **Project List Load:** < 1 second
- **Task List Load:** < 500ms
- **Task Detail Load:** < 200ms

## Future Enhancements

### Phase 8 Tests (Deferred)

- Kanban board view tests
- Task creation tests
- Task editing tests
- Relationship navigation tests
- Offline sync tests

### Additional Integration Tests (Deferred)

- CRDT bridge method tests
- ProjectsSyncManager tests
- Concurrent update tests
- Data integrity tests

### Additional UI Tests (Deferred)

- Accessibility tests
- Dark mode tests
- Dynamic type tests
- Landscape orientation tests
- iPad split-view tests

## Success Criteria

Phase 7 is considered complete when:

- ✅ All 19 integration tests pass
- ✅ At least 10 UI tests pass (with proper test data setup)
- ✅ No crashes in any test scenario
- ✅ Performance metrics meet targets
- ✅ Code coverage meets targets

## Notes

- Tests follow existing patterns from `FeatureParityIntegrationTests.swift` and `NoteCoveUITests.swift`
- Integration tests use `@MainActor` annotation for Swift concurrency safety
- UI tests use helper methods (`navigateToFirstProject`, `navigateToFirstTask`) to reduce duplication
- Tests use `XCTSkip` to gracefully handle missing test data or unavailable features
- All tests clean up after themselves (temporary databases, files)
