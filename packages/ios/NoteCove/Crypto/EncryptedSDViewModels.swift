import Combine
import Foundation

let sdMinPassphraseLength = 8
let sdMinLocalPasswordLength = 6

// MARK: - Unlock

/// Drives the unlock sheet for a locked encrypted SD: passphrase or recovery key, and whether to
/// remember the key on this device.
@MainActor
final class UnlockSDViewModel: ObservableObject {
    enum Phase: Equatable { case idle, deriving, unlocked }
    enum SecretKind { case passphrase, recoveryKey }
    enum Remember { case no, thisDevice, localPassword }

    let sdId: String
    let sdName: String
    let root: URL
    let biometryAvailable: Bool

    @Published var secret = ""
    @Published var secretKind: SecretKind = .passphrase
    @Published var remember: Remember = .no
    /// Only meaningful with `.thisDevice` and when the device has biometry
    @Published var requireBiometrics = false
    @Published var localPassword = ""
    @Published var localPasswordConfirm = ""
    @Published private(set) var phase: Phase = .idle
    @Published private(set) var errorMessage: String?
    /// Set when the SD unlocked but the key could not be saved on this device
    @Published private(set) var warningMessage: String?

    private let setup: EncryptedSDSetup
    private let unlockManager: SDUnlockManager
    private var task: Task<SDSetupUnlockResult, Never>?

    init(
        sdId: String, sdName: String, root: URL, setup: EncryptedSDSetup = .shared,
        unlockManager: SDUnlockManager = .shared, biometryAvailable: Bool
    ) {
        self.sdId = sdId
        self.sdName = sdName
        self.root = root
        self.setup = setup
        self.unlockManager = unlockManager
        self.biometryAvailable = biometryAvailable
    }

    var canSubmit: Bool {
        guard phase == .idle, !secret.isEmpty else { return false }
        if remember == .localPassword {
            return localPassword.count >= sdMinLocalPasswordLength && localPassword == localPasswordConfirm
        }
        return true
    }

    func submit() async {
        guard canSubmit else { return }
        errorMessage = nil
        warningMessage = nil
        phase = .deriving

        let unlockSecret: SDUnlockSecret = secretKind == .passphrase ? .passphrase(secret) : .recoveryKey(secret)
        let option: SDUnlockManager.Option?
        switch remember {
        case .no: option = nil
        case .thisDevice: option = .passwordless
        case .localPassword: option = .localPassword(localPassword)
        }

        let setup = self.setup
        let root = self.root
        let sdId = self.sdId
        let t = Task { await setup.unlock(root: root, sdId: sdId, secret: unlockSecret, remember: option) }
        task = t
        let result = await t.value
        task = nil

        switch result {
        case let .unlocked(rememberFailed):
            if remember == .thisDevice, requireBiometrics, biometryAvailable, !rememberFailed {
                unlockManager.setRequireBiometrics(true, sdId: sdId)
            }
            if rememberFailed { warningMessage = "Unlocked, but the key couldn't be saved on this device." }
            secret = ""
            localPassword = ""
            localPasswordConfirm = ""
            phase = .unlocked
        case .cancelled:
            phase = .idle
        case .notSynced:
            phase = .idle
            errorMessage = "This storage's key files are still syncing. Wait for sync to finish, then try again."
        case .wrongSecret:
            phase = .idle
            errorMessage = secretKind == .passphrase ? "That passphrase isn't right." : "That recovery key isn't right."
        }
    }

    func cancel() { task?.cancel() }
}

// MARK: - Create

/// Passphrase entry and the one-time recovery-key screen of the "encrypt this storage" flow.
@MainActor
final class CreateEncryptedSDViewModel: ObservableObject {
    @Published var passphrase = ""
    @Published var confirm = ""
    /// Set once the SD has been created; the recovery key to show
    @Published var recoveryKey: String?
    @Published var acknowledgedRecoveryKey = false

    /// The beta warning must be acknowledged each time encryption is turned on
    @Published var betaAcknowledged = false
    let betaNoticeEnabled: Bool

    init(betaNoticeEnabled: Bool = EncryptionBetaNotice.enabled) {
        self.betaNoticeEnabled = betaNoticeEnabled
    }

    var isValid: Bool {
        passphrase.count >= sdMinPassphraseLength && passphrase == confirm
            && (!betaNoticeEnabled || betaAcknowledged)
    }

    /// Nil until the user has typed something, so the form doesn't nag on first display
    var passphraseProblem: String? {
        if passphrase.isEmpty && confirm.isEmpty { return nil }
        if passphrase.count < sdMinPassphraseLength { return "Use at least \(sdMinPassphraseLength) characters." }
        if passphrase != confirm { return "The passphrases don't match." }
        return nil
    }

    /// Drop the typed secrets once the storage exists
    func clearSecrets() {
        passphrase = ""
        confirm = ""
        betaAcknowledged = false
    }

    var canFinish: Bool { recoveryKey != nil && acknowledgedRecoveryKey }
}

// MARK: - Change passphrase

@MainActor
final class ChangePassphraseViewModel: ObservableObject {
    enum Phase: Equatable { case idle, working, done }

    let root: URL
    @Published var current = ""
    @Published var new = ""
    @Published var confirm = ""
    @Published private(set) var phase: Phase = .idle
    @Published private(set) var errorMessage: String?

    private let setup: EncryptedSDSetup

    init(root: URL, setup: EncryptedSDSetup = .shared) {
        self.root = root
        self.setup = setup
    }

    var canSubmit: Bool {
        phase == .idle && !current.isEmpty && new.count >= sdMinPassphraseLength && new == confirm
    }

    func submit() async {
        guard canSubmit else { return }
        errorMessage = nil
        phase = .working
        switch await setup.changePassphrase(root: root, current: current, new: new) {
        case .changed:
            current = ""; new = ""; confirm = ""
            phase = .done
        case .wrongPassphrase:
            phase = .idle
            errorMessage = "The current passphrase isn't right."
        case .notSynced:
            phase = .idle
            errorMessage = "This storage's key files are still syncing. Try again once sync has finished."
        case .failed:
            phase = .idle
            errorMessage = "The passphrase couldn't be changed. Nothing was modified."
        }
    }
}
