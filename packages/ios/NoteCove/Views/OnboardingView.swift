import SwiftUI
import UIKit
import UniformTypeIdentifiers

/// Storage location type for onboarding
enum StorageLocation: String, CaseIterable {
    case cloud = "cloud"
    case local = "local"

    var title: String {
        switch self {
        case .cloud: return "In the cloud"
        case .local: return "On this device only"
        }
    }

    var subtitle: String {
        switch self {
        case .cloud: return "Syncs across all your devices"
        case .local:
            return UIDevice.current.userInterfaceIdiom == .pad
                ? "Private to this iPad"
                : "Private to this iPhone"
        }
    }

    var icon: String {
        switch self {
        case .cloud: return "icloud"
        case .local:
            return UIDevice.current.userInterfaceIdiom == .pad ? "ipad" : "iphone"
        }
    }

    var sdType: String {
        switch self {
        case .cloud: return "icloud"
        case .local: return "local"
        }
    }

    /// A brief description of what a Storage Space is, shown before the user
    /// makes a location choice so they understand what they're creating.
    var conceptDescription: String {
        switch self {
        case .cloud:
            return "A Storage Space is a folder where your notes live. Keeping it in iCloud Drive lets you sync and access your notes across all your devices."
        case .local:
            return "A Storage Space is a folder where your notes live. Keeping it on this device means your notes stay private and work without an internet connection."
        }
    }
}

/// Action type for onboarding
enum OnboardingAction: String, CaseIterable {
    case createNew = "create"
    case selectExisting = "select"

    var title: String {
        switch self {
        case .createNew: return "Create new storage"
        case .selectExisting: return "Use existing storage"
        }
    }

    var subtitle: String {
        switch self {
        case .createNew: return "Start fresh with a new NoteCove folder"
        case .selectExisting: return "Connect to your desktop NoteCove folder"
        }
    }

    var icon: String {
        switch self {
        case .createNew: return "plus.circle"
        case .selectExisting: return "folder"
        }
    }
}

/// Onboarding step
enum OnboardingStep {
    case legalAcceptance
    case welcome
    case locationChoice
    case actionChoice
    case processing
    case recoveryKey
    case complete
    case userSettings
}

// Singleton to handle folder picker and processing (survives view recreation)
@MainActor
class FolderPickerHandler: NSObject, UIDocumentPickerDelegate, ObservableObject {
    static let shared = FolderPickerHandler()

    @Published var isProcessing: Bool = false
    @Published var errorMessage: String?
    @Published var isComplete: Bool = false
    @Published var selectedLocation: StorageLocation = .cloud
    @Published var selectedAction: OnboardingAction = .createNew
    /// Passphrase for "Create New" with encryption on. Memory only; cleared as soon as it is used.
    var pendingEncryptionPassphrase: String?
    /// Set after an encrypted SD is created; holds the recovery key until the user confirms they saved it
    @Published var createdRecoveryKey: String?
    /// Set after attaching an existing encrypted SD that needs unlocking
    @Published var attachedLockedStorage: StorageDirectoryInfo?

    // Keep strong reference to picker so it doesn't get deallocated
    private var currentPicker: UIDocumentPickerViewController?

    private override init() {
        super.init()
    }

    func reset() {
        isProcessing = false
        errorMessage = nil
        isComplete = false
        selectedLocation = .cloud
        selectedAction = .createNew
        pendingEncryptionPassphrase = nil
        createdRecoveryKey = nil
        attachedLockedStorage = nil
    }

