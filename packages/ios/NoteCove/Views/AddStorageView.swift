import SwiftUI

/// Sheet for adding additional storage directories after onboarding
struct AddStorageView: View {
    @Environment(\.dismiss) private var dismiss
    @StateObject private var pickerHandler = FolderPickerHandler.shared
    @State private var currentStep: AddStorageStep = .locationChoice
    @State private var selectedLocation: StorageLocation = .cloud
    @State private var selectedAction: OnboardingAction = .createNew

    enum AddStorageStep {
        case locationChoice
        case actionChoice
        case processing
        case complete
    }

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                switch currentStep {
                case .locationChoice:
                    locationChoiceView
                case .actionChoice:
                    actionChoiceView
                case .processing:
                    processingView
                case .complete:
                    completeView
                }
            }
            .animation(.easeInOut(duration: 0.3), value: currentStep)
            .navigationTitle("Add Storage")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        pickerHandler.reset()
                        dismiss()
                    }
                }
            }
            .onChange(of: pickerHandler.isComplete) { _, isComplete in
                if isComplete {
                    currentStep = .complete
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

                VStack(alignment: .leading, spacing: 4) {
                    Text(location.title)
                        .font(.headline)
                        .foregroundStyle(.primary)

                    Text(location.subtitle)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }

                Spacer()

                Image(systemName: "chevron.right")
                    .foregroundStyle(.secondary)
            }
            .padding()
            .background(
                RoundedRectangle(cornerRadius: 12)
                    .fill(Color(.secondarySystemBackground))
            )
        }
        .buttonStyle(.plain)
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
                    .foregroundStyle(.secondary)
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
            .foregroundStyle(.secondary)
            .padding(.bottom, 32)
        }
    }

    private func actionButton(_ action: OnboardingAction) -> some View {
        Button(action: {
            selectedAction = action
            pickerHandler.presentPicker(forAction: action, location: selectedLocation)
        }) {
            HStack(spacing: 16) {
                Image(systemName: action.icon)
                    .font(.title2)
                    .foregroundStyle(.blue)
                    .frame(width: 44)

                VStack(alignment: .leading, spacing: 4) {
                    Text(action.title)
                        .font(.headline)
                        .foregroundStyle(.primary)

                    Text(action.subtitle)
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }

                Spacer()

                Image(systemName: "chevron.right")
                    .foregroundStyle(.secondary)
            }
            .padding()
            .background(
                RoundedRectangle(cornerRadius: 12)
                    .fill(Color(.secondarySystemBackground))
            )
        }
        .buttonStyle(.plain)
    }

    // MARK: - Processing View

    private var processingView: some View {
        VStack(spacing: 24) {
            Spacer()

            ProgressView()
                .scaleEffect(1.5)

            Text("Setting up storage...")
                .font(.title3)
                .foregroundStyle(.secondary)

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
                .foregroundStyle(.secondary)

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
        }
    }
}

#Preview {
    AddStorageView()
}
