import XCTest
@testable import NoteCove

// MARK: - MockMPCSyncStorage

@MainActor
final class MockMPCSyncStorage: MPCSyncStorage {
    let instanceId: String
    let profileId: String

    var myActivityWatermarks: [ActivityWatermark] = []
    var pollingGroupItemsResult: [ItemRef] = []
    var candidateItemsResult: [ItemRef] = []
    var diffDataResult: [ItemRef: Data] = [:]
    var allDeletionsResult: [MPCDeletionEntry] = []

    private(set) var appliedUpdates: [(data: Data, item: ItemRef)] = []
    private(set) var appliedDeletions: [MPCDeletionEntry] = []

    init(instanceId: String = "inst-local", profileId: String = "prof-1") {
        self.instanceId = instanceId
        self.profileId = profileId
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
        appliedUpdates.append((data: data, item: item))
    }

    func applyDeletions(_ entries: [MPCDeletionEntry]) {
        appliedDeletions.append(contentsOf: entries)
    }
}

// MARK: - Engine session tests

@MainActor
final class MPCSyncEngineTests: XCTestCase {

    var transport: MockMPCTransport!
    var storage: MockMPCSyncStorage!
    var engine: MPCSyncEngine!

    override func setUp() async throws {
        try await super.setUp()
        transport = MockMPCTransport()
        storage = MockMPCSyncStorage()
        engine = MPCSyncEngine(transport: transport, storage: storage, instanceId: "inst-local", profileId: "prof-1")
    }

    // MARK: start()

    func testStartSendsHandshake() throws {
        try engine.start()
        XCTAssertEqual(transport.sentMessages.count, 1)
        if case .handshake(let id, let prof, let ver) = transport.sentMessages[0] {
            XCTAssertEqual(id, "inst-local")
            XCTAssertEqual(prof, "prof-1")
            XCTAssertEqual(ver, 1)
        } else {
            XCTFail("Expected handshake as first message")
        }
    }

    func testStartSetsState() throws {
        try engine.start()
        XCTAssertEqual(engine.state, .awaitingHandshake)
    }

    // MARK: Handshake received

    func testReceivingHandshakeTransitionsToAwaitingWatermarks() throws {
        try engine.start()
        transport.simulateReceive(.handshake(instanceId: "inst-peer", profileId: "prof-1", protocolVersion: 1))
        XCTAssertEqual(engine.state, .awaitingWatermarks)
    }

    func testReceivingHandshakeSendsOurWatermarks() throws {
        try engine.start()
        transport.sentMessages = []
        storage.myActivityWatermarks = [ActivityWatermark(filename: "p.i.100.log", lineCount: 42)]

        transport.simulateReceive(.handshake(instanceId: "inst-peer", profileId: "prof-1", protocolVersion: 1))

        let wm = transport.sentMessages.first {
            if case .watermarks = $0 { return true }; return false
        }
        XCTAssertNotNil(wm, "Should send our watermarks after receiving peer handshake")
        if case .watermarks(let marks) = wm! {
            XCTAssertEqual(marks, [ActivityWatermark(filename: "p.i.100.log", lineCount: 42)])
        }
    }

    func testReceivingHandshakeSendsPollingGroupWhenNonEmpty() throws {
        try engine.start()
        transport.sentMessages = []
        storage.pollingGroupItemsResult = [ItemRef(itemType: "note", itemId: "pg-1")]

        transport.simulateReceive(.handshake(instanceId: "inst-peer", profileId: "prof-1", protocolVersion: 1))

        let pg = transport.sentMessages.first {
            if case .pollingGroupItems = $0 { return true }; return false
        }
        XCTAssertNotNil(pg, "Should send pollingGroupItems when storage has waiting items")
    }

    func testReceivingHandshakeDoesNotSendPollingGroupWhenEmpty() throws {
        try engine.start()
        transport.sentMessages = []
        storage.pollingGroupItemsResult = []

        transport.simulateReceive(.handshake(instanceId: "inst-peer", profileId: "prof-1", protocolVersion: 1))

        let pg = transport.sentMessages.first {
            if case .pollingGroupItems = $0 { return true }; return false
        }
        XCTAssertNil(pg, "Should not send pollingGroupItems when storage has none")
    }

