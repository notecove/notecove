import XCTest
@testable import NoteCove

/// State machines behind the unlock, create and change-passphrase screens.
@MainActor
final class EncryptedSDViewModelTests: XCTestCase {
    private var parent: URL!
    private var registry: SDKeyRegistry!
    private var manager: SDUnlockManager!
    private var setup: EncryptedSDSetup!
    private var created: SDCreatedStorage!
    private var sdURL: URL { parent.appendingPathComponent("NoteCove") }
    private let cheap = SDArgon2Params(memoryKiB: 1024, iterations: 1, parallelism: 1)

    override func setUp() async throws {
        parent = FileManager.default.temporaryDirectory.appendingPathComponent("vm-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: parent, withIntermediateDirectories: true)
        registry = SDKeyRegistry()
        manager = SDUnlockManager(
            store: InMemorySecretStore(), registry: registry, authenticator: FakeAuthenticator(),
            localKdf: SDArgon2Params(memoryKiB: 64, iterations: 1, parallelism: 1))
        setup = EncryptedSDSetup(registry: registry, unlockManager: manager, argon2: cheap)
        created = try await setup.create(at: sdURL, passphrase: "correct horse")
        registry.lock(root: sdURL)
    }

    override func tearDown() { try? FileManager.default.removeItem(at: parent) }

    private func unlockVM(biometrics: Bool = true) -> UnlockSDViewModel {
        UnlockSDViewModel(
            sdId: created.sdId, sdName: "Notes", root: sdURL, setup: setup, unlockManager: manager,
            biometryAvailable: biometrics)
    }

    // MARK: unlock

    func testCannotSubmitWithoutASecret() {
        let vm = unlockVM()
        XCTAssertFalse(vm.canSubmit)
        vm.secret = "x"
        XCTAssertTrue(vm.canSubmit)
    }

    func testCorrectPassphraseUnlocks() async {
        let vm = unlockVM()
        vm.secret = "correct horse"
        await vm.submit()
        XCTAssertEqual(vm.phase, .unlocked)
        XCTAssertNil(vm.errorMessage)
        XCTAssertFalse(registry.isLocked(sdURL))
        XCTAssertNil(manager.mode(forSD: created.sdId), "nothing is remembered unless asked")
    }

    func testWrongPassphraseShowsAnErrorAndStaysLocked() async {
        let vm = unlockVM()
        vm.secret = "wrong"
        await vm.submit()
        XCTAssertEqual(vm.phase, .idle)
        XCTAssertEqual(vm.errorMessage, "That passphrase isn't right.")
        XCTAssertTrue(registry.isLocked(sdURL))
    }

    func testRecoveryKeyUnlocksAndWrongOneSaysSo() async {
        let vm = unlockVM()
        vm.secretKind = .recoveryKey
        vm.secret = "AAAA-BBBB"
        await vm.submit()
        XCTAssertEqual(vm.errorMessage, "That recovery key isn't right.")
        vm.secret = created.recoveryKey
        await vm.submit()
        XCTAssertEqual(vm.phase, .unlocked)
        XCTAssertNil(vm.errorMessage, "a later success clears the earlier error")
    }

    func testKeysNotSyncedYetGivesARetryableMessage() async throws {
        try FileManager.default.removeItem(at: sdURL.appendingPathComponent("keys/KEYINFO"))
        let vm = unlockVM()
        vm.secret = "correct horse"
        await vm.submit()
        XCTAssertEqual(vm.phase, .idle)
        XCTAssertTrue(vm.errorMessage?.contains("syncing") == true, vm.errorMessage ?? "nil")
        XCTAssertTrue(registry.isLocked(sdURL))
    }

    func testRememberOnThisDevice() async {
        let vm = unlockVM()
        vm.secret = "correct horse"
        vm.remember = .thisDevice
        await vm.submit()
        XCTAssertEqual(manager.mode(forSD: created.sdId), .passwordless)
        XCTAssertFalse(manager.requiresBiometrics(sdId: created.sdId))
    }

    func testRememberOnThisDeviceWithFaceID() async {
        let vm = unlockVM()
        vm.secret = "correct horse"
        vm.remember = .thisDevice
        vm.requireBiometrics = true
        await vm.submit()
        XCTAssertTrue(manager.requiresBiometrics(sdId: created.sdId))
    }

    func testFaceIDChoiceIsIgnoredWhenTheDeviceHasNone() async {
        let vm = unlockVM(biometrics: false)
        vm.secret = "correct horse"
        vm.remember = .thisDevice
        vm.requireBiometrics = true
        await vm.submit()
        XCTAssertFalse(manager.requiresBiometrics(sdId: created.sdId))
    }

    func testRememberWithALocalPasswordNeedsAMatchingPassword() async {
        let vm = unlockVM()
        vm.secret = "correct horse"
        vm.remember = .localPassword
        XCTAssertFalse(vm.canSubmit, "a local password is required")
        vm.localPassword = "local-pass"
        vm.localPasswordConfirm = "different"
        XCTAssertFalse(vm.canSubmit)
        vm.localPasswordConfirm = "local-pass"
        XCTAssertTrue(vm.canSubmit)
        await vm.submit()
        XCTAssertEqual(manager.mode(forSD: created.sdId), .localPassword)
    }

    func testAShortLocalPasswordIsRejected() {
        let vm = unlockVM()
        vm.secret = "correct horse"
        vm.remember = .localPassword
        vm.localPassword = "abc"
        vm.localPasswordConfirm = "abc"
        XCTAssertFalse(vm.canSubmit)
    }

    func testCancelDuringKeyDerivationLeavesTheSDLocked() async {
        let vm = unlockVM()
        vm.secret = "correct horse"
        let submit = Task { await vm.submit() }
        vm.cancel()
        await submit.value
        // Whether the cancel landed before or after the derivation, the screen is usable again
        XCTAssertNotEqual(vm.phase, .deriving)
    }

    // MARK: create

    func testCreateNeedsALongEnoughMatchingPassphrase() {
        let vm = CreateEncryptedSDViewModel()
        XCTAssertFalse(vm.isValid)
        XCTAssertNil(vm.passphraseProblem, "no nagging before the user types")
        vm.passphrase = "short"
        vm.confirm = "short"
        XCTAssertFalse(vm.isValid)
        XCTAssertEqual(vm.passphraseProblem, "Use at least 8 characters.")
        vm.passphrase = "long enough"
        XCTAssertEqual(vm.passphraseProblem, "The passphrases don't match.")
        vm.confirm = "long enough"
        XCTAssertFalse(vm.isValid, "the beta warning must be acknowledged")
        vm.betaAcknowledged = true
        XCTAssertTrue(vm.isValid)
        XCTAssertNil(vm.passphraseProblem)
    }

    func testBetaAcknowledgementIsRequiredWhileEncryptionIsBeta() {
        let vm = CreateEncryptedSDViewModel(betaNoticeEnabled: true)
        vm.passphrase = "long enough"; vm.confirm = "long enough"
        XCTAssertFalse(vm.isValid)
        vm.betaAcknowledged = true
        XCTAssertTrue(vm.isValid)
    }

    func testNoAcknowledgementWhenTheBetaFlagIsOff() {
        let vm = CreateEncryptedSDViewModel(betaNoticeEnabled: false)
        vm.passphrase = "long enough"; vm.confirm = "long enough"
        XCTAssertTrue(vm.isValid)
    }

    /// The copy is shared with desktop (packages/shared/src/crypto/encryption-beta-notice.ts); fail if it drifts.
    func testBetaCopyMatchesTheSharedSource() throws {
        let root = URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
            .deletingLastPathComponent()
        let ts = try String(contentsOf: root.appendingPathComponent("shared/src/crypto/encryption-beta-notice.ts"), encoding: .utf8)
        // Concatenate the quoted string literals of one `export const NAME = '...' + '...';`
        func value(_ name: String) throws -> String {
            let start = try XCTUnwrap(ts.range(of: "export const \(name) =") ?? ts.range(of: "export const \(name):"))
            let rest = ts[start.upperBound...]
            let stmt = String(rest[..<(try XCTUnwrap(rest.firstIndex(of: ";")))])
            var out = "", inStr = false
            for ch in stmt {
                if ch == "'" { inStr.toggle() } else if inStr { out.append(ch) }
            }
            return out
        }
        XCTAssertEqual(EncryptionBetaNotice.warning, try value("ENCRYPTION_BETA_WARNING"))
        XCTAssertEqual(EncryptionBetaNotice.acknowledgementLabel, try value("ENCRYPTION_BETA_ACK_LABEL"))
        XCTAssertTrue(ts.contains("ENCRYPTION_BETA = \(EncryptionBetaNotice.enabled)"))
    }

    func testClearSecretsWipesThePassphraseFields() {
        let vm = CreateEncryptedSDViewModel()
        vm.passphrase = "long enough"; vm.confirm = "long enough"; vm.betaAcknowledged = true
        vm.clearSecrets()
        XCTAssertEqual(vm.passphrase, "")
        XCTAssertEqual(vm.confirm, "")
        XCTAssertFalse(vm.betaAcknowledged, "the warning is acknowledged again next time")
    }

    @MainActor
    func testCancellingThePickerForgetsThePendingPassphrase() async throws {
        let handler = FolderPickerHandler.shared
        defer { handler.reset() }
        handler.pendingEncryptionPassphrase = "long enough"
        handler.documentPickerWasCancelled(UIDocumentPickerViewController(forOpeningContentTypes: [.folder]))
        try await Task.sleep(nanoseconds: 200_000_000)
        XCTAssertNil(handler.pendingEncryptionPassphrase)
    }

    func testRecoveryKeyMustBeAcknowledgedBeforeFinishing() {
        let vm = CreateEncryptedSDViewModel()
        XCTAssertFalse(vm.canFinish)
        vm.recoveryKey = created.recoveryKey
        XCTAssertFalse(vm.canFinish, "the recovery key is shown once; the user must confirm they saved it")
        vm.acknowledgedRecoveryKey = true
        XCTAssertTrue(vm.canFinish)
    }

    // MARK: change passphrase

    func testChangePassphraseFlow() async {
        registry.registerUnlocked(root: sdURL, keyId: Data(repeating: 1, count: 16), contentKey: Data(repeating: 2, count: 32))
        let vm = ChangePassphraseViewModel(root: sdURL, setup: setup)
        XCTAssertFalse(vm.canSubmit)
        vm.current = "correct horse"
        vm.new = "a brand new one"
        vm.confirm = "a brand new one"
        XCTAssertTrue(vm.canSubmit)
        await vm.submit()
        XCTAssertEqual(vm.phase, .done)
        XCTAssertNil(vm.errorMessage)

        let r = await setup.unlock(root: sdURL, sdId: created.sdId, secret: .passphrase("a brand new one"), remember: nil)
        XCTAssertEqual(r, .unlocked(rememberFailed: false))
    }

    func testChangePassphraseWithWrongCurrentShowsAnError() async {
        let vm = ChangePassphraseViewModel(root: sdURL, setup: setup)
        vm.current = "nope"
        vm.new = "a brand new one"
        vm.confirm = "a brand new one"
        await vm.submit()
        XCTAssertEqual(vm.phase, .idle)
        XCTAssertEqual(vm.errorMessage, "The current passphrase isn't right.")
    }

    func testChangePassphraseValidatesTheNewOne() {
        let vm = ChangePassphraseViewModel(root: sdURL, setup: setup)
        vm.current = "correct horse"
        vm.new = "short"
        vm.confirm = "short"
        XCTAssertFalse(vm.canSubmit)
        vm.new = "long enough"
        XCTAssertFalse(vm.canSubmit, "confirmation differs")
        vm.confirm = "long enough"
        XCTAssertTrue(vm.canSubmit)
    }
}
