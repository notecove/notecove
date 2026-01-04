import SwiftUI
import UniformTypeIdentifiers

// Singleton to handle folder picker and processing (survives view recreation)
@MainActor
class FolderPickerHandler: NSObject, UIDocumentPickerDelegate, ObservableObject {
    static let shared = FolderPickerHandler()

    @Published var isProcessing: Bool = false
    @Published var errorMessage: String?
    @Published var isComplete: Bool = false

    // Keep strong reference to picker so it doesn't get deallocated
    private var currentPicker: UIDocumentPickerViewController?

    private override init() {
        super.init()
    }

    func reset() {
        isProcessing = false
        errorMessage = nil
        isComplete = false
    }

    func presentPicker() {
        reset()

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
            try await storageManager.setActiveDirectoryAfterAccess(from: url)

            isComplete = true
            isProcessing = false

        } catch let error as StorageDirectoryError {
            errorMessage = error.errorDescription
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

    var body: some View {
        VStack(spacing: 32) {
            Spacer()

            // App icon and title
            VStack(spacing: 16) {
                Image(systemName: "note.text")
                    .font(.system(size: 80))
                    .foregroundStyle(.blue)

                Text("Welcome to NoteCove")
                    .font(.largeTitle)
                    .fontWeight(.bold)

                Text("Your notes, everywhere.")
                    .font(.title3)
                    .foregroundStyle(.secondary)
            }

            Spacer()

            // Setup instructions
            VStack(alignment: .leading, spacing: 16) {
                instructionRow(number: 1, text: "Choose a folder in iCloud Drive")
                instructionRow(number: 2, text: "Use the same folder as your desktop app")
                instructionRow(number: 3, text: "Your notes will sync automatically")
            }
            .padding(.horizontal, 40)

            Spacer()

            // Error message
            if let error = pickerHandler.errorMessage {
                Text(error)
                    .foregroundStyle(.red)
                    .font(.callout)
                    .multilineTextAlignment(.center)
                    .padding(.horizontal)
            }

            // Stale bookmark message
            if case .bookmarkStale = storageManager.accessError {
                VStack(spacing: 8) {
                    Text("Your previous folder access has expired.")
                        .foregroundStyle(.orange)
                        .font(.callout)
                    Text("Please select your NoteCove folder again.")
                        .foregroundStyle(.secondary)
                        .font(.caption)
                }
                .padding(.horizontal)
            }

            // Select folder button
            Button(action: {
                pickerHandler.presentPicker()
            }) {
                if pickerHandler.isProcessing {
                    ProgressView()
                        .progressViewStyle(CircularProgressViewStyle(tint: .white))
                        .frame(maxWidth: .infinity)
                        .padding()
                } else {
                    Label("Select Folder", systemImage: "folder.badge.plus")
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                        .padding()
                }
            }
            .buttonStyle(.borderedProminent)
            .disabled(pickerHandler.isProcessing)
            .padding(.horizontal, 40)

            Spacer()
        }
        .onChange(of: pickerHandler.isComplete) { _, isComplete in
            if isComplete {
                appState.completeOnboarding()
            }
        }
    }

    private func instructionRow(number: Int, text: String) -> some View {
        HStack(spacing: 16) {
            Text("\(number)")
                .font(.headline)
                .foregroundStyle(.white)
                .frame(width: 32, height: 32)
                .background(Circle().fill(.blue))

            Text(text)
                .font(.body)

            Spacer()
        }
    }
}

#Preview {
    OnboardingView()
        .environmentObject(AppState())
        .environmentObject(StorageDirectoryManager.shared)
}
