import XCTest
import JavaScriptCore
@testable import NoteCove

// MARK: - LiveApplyTestStorage

/// Hybrid storage for E2E tests: mock sending side, real LiveMPCSyncStorage receiving side.
/// candidateItems/encodeDiff are controllable; applyMPCUpdate/applyDeletions delegate to live
/// storage and also record what was received so tests can assert on the data flow.
@MainActor
final class LiveApplyTestStorage: MPCSyncStorage {
    var myActivityWatermarks: [ActivityWatermark] = []
    var pollingGroupItemsResult: [ItemRef] = []
    var candidateItemsResult: [ItemRef] = []
    var diffDataResult: [ItemRef: Data] = [:]
    var allDeletionsResult: [MPCDeletionEntry] = []

    private(set) var receivedUpdates: [(data: Data, item: ItemRef)] = []
    private(set) var receivedDeletions: [MPCDeletionEntry] = []

    private let live: LiveMPCSyncStorage

    init(live: LiveMPCSyncStorage) {
        self.live = live
    }

    var pollingGroupItems: [ItemRef] { pollingGroupItemsResult }
    var allDeletions: [MPCDeletionEntry] { allDeletionsResult }

    func candidateItems(forPeerWatermarks _: [ActivityWatermark]) -> [ItemRef] {
        candidateItemsResult
    }

    func encodeDiff(for item: ItemRef, remoteStateVector _: Data) -> Data? {
        diffDataResult[item]
    }

    func applyMPCUpdate(_ data: Data, for item: ItemRef) {
        receivedUpdates.append((data: data, item: item))
        live.applyMPCUpdate(data, for: item)
    }

    func applyDeletions(_ entries: [MPCDeletionEntry]) {
        receivedDeletions.append(contentsOf: entries)
        live.applyDeletions(entries)
    }
}

// MARK: - MPCSyncE2ETests

/// End-to-end tests: two MPCSyncEngines communicate via MockMPCTransport but the
/// receiving side uses a real LiveMPCSyncStorage, verifying that CRDT data and
/// deletions are actually persisted to the Y.Doc and database.
@MainActor
final class MPCSyncE2ETests: XCTestCase {

    var tempSD: URL!
    var sdId: String!
    var liveStorage: LiveMPCSyncStorage!
    var dbURL: URL!

