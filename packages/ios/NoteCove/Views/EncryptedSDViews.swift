import LocalAuthentication
import SwiftUI

// MARK: - Observing lock state

/// Publishes a change whenever any encrypted SD locks, unlocks or is unregistered, so views can
/// re-read `isLocked`.
@MainActor
final class SDLockObserver: ObservableObject {
    static let shared = SDLockObserver()

    @Published private(set) var revision = 0
    private let registry: SDKeyRegistry
    private var token: UUID?

    init(registry: SDKeyRegistry = .shared) {
        self.registry = registry
        token = registry.subscribe { [weak self] _ in
            Task { @MainActor in self?.revision += 1 }
        }
    }

    deinit { if let token { registry.unsubscribe(token) } }

    func isLocked(_ sd: StorageDirectoryInfo) -> Bool {
        guard sd.encryption.kind != .plain, let url = sd.url else { return false }
        return registry.isLocked(url)
    }

    func lockedDirectories(_ all: [StorageDirectoryInfo]) -> [StorageDirectoryInfo] {
        all.filter { isLocked($0) }
    }
}

func deviceHasBiometry() -> Bool {
    var error: NSError?
    return LAContext().canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error)
}

// MARK: - Markers

/// Lock icon and "Beta" chip shown next to encrypted storage locations.
struct EncryptedSDMarker: View {
    let locked: Bool

    var body: some View {
        HStack(spacing: 4) {
            Image(systemName: locked ? "lock.fill" : "lock.open.fill")
                .font(.caption)
                .foregroundStyle(locked ? Color.orange : Color.ncSecondary)
                .accessibilityLabel(locked ? "Locked, encrypted" : "Unlocked, encrypted")
                .accessibilityIdentifier("sd-lock-icon")
            Text("Beta")
                .font(.caption2.weight(.semibold))
                .padding(.horizontal, 5)
                .padding(.vertical, 1)
                .background(Capsule().fill(Color.accentColor.opacity(0.18)))
                .foregroundStyle(Color.accentColor)
                .accessibilityIdentifier("sd-beta-chip")
        }
    }
}

// MARK: - Banners

/// Top-of-screen notices: locked encrypted storage (with an Unlock button) and read-only (moved) storage.
struct EncryptedSDBanners: View {
    @EnvironmentObject var storageManager: StorageDirectoryManager
    @ObservedObject private var observer = SDLockObserver.shared
    @State private var sdToUnlock: StorageDirectoryInfo?
    @State private var sdToRemove: UnavailableSD?

    var body: some View {
        let _ = observer.revision
        let locked = observer.lockedDirectories(storageManager.registeredDirectories)
        let frozen = storageManager.registeredDirectories.filter { $0.encryption.isFrozen }
        VStack(spacing: 0) {
            ForEach(locked) { sd in
                HStack(spacing: 8) {
                    Image(systemName: "lock.fill").foregroundStyle(.orange)
                    Text("\(sd.name) is locked")
                        .font(.subheadline)
                    Spacer()
                    Button("Unlock") { sdToUnlock = sd }
                        .buttonStyle(.borderedProminent)
                        .controlSize(.small)
                        .accessibilityIdentifier("unlock-sd-button")
                }
                .padding(.horizontal)
                .padding(.vertical, 6)
                .background(Color.orange.opacity(0.12))
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("locked-sd-banner")
            }
            ForEach(frozen) { sd in
                HStack(spacing: 8) {
                    Image(systemName: "arrow.right.circle").foregroundStyle(.ncSecondary)
                    Text("\(sd.name) was moved to a new location and is read-only.")
                        .font(.subheadline)
                    Spacer()
                }
                .padding(.horizontal)
                .padding(.vertical, 6)
                .background(Color.secondary.opacity(0.12))
                .accessibilityIdentifier("frozen-sd-banner")
            }
            ForEach(storageManager.unavailableDirectories) { sd in
                HStack(spacing: 8) {
                    Image(systemName: "folder.badge.questionmark").foregroundStyle(.orange)
                    Text("\(sd.name) can't be found.")
                        .font(.subheadline)
                    Spacer()
                    Button("Remove") { sdToRemove = sd }
                        .buttonStyle(.bordered)
                        .controlSize(.small)
                        .accessibilityIdentifier("remove-unavailable-sd-button")
                }
                .padding(.horizontal)
                .padding(.vertical, 6)
                .background(Color.orange.opacity(0.12))
                .accessibilityElement(children: .contain)
                .accessibilityIdentifier("unavailable-sd-banner")
            }
        }
        .alert(
            "Remove \(sdToRemove?.name ?? "")?",
            isPresented: Binding(get: { sdToRemove != nil }, set: { if !$0 { sdToRemove = nil } }),
            presenting: sdToRemove
        ) { sd in
            Button("Remove from this device", role: .destructive) {
                storageManager.removeUnavailable(id: sd.id)
            }
            Button("Keep", role: .cancel) {}
        } message: { sd in
            Text("\(sd.path)\n\nIf this storage space was encrypted, add the \"\(sd.name) (encrypted)\" folder from Settings. Removing it here doesn't delete any files.")
        }
        .sheet(item: $sdToUnlock) { sd in
            UnlockSDView(sd: sd)
        }
    }
}

