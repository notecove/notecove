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

    // MARK: - Font Settings Tests

    func testBodyFontFamilyAllCasesExist() throws {
        // Verify we have all expected font family options
        let allCases = BodyFontFamily.allCases
        XCTAssertEqual(allCases.count, 7, "Should have 7 font family options")

        XCTAssertTrue(allCases.contains(.system))
        XCTAssertTrue(allCases.contains(.helvetica))
        XCTAssertTrue(allCases.contains(.verdana))
        XCTAssertTrue(allCases.contains(.georgia))
        XCTAssertTrue(allCases.contains(.times))
        XCTAssertTrue(allCases.contains(.palatino))
        XCTAssertTrue(allCases.contains(.monospace))
    }

    func testBodyFontFamilyDisplayLabels() throws {
        // Sans-serif
        XCTAssertEqual(BodyFontFamily.system.rawValue, "System Default")
        XCTAssertEqual(BodyFontFamily.helvetica.rawValue, "Helvetica")
        XCTAssertEqual(BodyFontFamily.verdana.rawValue, "Verdana")
        // Serif
        XCTAssertEqual(BodyFontFamily.georgia.rawValue, "Georgia")
        XCTAssertEqual(BodyFontFamily.times.rawValue, "Times New Roman")
        XCTAssertEqual(BodyFontFamily.palatino.rawValue, "Palatino")
        // Monospace
        XCTAssertEqual(BodyFontFamily.monospace.rawValue, "Monospace")
    }

    func testBodyFontFamilyCssValues() throws {
        // System default (sans-serif)
        XCTAssertTrue(BodyFontFamily.system.cssValue.contains("-apple-system"))
        XCTAssertTrue(BodyFontFamily.system.cssValue.contains("sans-serif"))

        // Helvetica (sans-serif)
        XCTAssertTrue(BodyFontFamily.helvetica.cssValue.contains("Helvetica"))
        XCTAssertTrue(BodyFontFamily.helvetica.cssValue.contains("sans-serif"))

        // Verdana (sans-serif)
        XCTAssertTrue(BodyFontFamily.verdana.cssValue.contains("Verdana"))
        XCTAssertTrue(BodyFontFamily.verdana.cssValue.contains("sans-serif"))

        // Georgia (serif)
        XCTAssertTrue(BodyFontFamily.georgia.cssValue.contains("Georgia"))
        XCTAssertTrue(BodyFontFamily.georgia.cssValue.contains("serif"))

        // Times New Roman (serif)
        XCTAssertTrue(BodyFontFamily.times.cssValue.contains("Times New Roman"))
        XCTAssertTrue(BodyFontFamily.times.cssValue.contains("serif"))

        // Palatino (serif)
        XCTAssertTrue(BodyFontFamily.palatino.cssValue.contains("Palatino"))
        XCTAssertTrue(BodyFontFamily.palatino.cssValue.contains("serif"))

        // Monospace
        XCTAssertTrue(BodyFontFamily.monospace.cssValue.contains("SF Mono"))
        XCTAssertTrue(BodyFontFamily.monospace.cssValue.contains("monospace"))
    }

    func testBodyFontFamilyUserDefaultsPersistence() throws {
        // Clear any existing preference
        UserDefaults.standard.removeObject(forKey: "bodyFontFamily")

        // Set a font preference
        UserDefaults.standard.set(BodyFontFamily.georgia.rawValue, forKey: "bodyFontFamily")

        // Read it back
        let storedValue = UserDefaults.standard.string(forKey: "bodyFontFamily")
        XCTAssertEqual(storedValue, "Georgia")

        // Convert back to enum
        if let storedValue = storedValue, let fontFamily = BodyFontFamily(rawValue: storedValue) {
            XCTAssertEqual(fontFamily, .georgia)
            XCTAssertTrue(fontFamily.cssValue.contains("Georgia"))
        } else {
            XCTFail("Should be able to restore font family from UserDefaults")
        }

        // Clean up
        UserDefaults.standard.removeObject(forKey: "bodyFontFamily")
    }

    func testAllBodyFontFamiliesCanBePersistedAndRestored() throws {
        for fontFamily in BodyFontFamily.allCases {
            // Store
            UserDefaults.standard.set(fontFamily.rawValue, forKey: "bodyFontFamily")

            // Restore
            let storedValue = UserDefaults.standard.string(forKey: "bodyFontFamily")
            XCTAssertNotNil(storedValue, "Should have stored value for \(fontFamily)")

            let restoredFamily = BodyFontFamily(rawValue: storedValue!)
            XCTAssertEqual(restoredFamily, fontFamily, "Should restore \(fontFamily) correctly")
        }

        // Clean up
        UserDefaults.standard.removeObject(forKey: "bodyFontFamily")
    }
}