    /// Creates a local test storage directory in the app's Documents folder without
    /// presenting a UIDocumentPickerViewController.
    ///
    /// Only used when `--test-onboarding-local-sd` launch argument is present.
    /// Registers the directory via `StorageDirectoryManager.registerTestDirectory`
    /// so the app treats it as a configured SD without requiring security-scoped access.
    private func createLocalTestStorageDirectory() async {
        isProcessing = true

        guard let documentsURL = FileManager.default.urls(
            for: .documentDirectory, in: .userDomainMask
        ).first else {
            errorMessage = "Could not locate Documents directory"
            isProcessing = false
            return
        }

        let testSDURL = documentsURL.appendingPathComponent("NoteCove-UITestSD")

        if pendingEncryptionPassphrase != nil || CommandLine.arguments.contains("--test-encrypted-sd")
            || CommandLine.arguments.contains("--test-encrypted-sd-frozen") {
            await createEncryptedTestStorageDirectory(at: testSDURL)
            return
        }

        do {
            // Create required subdirectories
            let subdirs = ["notes", "folders", "activity", "media", "profiles", "tasks", "projects"]
            for subdir in subdirs {
                try FileManager.default.createDirectory(
                    at: testSDURL.appendingPathComponent(subdir),
                    withIntermediateDirectories: true
                )
            }

            // Register with a stable, unique ID per-run
            let sdId = "uitest-\(UUID().uuidString)"
            StorageDirectoryManager.shared.registerTestDirectory(
                at: testSDURL,
                id: sdId,
                name: "NoteCove"
            )

            NSLog("[FolderPickerHandler] Created local test SD at: \(testSDURL.path)")
            isComplete = true
            isProcessing = false
        } catch {
            NSLog("[FolderPickerHandler] Failed to create test SD: \(error)")
            errorMessage = error.localizedDescription
            isProcessing = false
        }
    }

    /// UI-test bypass for `--test-encrypted-sd` (left locked) and `--test-encrypted-sd-frozen`
    /// (left unlocked and read-only). The passphrase is `uitest-passphrase`. When the user chose
    /// "Encrypt new storage" in the UI, their passphrase is used, the SD stays unlocked and the
    /// recovery key is surfaced like the real flow.
    private func createEncryptedTestStorageDirectory(at url: URL) async {
        let frozen = CommandLine.arguments.contains("--test-encrypted-sd-frozen")
        let userPassphrase = pendingEncryptionPassphrase
        pendingEncryptionPassphrase = nil
        TestDataSetup.removeTestDirectory(url)
        do {
            let setup = EncryptedSDSetup(argon2: SDArgon2Params(memoryKiB: 1024, iterations: 1, parallelism: 1))
            let created = try await setup.create(at: url, passphrase: userPassphrase ?? "uitest-passphrase")
            if userPassphrase != nil {
                createdRecoveryKey = created.recoveryKey
            } else if frozen {
                try TestDataSetup.writeFrozenMarker(in: url)
            } else {
                SDKeyRegistry.shared.lock(root: url)
            }
            let info = SDEncryptionDetector.inspect(url)
            SDEncryptionDetector.apply(info, to: url)
            StorageDirectoryManager.shared.registerTestDirectory(
                at: url, id: created.sdId, name: "NoteCove", encryption: info)
            // `--test-attach-prompts-unlock` mimics attaching an existing locked SD, which offers the unlock sheet
            if CommandLine.arguments.contains("--test-attach-prompts-unlock"), info.kind != .plain,
               SDKeyRegistry.shared.isLocked(url) {
                attachedLockedStorage = StorageDirectoryManager.shared.registeredDirectories.first { $0.id == created.sdId }
            }
            isComplete = true
            isProcessing = false
        } catch {
            NSLog("[FolderPickerHandler] Failed to create encrypted test SD: \(error)")
            errorMessage = error.localizedDescription
            isProcessing = false
        }
    }

    func presentPicker(forAction action: OnboardingAction, location: StorageLocation) {
        selectedAction = action
        selectedLocation = location
        errorMessage = nil

        // UI-test bypass: when --test-onboarding-local-sd is set, skip the document
        // picker and auto-create a local SD in the app's Documents directory.
        // This lets tests drive the full onboarding UI without system picker interaction.
        if CommandLine.arguments.contains("--test-onboarding-local-sd") {
            Task { @MainActor in
                await self.createLocalTestStorageDirectory()
            }
            return
        }

        guard let windowScene = UIApplication.shared.connectedScenes.first as? UIWindowScene,
              let rootVC = windowScene.windows.first?.rootViewController else {
            NSLog("[FolderPickerHandler] Could not find root view controller")
            errorMessage = "Could not present folder picker"
            return
        }

        // Find the topmost presented controller
        var topVC = rootVC
        while let presented = topVC.presentedViewController {
            topVC = presented
        }

        let picker = UIDocumentPickerViewController(forOpeningContentTypes: [.folder])
        picker.delegate = self
        picker.allowsMultipleSelection = false

        // Set initial directory based on location
        if location == .cloud {
            // Try to start in iCloud Drive
            if let iCloudURL = FileManager.default.url(forUbiquityContainerIdentifier: nil) {
                picker.directoryURL = iCloudURL.appendingPathComponent("Documents")
            }
        }

        // Keep strong reference
        currentPicker = picker
        topVC.present(picker, animated: true)
    }