// MARK: - Unlock

struct UnlockSDView: View {
    @Environment(\.dismiss) private var dismiss
    @StateObject private var vm: UnlockSDViewModel

    init(sd: StorageDirectoryInfo) {
        _vm = StateObject(wrappedValue: UnlockSDViewModel(
            sdId: sd.id, sdName: sd.name, root: sd.url ?? URL(fileURLWithPath: "/"),
            biometryAvailable: deviceHasBiometry()))
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Picker("Unlock with", selection: $vm.secretKind) {
                        Text("Passphrase").tag(UnlockSDViewModel.SecretKind.passphrase)
                        Text("Recovery key").tag(UnlockSDViewModel.SecretKind.recoveryKey)
                    }
                    .pickerStyle(.segmented)
                    SecureField(vm.secretKind == .passphrase ? "Passphrase" : "Recovery key", text: $vm.secret)
                        .textContentType(.password)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.never)
                        .accessibilityIdentifier("unlock-secret-field")
                        .submitLabel(.go)
                        .onSubmit { Task { await vm.submit() } }
                } footer: {
                    if let error = vm.errorMessage {
                        Text(error).foregroundStyle(.red).accessibilityIdentifier("unlock-error")
                    }
                }

                Section {
                    Picker("Remember", selection: $vm.remember) {
                        Text("Don't remember").tag(UnlockSDViewModel.Remember.no)
                        Text("On this device").tag(UnlockSDViewModel.Remember.thisDevice)
                        Text("With a local password").tag(UnlockSDViewModel.Remember.localPassword)
                    }
                    if vm.remember == .thisDevice && vm.biometryAvailable {
                        Toggle("Require Face ID to open", isOn: $vm.requireBiometrics)
                    }
                    if vm.remember == .localPassword {
                        SecureField("Local password", text: $vm.localPassword)
                        SecureField("Confirm local password", text: $vm.localPasswordConfirm)
                    }
                } header: {
                    Text("Next time")
                } footer: {
                    Text(rememberFooter)
                }

                if let warning = vm.warningMessage {
                    Section { Text(warning).foregroundStyle(.orange) }
                }
            }
            .navigationTitle("Unlock \(vm.sdName)")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { vm.cancel(); dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if vm.phase == .deriving {
                        ProgressView()
                    } else {
                        Button("Unlock") { Task { await vm.submit() } }
                            .disabled(!vm.canSubmit)
                            .accessibilityIdentifier("unlock-submit")
                    }
                }
            }
            .overlay {
                if vm.phase == .deriving {
                    VStack(spacing: 12) {
                        ProgressView()
                        Text("Unlocking…").font(.subheadline).foregroundStyle(.ncSecondary)
                        Button("Cancel") { vm.cancel() }
                    }
                    .padding(24)
                    .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
                }
            }
            .onChange(of: vm.phase) { _, phase in
                // A warning (key not saved) stays visible; otherwise close straight away
                if phase == .unlocked && vm.warningMessage == nil { dismiss() }
            }
        }
        .interactiveDismissDisabled(vm.phase == .deriving)
    }

    private var rememberFooter: String {
        switch vm.remember {
        case .no: return "You'll enter the passphrase again after the app locks."
        case .thisDevice: return "The key is kept in this device's Keychain, so the storage opens without typing."
        case .localPassword: return "A password for this device only. It never leaves the device and is separate from the storage passphrase."
        }
    }
}

// MARK: - Create: passphrase and recovery key

