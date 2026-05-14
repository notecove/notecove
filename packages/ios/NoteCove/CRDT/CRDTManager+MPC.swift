import Foundation
import JavaScriptCore

// MARK: - MPC Note Update Operations

extension CRDTManager {

    /// Apply a Yjs update received from a nearby peer via MPC, in-memory only.
    ///
    /// Unlike saveNoteUpdate, this intentionally does NOT write a CRDT log file.
    /// MPC updates keep the in-memory Y.Doc current and update DB metadata; the
    /// persistent CRDT log is owned by the SD (iCloud/local) sync path.
    func applyNoteUpdateFromMPC(noteId: String, updateBase64: String, sdId: String, sdURL: URL) async throws {
        guard isInitialized, let bridge = bridge else {
            throw CRDTError.bridgeNotInitialized
        }

        // Open the note in bridge (no-op if already open)
        bridge.invokeMethod("createNote", withArguments: [noteId])

        // Apply the peer update in-memory — no log file written
        bridge.invokeMethod("applyUpdate", withArguments: [noteId, updateBase64])
        if let exception = jsContext?.exception {
            let message = exception.toString() ?? "applyUpdate failed"
            jsContext?.exception = nil
            throw CRDTError.javaScriptError(message)
        }

        // Extract metadata to update the local DB record, using our sdId
        let metaResult = bridge.invokeMethod("extractNoteMetadata", withArguments: [noteId])
        if jsContext?.exception != nil { jsContext?.exception = nil }

        let now = Int64(Date().timeIntervalSince1970 * 1000)
        let record: NoteRecord

        if let dict = metaResult?.toDictionary() as? [String: Any],
           let id = dict["id"] as? String,
           let title = dict["title"] as? String,
           let preview = dict["preview"] as? String,
           let created = dict["created"] as? Double,
           let modified = dict["modified"] as? Double,
           let deleted = dict["deleted"] as? Bool,
           let pinned = dict["pinned"] as? Bool {
            let folderId = dict["folderId"] as? String
            let headingsJson = extractHeadingsJson(noteId: noteId)
            record = NoteRecord(
                id: id,
                title: title,
                sdId: sdId,
                folderId: folderId,
                created: Int64(created),
                modified: Int64(modified),
                deleted: deleted,
                pinned: pinned,
                contentPreview: preview,
                contentText: preview,
                headingsJson: headingsJson
            )
        } else {
            // Metadata absent: store a minimal record so the note is visible in the DB
            record = NoteRecord(
                id: noteId, title: "", sdId: sdId, folderId: nil,
                created: now, modified: now, deleted: false, pinned: false,
                contentPreview: "", contentText: "", headingsJson: nil
            )
        }

        try await MainActor.run { try DatabaseManager.shared.upsertNote(record) }

        // Create note directory structure if it doesn't exist. MPC never writes .crdtlog files
        // (single-writer invariant), but loadNoteStateForEditor requires the directory to exist.
        let noteDir = getNoteDirectory(noteId: noteId, sdURL: sdURL)
        if !FileManager.default.fileExists(atPath: noteDir.path) {
            try? FileManager.default.createDirectory(
                at: noteDir.appendingPathComponent("logs"),
                withIntermediateDirectories: true
            )
            saveNoteSnapshot(noteId: noteId, sdId: sdId)
        }

        print("[CRDTManager] applyNoteUpdateFromMPC: applied in-memory for \(noteId)")
    }
}
