import XCTest
@testable import NoteCove

// MARK: - Real DB Port Adapters (test-internal)

private struct RealTrustedPeersPort: TrustedPeersPort {
    func findByInstanceId(_ instanceId: String) async throws -> TrustedPeer? {
        guard let record = try await DatabaseManager.shared.fetchTrustedPeer(instanceId: instanceId)
        else { return nil }
        let keys =
            (try? JSONDecoder().decode([String].self, from: Data(record.sharedSdKeys.utf8))) ?? []
        return TrustedPeer(
            instanceId: record.instanceId, deviceName: record.deviceName,
            sharedSdKeys: keys, approvedAt: record.approvedAt)
    }

    func add(_ peer: TrustedPeer) async throws {
        try await DatabaseManager.shared.upsertTrustedPeer(
            instanceId: peer.instanceId,
            deviceName: peer.deviceName,
            sharedSdKeys: peer.sharedSdKeys,
            approvedAt: peer.approvedAt)
    }
}

private struct RealPeerPendingUpdatesPort: PeerPendingUpdatesPort {
    func insert(_ update: ReceivedUpdate) async throws {
        let record = PeerPendingUpdateRecord(
            id: Base32IdGenerator.generate(),
            itemId: update.itemId,
            itemType: update.itemType,
            senderInstanceId: update.senderInstanceId,
            senderSequence: update.senderSequence,
            updateData: update.updateData,
            receivedAt: Int64(Date().timeIntervalSince1970 * 1000))
        try await DatabaseManager.shared.insertPeerPendingUpdate(record: record)
    }
}

// MARK: - Dep factory

/// Build PeerSyncDependencies backed by real DatabaseManager + real CRDTManager.
/// Each peer owns one note (noteId) in the shared test SD.
/// Both peers share the same DatabaseManager.shared (single process — this is the
/// in-process testing model).
private func makeIntegrationDeps(
    instanceId: String,
    sdKey: String,
    noteId: String,
    sdURL: URL,
    requestApprovalResult: Bool = true
) -> PeerSyncDependencies {
    PeerSyncDependencies(
        instanceId: instanceId,
        hostname: "host-\(instanceId.prefix(6))",
        appVersion: "1.0.0",
        localSdKeys: [sdKey],
        trustedPeers: RealTrustedPeersPort(),
        peerPendingUpdates: RealPeerPendingUpdatesPort(),
        getRecentItems: { [sdKey, noteId] _, _ in
            let modified =
                (try? await DatabaseManager.shared.pool.read { db in
                    try Int64.fetchOne(
                        db,
                        sql: "SELECT modified FROM notes WHERE id = ?",
                        arguments: [noteId])
                }) ?? 0
            return [ActivityItem(itemType: "note", itemId: noteId, lastModified: modified, sdKey: sdKey)]
        },
        getStateVector: { [noteId, sdURL, sdKey] _, itemId in
            guard itemId == noteId else { return nil }
            guard
                (try? await CRDTManager.shared.loadNoteWithCaching(
                    noteId: noteId, sdURL: sdURL, sdId: sdKey)) != nil
            else { return nil }
            guard let svBase64 = await CRDTManager.shared.getNoteStateVector(noteId: noteId),
                let svData = Data(base64Encoded: svBase64)
            else {
                await CRDTManager.shared.closeNote(noteId: noteId)
                return nil
            }
            await CRDTManager.shared.closeNote(noteId: noteId)
            return svData
        },
        computeMissingUpdates: { [instanceId, noteId, sdURL, sdKey] _, itemId, remoteStateVector in
            guard itemId == noteId else { return [] }
            guard
                (try? await CRDTManager.shared.loadNoteWithCaching(
                    noteId: noteId, sdURL: sdURL, sdId: sdKey)) != nil
            else { return [] }
            let remoteSVBase64 = remoteStateVector.base64EncodedString()
            let missingBase64Opt = await CRDTManager.shared.getMissingNoteUpdates(
                noteId: noteId, remoteStateVectorBase64: remoteSVBase64)
            guard
                let missingBase64 = missingBase64Opt,
                let missingData = Data(base64Encoded: missingBase64),
                missingData.count > 2
            else {
                await CRDTManager.shared.closeNote(noteId: noteId)
                return []
            }
            let senderSeq: Int64
            if let vcJson = await CRDTManager.shared.getVectorClock(noteId: noteId),
                let vcData = vcJson.data(using: .utf8),
                let parsed = try? JSONDecoder().decode([String: VectorClockEntry].self, from: vcData),
                let entry = parsed[instanceId]
            {
                senderSeq = Int64(entry.sequence)
            } else {
                senderSeq = 0
            }
            await CRDTManager.shared.closeNote(noteId: noteId)
            return [MissingUpdate(
                senderInstanceId: instanceId,
                senderSequence: senderSeq,
                updateData: missingData)]
        },
        applyUpdate: { update in
            let record = PeerPendingUpdateRecord(
                id: Base32IdGenerator.generate(),
                itemId: update.itemId,
                itemType: update.itemType,
                senderInstanceId: update.senderInstanceId,
                senderSequence: update.senderSequence,
                updateData: update.updateData,
                receivedAt: Int64(Date().timeIntervalSince1970 * 1000))
            try await DatabaseManager.shared.insertPeerPendingUpdate(record: record)
        },
        getCatalogRecords: { sdKeys in
            try await DatabaseManager.shared.getCatalogRecords(sdKeys: sdKeys)
        },
        upsertRecord: { record in
            try await DatabaseManager.shared.upsertPeerCatalogRecord(record)
        },
        requestApproval: { _ in requestApprovalResult }
    )
}

