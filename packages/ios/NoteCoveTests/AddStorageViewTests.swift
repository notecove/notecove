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
}