    func testVersionMismatchFails() throws {
        try engine.start()
        transport.simulateReceive(.handshake(instanceId: "inst-peer", profileId: "prof-1", protocolVersion: 99))
        if case .failed = engine.state {} else {
            XCTFail("Expected .failed state on protocol version mismatch")
        }
    }

    func testHandshakeIgnoredIfNotInAwaitingHandshakeState() throws {
        // Don't call start() — engine is in .idle
        transport.simulateReceive(.handshake(instanceId: "inst-peer", profileId: "prof-1", protocolVersion: 1))
        XCTAssertEqual(engine.state, .idle, "Handshake in wrong state should be ignored")
        XCTAssertTrue(transport.sentMessages.isEmpty)
    }

    // MARK: Watermarks received → stateVectorRequests

    func testReceivingWatermarksTransitionsToServingRequests() throws {
        try engine.start()
        transport.simulateReceive(.handshake(instanceId: "inst-peer", profileId: "prof-1", protocolVersion: 1))
        transport.simulateReceive(.watermarks([]))
        XCTAssertEqual(engine.state, .servingRequests)
    }

    func testReceivingWatermarksSendsStateVectorRequestForCandidates() throws {
        try engine.start()
        transport.simulateReceive(.handshake(instanceId: "inst-peer", profileId: "prof-1", protocolVersion: 1))
        transport.sentMessages = []

        let item = ItemRef(itemType: "note", itemId: "n1")
        storage.candidateItemsResult = [item]

        transport.simulateReceive(.watermarks([ActivityWatermark(filename: "p.inst-peer.log", lineCount: 5)]))

        let svr = transport.sentMessages.first {
            if case .stateVectorRequest = $0 { return true }; return false
        }
        XCTAssertNotNil(svr, "Should send stateVectorRequest for candidate items")
        if case .stateVectorRequest(let reqs) = svr! {
            XCTAssertEqual(reqs.count, 1)
            XCTAssertEqual(reqs[0].itemRef, item)
        }
    }

    func testReceivingWatermarksAlwaysSendsStateVectorRequestEvenIfEmpty() throws {
        try engine.start()
        transport.simulateReceive(.handshake(instanceId: "inst-peer", profileId: "prof-1", protocolVersion: 1))
        transport.sentMessages = []
        storage.candidateItemsResult = []

        transport.simulateReceive(.watermarks([]))

        let svr = transport.sentMessages.first {
            if case .stateVectorRequest = $0 { return true }; return false
        }
        XCTAssertNotNil(svr, "Should always send stateVectorRequest (empty = signal we're done requesting)")
        if case .stateVectorRequest(let reqs) = svr! {
            XCTAssertTrue(reqs.isEmpty)
        }
    }

    func testWatermarksIgnoredIfNotInAwaitingWatermarksState() throws {
        try engine.start()
        // skip handshake; engine is still in awaitingHandshake
        transport.sentMessages = []
        transport.simulateReceive(.watermarks([]))
        XCTAssertEqual(engine.state, .awaitingHandshake)
        XCTAssertTrue(transport.sentMessages.isEmpty)
    }

    // MARK: stateVectorRequest received → serve

    func testServingStateVectorRequestSendsCRDTData() throws {
        setupServingState()
        transport.sentMessages = []

        let item = ItemRef(itemType: "note", itemId: "n1")
        let bytes = Data([0xAA, 0xBB, 0xCC])
        storage.diffDataResult = [item: bytes]

        transport.simulateReceive(.stateVectorRequest([StateVectorRequest(itemRef: item, stateVector: Data([0x01]))]))

        let cdMsg = transport.sentMessages.first {
            if case .crdtData = $0 { return true }; return false
        }
        XCTAssertNotNil(cdMsg)
        if case .crdtData(let ref, let data) = cdMsg! {
            XCTAssertEqual(ref, item)
            XCTAssertEqual(data, bytes)
        }
    }

    func testServingStateVectorRequestSkipsItemsWithNoData() throws {
        setupServingState()
        transport.sentMessages = []
        storage.diffDataResult = [:]

        transport.simulateReceive(.stateVectorRequest([
            StateVectorRequest(itemRef: ItemRef(itemType: "note", itemId: "n1"), stateVector: Data())
        ]))

        let cdMsgs = transport.sentMessages.filter {
            if case .crdtData = $0 { return true }; return false
        }
        XCTAssertTrue(cdMsgs.isEmpty, "Should not send crdtData when diff unavailable")
    }

