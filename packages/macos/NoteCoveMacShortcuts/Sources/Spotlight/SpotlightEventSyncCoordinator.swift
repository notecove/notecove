import Foundation
import NoteCoveIntents

/// Consumes the desktop's CLI SSE event stream (`GET /cli/events`) to keep the Spotlight index
/// current incrementally, between `SpotlightReconciler`'s periodic full-list passes (the
/// "periodic full-list reconciliation backstop" from the parent task's Q9 decision).
///
/// Per Plan Questions 2 (Q10/Q11):
/// - **Trash (Q11)**: trashing a note/task is the same `note.deleted`/`task.deleted` SSE event as
///   permanent deletion, so a single `.deleted` branch covers both.
/// - **Encrypted/locked SD exclusion (Q10)**: single-item note/task/folder events are checked for
///   eligibility against `GET /cli/storage-dirs` (and, only for an unlocked encrypted SD,
///   `GET /cli/settings/spotlight-index-encrypted`). `storage_dir.locked`/`storage_dir.unlocked`
///   events are delegated entirely to `SpotlightReconciler.reconcile()` rather than duplicating its
///   full-list eligibility bookkeeping here.
///
/// All index/delete operations route through the shared `SpotlightReconciler` instance (via
/// `recordIndexed`/`recordDeleted`) rather than a direct `SpotlightIndexing` reference, so the
/// reconciler's own bookkeeping never falls out of sync with what the event path has indexed —
/// otherwise a later `storage_dir.locked`-triggered `reconcile()` would have no record that an
/// event-indexed item needs deleting.
///
/// A known, accepted gap (left to the periodic reconciliation backstop): the desktop's
/// `handleRestoreNote` (undo-from-trash) does not yet emit any SSE event, only the legacy
/// Electron-renderer IPC broadcast `note:restored`. A note restored from trash will not reappear
/// in Spotlight until the next periodic `SpotlightReconciler.reconcile()` pass.
actor SpotlightEventSyncCoordinator {
    private let sseTransport: any SSETransport
    private let apiClient: CLIAPIClient
    private let reconciler: SpotlightReconciler
    private let bearerToken: String

    init(sseTransport: any SSETransport, apiClient: CLIAPIClient, reconciler: SpotlightReconciler, bearerToken: String) {
        self.sseTransport = sseTransport
        self.apiClient = apiClient
        self.reconciler = reconciler
        self.bearerToken = bearerToken
    }

    /// Opens the events stream and dispatches every frame until the stream ends or throws.
    func start() async throws {
        let stream = try await sseTransport.openEventStream(
            path: "/cli/events",
            headers: ["Authorization": "Bearer \(bearerToken)"]
        )
        for try await frame in stream {
            await handle(frame)
        }
    }

    /// Decodes one SSE frame and routes it. Unparseable JSON or an unrecognized `item.type` is a
    /// silent no-op — a single bad event shouldn't interrupt the stream, and the periodic
    /// reconciler pass corrects any drift this leaves behind.
    func handle(_ frame: SSEFrame) async {
        guard let data = frame.data.data(using: .utf8),
              let envelope = try? JSONDecoder().decode(SSEEventEnvelope.self, from: data) else {
            return
        }

        do {
            switch envelope.item.type {
            case "note":
                try await handleNote(eventType: envelope.type, id: envelope.item.id)
            case "task":
                try await handleTask(eventType: envelope.type, id: envelope.item.id)
            case "folder":
                try await handleFolder(eventType: envelope.type, id: envelope.item.id)
            case "storage_dir":
                try await reconciler.reconcile()
            default:
                break
            }
        } catch {
            // Best-effort, same reasoning as the unparseable-JSON case above.
        }
    }

    private func handleNote(eventType: String, id: String) async throws {
        if eventType.hasSuffix(".deleted") {
            try await reconciler.recordDeleted(ids: [id], type: "NoteEntity")
            return
        }
        let note = try await apiClient.getNote(id: id)
        guard try await isEligible(sdId: note.sdId) else {
            try await reconciler.recordDeleted(ids: [id], type: "NoteEntity")
            return
        }
        let entity = NoteEntity(id: note.id, title: note.title, folderId: note.folderId,
                                 storageDirectoryId: note.sdId)
        try await reconciler.recordIndexed([entity], priority: 0)
    }

    private func handleTask(eventType: String, id: String) async throws {
        if eventType.hasSuffix(".deleted") {
            try await reconciler.recordDeleted(ids: [id], type: "TaskEntity")
            return
        }
        let task = try await apiClient.getTask(id: id)
        guard try await isEligible(sdId: task.sdId) else {
            try await reconciler.recordDeleted(ids: [id], type: "TaskEntity")
            return
        }
        let entity = TaskEntity(id: task.id, title: task.title, projectId: task.projectId,
                                 stateId: task.stateId, storageDirectoryId: task.sdId)
        try await reconciler.recordIndexed([entity], priority: 0)
    }

    private func handleFolder(eventType: String, id: String) async throws {
        if eventType.hasSuffix(".deleted") {
            try await reconciler.recordDeleted(ids: [id], type: "FolderEntity")
            return
        }
        let folder = try await apiClient.getFolder(id: id)
        guard try await isEligible(sdId: folder.sdId) else {
            try await reconciler.recordDeleted(ids: [id], type: "FolderEntity")
            return
        }
        let entity = FolderEntity(id: folder.id, name: folder.name, storageDirectoryId: folder.sdId)
        try await reconciler.recordIndexed([entity], priority: 0)
    }

    private func isEligible(sdId: String) async throws -> Bool {
        let storageDirs = try await apiClient.getStorageDirs()
        guard let sd = storageDirs.first(where: { $0.id == sdId }) else { return true }
        guard sd.encrypted else { return true }
        guard !sd.locked else { return false }
        return try await apiClient.getSpotlightIndexEncryptedSetting().enabled
    }
}

/// The subset of the desktop's `NotecoveEvent` wire shape
/// (`packages/desktop/src/main/events/event-types.ts`) this coordinator needs: `type` and
/// `item.type`/`item.id`. The full envelope also carries `payload`/`timestamp`/`source`, which are
/// irrelevant here since the coordinator always re-fetches full entity state via REST rather than
/// trusting the SSE payload.
private struct SSEEventEnvelope: Decodable {
    struct Item: Decodable {
        let type: String
        let id: String
    }

    let type: String
    let item: Item
}
