---
status: active
date: 2026-02-06
tags: [testing, ios, xctest, swift, ui-tests, coverage]
---

# iOS Testing (XCTest)

iOS testing uses Apple's XCTest framework for both unit tests and UI tests. See also `packages/ios/TESTING.md` for detailed iOS-specific guidance.

## When to Use

- Testing iOS-specific features
- Testing Swift business logic
- Validating iOS UI interactions
- Cross-platform feature verification (iOS side)

## Test Types

### Unit Tests

Location: `packages/ios/NoteCoveTests/`

| File                            | Description                       |
| ------------------------------- | --------------------------------- |
| `DatabaseTests.swift`           | Database operations               |
| `FolderOperationsTests.swift`   | Folder CRUD + incremental updates |
| `ImageSchemeHandlerTests.swift` | Image loading                     |
| `StorageDirectoryTests.swift`   | Storage directory management      |

### UI Tests

Location: `packages/ios/NoteCoveUITests/`

| File                        | Description                           |
| --------------------------- | ------------------------------------- |
| `TaskTrackingUITests.swift` | Task swipe-to-delete, UI interactions |

## Running Tests

### Via Xcode

1. Open `NoteCove.xcodeproj`
2. Press `Cmd+U` to run all tests
3. Or use Test Navigator (`Cmd+6`) for individual tests

### Via Command Line

```bash
# Run all tests
xcodebuild test \
  -project packages/ios/NoteCove.xcodeproj \
  -scheme NoteCove \
  -destination 'platform=iOS Simulator,name=iPhone 17,OS=27.0' \
  -only-testing:NoteCoveTests

# With prettier output
xcodebuild test ... | xcbeautify
```

### Local CI Script

```bash
# Full CI with coverage gates
./packages/ios/ci-local.sh

# Fast mode - skip coverage checks
./packages/ios/ci-local.sh --fast
```

## Code Coverage

### Current Thresholds

- **Baseline**: 10.0%
- **Minimum**: 8% (allows for variance)
- **Goal**: Gradually increase to 80%+

### Viewing Coverage

```bash
# Generate coverage report
xcodebuild test \
  -project NoteCove.xcodeproj \
  -scheme NoteCove \
  -destination 'platform=iOS Simulator,name=iPhone 17,OS=27.0' \
  -enableCodeCoverage YES \
  -resultBundlePath ./test-results.xcresult

# View summary
xcrun xccov view --report test-results.xcresult

# View detailed JSON
xcrun xccov view --report --json test-results.xcresult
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

### UI Test Template

```swift
import XCTest

class MyFeatureUITests: XCTestCase {
    var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
        app.launch()
    }

    func testUIInteraction() throws {
        // Find and tap element
        let button = app.buttons["myButton"]
        XCTAssertTrue(button.exists)
        button.tap()

        // Verify result
        let label = app.staticTexts["resultLabel"]
        XCTAssertEqual(label.label, "Expected Text")
    }
}
```

### Async Test Pattern

```swift
func testAsyncOperation() async throws {
    // Arrange
    let manager = CRDTManager()

    // Act
    let result = try await manager.loadDocument()

    // Assert
    XCTAssertNotNil(result)
}
```

## Integration with Desktop Tests

For cross-platform features, ensure both platforms are tested:

1. **Shared logic** (packages/shared) - Test via Jest on desktop
2. **iOS-specific** - Test via XCTest
3. **Desktop-specific** - Test via Jest/Playwright

The iOS JavaScript bridge (`ios-bridge.ts`) is tested on both platforms:

- Desktop: Jest unit tests in `packages/shared/src/__tests__/`
- iOS: Integration via `ios-bridge-bundle.js` execution in Swift

## Troubleshooting

### "No coverage data in result bundle"

1. Ensure `gatherCoverageData: true` in `project.yml`
2. Regenerate project: `xcodegen generate`
3. Clean build folder: `Cmd+Shift+K`

### Tests pass locally but fail on CI

1. Run `./ci-local.sh` to simulate CI
2. Check for local state dependencies
3. Ensure tests clean up after themselves

## Manual Checklist: Encrypted Storage Directories

These cannot be automated on the simulator (no real Secure Enclave, no device Argon2id timing, no
real background suspension). Run on a physical iPhone before a release that touches encrypted SDs.
Automated coverage is listed in `ADR/security/encryption-at-rest.md` (iOS section).

- [ ] **Face ID prompt (passwordless SD):** relaunch the app; Face ID is asked once, not twice
      (launch and scene-active both try to unlock). Success opens the SD; cancel or failure leaves
      it locked with the banner and the passphrase sheet available.
- [ ] **Face ID off / not enrolled:** with biometrics disabled in iOS Settings or the SD's toggle
      off, a passwordless SD opens without a prompt; no crash when `LAContext` reports unavailable.
- [ ] **Local-password SD:** relaunch asks for the local password, not Face ID; a wrong password is
      rejected; changing it works and the old one stops working.
- [ ] **Argon2id timing and memory:** attach an admin-made SD (production parameters) and time the
      unlock; note the time on the oldest supported device. Watch memory in Xcode (expect a spike near
      64 MiB, released afterwards) and confirm no jetsam termination with a large note set open.
- [ ] **Background locking:** background the app longer than the lock delay, return: remembered
      passwordless SD re-opens (Face ID), local-password SD stays locked; a note open in the editor
      at lock time does not keep showing decrypted text in the app switcher snapshot you care about.
- [ ] **Short delay and 0:** set the delay to "immediately"; every backgrounding locks.
- [ ] **Video in an encrypted SD:** an attachment video plays, seeks and scrubs in the WKWebView
      (ranged requests); a PDF, an image and Share/QuickLook of an attachment open the real file, not
      ciphertext. After locking, shared temporary copies are gone.
- [ ] **Sync from a real cloud folder (iCloud Drive/Dropbox):** edit on desktop and iOS; iOS shows
      "not downloaded" for evicted files without errors and heals when they arrive.
- [ ] **App delete and reinstall:** after deleting the app, the SD can be attached again with the
      passphrase; the old Keychain item is not reused silently.

## Best Practices

1. **All new features require tests**
2. **Never decrease coverage**
3. **Use setUp/tearDown** for test isolation
4. **Mock external dependencies** (network, file system)
5. **Run ci-local.sh before commits**

## See Also

- `packages/ios/TESTING.md` - Detailed iOS testing documentation
- `packages/ios/TESTING-PHASE-7.md` - Phase 7 specific testing
