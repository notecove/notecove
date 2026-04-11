import Foundation

/**
 * Reference Sync Extension for BackgroundSyncService
 *
 * Wave 1: discover and acknowledge reference CRDT files written by desktop
 * or other instances so ActivitySync sequence verification works correctly.
 *
 * References are per-item non-singleton CRDTs stored at:
 * {SD}/references/{a}/{b}/{referenceId}/logs/
 *
 * Full reference read/write UI is planned for a future wave.
 */
/// Result of syncing a reference CRDT document.
struct ReferenceSyncResult {
    let synced: Bool
    /// Vector clock mapping instanceId → {sequence, offset, file}
    let vectorClock: [String: [String: Any]]
}

extension BackgroundSyncService {

    // MARK: - syncFromActivity helper

    /// Handle a single 'reference' activity entry from syncFromActivity.
    /// Extracted to keep syncFromActivity within SwiftLint's 250-line limit.
    func handleReferenceActivityEntry(
        _ entry: ActivityEntry,
        sdId: String,
        sdURL: URL
    ) async {
        let referenceId = entry.itemId
        do {
            let result = try await syncReference(referenceId: referenceId, sdId: sdId, sdURL: sdURL)
            if result.synced {
                let instanceSeq = (result.vectorClock[entry.instanceId]?["sequence"] as? Int) ?? 0
                if instanceSeq >= entry.sequence {
                    print("[BackgroundSyncService] Reference \(referenceId) synced (seq \(instanceSeq))")
                } else {
                    triggerReferenceDownload(referenceId: referenceId, sdURL: sdURL)
                    print("[BackgroundSyncService] Reference \(referenceId) seq \(instanceSeq) < expected \(entry.sequence), polling")
                    addToPollingGroup(
                        itemId: referenceId,
                        itemType: "reference",
                        sdId: sdId,
                        expectedSequences: [entry.instanceId: entry.sequence],
                        reason: "sequence-mismatch"
                    )
                }
            } else {
                triggerReferenceDownload(referenceId: referenceId, sdURL: sdURL)
                print("[BackgroundSyncService] Reference \(referenceId) files pending, polling")
                addToPollingGroup(
                    itemId: referenceId,
                    itemType: "reference",
                    sdId: sdId,
                    expectedSequences: [entry.instanceId: entry.sequence],
                    reason: "fast-path-handoff"
                )
            }
        } catch {
            print("[BackgroundSyncService] Error syncing reference \(referenceId): \(error)")
        }
    }

    // MARK: - Core sync

    /// Acknowledge a reference's CRDT log files and return its vector clock.
    ///
    /// Checks iCloud download status, then reads vector clock via CRDTManager.
    /// Does NOT write to any database — full reference persistence is a future wave.
    func syncReference(referenceId: String, sdId: String, sdURL: URL) async throws -> ReferenceSyncResult {
        let refDir = await crdtManager.getReferenceDirectory(referenceId: referenceId, sdURL: sdURL)
        let logsDir = refDir.appendingPathComponent("logs")

        guard FileManager.default.fileExists(atPath: logsDir.path) else {
            return ReferenceSyncResult(synced: false, vectorClock: [:])
        }

        let pendingCount = iCloudFileHelper.pendingDownloadCount(in: logsDir)
        if pendingCount > 0 {
            iCloudFileHelper.startDownloadingDirectory(logsDir)
            print("[BackgroundSyncService] Reference \(referenceId) has \(pendingCount) files downloading")
            return ReferenceSyncResult(synced: false, vectorClock: [:])
        }

        guard let vectorClockJson = try await crdtManager.getReferenceVectorClock(
            referenceId: referenceId, sdURL: sdURL
        ) else {
            return ReferenceSyncResult(synced: false, vectorClock: [:])
        }

        let vectorClock = BackgroundSyncService.parseVectorClock(vectorClockJson)
        print("[BackgroundSyncService] Reference \(referenceId) synced, vc: \(vectorClock.keys.joined(separator: ", "))")
        return ReferenceSyncResult(synced: true, vectorClock: vectorClock)
    }

    // MARK: - pollingGroupTick helper

    /// Handle a single 'reference' entry from pollingGroupTick.
    /// Extracted to keep pollingGroupTick within SwiftLint's function body limit.
    func handleReferencePollingEntry(
        _ entry: [String: Any],
        itemId: String,
        sdId: String,
        sdURL: URL
    ) async {
        triggerReferenceDownload(referenceId: itemId, sdURL: sdURL)

        let expectedSeqs = entry["expectedSequences"] as? [String: Any] ?? [:]
        var wasHit = false

        do {
            let result = try await syncReference(referenceId: itemId, sdId: sdId, sdURL: sdURL)
            if result.synced {
                if expectedSeqs.isEmpty {
                    wasHit = true
                } else {
                    var allSequencesMet = true
                    for (instanceId, expectedSeqAny) in expectedSeqs {
                        let expectedSeq = (expectedSeqAny as? Int) ?? 0
                        let actualSeq = (result.vectorClock[instanceId]?["sequence"] as? Int) ?? 0
                        if actualSeq < expectedSeq {
                            allSequencesMet = false
                            break
                        }
                    }
                    wasHit = allSequencesMet
                }
            }
        } catch {
            print("[BackgroundSyncService] Polling tick error syncing reference \(itemId): \(error)")
        }

        markPolledAndCheckExit(itemId: itemId, itemType: "reference", sdId: sdId, wasHit: wasHit)
    }

    // MARK: - Private helpers

    private func triggerReferenceDownload(referenceId: String, sdURL: URL) {
        let manager = crdtManager
        Task.detached(priority: .utility) {
            let refDir = await manager.getReferenceDirectory(referenceId: referenceId, sdURL: sdURL)
            let logsDir = refDir.appendingPathComponent("logs")
            iCloudFileHelper.startDownloadingDirectory(logsDir)
        }
    }
}