    nonisolated func documentPicker(_ controller: UIDocumentPickerViewController, didPickDocumentsAt urls: [URL]) {
        guard let url = urls.first else { return }

        Task {
            await MainActor.run {
                self.currentPicker = nil
            }
            await FolderPickerHandler.shared.processSelectedFolder(url)
        }
    }

    nonisolated func documentPickerWasCancelled(_ controller: UIDocumentPickerViewController) {
        Task { @MainActor in
            self.currentPicker = nil
            self.pendingEncryptionPassphrase = nil
        }
    }

    func processSelectedFolder(_ url: URL) async {
        isProcessing = true
        errorMessage = nil

        do {
            let hasAccess = url.startAccessingSecurityScopedResource()

            if !hasAccess {
                errorMessage = "Cannot access this folder. Please try again."
                isProcessing = false
                return
            }

            let storageManager = StorageDirectoryManager.shared

            if selectedAction == .createNew, let passphrase = pendingEncryptionPassphrase {
                pendingEncryptionPassphrase = nil
                let result = try await storageManager.createEncryptedStorageDirectory(
                    at: url, name: "NoteCove", passphrase: passphrase)
                createdRecoveryKey = result.recoveryKey
            } else if selectedAction == .createNew {
                // Create a new SD in the selected folder
                try await storageManager.createStorageDirectory(
                    at: url,
                    name: "NoteCove",
                    type: selectedLocation.sdType
                )
            } else {
                // Register existing SD
                let info = try await storageManager.registerDirectoryAfterAccess(from: url)
                if info.encryption.kind != .plain, SDKeyRegistry.shared.isLocked(info.url ?? url) {
                    attachedLockedStorage = info
                }
            }

            isComplete = true
            isProcessing = false

        } catch let error as StorageDirectoryError {
            errorMessage = error.errorDescription
            isProcessing = false
        } catch SDCreateError.notEmpty {
            errorMessage = "That location already contains a NoteCove folder with other files. Choose an empty location."
            isProcessing = false
        } catch SDCreateError.alreadyExists {
            errorMessage = "There is already a NoteCove storage folder here. Choose a different location, or attach it instead."
            isProcessing = false
        } catch {
            errorMessage = error.localizedDescription
            isProcessing = false
        }
    }
}

/// Onboarding wizard for first-time setup
struct OnboardingView: View {
    @EnvironmentObject var appState: AppState
    @EnvironmentObject var storageManager: StorageDirectoryManager
    @StateObject private var pickerHandler = FolderPickerHandler.shared
    @State private var currentStep: OnboardingStep = .legalAcceptance
    @State private var selectedLocation: StorageLocation = .cloud
    @State private var selectedAction: OnboardingAction = .createNew
    @State private var sdToUnlock: StorageDirectoryInfo?
    @State private var encryptNewStorage = false
    @StateObject private var createVM = CreateEncryptedSDViewModel()
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    // User settings state
    @State private var username: String = ""
    @State private var userHandle: String = ""
    @State private var userHandleError: String? = nil
    @State private var showingDeclineAlert = false

    var body: some View {
        VStack(spacing: 0) {
            switch currentStep {
            case .legalAcceptance:
                legalAcceptanceView
            case .welcome:
                welcomeView
            case .locationChoice:
                locationChoiceView
            case .actionChoice:
                actionChoiceView
            case .processing:
                processingView
            case .recoveryKey:
                RecoveryKeyView(
                    recoveryKey: createVM.recoveryKey ?? "", acknowledged: $createVM.acknowledgedRecoveryKey
                ) {
                    createVM.recoveryKey = nil
                    pickerHandler.createdRecoveryKey = nil
                    currentStep = .complete
                }
            case .complete:
                completeView
            case .userSettings:
                userSettingsView
            }
        }
        .animation(reduceMotion ? .none : .easeInOut(duration: 0.3), value: currentStep)
        .onChange(of: pickerHandler.isComplete) { _, isComplete in
            if isComplete {
                if let key = pickerHandler.createdRecoveryKey {
                    createVM.recoveryKey = key
                    createVM.clearSecrets()
                    currentStep = .recoveryKey
                } else {
                    currentStep = .complete
                    sdToUnlock = pickerHandler.attachedLockedStorage
                }
            }
        }
        .sheet(item: $sdToUnlock) { sd in
            UnlockSDView(sd: sd)
        }
        .onChange(of: pickerHandler.isProcessing) { _, isProcessing in
            if isProcessing {
                currentStep = .processing
            } else if !pickerHandler.isComplete && currentStep == .processing {
                // Went back from processing (error case)
                currentStep = .actionChoice
            }
        }
    }

