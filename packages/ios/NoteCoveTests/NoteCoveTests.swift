import XCTest
@testable import NoteCove

@MainActor
final class NoteCoveTests: XCTestCase {

    override func setUpWithError() throws {
        // Put setup code here
    }

    override func tearDownWithError() throws {
        // Clean up UserDefaults state modified by legal/onboarding tests
        UserDefaults.standard.removeObject(forKey: "hasCompletedOnboarding")
        LegalAcceptanceManager.shared.resetAcceptance()
    }

    func testNoteModel() throws {
        let note = Note(
            id: "test-123",
            sdId: "test-sd",
            title: "Test Note",
            preview: "This is a test",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false
        )

        XCTAssertEqual(note.id, "test-123")
        XCTAssertEqual(note.sdId, "test-sd")
        XCTAssertEqual(note.title, "Test Note")
        XCTAssertFalse(note.isPinned)
    }

    func testFolderModel() throws {
        let folder = Folder(
            id: "folder-1",
            sdId: "test-sd",
            name: "Work",
            parentId: nil,
            order: 0
        )

        XCTAssertEqual(folder.id, "folder-1")
        XCTAssertEqual(folder.sdId, "test-sd")
        XCTAssertEqual(folder.name, "Work")
        XCTAssertNil(folder.parentId)
    }

    // MARK: - AppState Legal/Onboarding State Tests

    /// Fresh install: no UserDefaults set. AppState should require legal acceptance
    /// and mark onboarding as incomplete.
    func testFreshInstallState() throws {
        // Simulate fresh install: clear relevant UserDefaults
        UserDefaults.standard.removeObject(forKey: "hasCompletedOnboarding")
        LegalAcceptanceManager.shared.resetAcceptance()

        let appState = AppState()

        XCTAssertTrue(appState.needsLegalAcceptance, "Fresh install should require legal acceptance")
        XCTAssertFalse(appState.hasCompletedOnboarding, "Fresh install should not have completed onboarding")
    }

    /// Existing user with outdated terms: onboarding was completed but legal terms
    /// version changed. AppState should require legal acceptance while keeping
    /// onboarding complete.
    func testExistingUserTermsChangedState() throws {
        // Simulate existing user: onboarding done, but legal acceptance is stale
        UserDefaults.standard.set(true, forKey: "hasCompletedOnboarding")
        LegalAcceptanceManager.shared.resetAcceptance()

        let appState = AppState()

        XCTAssertTrue(appState.needsLegalAcceptance, "Stale legal acceptance should require re-acceptance")
        XCTAssertTrue(appState.hasCompletedOnboarding, "Existing user should still have completed onboarding")
    }

    /// Existing user with current terms: everything accepted and onboarded.
    func testExistingUserCurrentTermsState() throws {
        // Simulate existing user with current terms
        UserDefaults.standard.set(true, forKey: "hasCompletedOnboarding")
        let currentVersion = LegalVersionManager.shared.getCurrentLegalVersion()
        LegalAcceptanceManager.shared.storeAcceptance(version: currentVersion)

        let appState = AppState()

        XCTAssertFalse(appState.needsLegalAcceptance, "Current terms should not require acceptance")
        XCTAssertTrue(appState.hasCompletedOnboarding, "Existing user should have completed onboarding")
    }

    func testInstanceIdGeneration() throws {
        let appState = AppState()
        XCTAssertFalse(appState.instanceId.isEmpty)
        // Format: 26-char Crockford base32 (Phase 3: removed ios- prefix)
        // Crockford base32 alphabet: 0123456789abcdefghjkmnpqrstvwxyz (excludes i, l, o, u)
        XCTAssertEqual(appState.instanceId.count, 26, "Instance ID should be 26 characters (Crockford base32)")

        // Verify all characters are valid Crockford base32
        let crockfordAlphabet = CharacterSet(charactersIn: "0123456789abcdefghjkmnpqrstvwxyz")
        let idChars = CharacterSet(charactersIn: appState.instanceId)
        XCTAssertTrue(idChars.isSubset(of: crockfordAlphabet), "Instance ID should contain only Crockford base32 characters")
    }
}
