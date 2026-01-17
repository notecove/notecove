# iOS Testing & Coverage

## Running Tests

### Via Xcode

1. Open `NoteCove.xcodeproj`
2. Press `Cmd+U` to run all tests
3. Or use the Test Navigator (`Cmd+6`) to run individual tests

### Via Command Line

```bash
# Run all tests
xcodebuild test \
  -project NoteCove.xcodeproj \
  -scheme NoteCove \
  -destination 'platform=iOS Simulator,name=iPhone 17,OS=26.2' \
  -only-testing:NoteCoveTests

# Run with xcbeautify for prettier output
xcodebuild test ... | xcbeautify
```

## Local CI Script

The `ci-local.sh` script runs all pre-commit checks:

```bash
# Full CI with coverage gates (recommended before commits)
./ci-local.sh

# Fast mode - skip coverage checks (for rapid iteration)
./ci-local.sh --fast
```

### What it checks:

1. **SwiftLint** - Code style and quality
2. **Unit Tests** - All test suites must pass
3. **Code Coverage** - Must meet minimum threshold

## Code Coverage

### Current Status

- **Baseline:** 10.0%
- **Minimum Threshold:** 8% (allows for variance)
- **Goal:** Gradually increase to 80%+

### Coverage Requirements

The project uses code coverage gates to prevent regressions:

- All new features should include tests
- Coverage should not decrease with new commits
- Gradually increase `MIN_COVERAGE` in `ci-local.sh`

### Viewing Coverage

#### Via Xcode:

1. Run tests with coverage: `Cmd+U`
2. Open coverage report: `Cmd+9` (Report Navigator)
3. Click the latest test result
4. Select "Coverage" tab

#### Via Command Line:

```bash
# Generate coverage report
xcodebuild test \
  -project NoteCove.xcodeproj \
  -scheme NoteCove \
  -destination 'platform=iOS Simulator,name=iPhone 17,OS=26.2' \
  -enableCodeCoverage YES \
  -resultBundlePath ./test-results.xcresult

# View coverage summary
xcrun xccov view --report test-results.xcresult

# View detailed JSON
xcrun xccov view --report --json test-results.xcresult
```

## Test Organization

```
NoteCoveTests/
├── DatabaseTests.swift          # Database operations
├── FolderOperationsTests.swift  # Folder CRUD + incremental updates
├── ImageSchemeHandlerTests.swift # Image loading
├── NoteCoveTests.swift          # Basic model tests
└── StorageDirectoryTests.swift  # Storage directory management
```

## Writing Tests

### Unit Test Template

```swift
import XCTest
@testable import NoteCove

class MyFeatureTests: XCTestCase {
    override func setUp() {
        super.setUp()
        // Setup code here
    }

    override func tearDown() {
        // Cleanup code here
        super.tearDown()
    }

    func testMyFeature() {
        // Arrange
        let input = "test"

        // Act
        let result = myFunction(input)

        // Assert
        XCTAssertEqual(result, "expected")
    }
}
```

### Integration Test Template

```swift
func testIntegrationFeature() {
    // Mark as integration test
    guard ProcessInfo.processInfo.environment["CI"] == nil else {
        XCTSkip("Integration test requires manual setup")
        return
    }

    // Test code here...
}
```

## Continuous Integration

The CI system runs the same checks as `ci-local.sh`:

1. Format check
2. SwiftLint
3. Tests with coverage
4. Coverage gates

**Before committing:** Always run `./ci-local.sh` to ensure your changes will pass CI.

## Troubleshooting

### "No coverage data in result bundle"

- Make sure `gatherCoverageData: true` is set in `project.yml`
- Regenerate project: `xcodegen generate`
- Clean build folder: `Cmd+Shift+K`

### Tests fail on CI but pass locally

- Run `./ci-local.sh` to simulate CI environment
- Check if tests depend on local state (files, databases)
- Ensure tests clean up after themselves

### Coverage decreases unexpectedly

- New code was added without tests
- Old tests were removed
- Feature code moved to different files (not counted)

## Coverage Improvement Strategy

1. **Phase 1 (Current):** Baseline at 8-10%
   - All new code requires tests
   - Don't decrease coverage

2. **Phase 2:** Increase to 25%
   - Add tests for critical paths
   - Database operations
   - CRDT sync logic

3. **Phase 3:** Increase to 50%
   - Cover all feature code
   - Edge cases and error handling

4. **Phase 4:** Target 80%+
   - Comprehensive test coverage
   - All user-facing features tested