    // MARK: - Legal Acceptance View

    private var legalAcceptanceView: some View {
        LegalAcceptanceContentView(
            onAccept: {
                logLegal("User accepted legal terms")
                appState.completeLegalAcceptance()
                currentStep = .welcome
            },
            onDecline: {
                logLegal("User tapped decline button")
                showingDeclineAlert = true
            }
        )
        .alert("Cannot Continue", isPresented: $showingDeclineAlert) {
            Button("OK", role: .cancel) {
                logLegal("User acknowledged decline alert")
            }
        } message: {
            Text("You must accept the Terms of Service and Privacy Policy to use NoteCove. You can close the app manually if you do not wish to accept.")
        }
    }

    // MARK: - Welcome View

    private var welcomeView: some View {
        VStack(spacing: 32) {
            Spacer()

            VStack(spacing: 16) {
                Image(systemName: "note.text")
                    .font(.system(size: 80))
                    .foregroundStyle(.blue)

                Text("Welcome to NoteCove")
                    .font(.largeTitle)
                    .fontWeight(.bold)
                    .accessibilityAddTraits(.isHeader)

                Text("Your notes, everywhere.")
                    .font(.title3)
                    .foregroundStyle(.ncSecondary)
            }

            Spacer()

            Button(action: {
                currentStep = .locationChoice
            }) {
                Text("Get Started")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding()
            }
            .glassButton(prominent: true)
            .padding(.horizontal, 40)
            .accessibilityLabel("Get Started")
            .accessibilityHint("Begin setting up your storage")

            Spacer()
        }
    }

    // MARK: - Location Choice View

    private var locationChoiceView: some View {
        VStack(spacing: 32) {
            Spacer()

            VStack(spacing: 16) {
                Text("Where should we store your notes?")
                    .font(.title2)
                    .fontWeight(.semibold)
                    .accessibilityAddTraits(.isHeader)
                    .multilineTextAlignment(.center)
            }

            VStack(spacing: 16) {
                ForEach(StorageLocation.allCases, id: \.rawValue) { location in
                    locationButton(location)
                }
            }
            .padding(.horizontal, 40)

            Spacer()

            // Stale bookmark message
            if case .bookmarkStale = storageManager.accessError {
                VStack(spacing: 8) {
                    Text("Your previous folder access has expired.")
                        .foregroundStyle(.orange)
                        .font(.callout)
                    Text("Please select your NoteCove folder again.")
                        .foregroundStyle(.ncSecondary)
                        .font(.caption)
                }
                .padding(.horizontal)
            }

            Button("Back") {
                currentStep = .welcome
            }
            .foregroundStyle(.ncSecondary)
            .padding(.bottom, 32)
        }
    }

    private func locationButton(_ location: StorageLocation) -> some View {
        Button(action: {
            selectedLocation = location
            currentStep = .actionChoice
        }) {
            HStack(spacing: 16) {
                Image(systemName: location.icon)
                    .font(.title)
                    .foregroundStyle(.blue)
                    .frame(width: 44)
                    .accessibilityHidden(true)

                VStack(alignment: .leading, spacing: 4) {
                    Text(location.title)
                        .font(.headline)
                        .foregroundStyle(.primary)

                    Text(location.subtitle)
                        .font(.subheadline)
                        .foregroundStyle(.ncSecondary)
                }

                Spacer()

                Image(systemName: "chevron.right")
                    .foregroundStyle(.ncSecondary)
                    .accessibilityHidden(true)
            }
            .padding()
            .background(
                RoundedRectangle(cornerRadius: 12)
                    .fill(Color(.secondarySystemBackground))
            )
        }
        .buttonStyle(.plain)
        .accessibilityLabel(location.title)
        .accessibilityHint(location.subtitle)
    }

