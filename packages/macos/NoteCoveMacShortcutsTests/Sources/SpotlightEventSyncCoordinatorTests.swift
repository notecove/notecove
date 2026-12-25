import XCTest
import AppIntents
import NoteCoveIntents
@testable import NoteCoveMacShortcuts

/// Test double for `SSETransport`. Records the opened path/headers and yields a canned list of
/// frames (or throws a canned error) rather than opening a real connection.
final class FakeSSETransport: SSETransport, @unchecked Sendable {
    private(set) var openedPaths: [String] = []
    private(set) var openedHeaders: [[String: String]] = []
    var framesToYield: [SSEFrame] = []
    var errorToThrow: Error?

    func openEventStream(path: String, headers: [String: String]) async throws -> AsyncThrowingStream<SSEFrame, Error> {
        openedPaths.append(path)
        openedHeaders.append(headers)
        if let errorToThrow {
            throw errorToThrow
        }
        let frames = framesToYield
        return AsyncThrowingStream { continuation in
            for frame in frames {
                continuation.yield(frame)
            }
            continuation.finish()
        }
    }
}

/// Builds the JSON body of an `SSEFrame.data` for a `NotecoveEvent`-shaped envelope, matching
/// the desktop's `packages/desktop/src/main/events/event-types.ts` wire format. Only `type` and
/// `item` are modeled — the coordinator re-fetches full entity state via the REST endpoints
/// rather than trusting the SSE payload, so `payload`/`timestamp`/`source` are irrelevant to it.
private func eventFrame(type: String, itemType: String, itemId: String) -> SSEFrame {
    let json: [String: Any] = [
        "id": "evt-1",
        "type": type,
        "timestamp": "2026-01-01T00:00:00.000Z",
        "source": "local",
        "item": ["type": itemType, "id": itemId],
        "payload": [:],
    ]
    let data = try! JSONSerialization.data(withJSONObject: json)
    return SSEFrame(id: "evt-1", data: String(data: data, encoding: .utf8)!)
}

private func noteJSON(id: String, sdId: String = "sd1", title: String = "Note", folderId: String? = nil) -> [String: Any] {
    var d: [String: Any] = ["id": id, "title": title, "sdId": sdId,
                             "created": 1_000_000, "modified": 2_000_000,
                             "deleted": false, "pinned": false]
    if let folderId { d["folderId"] = folderId }
    return d
}

private func taskJSON(id: String, sdId: String = "sd1", title: String = "Task") -> [String: Any] {
    ["id": id, "title": title, "projectId": "proj1", "stateId": "todo", "sdId": sdId,
     "created": 1_000_000, "modified": 2_000_000]
}

private func folderJSON(id: String, sdId: String = "sd1", name: String = "Folder") -> [String: Any] {
    ["id": id, "name": name, "sdId": sdId]
}

private func storageDirsJSON(_ dirs: [(id: String, encrypted: Bool, locked: Bool)]) -> [[String: Any]] {
    dirs.map { ["id": $0.id, "name": "SD \($0.id)", "path": "/tmp/\($0.id)",
                "encrypted": $0.encrypted, "locked": $0.locked] }
}

private func settingJSON(enabled: Bool, forcedOff: Bool = false) -> [String: Any] {
    ["enabled": enabled, "forcedOff": forcedOff]
}

