import SwiftUI

/// View showing sync progress when first loading notes from a storage directory
struct SyncProgressView: View {
    @ObservedObject var syncService: BackgroundSyncService
    var onContinue: (() -> Void)?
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