    func testServingStateVectorRequestSendsDeletionData() throws {
        setupServingState()
        transport.sentMessages = []
        let entry = MPCDeletionEntry(itemType: "note", itemId: "del-1", profileId: "prof-1",
                                     instanceId: "inst-local", timestamp: 9999, vectorClock: [:])
        storage.allDeletionsResult = [entry]

        transport.simulateReceive(.stateVectorRequest([]))

        let delMsg = transport.sentMessages.first {
            if case .deletionData = $0 { return true }; return false
        }
        XCTAssertNotNil(delMsg, "Should send deletionData after serving requests")
        if case .deletionData(let entries) = delMsg! {
            XCTAssertEqual(entries, [entry])
        }
    }

    func testServingStateVectorRequestSendsSyncComplete() throws {
        setupServingState()
        transport.sentMessages = []

        transport.simulateReceive(.stateVectorRequest([]))

        let sc = transport.sentMessages.first {
            if case .syncComplete = $0 { return true }; return false
        }
        XCTAssertNotNil(sc, "Should send syncComplete after serving peer's requests")
    }

    func testServingStateVectorRequestTransitionsToAwaitingPeerComplete() throws {
        setupServingState()
        transport.simulateReceive(.stateVectorRequest([]))
        XCTAssertEqual(engine.state, .awaitingPeerComplete)
    }

    // MARK: Receive crdtData / deletionData

    func testReceivedCRDTDataIsApplied() throws {
        setupServingState()
        transport.simulateReceive(.stateVectorRequest([]))

        let item = ItemRef(itemType: "note", itemId: "n1")
        let data = Data([0x01, 0x02])
        transport.simulateReceive(.crdtData(item, data))

        XCTAssertEqual(storage.appliedUpdates.count, 1)
        XCTAssertEqual(storage.appliedUpdates[0].data, data)
        XCTAssertEqual(storage.appliedUpdates[0].item, item)
    }

    func testReceivedDeletionDataIsApplied() throws {
        setupServingState()
        transport.simulateReceive(.stateVectorRequest([]))

        let entry = MPCDeletionEntry(itemType: "task", itemId: "t1", profileId: "prof-1",
                                     instanceId: "inst-peer", timestamp: 12345, vectorClock: [:])
        transport.simulateReceive(.deletionData([entry]))

        XCTAssertEqual(storage.appliedDeletions, [entry])
    }

    // MARK: syncComplete

    func testReceivingSyncCompleteAfterOursTransitionsToDone() throws {
        setupServingState()
        transport.simulateReceive(.stateVectorRequest([]))  // triggers our syncComplete
        XCTAssertEqual(engine.state, .awaitingPeerComplete)

        transport.simulateReceive(.syncComplete)
        XCTAssertEqual(engine.state, .done)
    }

    func testReceivingSyncCompleteBeforeOursStillReachesDone() throws {
        setupServingState()
        // Peer sends syncComplete before sending us stateVectorRequest
        transport.simulateReceive(.syncComplete)
        XCTAssertNotEqual(engine.state, .done, "Should not be done until we've sent syncComplete too")

        // Now peer sends stateVectorRequest — we serve + send our syncComplete → done
        transport.simulateReceive(.stateVectorRequest([]))
        XCTAssertEqual(engine.state, .done)
    }

    func testSyncCompleteNotSentTwice() throws {
        setupServingState()
        transport.simulateReceive(.stateVectorRequest([]))
        let countAfterFirst = transport.sentMessages.filter {
            if case .syncComplete = $0 { return true }; return false
        }.count

        // Receive another stateVectorRequest (shouldn't trigger another syncComplete)
        transport.simulateReceive(.stateVectorRequest([]))
        let countAfterSecond = transport.sentMessages.filter {
            if case .syncComplete = $0 { return true }; return false
        }.count

        XCTAssertEqual(countAfterFirst, countAfterSecond, "syncComplete must be sent exactly once")
    }

    // MARK: Polling group