/// Tests for `SpotlightEventSyncCoordinator`: the SSE event consumer that keeps the Spotlight
/// index current incrementally, between the `SpotlightReconciler`'s periodic full-list passes
/// (the "periodic full-list reconciliation backstop" from the parent task's Q9 decision).
///
/// Per Plan Questions 2 (Q10/Q11):
/// - **Trash (Q11)**: trashing a note/task is the same `note.deleted`/`task.deleted` SSE event as
///   permanent deletion — `GET /cli/notes`/`GET /cli/tasks` already exclude trashed items
///   server-side, and the desktop's delete handlers (`note-handlers.ts`/`task-handlers.ts`) emit
///   exactly one event type for both soft (trash) and hard delete. So a single `.deleted` test
///   case covers both.
/// - **Encrypted/locked SD exclusion (Q10)**: a `storage_dir.locked` event must de-index
///   everything for that SD immediately; a `storage_dir.unlocked` event must re-index it only if
///   `GET /cli/settings/spotlight-index-encrypted` reports `enabled: true`. Rather than duplicate
///   `SpotlightReconciler`'s full-list eligibility bookkeeping, the coordinator delegates
///   `storage_dir.*` events to a full `SpotlightReconciler.reconcile()` pass — already tested in
///   `SpotlightReconcilerTests` — so these tests only need to confirm that delegation happens.
///
/// Single-item note/task/folder events route their index/delete calls through the *same*
/// `SpotlightReconciler` instance (via `recordIndexed`/`recordDeleted`, not `SpotlightIndexing`
/// directly) so that the reconciler's own `indexedIdsByType` bookkeeping never falls out of sync
/// with what the event path has actually indexed — otherwise a later `storage_dir.locked`-
/// triggered `reconcile()` would have no record that an event-indexed item needs deleting.
///
/// A known, accepted gap (not tested here, left to the periodic reconciliation backstop): the
/// desktop's `handleRestoreNote` (undo-from-trash) does not yet emit any SSE event, only the
/// legacy Electron-renderer IPC broadcast `note:restored`. A note restored from trash will not
/// reappear in Spotlight until the next periodic `SpotlightReconciler.reconcile()` pass.
final class SpotlightEventSyncCoordinatorTests: XCTestCase {
    private func setup(storageDirs: [(id: String, encrypted: Bool, locked: Bool)] = [(id: "sd1", encrypted: false, locked: false)]) -> (
        coordinator: SpotlightEventSyncCoordinator,
        transport: MockHTTPTransport,
        sseTransport: FakeSSETransport,
        indexing: FakeSpotlightIndexing
    ) {
        let transport = MockHTTPTransport(json: storageDirsJSON(storageDirs))
        let apiClient = CLIAPIClient(transport: transport, bearerToken: "test-token")
        let indexing = FakeSpotlightIndexing()
        let reconciler = SpotlightReconciler(apiClient: apiClient, spotlightIndexing: indexing)
        let sseTransport = FakeSSETransport()
        let coordinator = SpotlightEventSyncCoordinator(
            sseTransport: sseTransport,
            apiClient: apiClient,
            reconciler: reconciler,
            bearerToken: "test-token"
        )
        return (coordinator, transport, sseTransport, indexing)
    }

    // MARK: - note.created / note.modified

    func test_noteCreated_fetchesAndIndexesTheNote() async throws {
        let (coordinator, transport, _, indexing) = setup()
        transport.enqueue(json: noteJSON(id: "n1", title: "Hello"))
        transport.enqueue(json: storageDirsJSON([(id: "sd1", encrypted: false, locked: false)]))

        await coordinator.handle(eventFrame(type: "note.created", itemType: "note", itemId: "n1"))

        XCTAssertEqual(indexing.indexCalls.last?.identifiers, ["n1"])
        XCTAssertEqual(indexing.indexCalls.last?.entityType, "NoteEntity")
        XCTAssertEqual(transport.requests.map(\.path), ["/cli/notes/n1?format=markdown", "/cli/storage-dirs"])
    }

    func test_noteModified_refetchesAndReindexesTheNote() async throws {
        let (coordinator, transport, _, indexing) = setup()
        transport.enqueue(json: noteJSON(id: "n1", title: "Updated title"))
        transport.enqueue(json: storageDirsJSON([(id: "sd1", encrypted: false, locked: false)]))

        await coordinator.handle(eventFrame(type: "note.modified", itemType: "note", itemId: "n1"))

        XCTAssertEqual(indexing.indexCalls.last?.identifiers, ["n1"])
    }

    func test_noteCreated_inLockedEncryptedSD_isNotIndexed() async throws {
        let (coordinator, transport, _, indexing) = setup()
        transport.enqueue(json: noteJSON(id: "n1", sdId: "encSd"))
        transport.enqueue(json: storageDirsJSON([(id: "encSd", encrypted: true, locked: true)]))

        await coordinator.handle(eventFrame(type: "note.created", itemType: "note", itemId: "n1"))

        XCTAssertTrue(indexing.indexCalls.isEmpty)
        XCTAssertEqual(indexing.deleteCalls.last?.identifiers, ["n1"])
        XCTAssertEqual(indexing.deleteCalls.last?.type, "NoteEntity")
    }

    func test_noteCreated_inUnlockedEncryptedSD_indexedOnlyWhenOptInEnabled() async throws {
        let (coordinator, transport, _, indexing) = setup()
        transport.enqueue(json: noteJSON(id: "n1", sdId: "encSd"))
        transport.enqueue(json: storageDirsJSON([(id: "encSd", encrypted: true, locked: false)]))
        transport.enqueue(json: settingJSON(enabled: true))

        await coordinator.handle(eventFrame(type: "note.created", itemType: "note", itemId: "n1"))

        XCTAssertEqual(indexing.indexCalls.last?.identifiers, ["n1"])
        XCTAssertEqual(transport.requests.map(\.path),
                       ["/cli/notes/n1?format=markdown", "/cli/storage-dirs", "/cli/settings/spotlight-index-encrypted"])
    }

