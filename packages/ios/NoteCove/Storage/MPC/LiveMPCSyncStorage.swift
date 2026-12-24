import Foundation

// MARK: - LiveMPCSyncStorage

/// Concrete MPCSyncStorage implementation backed by CRDTManager and DeletionLogger.
final class LiveMPCSyncStorage: MPCSyncStorage {

    private let crdtManager: CRDTManager
    private let profileId: String
    private let instanceId: String
    let sdId: String
    let sdURL: URL

    init(profileId: String, instanceId: String, sdId: String, sdURL: URL) {
        self.crdtManager = CRDTManager.shared
        self.profileId = profileId
        self.instanceId = instanceId
        self.sdId = sdId
        self.sdURL = sdURL
    }

    // MARK: - MPCSyncStorage

    var myActivityWatermarks: [ActivityWatermark] {
        // TODO(Step 1.4): read from ActivityLogTracker
        return []
    }

    var pollingGroupItems: [ItemRef] {
        // TODO(Step 1.4): read from PollingGroupManager
        return []
    }

    func candidateItems(forPeerWatermarks _: [ActivityWatermark]) -> [ItemRef] {
        // TODO(Step 1.4): compute from peer watermarks vs. our activity log
        return []
    }

    func encodeDiff(for item: ItemRef, remoteStateVector: Data) -> Data? {
        guard item.itemType == "note" else { return nil }
        // TODO(Step 1.4): open note, compute diff via getStateDiff bridge call
        return nil
    }

    func applyMPCUpdate(_ data: Data, for item: ItemRef) {
        guard item.itemType == "note" else { return }
        let noteId = item.itemId
        let updateBase64 = data.base64EncodedString()
        let capturedSdId = sdId
        let capturedSdURL = sdURL
        Task { @MainActor [weak self] in
            guard self != nil else { return }
            do {
                try await CRDTManager.shared.applyNoteUpdateFromMPC(
                    noteId: noteId,
                    updateBase64: updateBase64,
                    sdId: capturedSdId,
                    sdURL: capturedSdURL
                )
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
            } catch {
                print("[LiveMPCSyncStorage] applyMPCUpdate failed for \(noteId): \(error)")
            }
        }
    }

    var allDeletions: [MPCDeletionEntry] {
        DeletionLogger.shared.readAllDeletions().map { entry in
            MPCDeletionEntry(
                itemType: entry.itemType,
                itemId: entry.itemId,
                profileId: profileId,
                instanceId: instanceId,
                timestamp: entry.timestamp,
                vectorClock: entry.vectorClock
            )
        }
    }

    func applyDeletions(_ entries: [MPCDeletionEntry]) {
        for entry in entries {
            guard entry.itemType == "note" else { continue }
            DeletionLogger.shared.recordDeletion(
                itemType: entry.itemType,
                itemId: entry.itemId,
                timestamp: entry.timestamp,
                vectorClock: entry.vectorClock
            )
        }
        Task { @MainActor in
            let db = DatabaseManager.shared
            for entry in entries {
                guard entry.itemType == "note" else { continue }
                guard var note = try? db.fetchNote(id: entry.itemId) else { continue }
                note.deleted = true
                note.pinned = false
                note.modified = Int64(Date().timeIntervalSince1970 * 1000)
                try? db.upsertNote(note)
            }
            NotificationCenter.default.post(name: .notesDidChange, object: nil)
        }
    }
}
