import XCTest

/// UI for encrypted storage: locked and frozen banners, unlock sheet, markers, change passphrase,
/// and the beta acknowledgement when turning encryption on.
///
/// The app is launched with `--test-encrypted-sd`, which makes the onboarding test bypass create an
/// encrypted storage (passphrase `uitest-passphrase`) and leave it locked. `--test-encrypted-sd-frozen`
/// instead leaves it unlocked and read-only (MIGRATED_TO present).
final class EncryptedSDUITests: XCTestCase {
    private static let passphrase = "uitest-passphrase"
    private var app: XCUIApplication!

    override func setUpWithError() throws {
        continueAfterFailure = false
        app = XCUIApplication()
    }

    private func launch(extra: [String] = ["--test-encrypted-sd"]) throws {
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd"] + extra
        app.launch()
        try completeOnboarding(app: app)
    }

    private func openSettings() {
        navigateToSidebar(app: app)
        let settings = app.buttons["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 10))
        settings.tap()
        XCTAssertTrue(app.navigationBars["Settings"].waitForExistence(timeout: 5))
    }

    /// Settings is a lazy list: scroll until `element` exists and is hittable
    private func scrollToReveal(_ element: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        for _ in 0..<8 where !(element.exists && element.isHittable) {
            app.swipeUp()
        }
        XCTAssertTrue(element.exists && element.isHittable, "could not scroll to \(element)", file: file, line: line)
    }

    /// A labelled Toggle's element centre is its label; the switch is at the trailing edge
    private func flip(_ toggle: XCUIElement) {
        toggle.coordinate(withNormalizedOffset: CGVector(dx: 0.9, dy: 0.5)).tap()
    }

    /// Turn a switch on and check that it took; a single tap occasionally does not register in a long run
    private func turnOn(_ toggle: XCUIElement, file: StaticString = #filePath, line: UInt = #line) {
        XCTAssertTrue(toggle.waitForExistence(timeout: 5), file: file, line: line)
        for _ in 0..<3 where (toggle.value as? String) != "1" {
            flip(toggle)
            usleep(500_000)
        }
        XCTAssertEqual(toggle.value as? String, "1", "switch did not turn on", file: file, line: line)
    }

    private func unlockViaBanner(with secret: String) {
        let unlock = app.buttons["unlock-sd-button"]
        XCTAssertTrue(unlock.waitForExistence(timeout: 10))
        unlock.tap()
        let field = app.secureTextFields["unlock-secret-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText(secret)
        app.buttons["unlock-submit"].tap()
    }

    // MARK: locked

    func testLockedEncryptedStorageShowsBannerWithUnlockButton() throws {
        try launch()
        XCTAssertTrue(app.otherElements["locked-sd-banner"].waitForExistence(timeout: 10)
            || app.buttons["unlock-sd-button"].waitForExistence(timeout: 2))
        XCTAssertTrue(app.buttons["unlock-sd-button"].exists)
    }

    func testWrongPassphraseShowsAnErrorAndCorrectOneUnlocks() throws {
        try launch()
        unlockViaBanner(with: "not-the-passphrase")
        let error = app.staticTexts["That passphrase isn't right."]
        XCTAssertTrue(error.waitForExistence(timeout: 20), "wrong passphrase must say so")
        XCTAssertTrue(app.buttons["unlock-submit"].exists, "the sheet stays open to retry")

        let field = app.secureTextFields["unlock-secret-field"]
        field.tap()
        field.press(forDuration: 1.0)
        if app.menuItems["Select All"].waitForExistence(timeout: 1) { app.menuItems["Select All"].tap() }
        field.typeText(Self.passphrase)
        app.buttons["unlock-submit"].tap()

        // Sheet closes and the banner goes away
        XCTAssertTrue(app.buttons["unlock-sd-button"].waitForNonExistence(timeout: 30), "unlocking removes the locked banner")
    }

    func testMarkersAreShownInSettings() throws {
        try launch()
        openSettings()
        XCTAssertTrue(app.images["sd-lock-icon"].waitForExistence(timeout: 5)
            || app.otherElements["sd-lock-icon"].waitForExistence(timeout: 2), "lock icon next to the encrypted storage")
        XCTAssertTrue(app.staticTexts["Beta"].exists, "Beta chip next to the encrypted storage")
    }

    func testChangePassphraseWithWrongCurrentShowsAnError() throws {
        try launch()
        unlockViaBanner(with: Self.passphrase)
        XCTAssertTrue(app.buttons["unlock-sd-button"].waitForNonExistence(timeout: 30))

        openSettings()
        let change = app.buttons["settings-change-passphrase"]
        scrollToReveal(change)
        change.tap()

        for (id, text) in [("change-pass-current", "wrong-current"), ("change-pass-new", "a-new-passphrase"),
                           ("change-pass-confirm", "a-new-passphrase")] {
            let f = app.secureTextFields[id]
            XCTAssertTrue(f.waitForExistence(timeout: 5), id)
            f.tap()
            f.typeText(text)
        }
        app.buttons["change-pass-submit"].tap()
        XCTAssertTrue(app.staticTexts["The current passphrase isn't right."].waitForExistence(timeout: 20))
    }

    func testStorageActionsMeetTheMinimumTapTarget() throws {
        try launch(extra: ["--test-encrypted-sd"])
        openSettings()
        let unlock = app.buttons["settings-unlock-sd"]
        scrollToReveal(unlock)
        XCTAssertGreaterThanOrEqual(unlock.frame.height, 43.5, "Unlock… is a 44pt target")
        unlock.tap()
        let field = app.secureTextFields["unlock-secret-field"]
        XCTAssertTrue(field.waitForExistence(timeout: 5))
        field.tap()
        field.typeText(Self.passphrase)
        app.buttons["unlock-submit"].tap()
        let change = app.buttons["settings-change-passphrase"]
        XCTAssertTrue(change.waitForExistence(timeout: 30))
        scrollToReveal(change)
        XCTAssertGreaterThanOrEqual(change.frame.height, 43.5, "Change Passphrase… is a 44pt target")
        XCTAssertGreaterThanOrEqual(app.buttons["settings-lock-now"].frame.height, 43.5, "Lock Now is a 44pt target")
    }

    func testRecoveryKeyScreenStaysUsableAtTheLargestTextSize() throws {
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd",
                               "-UIPreferredContentSizeCategoryName", "UICTContentSizeCategoryAccessibilityXXXL"]
        app.launch()
        app.buttons["Accept"].tap()
        app.buttons["Get Started"].tap()
        app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "On this device only")).firstMatch.tap()
        let encrypt = app.switches["encrypt-new-storage-toggle"]
        for _ in 0..<8 where !(encrypt.exists && encrypt.isHittable) { app.swipeUp() }
        turnOn(encrypt)
        let pass = app.secureTextFields["new-sd-passphrase"]
        XCTAssertTrue(pass.waitForExistence(timeout: 5))
        for _ in 0..<8 where !pass.isHittable { app.swipeUp() }
        pass.tap(); pass.typeText("long enough")
        let confirm = app.secureTextFields["new-sd-passphrase-confirm"]
        for _ in 0..<8 where !confirm.isHittable { app.swipeUp() }
        confirm.tap(); confirm.typeText("long enough")
        let ack = app.switches["encryption-beta-ack"]
        for _ in 0..<6 where !ack.isHittable { app.swipeUp() }
        flip(ack)
        let create = app.buttons["Create new storage"]
        for _ in 0..<6 where !create.isHittable { app.swipeUp() }
        create.tap()