    func test_noteCreated_inUnlockedEncryptedSD_notIndexedWhenOptInDisabled() async throws {
        let (coordinator, transport, _, indexing) = setup()
        transport.enqueue(json: noteJSON(id: "n1", sdId: "encSd"))
        transport.enqueue(json: storageDirsJSON([(id: "encSd", encrypted: true, locked: false)]))
        transport.enqueue(json: settingJSON(enabled: false))

        await coordinator.handle(eventFrame(type: "note.created", itemType: "note", itemId: "n1"))

        XCTAssertTrue(indexing.indexCalls.isEmpty)
        XCTAssertEqual(indexing.deleteCalls.last?.identifiers, ["n1"])
    }

    // MARK: - note.deleted (also covers trash, per Q11 — see class doc comment)

    func test_noteDeleted_deletesTheIdentifierWithoutFetching() async throws {
        let (coordinator, transport, _, indexing) = setup()

        await coordinator.handle(eventFrame(type: "note.deleted", itemType: "note", itemId: "n1"))

        XCTAssertEqual(indexing.deleteCalls.last?.identifiers, ["n1"])
        XCTAssertEqual(indexing.deleteCalls.last?.type, "NoteEntity")
        XCTAssertTrue(transport.requests.isEmpty, "a delete event carries enough info in item.id; no CLI call is needed")
    }

    // MARK: - task.created / task.deleted

    func test_taskCreated_fetchesAndIndexesTheTask() async throws {
        let (coordinator, transport, _, indexing) = setup()
        transport.enqueue(json: taskJSON(id: "t1"))
        transport.enqueue(json: storageDirsJSON([(id: "sd1", encrypted: false, locked: false)]))

        await coordinator.handle(eventFrame(type: "task.created", itemType: "task", itemId: "t1"))

        XCTAssertEqual(indexing.indexCalls.last?.identifiers, ["t1"])
        XCTAssertEqual(indexing.indexCalls.last?.entityType, "TaskEntity")
        XCTAssertEqual(transport.requests.first?.path, "/cli/tasks/t1?format=markdown")
    }

    func test_taskDeleted_deletesTheIdentifierWithoutFetching() async throws {
        let (coordinator, transport, _, indexing) = setup()

        await coordinator.handle(eventFrame(type: "task.deleted", itemType: "task", itemId: "t1"))

        XCTAssertEqual(indexing.deleteCalls.last?.identifiers, ["t1"])
        XCTAssertEqual(indexing.deleteCalls.last?.type, "TaskEntity")
        XCTAssertTrue(transport.requests.isEmpty)
    }

    // MARK: - folder.created / folder.renamed / folder.deleted

    func test_folderCreated_fetchesAndIndexesTheFolder() async throws {
        let (coordinator, transport, _, indexing) = setup()
        transport.enqueue(json: folderJSON(id: "f1", name: "Projects"))
        transport.enqueue(json: storageDirsJSON([(id: "sd1", encrypted: false, locked: false)]))

        await coordinator.handle(eventFrame(type: "folder.created", itemType: "folder", itemId: "f1"))

        XCTAssertEqual(indexing.indexCalls.last?.identifiers, ["f1"])
        XCTAssertEqual(indexing.indexCalls.last?.entityType, "FolderEntity")
        XCTAssertEqual(transport.requests.first?.path, "/cli/folders/f1")
    }

    func test_folderRenamed_refetchesAndReindexesTheFolder() async throws {
        let (coordinator, transport, _, indexing) = setup()
        transport.enqueue(json: folderJSON(id: "f1", name: "Renamed"))
        transport.enqueue(json: storageDirsJSON([(id: "sd1", encrypted: false, locked: false)]))

        await coordinator.handle(eventFrame(type: "folder.renamed", itemType: "folder", itemId: "f1"))

        XCTAssertEqual(indexing.indexCalls.last?.identifiers, ["f1"])
    }

    func test_folderDeleted_deletesTheIdentifierWithoutFetching() async throws {
        let (coordinator, transport, _, indexing) = setup()

        await coordinator.handle(eventFrame(type: "folder.deleted", itemType: "folder", itemId: "f1"))

        XCTAssertEqual(indexing.deleteCalls.last?.identifiers, ["f1"])
        XCTAssertEqual(indexing.deleteCalls.last?.type, "FolderEntity")
        XCTAssertTrue(transport.requests.isEmpty)
    }