    func testPollingGroupSentAfterHandshake() throws {
        try engine.start()
        transport.sentMessages = []
        let item = ItemRef(itemType: "note", itemId: "pg-1")
        storage.pollingGroupItemsResult = [item]

        transport.simulateReceive(.handshake(instanceId: "inst-peer", profileId: "prof-1", protocolVersion: 1))

        let pg = transport.sentMessages.compactMap { msg -> [ItemRef]? in
            if case .pollingGroupItems(let items) = msg { return items }; return nil
        }.first
        XCTAssertNotNil(pg)
        XCTAssertEqual(pg!, [item])
    }

    func testReceivingPollingGroupItemsServesThem() throws {
        try engine.start()
        transport.simulateReceive(.handshake(instanceId: "inst-peer", profileId: "prof-1", protocolVersion: 1))
        transport.sentMessages = []

        let item = ItemRef(itemType: "note", itemId: "pg-1")
        storage.diffDataResult = [item: Data([0xDE, 0xAD])]

        transport.simulateReceive(.pollingGroupItems([item]))

        let cd = transport.sentMessages.first {
            if case .crdtData(let ref, _) = $0 { return ref == item }; return false
        }
        XCTAssertNotNil(cd, "Should respond to peer's pollingGroupItems with crdtData")
    }

    func testReceivingPollingGroupItemsNoDataSkipsThem() throws {
        try engine.start()
        transport.simulateReceive(.handshake(instanceId: "inst-peer", profileId: "prof-1", protocolVersion: 1))
        transport.sentMessages = []
        storage.diffDataResult = [:]

        transport.simulateReceive(.pollingGroupItems([ItemRef(itemType: "note", itemId: "pg-1")]))

        let cdMsgs = transport.sentMessages.filter {
            if case .crdtData = $0 { return true }; return false
        }
        XCTAssertTrue(cdMsgs.isEmpty, "Should not send crdtData for items we don't have")
    }

    // MARK: Peer disconnect

    func testPeerDisconnectFailsIfNotDone() throws {
        try engine.start()
        transport.simulatePeerDisconnected("peer-1")
        if case .failed = engine.state {} else {
            XCTFail("Expected .failed after peer disconnect during session")
        }
    }

    func testPeerDisconnectIgnoredIfAlreadyDone() throws {
        setupServingState()
        transport.simulateReceive(.stateVectorRequest([]))
        transport.simulateReceive(.syncComplete)
        XCTAssertEqual(engine.state, .done)

        transport.simulatePeerDisconnected("peer-1")
        XCTAssertEqual(engine.state, .done, "Disconnect after done should not change state")
    }

    // MARK: Full in-process flow

    func testFullFlowBothEnginesReachDone() throws {
        let transportA = MockMPCTransport()
        let transportB = MockMPCTransport()
        let storageA = MockMPCSyncStorage(instanceId: "inst-a", profileId: "prof-1")
        let storageB = MockMPCSyncStorage(instanceId: "inst-b", profileId: "prof-1")
        let engineA = MPCSyncEngine(transport: transportA, storage: storageA, instanceId: "inst-a", profileId: "prof-1")
        let engineB = MPCSyncEngine(transport: transportB, storage: storageB, instanceId: "inst-b", profileId: "prof-1")

        func route(_ from: MockMPCTransport, to toEngine: MPCSyncEngine) {
            let msgs = from.sentMessages
            from.sentMessages = []
            for msg in msgs {
                toEngine.transport(toEngine.transport, didReceiveMessage: msg)
            }
        }

        try engineA.start()
        try engineB.start()
        route(transportA, to: engineB)  // A's handshake → B (B sends wm)
        route(transportB, to: engineA)  // B's handshake + wm → A (A sends wm + svr)
        route(transportA, to: engineB)  // A's wm + svr → B (B sends svr + del + syncComplete)
        route(transportB, to: engineA)  // B's svr + del + syncComplete → A (A sends del + syncComplete → done)
        route(transportA, to: engineB)  // A's del + syncComplete → B (B → done)

        XCTAssertEqual(engineA.state, .done, "Engine A must reach done")
        XCTAssertEqual(engineB.state, .done, "Engine B must reach done")
    }