        XCTAssertTrue(app.staticTexts["recovery-key-text"].waitForExistence(timeout: 30))
        XCTAssertTrue(app.scrollViews.firstMatch.exists,
                      "without a scroll view SwiftUI truncates the recovery key with an ellipsis at large text sizes")
        let cont = app.buttons["recovery-key-continue"]
        for _ in 0..<8 where !cont.isHittable { app.swipeUp() }
        XCTAssertTrue(cont.isHittable, "Continue can be scrolled into view at the largest text size")
    }

    // MARK: frozen

    func testFrozenStorageShowsReadOnlyBanner() throws {
        try launch(extra: ["--test-encrypted-sd-frozen"])
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "read-only")).firstMatch
            .waitForExistence(timeout: 10), "frozen storage explains it is read-only")
        XCTAssertFalse(app.buttons["unlock-sd-button"].exists, "a frozen, unlocked storage is not locked")
    }

    // MARK: beta acknowledgement when turning encryption on

    func testEncryptingANewStorageRequiresTheBetaAcknowledgement() throws {
        try launch(extra: [])
        openSettings()
        let add = app.buttons["Add Storage Location"]
        scrollToReveal(add)
        add.tap()

        let local = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "On this device only")).firstMatch
        XCTAssertTrue(local.waitForExistence(timeout: 5))
        local.tap()
        let create = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "Create new storage")).firstMatch
        XCTAssertTrue(create.waitForExistence(timeout: 5))
        create.tap()

        let encrypt = app.switches["encrypt-new-storage-toggle"]
        turnOn(encrypt)

        let pass = app.secureTextFields["new-sd-passphrase"]
        XCTAssertTrue(pass.waitForExistence(timeout: 5))
        pass.tap(); pass.typeText("long enough")
        let confirm = app.secureTextFields["new-sd-passphrase-confirm"]
        confirm.tap(); confirm.typeText("long enough")

        XCTAssertTrue(app.staticTexts["encryption-beta-warning"].exists
            || app.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", "Encryption is in beta")).firstMatch.exists)
        let picker = app.buttons["Open Files Picker"]
        XCTAssertFalse(picker.isEnabled, "the picker stays disabled until the warning is acknowledged")

        let ack = app.switches["encryption-beta-ack"]
        XCTAssertTrue(ack.exists)
        flip(ack)
        XCTAssertTrue(picker.isEnabled, "valid passphrase plus acknowledgement enables the picker")

        // Turning encryption off and on again asks for the acknowledgement again
        flip(encrypt)
        flip(encrypt)
        XCTAssertFalse(app.buttons["Open Files Picker"].isEnabled)
    }

    // MARK: onboarding

    func testOnboardingOffersEncryptionAndRequiresTheBetaAcknowledgement() throws {
        app.launchArguments = ["--reset-state"]
        app.launch()
        app.buttons["Accept"].tap()
        app.buttons["Get Started"].tap()
        app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "On this device only")).firstMatch.tap()
        let encrypt = app.switches["encrypt-new-storage-toggle"]
        turnOn(encrypt)
        let pass = app.secureTextFields["new-sd-passphrase"]
        XCTAssertTrue(pass.waitForExistence(timeout: 5))
        pass.tap(); pass.typeText("long enough")
        let confirm = app.secureTextFields["new-sd-passphrase-confirm"]
        confirm.tap(); confirm.typeText("long enough")
        let create = app.buttons["Create new storage"]
        XCTAssertFalse(create.isEnabled, "disabled until the beta warning is acknowledged")
        let ack = app.switches["encryption-beta-ack"]
        if !ack.isHittable { app.swipeUp() }
        flip(ack)
        XCTAssertTrue(create.isEnabled)
    }

    func testCreatingAnEncryptedStorageShowsTheRecoveryKeyBeforeFinishing() throws {
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd"]
        app.launch()
        app.buttons["Accept"].tap()
        app.buttons["Get Started"].tap()
        app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "On this device only")).firstMatch.tap()
        turnOn(app.switches["encrypt-new-storage-toggle"])
        let pass = app.secureTextFields["new-sd-passphrase"]
        XCTAssertTrue(pass.waitForExistence(timeout: 5))
        pass.tap(); pass.typeText("long enough")
        let confirm = app.secureTextFields["new-sd-passphrase-confirm"]
        confirm.tap(); confirm.typeText("long enough")
        let ack = app.switches["encryption-beta-ack"]
        if !ack.isHittable { app.swipeUp() }
        flip(ack)
        app.buttons["Create new storage"].tap()

        let key = app.staticTexts["recovery-key-text"]
        XCTAssertTrue(key.waitForExistence(timeout: 30), "the recovery key is shown")
        XCTAssertFalse(key.label.isEmpty)
        let cont = app.buttons["recovery-key-continue"]
        XCTAssertFalse(cont.isEnabled, "cannot continue before confirming the key is saved")
        flip(app.switches["recovery-key-acknowledge"])
        XCTAssertTrue(cont.isEnabled)
        cont.tap()
        XCTAssertTrue(app.staticTexts["You're all set!"].waitForExistence(timeout: 10))
    }

    func testAttachingALockedStorageInOnboardingOffersToUnlockIt() throws {
        app.launchArguments = ["--reset-state", "--test-onboarding-local-sd", "--test-encrypted-sd",
                               "--test-attach-prompts-unlock"]
        app.launch()
        app.buttons["Accept"].tap()
        app.buttons["Get Started"].tap()
        app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "On this device only")).firstMatch.tap()
        // A single tap occasionally does not register, so retry while the action screen is still showing
        let create = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", "Create new storage")).firstMatch
        let field = app.secureTextFields["unlock-secret-field"]
        for _ in 0..<3 where create.exists && !field.exists {
            create.tap()
            _ = field.waitForExistence(timeout: 5)
        }
        XCTAssertTrue(field.waitForExistence(timeout: 15), "the unlock sheet opens for the attached locked storage")
        field.tap()
        field.typeText(Self.passphrase)
        app.buttons["unlock-submit"].tap()
        XCTAssertTrue(field.waitForNonExistence(timeout: 30), "the sheet closes once unlocked")
        XCTAssertTrue(app.staticTexts["You're all set!"].waitForExistence(timeout: 10))
    }
}
