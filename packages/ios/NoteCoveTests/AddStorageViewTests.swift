import XCTest
@testable import NoteCove

/// Tests for the AddStorageView step model and guidance text content.
/// These tests verify the logic layer of the Add Storage flow, including
/// the hint step introduced to guide users through creating a folder in the
/// iOS Files picker.
final class AddStorageViewTests: XCTestCase {

    // MARK: - AddStorageStep enum

    func testAddStorageStepHasCreateNewHintCase() {
        // The createNewHint step must exist so guidance can be shown
        // before the Files picker appears for the "Create New" action.
        let step: AddStorageStep = .createNewHint
        XCTAssertNotNil(step)
    }

    func testAllExpectedAddStorageStepCasesExist() {
        // Ensure no step cases were removed when the hint case was added.
        let _: [AddStorageStep] = [
            .locationChoice,
            .actionChoice,
            .createNewHint,
            .processing,
            .complete,
        ]
    }

    // MARK: - SD concept description text

    func testStorageLocationConceptDescriptionIsNonEmpty() {
        // The concept description is shown on the location choice screen
        // to help users understand what a Storage Space is.
        XCTAssertFalse(StorageLocation.cloud.conceptDescription.isEmpty)
        XCTAssertFalse(StorageLocation.local.conceptDescription.isEmpty)
    }

    func testStorageLocationConceptDescriptionMentionsSync() {
        // Cloud description should mention syncing/devices.
        XCTAssertTrue(
            StorageLocation.cloud.conceptDescription.localizedCaseInsensitiveContains("sync") ||
            StorageLocation.cloud.conceptDescription.localizedCaseInsensitiveContains("device"),
            "Cloud concept description should mention syncing or devices"
        )
    }

    // MARK: - Device-aware subtitle and icon

    func testStorageLocationLocalSubtitleIsDeviceAware() {
        // The subtitle must reflect the actual device type, not always say "iPad".
        let subtitle = StorageLocation.local.subtitle
        if UIDevice.current.userInterfaceIdiom == .pad {
            XCTAssertTrue(
                subtitle.localizedCaseInsensitiveContains("iPad"),
                "Local subtitle should say 'iPad' on iPad, got: \(subtitle)"
            )
            XCTAssertFalse(
                subtitle.localizedCaseInsensitiveContains("iPhone"),
                "Local subtitle should not say 'iPhone' on iPad, got: \(subtitle)"
            )
        } else {
            XCTAssertTrue(
                subtitle.localizedCaseInsensitiveContains("iPhone"),
                "Local subtitle should say 'iPhone' on iPhone, got: \(subtitle)"
            )
            XCTAssertFalse(
                subtitle.localizedCaseInsensitiveContains("iPad"),
                "Local subtitle should not say 'iPad' on iPhone, got: \(subtitle)"
            )
        }
    }

    func testStorageLocationLocalIconIsDeviceAware() {
        // The SF Symbol icon must reflect the actual device type.
        let icon = StorageLocation.local.icon
        if UIDevice.current.userInterfaceIdiom == .pad {
            XCTAssertEqual(icon, "ipad", "Local icon should be 'ipad' on iPad")
        } else {
            XCTAssertEqual(icon, "iphone", "Local icon should be 'iphone' on iPhone")
        }
    }
}