    func testFullFlowWithCRDTDataExchange() throws {
        let transportA = MockMPCTransport()
        let transportB = MockMPCTransport()
        let storageA = MockMPCSyncStorage(instanceId: "inst-a", profileId: "prof-1")
        let storageB = MockMPCSyncStorage(instanceId: "inst-b", profileId: "prof-1")

        let noteA = ItemRef(itemType: "note", itemId: "note-from-a")
        let noteB = ItemRef(itemType: "note", itemId: "note-from-b")

        storageA.candidateItemsResult = [noteB]  // A wants noteB from B
        storageB.candidateItemsResult = [noteA]  // B wants noteA from A
        storageA.diffDataResult = [noteA: Data([0xA1, 0xA2])]  // A can serve noteA
        storageB.diffDataResult = [noteB: Data([0xB1, 0xB2])]  // B can serve noteB

        let engineA = MPCSyncEngine(transport: transportA, storage: storageA, instanceId: "inst-a", profileId: "prof-1")
        let engineB = MPCSyncEngine(transport: transportB, storage: storageB, instanceId: "inst-b", profileId: "prof-1")

        func route(_ from: MockMPCTransport, to toEngine: MPCSyncEngine) {
            let msgs = from.sentMessages
            from.sentMessages = []
            for msg in msgs {
                toEngine.transport(toEngine.transport, didReceiveMessage: msg)
            }
        }

        try engineA.start()
        try engineB.start()
        route(transportA, to: engineB)
        route(transportB, to: engineA)
        route(transportA, to: engineB)
        route(transportB, to: engineA)
        route(transportA, to: engineB)

        XCTAssertEqual(engineA.state, .done)
        XCTAssertEqual(engineB.state, .done)
        // A should have received noteB data
        XCTAssertTrue(storageA.appliedUpdates.contains { $0.item == noteB && $0.data == Data([0xB1, 0xB2]) })
        // B should have received noteA data
        XCTAssertTrue(storageB.appliedUpdates.contains { $0.item == noteA && $0.data == Data([0xA1, 0xA2]) })
    }

    // MARK: - Helpers

    /// Sets engine into servingRequests state (ready to handle stateVectorRequest).
    private func setupServingState() {
        try? engine.start()
        transport.simulateReceive(.handshake(instanceId: "inst-peer", profileId: "prof-1", protocolVersion: 1))
        transport.simulateReceive(.watermarks([]))
        transport.sentMessages = []
    }
}

// MARK: - CRDT collection tests (failing until LiveMPCSyncStorage is implemented)

/// Tests verifying that reading crdtlog files from disk produces valid CRDT data.
/// These tests exercise the storage layer directly and require CRDTManager.
@MainActor
final class MPCSyncCRDTCollectionTests: XCTestCase {

    var crdtManager: CRDTManager!
    var tempSD: URL!

    override func setUp() async throws {
        try await super.setUp()
        crdtManager = CRDTManager()
        try await crdtManager.initialize()
        tempSD = FileManager.default.temporaryDirectory
            .appendingPathComponent("mpc-crdt-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempSD, withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        crdtManager = nil
        try? FileManager.default.removeItem(at: tempSD)
        try await super.tearDown()
    }

    func testReadCRDTDataForNoteItem() async throws {
        let noteId = UUID().uuidString
        let logsDir = tempSD
            .appendingPathComponent("notes")
            .appendingPathComponent(String(noteId.prefix(1)))
            .appendingPathComponent(String(noteId.dropFirst().prefix(1)))
            .appendingPathComponent(noteId)
            .appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Write a note via bridge and create a crdtlog file
        let bridge = crdtManager.getBridge()
        XCTAssertNotNil(bridge, "Bridge must be initialized")
        bridge!.invokeMethod("createNote", withArguments: [noteId])
        guard let stateResult = bridge!.invokeMethod("getDocumentState", withArguments: [noteId]),
              let stateBase64 = stateResult.toString() else {
            XCTFail("Failed to get document state"); return
        }

        try await crdtManager.createNewLogFile(
            in: logsDir,
            profileId: "test-profile",
            instanceId: "test-instance",
            timestamp: Int(Date().timeIntervalSince1970 * 1000),
            updateBase64: stateBase64,
            sequence: 1
        )

        // Verify the log file exists
        let logFiles = try FileManager.default.contentsOfDirectory(at: logsDir, includingPropertiesForKeys: nil)
            .filter { $0.lastPathComponent.hasSuffix(".crdtlog") }
        XCTAssertFalse(logFiles.isEmpty, "Should have at least one .crdtlog file")
        XCTAssertGreaterThan(try Data(contentsOf: logFiles[0]).count, 5, "Log file should have NCLG header + records")
    }
}