    // MARK: - Action Choice View

    private var actionChoiceView: some View {
        ScrollView { VStack(spacing: 32) {
            Spacer()

            VStack(spacing: 16) {
                Image(systemName: selectedLocation.icon)
                    .font(.system(size: 40))
                    .foregroundStyle(.blue)

                Text(selectedLocation == .cloud ? "Cloud Storage" : "Local Storage")
                    .font(.title2)
                    .fontWeight(.semibold)
                    .accessibilityAddTraits(.isHeader)

                Text("How would you like to set up?")
                    .font(.body)
                    .foregroundStyle(.ncSecondary)
            }

            VStack(spacing: 16) {
                ForEach(OnboardingAction.allCases, id: \.rawValue) { action in
                    actionButton(action)
                }
            }
            .padding(.horizontal, 40)

            VStack(alignment: .leading, spacing: 12) {
                Toggle(isOn: $encryptNewStorage) {
                    Label("Encrypt new storage", systemImage: "lock.fill")
                }
                .accessibilityIdentifier("encrypt-new-storage-toggle")
                .onChange(of: encryptNewStorage) { _, _ in createVM.betaAcknowledged = false }
                if encryptNewStorage {
                    NewEncryptedSDPassphraseFields(vm: createVM)
                    Text("Applies to \"Create new storage\". Beta. You'll need the passphrase on each device.")
                        .font(.caption).foregroundStyle(.ncSecondary)
                }
            }
            .padding(.horizontal, 40)

            // Error message
            if let error = pickerHandler.errorMessage {
                Text(error)
                    .foregroundStyle(.red)
                    .font(.callout)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal)
            }

            Spacer()

            Button("Back") {
                currentStep = .locationChoice
            }
            .foregroundStyle(.ncSecondary)
            .padding(.bottom, 32)
        }
        }
    }

    private func actionButton(_ action: OnboardingAction) -> some View {
        Button(action: {
            selectedAction = action
            pickerHandler.pendingEncryptionPassphrase =
                (action == .createNew && encryptNewStorage) ? createVM.passphrase : nil
            pickerHandler.presentPicker(forAction: action, location: selectedLocation)
        }) {
            HStack(spacing: 16) {
                Image(systemName: action.icon)
                    .font(.title2)
                    .foregroundStyle(.blue)
                    .frame(width: 44)
                    .accessibilityHidden(true)

                VStack(alignment: .leading, spacing: 4) {
                    Text(action.title)
                        .font(.headline)
                        .foregroundStyle(.primary)

                    Text(action.subtitle)
                        .font(.subheadline)
                        .foregroundStyle(.ncSecondary)
                }

                Spacer()
            }
            .padding()
            .background(
                RoundedRectangle(cornerRadius: 12)
                    .fill(Color(.secondarySystemBackground))
            )
        }
        .buttonStyle(.plain)
        .disabled(action == .createNew && encryptNewStorage && !createVM.isValid)
        .accessibilityLabel(action.title)
        .accessibilityHint(action.subtitle)
    }

    // MARK: - Processing View

    private var processingView: some View {
        VStack(spacing: 32) {
            Spacer()

            ProgressView()
                .scaleEffect(1.5)

            Text(selectedAction == .createNew ? "Creating your storage..." : "Connecting to storage...")
                .font(.title3)
                .foregroundStyle(.ncSecondary)

            Spacer()
        }
    }

    // MARK: - Complete View

    private var completeView: some View {
        VStack(spacing: 32) {
            Spacer()

            VStack(spacing: 16) {
                Image(systemName: "checkmark.circle.fill")
                    .font(.system(size: 80))
                    .foregroundStyle(.green)

                Text("You're all set!")
                    .font(.largeTitle)
                    .fontWeight(.bold)
                    .accessibilityAddTraits(.isHeader)

                if let activeSD = storageManager.activeDirectory {
                    Text("Connected to \(activeSD.name)")
                        .font(.title3)
                        .foregroundStyle(.ncSecondary)
                }
            }

            Spacer()

            Button(action: {
                currentStep = .userSettings
            }) {
                Text("Continue")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding()
            }
            .glassButton(prominent: true)
            .padding(.horizontal, 40)
            .accessibilityLabel("Continue")
            .accessibilityHint("Proceed to profile setup")

            Spacer()
        }
    }

    // MARK: - User Settings View

    private var userSettingsView: some View {
        VStack(spacing: 32) {
            Spacer()

            VStack(spacing: 16) {
                Image(systemName: "person.circle")
                    .font(.system(size: 60))
                    .foregroundStyle(.blue)

                Text("Set up your profile")
                    .font(.title2)
                    .fontWeight(.semibold)
                    .accessibilityAddTraits(.isHeader)

                Text("Optional - You can do this later in Settings")
                    .font(.body)
                    .foregroundStyle(.ncSecondary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 40)
            }

            VStack(spacing: 20) {
                VStack(alignment: .leading, spacing: 8) {
                    Text("Name")
                        .font(.subheadline)
                        .foregroundStyle(.ncSecondary)
                    TextField("Your Name", text: $username)
                        .textFieldStyle(.roundedBorder)
                        .textContentType(.name)
                        .autocapitalization(.words)
                }

                VStack(alignment: .leading, spacing: 8) {
                    Text("Mention Handle")
                        .font(.subheadline)
                        .foregroundStyle(.ncSecondary)
                    HStack {
                        Text("@")
                            .foregroundStyle(.ncSecondary)
                        TextField("yourhandle", text: $userHandle)
                            .textFieldStyle(.roundedBorder)
                            .textContentType(.username)
                            .autocapitalization(.none)
                            .autocorrectionDisabled()
                            .onChange(of: userHandle) { _, newValue in
                                userHandleError = validateUserHandle(newValue)
                            }
                    }
                    if let error = userHandleError {
                        Text(error)
                            .font(.caption)
                            .foregroundStyle(.red)
                    } else {
                        Text("Used for @mentions in notes")
                            .font(.caption)
                            .foregroundStyle(.ncSecondary)
                    }
                }
            }
            .padding(.horizontal, 40)

            Spacer()

            VStack(spacing: 12) {
                Button(action: {
                    saveUserSettings()
                    appState.completeOnboarding()
                }) {
                    Text("Start Taking Notes")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                        .padding()
                }
                .glassButton(prominent: true)
                .disabled(userHandleError != nil)
                .accessibilityLabel("Start Taking Notes")
                .accessibilityHint("Save profile settings and open the app")

                Button("Skip for now") {
                    appState.completeOnboarding()
                }
                .foregroundStyle(.ncSecondary)
                .accessibilityLabel("Skip for now")
                .accessibilityHint("Continue without setting up a profile")
            }
            .padding(.horizontal, 40)
            .padding(.bottom, 32)
        }
    }

    // MARK: - Helpers

    /// Validate user handle according to desktop rules
    private func validateUserHandle(_ value: String) -> String? {
        if value.isEmpty {
            return nil // Empty is allowed (optional field)
        }
        if value.count > 20 {
            return "Handle must be 20 characters or less"
        }
        let regex = try! NSRegularExpression(pattern: "^[a-zA-Z0-9_]*$")
        let range = NSRange(location: 0, length: value.utf16.count)
        if regex.firstMatch(in: value, options: [], range: range) == nil {
            return "Invalid handle: use only letters, numbers, and underscores"
        }
        return nil
    }

    /// Save user settings to database
    private func saveUserSettings() {
        Task {
            do {
                if !username.isEmpty {
                    try DatabaseManager.shared.setAppState(key: .username, value: username)
                }
                if !userHandle.isEmpty {
                    try DatabaseManager.shared.setAppState(key: .userHandle, value: userHandle)
                }
                NSLog("[OnboardingView] Saved user settings: username=\(username.isEmpty ? "(empty)" : username), handle=\(userHandle.isEmpty ? "(empty)" : userHandle)")
            } catch {
                NSLog("[OnboardingView] Failed to save user settings: \(error)")
            }
        }
    }
}

#Preview {
    OnboardingView()
        .environmentObject(AppState())
        .environmentObject(StorageDirectoryManager.shared)
}
