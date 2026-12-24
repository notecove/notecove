import SwiftUI

/// Steps in the Add Storage flow.
/// Extracted as a top-level type so it can be referenced from tests.
enum AddStorageStep {
    case locationChoice
    case actionChoice
    case createNewHint
    case processing
    case recoveryKey
    case complete
}

/// Sheet for adding additional storage directories after onboarding
struct AddStorageView: View {
    @Environment(\.dismiss) private var dismiss
    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @StateObject private var pickerHandler = FolderPickerHandler.shared
    @ObservedObject private var downloadService = KeepDownloadedService.shared
    @State private var currentStep: AddStorageStep = .locationChoice
    @State private var selectedLocation: StorageLocation = .cloud
    @State private var selectedAction: OnboardingAction = .createNew
    @StateObject private var createVM = CreateEncryptedSDViewModel()
    @State private var encryptNewStorage = false
    @State private var sdToUnlock: StorageDirectoryInfo?

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                switch currentStep {
                case .locationChoice:
                    locationChoiceView
                case .actionChoice:
                    actionChoiceView
                case .createNewHint:
                    createNewHintView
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
                }
            }
            .animation(reduceMotion ? .none : .easeInOut(duration: 0.3), value: currentStep)
            .navigationTitle("Add Storage")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    // The recovery key is shown once; don't let the user leave before saving it
                    if currentStep != .recoveryKey {
                        Button("Cancel") {
                            pickerHandler.reset()
                            dismiss()
                        }
                    }
                }
            }
            .interactiveDismissDisabled(currentStep == .recoveryKey)
            .sheet(item: $sdToUnlock) { sd in
                UnlockSDView(sd: sd)
            }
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
            .onChange(of: pickerHandler.isProcessing) { _, isProcessing in
                if isProcessing {
                    currentStep = .processing
                } else if !pickerHandler.isComplete && currentStep == .processing {
                    // Went back from processing (error case)
                    currentStep = .actionChoice
                }
            }
            .onAppear {
                pickerHandler.reset()
            }
        }
    }

    // MARK: - Location Choice View

    private var locationChoiceView: some View {
        VStack(spacing: 32) {
            Spacer()

            VStack(spacing: 16) {
                Image(systemName: "externaldrive.badge.plus")
                    .font(.system(size: 50))
                    .foregroundStyle(.blue)

                Text("Where is your storage?")
                    .font(.title2)
                    .fontWeight(.semibold)
                    .multilineTextAlignment(.center)

                Text("A Storage Space is a folder on disk where your notes live.")
                    .font(.subheadline)
                    .foregroundStyle(.ncSecondary)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 40)
            }

            VStack(spacing: 16) {
                ForEach(StorageLocation.allCases, id: \.rawValue) { location in
                    locationButton(location)
                }
            }
            .padding(.horizontal, 40)

            Spacer()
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
        VStack(spacing: 32) {
            Spacer()

            VStack(spacing: 16) {
                Image(systemName: selectedLocation.icon)
                    .font(.system(size: 40))
                    .foregroundStyle(.blue)

                Text(selectedLocation == .cloud ? "Cloud Storage" : "Local Storage")
                    .font(.title2)
                    .fontWeight(.semibold)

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

    private func actionButton(_ action: OnboardingAction) -> some View {
        Button(action: {
            selectedAction = action
            if action == .createNew {
                // Show hint explaining how to create a folder in the Files picker
                currentStep = .createNewHint
            } else {
                pickerHandler.presentPicker(forAction: action, location: selectedLocation)
            }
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
        .accessibilityLabel(action.title)
        .accessibilityHint(action.subtitle)
    }

    // MARK: - Create New Hint View

    /// Shown before the Files picker for "Create New" to explain that the user
    /// needs to create a folder inside the picker, not just select one.
    private var createNewHintView: some View {
        VStack(spacing: 32) {
            Spacer()

            VStack(spacing: 16) {
                Image(systemName: "folder.badge.plus")
                    .font(.system(size: 50))
                    .foregroundStyle(.blue)

                Text("Create a New Folder")
                    .font(.title2)
                    .fontWeight(.semibold)
                    .multilineTextAlignment(.center)

                VStack(spacing: 12) {
                    Text("In the next screen, navigate to where you want your notes stored, then tap")
                        .font(.body)
                        .foregroundStyle(.ncSecondary)
                        .multilineTextAlignment(.center)

                    Label("New Folder", systemImage: "folder.badge.plus")
                        .font(.body.bold())
                        .padding(.horizontal, 12)
                        .padding(.vertical, 6)
                        .background(
                            RoundedRectangle(cornerRadius: 8)
                                .fill(Color(.secondarySystemBackground))
                        )

                    Text("to create a folder for your Storage Space, then open it to select it.")
                        .font(.body)
                        .foregroundStyle(.ncSecondary)
                        .multilineTextAlignment(.center)
                }
                .padding(.horizontal, 40)
            }

            VStack(alignment: .leading, spacing: 12) {
                Toggle(isOn: $encryptNewStorage) {
                    Label("Encrypt this storage", systemImage: "lock.fill")
                }
                .accessibilityIdentifier("encrypt-new-storage-toggle")
                .onChange(of: encryptNewStorage) { _, _ in createVM.betaAcknowledged = false }
                if encryptNewStorage {
                    NewEncryptedSDPassphraseFields(vm: createVM)
                    Text("Beta. Notes are encrypted on this device and in the cloud. You'll need the passphrase on each device.")
                        .font(.caption).foregroundStyle(.ncSecondary)
                }
            }
            .padding(.horizontal, 40)

            Button(action: {
                pickerHandler.pendingEncryptionPassphrase = encryptNewStorage ? createVM.passphrase : nil
                pickerHandler.presentPicker(forAction: .createNew, location: selectedLocation)
            }) {
                Text("Open Files Picker")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding()
            }
            .glassButton(prominent: true)
            .disabled(encryptNewStorage && !createVM.isValid)
            .padding(.horizontal, 40)
            .accessibilityLabel("Open Files Picker")
            .accessibilityHint("Choose a location to create your new storage folder")

            Spacer()

            Button("Back") {
                currentStep = .actionChoice
            }
            .foregroundStyle(.ncSecondary)
            .padding(.bottom, 32)
        }
    }

    // MARK: - Processing View

    private var processingView: some View {
        VStack(spacing: 24) {
            Spacer()

            ProgressView()
                .scaleEffect(1.5)

            Text("Setting up storage...")
                .font(.title3)
                .foregroundStyle(.ncSecondary)

            Spacer()
        }
    }

    // MARK: - Complete View

    private var completeView: some View {
        VStack(spacing: 24) {
            Spacer()

            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 60))
                .foregroundStyle(.green)

            Text("Storage Added!")
                .font(.title2)
                .fontWeight(.semibold)

            Text("Your new storage is ready to use.")
                .font(.body)
                .foregroundStyle(.ncSecondary)

            if selectedLocation == .cloud && downloadService.isDownloading {
                VStack(spacing: 8) {
                    ProgressView(
                        value: Double(downloadService.downloadedFiles),
                        total: max(Double(downloadService.totalFiles), 1)
                    )
                    .padding(.horizontal, 40)

                    Text("Downloading files for offline access (\(downloadService.downloadedFiles)/\(downloadService.totalFiles))")
                        .font(.caption)
                        .foregroundStyle(.ncSecondary)
                }
                .accessibilityElement(children: .combine)
                .accessibilityLabel("Downloading \(downloadService.downloadedFiles) of \(downloadService.totalFiles) files")
            }

            Spacer()

            Button(action: {
                pickerHandler.reset()
                dismiss()
            }) {
                Text("Done")
                    .font(.headline)
                    .frame(maxWidth: .infinity)
                    .padding()
            }
            .glassButton(prominent: true)
            .padding(.horizontal, 40)
            .padding(.bottom, 32)
            .accessibilityLabel("Done")
            .accessibilityHint("Close this sheet")
        }
    }
}

#Preview {
    AddStorageView()
}
