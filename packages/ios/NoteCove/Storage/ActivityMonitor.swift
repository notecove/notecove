/**
 * Activity Monitor
 *
 * Polls the activity directory every 3 seconds to detect changes from other instances.
 * When changes are detected, triggers a callback to sync the affected notes.
 *
 * Lifecycle:
 * - Starts polling when app enters foreground
 * - Stops polling when app enters background
 * - Performs immediate check when resuming
 */

import Foundation
import Combine
import UIKit

@MainActor
class ActivityMonitor: ObservableObject {
    static let shared = ActivityMonitor()

    private var pollingTimer: Timer?
    private var activitySync: ActivitySync?
    private var cancellables = Set<AnyCancellable>()

    /// Polling interval in seconds
    let pollingInterval: TimeInterval = 10.0

    /// Callback when notes are detected as changed from other instances
    /// Receives activity entries with noteId, instanceId, and sequence for retry logic
    var onActivityDetected: (([ActivityEntry]) -> Void)?

    /// Whether the monitor is currently polling
    @Published private(set) var isPolling = false

    private init() {
        setupLifecycleObservers()
    }

    private func setupLifecycleObservers() {
        NotificationCenter.default.publisher(for: UIApplication.willResignActiveNotification)
            .sink { [weak self] _ in
                Task { @MainActor in
                    self?.stopPolling()
                }
            }
            .store(in: &cancellables)

        NotificationCenter.default.publisher(for: UIApplication.didBecomeActiveNotification)
            .sink { [weak self] _ in
                Task { @MainActor in
                    self?.startPolling()
                }
            }
            .store(in: &cancellables)
    }

    /// Configure the monitor with storage directory info
    /// - Parameters:
    ///   - activityDir: Path to the activity directory
    ///   - ownInstanceId: This instance's ID (to filter out own logs)
    ///   - ownProfileId: This user's profile ID (to filter out own logs)
    func configure(activityDir: URL, ownInstanceId: String, ownProfileId: String) {
        activitySync = ActivitySync(
            activityDir: activityDir,
            ownInstanceId: ownInstanceId,
            ownProfileId: ownProfileId
        )
        print("[ActivityMonitor] Configured with activityDir=\(activityDir.path)")
    }

    /// Start polling for activity changes
    func startPolling() {
        guard activitySync != nil else {
            print("[ActivityMonitor] Not configured, skipping start")
            return
        }

        // Don't start if already polling
        guard !isPolling else {
            return
        }

        stopPolling() // Clean up any existing timer

        // Immediate check on start
        Task { @MainActor [weak self] in
            await self?.checkForChanges()
        }

        // Start periodic polling
        pollingTimer = Timer.scheduledTimer(withTimeInterval: pollingInterval, repeats: true) { [weak self] _ in
            Task { @MainActor [weak self] in
                await self?.checkForChanges()
            }
        }

        isPolling = true
        print("[ActivityMonitor] Started polling (interval: \(pollingInterval)s)")
    }

    /// Stop polling
    func stopPolling() {
        pollingTimer?.invalidate()
        pollingTimer = nil

        if isPolling {
            print("[ActivityMonitor] Stopped polling")
        }
        isPolling = false
    }

    /// Check for changes from other instances
    private func checkForChanges() async {
        guard let activitySync = activitySync else { return }

        let entries = await activitySync.syncFromOtherInstances()

        if !entries.isEmpty {
            let itemIds = Set(entries.map { $0.itemId })
            print("[ActivityMonitor] Detected changes in \(itemIds.count) items from \(entries.count) entries")
            onActivityDetected?(entries)
        }
    }

    /// Force an immediate check (useful after SD selection changes)
    func forceCheck() {
        Task { @MainActor [weak self] in
            await self?.checkForChanges()
        }
    }

    /// Reset state (useful when switching SDs)
    func reset() {
        stopPolling()
        let sync = activitySync
        activitySync = nil
        Task { @MainActor in
            await sync?.resetWatermarks()
        }
        print("[ActivityMonitor] Reset")
    }
}