    override func setUp() async throws {
        try await super.setUp()

        dbURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("mpc-e2e-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: dbURL)

        tempSD = FileManager.default.temporaryDirectory
            .appendingPathComponent("mpc-e2e-sd-\(UUID().uuidString)")
        for sub in ["notes", "activity"] {
            try FileManager.default.createDirectory(
                at: tempSD.appendingPathComponent(sub), withIntermediateDirectories: true)
        }

        sdId = "e2e-sd-\(UUID().uuidString.prefix(8))"
        try sdId.write(to: tempSD.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)
        StorageDirectoryManager.shared.setTestDirectory(url: tempSD, id: sdId)

        await CRDTManager.shared.clearCache()
        try await CRDTManager.shared.initialize()

        liveStorage = LiveMPCSyncStorage(
            profileId: "local-profile",
            instanceId: "local-instance",
            sdId: sdId,
            sdURL: tempSD
        )
    }

    override func tearDown() async throws {
        await CRDTManager.shared.clearCache()
        try? FileManager.default.removeItem(at: tempSD)
        if let db = dbURL {
            try? FileManager.default.removeItem(at: db)
            try? FileManager.default.removeItem(at: URL(fileURLWithPath: db.path + "-shm"))
            try? FileManager.default.removeItem(at: URL(fileURLWithPath: db.path + "-wal"))
        }
        StorageDirectoryManager.shared.clearTestDirectory()
        liveStorage = nil
        dbURL = nil
        try await super.tearDown()
    }

    // MARK: - CRDT exchange

    func testFullProtocolDeliversCRDTBytesToStorage() async throws {
        let noteId = UUID().uuidString

        // Build peer note bytes using an isolated CRDTManager (simulates remote device)
        let peerManager = CRDTManager()
        try await peerManager.initialize()
        let peerBridge = peerManager.getBridge()!
        peerBridge.invokeMethod("createNote", withArguments: [noteId])
        let now = Int(Date().timeIntervalSince1970 * 1000)
        peerBridge.invokeMethod("initializeNote", withArguments: [noteId, [
            "id": noteId, "sdId": "peer-sd-id",
            "folderId": NSNull(), "created": now, "modified": now,
        ] as [String: Any]])
        guard let stateResult = peerBridge.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = stateResult.toString(),
              let peerData = Data(base64Encoded: stateBase64) else {
            XCTFail("Could not build peer note state"); return
        }
        peerBridge.invokeMethod("closeNote", withArguments: [noteId])

        // Engine A (peer): mock storage that can serve noteId
        let transportA = MockMPCTransport()
        let storageA = MockMPCSyncStorage(instanceId: "peer-instance", profileId: "shared-profile")
        let noteItem = ItemRef(itemType: "note", itemId: noteId)
        storageA.diffDataResult = [noteItem: peerData]

        // Engine B (local): hybrid storage — B wants noteId, applies via real LiveMPCSyncStorage
        let transportB = MockMPCTransport()
        let storageB = LiveApplyTestStorage(live: liveStorage)
        storageB.candidateItemsResult = [noteItem]

        let engineA = MPCSyncEngine(transport: transportA, storage: storageA,
                                    instanceId: "peer-instance", profileId: "shared-profile")
        let engineB = MPCSyncEngine(transport: transportB, storage: storageB,
                                    instanceId: "local-instance", profileId: "shared-profile")

        runFullProtocol(engineA: engineA, transportA: transportA,
                        engineB: engineB, transportB: transportB)

        XCTAssertEqual(engineA.state, .done, "Engine A must reach done")
        XCTAssertEqual(engineB.state, .done, "Engine B must reach done")

        // Verify the engine delivered the correct bytes to B's storage
        XCTAssertEqual(storageB.receivedUpdates.count, 1, "B should receive exactly one update")
        XCTAssertEqual(storageB.receivedUpdates.first?.item, noteItem, "Received item should be noteItem")
        XCTAssertEqual(storageB.receivedUpdates.first?.data, peerData, "Received bytes should match peer state")

        // Apply the bytes directly (no background Task → no race with BackgroundSyncService) and
        // immediately verify the DB record to confirm CRDT application correctness end-to-end.
        guard let received = storageB.receivedUpdates.first, received.item.itemType == "note" else {
            XCTFail("No update received"); return
        }
        try await CRDTManager.shared.applyNoteUpdateFromMPC(
            noteId: received.item.itemId,
            updateBase64: received.data.base64EncodedString(),
            sdId: sdId,
            sdURL: tempSD
        )
        let dbRecord = try DatabaseManager.shared.fetchNote(id: noteId)
        XCTAssertNotNil(dbRecord, "DB record should exist after applying received bytes")
        XCTAssertEqual(dbRecord?.sdId, sdId, "DB record should carry local sdId")
        XCTAssertEqual(dbRecord?.deleted, false, "Received note must not be marked deleted")
    }

    // MARK: - Deletion exchange

    func testFullProtocolAppliesDeletionToLocalDB() async throws {
        let noteId = UUID().uuidString

        // Pre-insert a live note in the local DB (what would be deleted)
        let record = NoteRecord(
            id: noteId, title: "Will Be Deleted", sdId: sdId, folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false, pinned: false,
            contentPreview: "preview", contentText: "preview",
            headingsJson: nil
        )
        try DatabaseManager.shared.upsertNote(record)

        // Engine A (peer): has a deletion entry for noteId
        let transportA = MockMPCTransport()
        let storageA = MockMPCSyncStorage(instanceId: "peer-instance", profileId: "shared-profile")
        storageA.allDeletionsResult = [MPCDeletionEntry(
            itemType: "note", itemId: noteId,
            profileId: "shared-profile", instanceId: "peer-instance",
            timestamp: Int64(Date().timeIntervalSince1970 * 1000),
            vectorClock: [:]
        )]

        // Engine B (local): hybrid, delegates deletion to real LiveMPCSyncStorage
        let transportB = MockMPCTransport()
        let storageB = LiveApplyTestStorage(live: liveStorage)

        let engineA = MPCSyncEngine(transport: transportA, storage: storageA,
                                    instanceId: "peer-instance", profileId: "shared-profile")
        let engineB = MPCSyncEngine(transport: transportB, storage: storageB,
                                    instanceId: "local-instance", profileId: "shared-profile")

        runFullProtocol(engineA: engineA, transportA: transportA,
                        engineB: engineB, transportB: transportB)

        XCTAssertEqual(engineA.state, .done)
        XCTAssertEqual(engineB.state, .done)

        // Verify the deletion was delivered to B's storage
        XCTAssertEqual(storageB.receivedDeletions.count, 1, "B should receive exactly one deletion")
        XCTAssertEqual(storageB.receivedDeletions.first?.itemId, noteId, "Deletion should target our noteId")

        // Wait for background Task in applyDeletions to complete
        try await Task.sleep(nanoseconds: 400_000_000)

        let updated = try DatabaseManager.shared.fetchNote(id: noteId)
        XCTAssertEqual(updated?.deleted, true, "Note should be marked deleted after protocol")
    }

    // MARK: - Helpers

    private func runFullProtocol(engineA: MPCSyncEngine, transportA: MockMPCTransport,
                                  engineB: MPCSyncEngine, transportB: MockMPCTransport) {
        func route(_ from: MockMPCTransport, to engine: MPCSyncEngine) {
            let msgs = from.sentMessages
            from.sentMessages = []
            for msg in msgs { engine.transport(engine.transport, didReceiveMessage: msg) }
        }

        try? engineA.start()
        try? engineB.start()
        route(transportA, to: engineB)   // A's handshake → B
        route(transportB, to: engineA)   // B's handshake + watermarks → A
        route(transportA, to: engineB)   // A's watermarks + stateVectorRequest → B
        route(transportB, to: engineA)   // B's stateVectorRequest + crdtData + deletionData + syncComplete → A
        route(transportA, to: engineB)   // A's crdtData + deletionData + syncComplete → B
    }
}
