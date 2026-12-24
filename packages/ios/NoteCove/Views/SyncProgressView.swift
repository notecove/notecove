import SwiftUI

/// Runs the cold-start sync behind the full-screen progress overlay.
enum InitialSyncOverlay {
    /// Always dismisses the overlay when the sync ends. On failure it would otherwise stay up
    /// forever (no "Continue in background" button is shown without progress), trapping the user.
    /// The note list behind the overlay keeps working with whatever was synced.
    /// Returns the error if the sync failed, so the caller can tell the user.
    @MainActor
    static func run(sync: () async throws -> Int, dismiss: () -> Void) async -> Error? {
        var failure: Error?
        do {
            let synced = try await sync()
            NSLog("✅ [ContentView] Initial sync complete: %d notes", synced)
        } catch {
            NSLog("❌ [ContentView] Initial sync failed: %@", error.localizedDescription)
            failure = error
        }
        dismiss()
        return failure
    }
}

/// View showing sync progress when first loading notes from a storage directory
struct SyncProgressView: View {
    @ObservedObject var syncService: BackgroundSyncService
    var onContinue: (() -> Void)?
    /// Seconds before "Continue in background" is offered regardless of progress, so a stalled
    /// sync can never trap the user (or VoiceOver) behind this full-screen overlay.
    static let continueFallbackDelay: Duration = .seconds(8)
    @State private var waitedLongEnough = false
    private var state: SyncState {
        #if DEBUG
        // Accessibility UI tests cannot catch the (very short) real syncing state; this flag holds it.
        if ProcessInfo.processInfo.arguments.contains("--test-hold-sync-progress") {
            return .syncing(progress: SyncProgress(
                totalNotes: 8, syncedNotes: 3, totalTasks: 2, syncedTasks: 1,
                pendingDownloads: 0, isDownloadingFromCloud: false))
        }
        #endif
        return syncService.syncState
    }

    var body: some View {
        VStack(spacing: 24) {
            Text("Syncing your notes and tasks...")
                .font(.title2)
                .fontWeight(.semibold)
                .accessibilityAddTraits(.isHeader)

            progressContent

            if case .syncing(let progress) = state,
               progress.isDownloadingFromCloud {
                cloudDownloadMessage
            }

            if showContinueButton {
                Button("Continue in background") {
                    onContinue?()
                }
                .glassButton()
                .accessibilityLabel("Continue in background")
                .accessibilityHint("Dismisses this screen and continues syncing in the background")
            }
        }
        .padding(32)
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .task {
            try? await Task.sleep(for: Self.continueFallbackDelay)
            waitedLongEnough = true
        }
    }

    @ViewBuilder
    private var progressContent: some View {
        switch state {
        case .notStarted:
            ProgressView()
                .accessibilityLabel("Sync progress")
                .accessibilityValue("Preparing to sync")

        case .syncing(let progress):
            VStack(spacing: 12) {
                ProgressView(value: progress.fractionComplete)
                    .progressViewStyle(.linear)
                    .frame(width: 250)
                    .accessibilityLabel("Sync progress")
                    .accessibilityValue("Syncing \(progress.syncedItems) of \(progress.totalItems) items")

                Text("\(progress.syncedItems)/\(progress.totalItems)")
                    .font(.headline)
                    .monospacedDigit()
                    .accessibilityHidden(true)
            }

        case .complete:
            VStack(spacing: 8) {
                Image(systemName: "checkmark.circle.fill")
                    .font(.largeTitle)
                    .foregroundStyle(.green)
                    .accessibilityHidden(true)
                Text("Sync complete")
                    .font(.headline)
            }

        case .pendingDownloads(let count):
            VStack(spacing: 8) {
                Image(systemName: "icloud.and.arrow.down")
                    .font(.largeTitle)
                    .foregroundStyle(.blue)
                    .accessibilityHidden(true)
                Text("\(count) note\(count == 1 ? "" : "s") downloading from iCloud")
                    .font(.headline)
                Text("Notes will appear as they sync")
                    .font(.subheadline)
                    .foregroundStyle(.ncSecondary)
            }
        }
    }

    private var cloudDownloadMessage: some View {
        HStack(spacing: 8) {
            Image(systemName: "icloud.and.arrow.down")
                .foregroundStyle(.blue)
                .accessibilityHidden(true)
            Text("Downloading from iCloud - this may take some time")
                .font(.subheadline)
                .foregroundStyle(.ncSecondary)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Downloading from iCloud, this may take some time")
    }

    private var showContinueButton: Bool {
        Self.showsContinue(state: state, waitedLongEnough: waitedLongEnough)
    }

    static func showsContinue(state: SyncState, waitedLongEnough: Bool) -> Bool {
        if waitedLongEnough { return true }
        switch state {
        case .syncing(let progress) where progress.fractionComplete > 0.1:
            return true
        case .pendingDownloads:
            return true
        default:
            return false
        }
    }
}

#Preview("Syncing") {
    let service = BackgroundSyncService.shared
    return SyncProgressView(syncService: service)
}