/// Passphrase fields for the "Encrypt this storage" option of the create flow.
struct NewEncryptedSDPassphraseFields: View {
    @ObservedObject var vm: CreateEncryptedSDViewModel

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            SecureField("Passphrase", text: $vm.passphrase)
                .textContentType(.newPassword)
                .textFieldStyle(.roundedBorder)
                .accessibilityIdentifier("new-sd-passphrase")
            SecureField("Confirm passphrase", text: $vm.confirm)
                .textContentType(.newPassword)
                .textFieldStyle(.roundedBorder)
                .accessibilityIdentifier("new-sd-passphrase-confirm")
            if let problem = vm.passphraseProblem {
                Text(problem).font(.caption).foregroundStyle(.red)
            } else {
                Text("At least \(sdMinPassphraseLength) characters. You'll also get a recovery key.")
                    .font(.caption).foregroundStyle(.ncSecondary)
            }
            if vm.betaNoticeEnabled {
                Label {
                    Text(EncryptionBetaNotice.warning).foregroundStyle(.primary)
                } icon: {
                    Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(.orange)
                }
                    .font(.footnote)
                    .accessibilityElement(children: .ignore)
                    .accessibilityLabel("Warning. \(EncryptionBetaNotice.warning)")
                    .accessibilityAddTraits(.isStaticText)
                    .accessibilityIdentifier("encryption-beta-warning")
                Toggle(EncryptionBetaNotice.acknowledgementLabel, isOn: $vm.betaAcknowledged)
                    .font(.footnote)
                    .frame(minHeight: 44)
                    .accessibilityIdentifier("encryption-beta-ack")
            }
        }
    }
}

/// Shown once after an encrypted storage is created. The recovery key is the only way back in if the
/// passphrase is lost, so the user must confirm they saved it before continuing.
struct RecoveryKeyView: View {
    let recoveryKey: String
    @Binding var acknowledged: Bool
    let onContinue: () -> Void

    var body: some View {
        GeometryReader { geo in
            ScrollView {
                content.frame(minHeight: geo.size.height)
            }
        }
    }

    private var content: some View {
        VStack(spacing: 20) {
            Spacer()
            Image(systemName: "key.fill").font(.system(size: 44)).foregroundStyle(.orange)
            Text("Save your recovery key").font(.title2.weight(.semibold))
            Text("If you forget your passphrase, this key is the only way to open your notes. It is shown only once.")
                .font(.body).foregroundStyle(.ncSecondary).multilineTextAlignment(.center)
                .padding(.horizontal, 32)
            Text(recoveryKey)
                .font(.system(.body, design: .monospaced))
                .textSelection(.enabled)
                .multilineTextAlignment(.center)
                .padding()
                .frame(maxWidth: .infinity)
                .background(RoundedRectangle(cornerRadius: 10).fill(Color(.secondarySystemBackground)))
                .padding(.horizontal, 24)
                .accessibilityIdentifier("recovery-key-text")
            ShareLink(item: recoveryKey) { Label("Save or copy", systemImage: "square.and.arrow.up") }
            Toggle("I've saved my recovery key somewhere safe", isOn: $acknowledged)
                .padding(.horizontal, 32)
                .accessibilityIdentifier("recovery-key-acknowledge")
            Button(action: onContinue) {
                Text("Continue").font(.headline).frame(maxWidth: .infinity).padding()
            }
            .glassButton(prominent: true)
            .disabled(!acknowledged)
            .padding(.horizontal, 40)
            .accessibilityIdentifier("recovery-key-continue")
            Spacer()
        }
    }
}

// MARK: - Change passphrase

struct ChangePassphraseView: View {
    @Environment(\.dismiss) private var dismiss
    @StateObject private var vm: ChangePassphraseViewModel
    let sdName: String

    init(sd: StorageDirectoryInfo) {
        sdName = sd.name
        _vm = StateObject(wrappedValue: ChangePassphraseViewModel(root: sd.url ?? URL(fileURLWithPath: "/")))
    }

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    SecureField("Current passphrase", text: $vm.current)
                        .accessibilityIdentifier("change-pass-current")
                    SecureField("New passphrase", text: $vm.new)
                        .textContentType(.newPassword)
                        .accessibilityIdentifier("change-pass-new")
                    SecureField("Confirm new passphrase", text: $vm.confirm)
                        .textContentType(.newPassword)
                        .accessibilityIdentifier("change-pass-confirm")
                } footer: {
                    if let error = vm.errorMessage {
                        Text(error).foregroundStyle(.red)
                    } else if vm.phase == .done {
                        Text("Passphrase changed. Your recovery key still works.").foregroundStyle(.green)
                    } else {
                        Text("At least \(sdMinPassphraseLength) characters. Your other devices will need the new passphrase once they sync.")
                    }
                }
            }
            .navigationTitle("Change Passphrase")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button(vm.phase == .done ? "Close" : "Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    if vm.phase == .working {
                        ProgressView()
                    } else {
                        Button("Change") { Task { await vm.submit() } }
                            .disabled(!vm.canSubmit)
                            .accessibilityIdentifier("change-pass-submit")
                    }
                }
            }
        }
        .interactiveDismissDisabled(vm.phase == .working)
    }
}
