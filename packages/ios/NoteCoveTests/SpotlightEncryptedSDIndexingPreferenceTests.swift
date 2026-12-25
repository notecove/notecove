import XCTest
@testable import NoteCove

/// Tests for the setting that lets the user opt in to indexing content from unlocked encrypted
/// Storage Directories in Spotlight. Default is off; forced off (non-interactive) in paranoid mode,
/// regardless of the stored value. Single global toggle, not per-SD (Plan Questions 2, Q10/Q12).
final class SpotlightEncryptedSDIndexingPreferenceTests: XCTestCase {

    override func tearDown() {
        super.tearDown()
        UserDefaults.standard.removeObject(forKey: SpotlightEncryptedSDIndexingPreference.key)
        UserDefaults.standard.removeObject(forKey: ParanoidMode.key)
    }

    func testDefaultsToFalseWhenUnset() {
        UserDefaults.standard.removeObject(forKey: SpotlightEncryptedSDIndexingPreference.key)
        UserDefaults.standard.removeObject(forKey: ParanoidMode.key)

        XCTAssertFalse(SpotlightEncryptedSDIndexingPreference.isEnabled)
    }

    func testCanBeEnabledWhenNotInParanoidMode() {
        UserDefaults.standard.removeObject(forKey: ParanoidMode.key)
        UserDefaults.standard.set(true, forKey: SpotlightEncryptedSDIndexingPreference.key)

        XCTAssertTrue(SpotlightEncryptedSDIndexingPreference.isEnabled)
    }

    func testForcedOffWhenParanoidModeEnabledEvenIfStoredTrue() {
        UserDefaults.standard.set(true, forKey: SpotlightEncryptedSDIndexingPreference.key)
        UserDefaults.standard.set(true, forKey: ParanoidMode.key)

        XCTAssertFalse(SpotlightEncryptedSDIndexingPreference.isEnabled)
    }

    func testRemainsOffWhenUnsetAndParanoidModeEnabled() {
        UserDefaults.standard.removeObject(forKey: SpotlightEncryptedSDIndexingPreference.key)
        UserDefaults.standard.set(true, forKey: ParanoidMode.key)

        XCTAssertFalse(SpotlightEncryptedSDIndexingPreference.isEnabled)
    }
}