    // MARK: - storage_dir.locked / storage_dir.unlocked (delegates to SpotlightReconciler)

    func test_storageDirLocked_deindexesThatSDsContentImmediately() async throws {
        let (coordinator, transport, _, indexing) = setup()

        // Prime the shared reconciler's bookkeeping with one already-indexed note in sd1, via
        // the same event path a real note.created would take (simulating a note that was
        // indexed while the SD was still unlocked).
        transport.enqueue(json: noteJSON(id: "n1", sdId: "sd1"))
        transport.enqueue(json: storageDirsJSON([(id: "sd1", encrypted: true, locked: false)]))
        transport.enqueue(json: settingJSON(enabled: true))
        await coordinator.handle(eventFrame(type: "note.created", itemType: "note", itemId: "n1"))
        XCTAssertEqual(indexing.indexCalls.last?.identifiers, ["n1"])

        // Now sd1 reports locked; the storage_dir.locked event should trigger a fresh reconcile
        // that de-indexes n1.
        transport.enqueue(json: storageDirsJSON([(id: "sd1", encrypted: true, locked: true)]))
        transport.enqueue(json: settingJSON(enabled: true))
        transport.enqueue(json: ["notes": []])
        transport.enqueue(json: [] as [[String: Any]])
        transport.enqueue(json: ["folders": []])

        await coordinator.handle(eventFrame(type: "storage_dir.locked", itemType: "storage_dir", itemId: "sd1"))

        XCTAssertEqual(indexing.deleteCalls.last?.identifiers, ["n1"])
        XCTAssertEqual(indexing.deleteCalls.last?.type, "NoteEntity")
    }

    func test_storageDirUnlocked_reindexesOnlyWhenOptInEnabled() async throws {
        let (coordinator, transport, _, indexing) = setup()

        transport.enqueue(json: storageDirsJSON([(id: "sd1", encrypted: true, locked: false)]))
        transport.enqueue(json: settingJSON(enabled: true))
        transport.enqueue(json: ["notes": [noteJSON(id: "n1", sdId: "sd1")]])
        transport.enqueue(json: [] as [[String: Any]])
        transport.enqueue(json: ["folders": []])

        await coordinator.handle(eventFrame(type: "storage_dir.unlocked", itemType: "storage_dir", itemId: "sd1"))

        XCTAssertEqual(indexing.indexCalls.last?.identifiers, ["n1"])
    }

    // MARK: - start() / SSE consumption loop

    func test_start_opensTheEventsStreamWithBearerAuth() async throws {
        let (coordinator, _, sseTransport, _) = setup()
        sseTransport.framesToYield = []

        try await coordinator.start()

        XCTAssertEqual(sseTransport.openedPaths, ["/cli/events"])
        XCTAssertEqual(sseTransport.openedHeaders.last?["Authorization"], "Bearer test-token")
    }

    func test_start_dispatchesEachFrameFromTheStream() async throws {
        let (coordinator, transport, sseTransport, indexing) = setup()
        transport.enqueue(json: noteJSON(id: "n1"))
        transport.enqueue(json: storageDirsJSON([(id: "sd1", encrypted: false, locked: false)]))
        sseTransport.framesToYield = [eventFrame(type: "note.created", itemType: "note", itemId: "n1")]

        try await coordinator.start()

        XCTAssertEqual(indexing.indexCalls.last?.identifiers, ["n1"])
    }

    // MARK: - malformed / unrecognized frames

    func test_handle_ignoresAFrameWithUnparseableJSON() async throws {
        let (coordinator, transport, _, indexing) = setup()

        await coordinator.handle(SSEFrame(id: "bad", data: "not json"))

        XCTAssertTrue(indexing.indexCalls.isEmpty)
        XCTAssertTrue(indexing.deleteCalls.isEmpty)
        XCTAssertTrue(transport.requests.isEmpty)
    }

    func test_handle_ignoresAnEventForAnUnknownItemType() async throws {
        let (coordinator, transport, _, indexing) = setup()

        await coordinator.handle(eventFrame(type: "project.created", itemType: "project", itemId: "p1"))

        XCTAssertTrue(indexing.indexCalls.isEmpty)
        XCTAssertTrue(indexing.deleteCalls.isEmpty)
        XCTAssertTrue(transport.requests.isEmpty)
    }
}