/// Pair where closing one side also closes the other — mirrors real MCSession disconnect.
private func createMutualClosePair() -> (MockPeerSyncSession, MockPeerSyncSession) {
    let (a, b) = MockPeerSyncSession.createPair()
    a.onClose { b.close() }
    b.onClose { a.close() }
    return (a, b)
}

// MARK: - Tests

/// Phase B: iOS in-process CRDT integration tests.
///
/// Both peers share DatabaseManager.shared and CRDTManager.shared (single process).
/// Each peer owns a distinct note; the protocol exchanges full note states between them.
///
/// CRDT verification levels:
///   (a) peer_pending_updates row exists with non-empty bytes after sync
///   (b) stored bytes are a real Yjs update (size > 2)
///   (c) rows are deleted by applyAllPeerPendingUpdates (disk path) after sync
@MainActor
final class NearbySyncIntegrationTests: XCTestCase {
    var testDatabaseURL: URL!
    var tempSDURL: URL!
    var testSDId: String!

    override func setUp() async throws {
        testDatabaseURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("ns-integ-\(UUID().uuidString).sqlite")
        DatabaseManager.shared.reset()
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        testSDId = "ns-sd-\(UUID().uuidString.prefix(8))"
        tempSDURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("ns-sd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempSDURL, withIntermediateDirectories: true)
        try testSDId.write(
            to: tempSDURL.appendingPathComponent("SD_ID"), atomically: true, encoding: .utf8)
        for sub in ["notes", "tasks", "activity"] {
            try FileManager.default.createDirectory(
                at: tempSDURL.appendingPathComponent(sub), withIntermediateDirectories: true)
        }
        StorageDirectoryManager.shared.setTestDirectory(url: tempSDURL, id: testSDId)
        if !CRDTManager.shared.isInitialized {
            try await CRDTManager.shared.initialize()
        }
    }

    override func tearDown() async throws {
        await CRDTManager.shared.clearCache()
        StorageDirectoryManager.shared.clearTestDirectory()
        // Stop BackgroundSyncService timers before tearing down the DB pool.
        // Timer callbacks spawn Tasks that access DatabaseManager.shared.pool;
        // stopping timers now prevents those tasks from firing after reset().
        BackgroundSyncService.shared.reset()
        DatabaseManager.shared.reset()
        if let url = testDatabaseURL { try? FileManager.default.removeItem(at: url) }
        if let url = tempSDURL { try? FileManager.default.removeItem(at: url) }
    }

    // MARK: - Helpers

    private func pendingRowCount(itemId: String, itemType: String = "note") throws -> Int {
        try DatabaseManager.shared.pool.read { db in
            try Int.fetchOne(
                db,
                sql: "SELECT COUNT(*) FROM peer_pending_updates WHERE item_id = ? AND item_type = ?",
                arguments: [itemId, itemType]) ?? 0
        }
    }

    private func preTrust(instanceA: String, instanceB: String) throws {
        try DatabaseManager.shared.upsertTrustedPeer(
            instanceId: instanceB, deviceName: "host-B", sharedSdKeys: [testSDId], approvedAt: 0)
        try DatabaseManager.shared.upsertTrustedPeer(
            instanceId: instanceA, deviceName: "host-A", sharedSdKeys: [testSDId], approvedAt: 0)
    }

    private func runBothSides(
        depsA: PeerSyncDependencies,
        depsB: PeerSyncDependencies,
        sessions: (MockPeerSyncSession, MockPeerSyncSession)? = nil
    ) async {
        let (sessionA, sessionB) = sessions ?? MockPeerSyncSession.createPair()
        let coordA = PeerSyncCoordinator(deps: depsA)
        let coordB = PeerSyncCoordinator(deps: depsB)
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await coordA.run(session: sessionA) }
            group.addTask { await coordB.run(session: sessionB) }
        }
    }

    // MARK: - Scenario 1: Happy path — pre-trusted, CRDT exchange

    func testHappyPathPreTrustedExchangesPendingUpdates() async throws {
        let instA = "inst-A-\(UUID().uuidString.prefix(6))"
        let instB = "inst-B-\(UUID().uuidString.prefix(6))"
        let noteA = try await CRDTManager.shared.createNewNote()
        let noteB = try await CRDTManager.shared.createNewNote()
        try preTrust(instanceA: instA, instanceB: instB)

        let depsA = makeIntegrationDeps(instanceId: instA, sdKey: testSDId, noteId: noteA, sdURL: tempSDURL)
        let depsB = makeIntegrationDeps(instanceId: instB, sdKey: testSDId, noteId: noteB, sdURL: tempSDURL)
        await runBothSides(depsA: depsA, depsB: depsB)

        XCTAssertGreaterThan(
            try pendingRowCount(itemId: noteB), 0,
            "peer A must have noteB's update in peer_pending_updates after sync")
        XCTAssertGreaterThan(
            try pendingRowCount(itemId: noteA), 0,
            "peer B must have noteA's update in peer_pending_updates after sync")
    }

    // MARK: - Scenario 2: First-time approval — both sides approve, trust is persisted

    func testFirstTimeApprovalPersistsTrustAndExchangesCRDT() async throws {
        let instA = "inst-A-\(UUID().uuidString.prefix(6))"
        let instB = "inst-B-\(UUID().uuidString.prefix(6))"
        let noteA = try await CRDTManager.shared.createNewNote()
        let noteB = try await CRDTManager.shared.createNewNote()

        let depsA = makeIntegrationDeps(
            instanceId: instA, sdKey: testSDId, noteId: noteA, sdURL: tempSDURL,
            requestApprovalResult: true)
        let depsB = makeIntegrationDeps(
            instanceId: instB, sdKey: testSDId, noteId: noteB, sdURL: tempSDURL,
            requestApprovalResult: true)
        await runBothSides(depsA: depsA, depsB: depsB)

        let trustedA = try await DatabaseManager.shared.fetchTrustedPeer(instanceId: instA)
        let trustedB = try await DatabaseManager.shared.fetchTrustedPeer(instanceId: instB)
        XCTAssertNotNil(trustedA, "instA must be added to trusted_peers after first-time approval")
        XCTAssertNotNil(trustedB, "instB must be added to trusted_peers after first-time approval")
        XCTAssertGreaterThan(
            try pendingRowCount(itemId: noteB), 0,
            "CRDT exchange must happen after mutual approval")
    }

    // MARK: - Scenario 3: Approval declined — no CRDT exchange

    func testDeclinedApprovalSkipsCRDTExchange() async throws {
        let instA = "inst-A-\(UUID().uuidString.prefix(6))"
        let instB = "inst-B-\(UUID().uuidString.prefix(6))"
        let noteA = try await CRDTManager.shared.createNewNote()
        let noteB = try await CRDTManager.shared.createNewNote()

        let depsA = makeIntegrationDeps(
            instanceId: instA, sdKey: testSDId, noteId: noteA, sdURL: tempSDURL,
            requestApprovalResult: false)
        let depsB = makeIntegrationDeps(
            instanceId: instB, sdKey: testSDId, noteId: noteB, sdURL: tempSDURL,
            requestApprovalResult: true)
        await runBothSides(depsA: depsA, depsB: depsB)

        XCTAssertEqual(
            try pendingRowCount(itemId: noteA), 0,
            "declined approval must not produce peer_pending_updates rows")
        XCTAssertEqual(
            try pendingRowCount(itemId: noteB), 0,
            "declined approval must not produce peer_pending_updates rows")
    }

    // MARK: - Scenario 4: No shared SDs — session closes without CRDT exchange

    func testNoSharedSDsClosesSessionWithoutExchange() async throws {
        let instA = "inst-A-\(UUID().uuidString.prefix(6))"
        let instB = "inst-B-\(UUID().uuidString.prefix(6))"
        let noteA = try await CRDTManager.shared.createNewNote()

        let depsA = makeIntegrationDeps(
            instanceId: instA, sdKey: testSDId, noteId: noteA, sdURL: tempSDURL)
        // Peer B uses a completely different SD key — no overlap
        let depsB = PeerSyncDependencies(
            instanceId: instB,
            hostname: "host-B",
            appVersion: "1.0.0",
            localSdKeys: ["unrelated-sd-key"],
            trustedPeers: RealTrustedPeersPort(),
            peerPendingUpdates: RealPeerPendingUpdatesPort(),
            getRecentItems: { _, _ in [] },
            getStateVector: { _, _ in nil },
            computeMissingUpdates: { _, _, _ in [] },
            applyUpdate: { _ in },
            getCatalogRecords: { _ in [] },
            upsertRecord: { _ in },
            requestApproval: { _ in true }
        )
        let (sessionA, sessionB) = MockPeerSyncSession.createPair()
        let coordA = PeerSyncCoordinator(deps: depsA)
        let coordB = PeerSyncCoordinator(deps: depsB)
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await coordA.run(session: sessionA) }
            group.addTask { await coordB.run(session: sessionB) }
        }

        XCTAssertTrue(sessionA.closed, "session must be closed when no shared SDs")
        XCTAssertEqual(
            try pendingRowCount(itemId: noteA), 0,
            "no shared SDs must not produce peer_pending_updates rows")
    }

    // MARK: - Scenario 5: CRDT exchange — Q5 levels (a) and (b)

    func testCRDTExchangeStoresValidUpdateBytes() async throws {
        let instA = "inst-A-\(UUID().uuidString.prefix(6))"
        let instB = "inst-B-\(UUID().uuidString.prefix(6))"
        let noteA = try await CRDTManager.shared.createNewNote()
        let noteB = try await CRDTManager.shared.createNewNote()
        try preTrust(instanceA: instA, instanceB: instB)

        let depsA = makeIntegrationDeps(instanceId: instA, sdKey: testSDId, noteId: noteA, sdURL: tempSDURL)
        let depsB = makeIntegrationDeps(instanceId: instB, sdKey: testSDId, noteId: noteB, sdURL: tempSDURL)
        await runBothSides(depsA: depsA, depsB: depsB)

        // Level (a): row exists in peer_pending_updates
        let rows = try await DatabaseManager.shared.pool.read { db in
            try PeerPendingUpdateRecord.fetchAll(
                db,
                sql: "SELECT * FROM peer_pending_updates WHERE item_id = ?",
                arguments: [noteB])
        }
        XCTAssertFalse(rows.isEmpty, "peer_pending_updates must have a row for noteB (Q5 level a)")

        // Level (b): bytes are a real Yjs update (not just empty 2-byte header)
        XCTAssertGreaterThan(
            rows[0].updateData.count, 2,
            "stored update must be a real Yjs update with content (Q5 level b)")
    }

    // MARK: - Scenario 6: Disconnect mid-sync — both sides terminate

    func testDisconnectMidSyncTerminatesBothSides() async throws {
        let instA = "inst-A-\(UUID().uuidString.prefix(6))"
        let instB = "inst-B-\(UUID().uuidString.prefix(6))"
        let noteA = try await CRDTManager.shared.createNewNote()
        let noteB = try await CRDTManager.shared.createNewNote()
        try preTrust(instanceA: instA, instanceB: instB)

        let depsA = makeIntegrationDeps(instanceId: instA, sdKey: testSDId, noteId: noteA, sdURL: tempSDURL)
        let depsB = makeIntegrationDeps(instanceId: instB, sdKey: testSDId, noteId: noteB, sdURL: tempSDURL)
        let (sessionA, sessionB) = createMutualClosePair()

        // Close A after the first yield so the handshake can begin but sync is interrupted
        let closeTask = Task { @MainActor in
            await Task.yield()
            await Task.yield()
            sessionA.close()
        }
        let coordA = PeerSyncCoordinator(deps: depsA)
        let coordB = PeerSyncCoordinator(deps: depsB)
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await coordA.run(session: sessionA) }
            group.addTask { await coordB.run(session: sessionB) }
        }
        await closeTask.value

        XCTAssertTrue(sessionA.closed, "sessionA must be closed after disconnect")
        XCTAssertTrue(sessionB.closed, "sessionB must also close when A disconnects (mutual close pair)")
    }

    // MARK: - Scenario 7: Q5 level (c) — SQL cleanup after applyAllPeerPendingUpdates

    func testApplyAllPendingUpdatesDeletesRowsAfterSync() async throws {
        let instA = "inst-A-\(UUID().uuidString.prefix(6))"
        let instB = "inst-B-\(UUID().uuidString.prefix(6))"
        let noteA = try await CRDTManager.shared.createNewNote()
        let noteB = try await CRDTManager.shared.createNewNote()
        try preTrust(instanceA: instA, instanceB: instB)

        let depsA = makeIntegrationDeps(instanceId: instA, sdKey: testSDId, noteId: noteA, sdURL: tempSDURL)
        let depsB = makeIntegrationDeps(instanceId: instB, sdKey: testSDId, noteId: noteB, sdURL: tempSDURL)
        await runBothSides(depsA: depsA, depsB: depsB)

        // Precondition: pending rows exist
        XCTAssertGreaterThan(
            try pendingRowCount(itemId: noteB), 0,
            "precondition: peer_pending_updates must have rows for noteB before cleanup")

        // Level (c): disk path should apply updates and delete rows
        await BackgroundSyncService.shared.applyAllPeerPendingUpdates()

        XCTAssertEqual(
            try pendingRowCount(itemId: noteB), 0,
            "peer_pending_updates rows for noteB must be deleted after disk-path merge (Q5 level c)")
    }
}
