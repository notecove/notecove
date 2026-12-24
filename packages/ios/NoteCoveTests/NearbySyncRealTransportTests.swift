import XCTest
@testable import NoteCove

// MARK: - Dep factory (duplicated from NearbySyncIntegrationTests for test isolation)

private func makeRealTransportDeps(
    instanceId: String,
    sdKey: String,
    noteId: String,
    sdURL: URL,
    requestApprovalResult: Bool = true
) -> PeerSyncDependencies {
    PeerSyncDependencies(
        instanceId: instanceId,
        hostname: "rt-host-\(instanceId.prefix(6))",
        appVersion: "1.0.0",
        localSdKeys: [sdKey],
        trustedPeers: RealTrustedPeersPt(),
        peerPendingUpdates: RealPeerPendingUpdatesPt(),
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

// MARK: - DB port adapters (private to this file)

private struct RealTrustedPeersPt: TrustedPeersPort {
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

private struct RealPeerPendingUpdatesPt: PeerPendingUpdatesPort {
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

// MARK: - Phase C integration tests: real MCSession transport

/// Phase C: iOS in-process real-MCSession integration tests.
///
/// Uses two MCPeerSyncSession instances with different MCPeerID.displayName values.
/// C1 spike confirmed these can discover, connect, and exchange data within the
/// same iOS Simulator process in < 3 s.
///
/// These tests build on Phase B scenarios 1 and 5, adding real MPC transport on top
/// of the same real-CRDT / real-SQLite test fixtures.
///
/// CRDT verification levels:
///   (a) bytes in peer_pending_updates DB after sync
///   (b) stored bytes are a real Yjs update (size > 2)
@MainActor
final class NearbySyncRealTransportTests: XCTestCase {
    var testDatabaseURL: URL!
    var tempSDURL: URL!
    var testSDId: String!

    override func setUp() async throws {
        testDatabaseURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("rt-integ-\(UUID().uuidString).sqlite")
        DatabaseManager.shared.reset()
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        testSDId = "rt-sd-\(UUID().uuidString.prefix(8))"
        tempSDURL = FileManager.default.temporaryDirectory
            .appendingPathComponent("rt-sd-\(UUID().uuidString)")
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
            instanceId: instanceB, deviceName: "rt-host-B", sharedSdKeys: [testSDId], approvedAt: 0)
        try DatabaseManager.shared.upsertTrustedPeer(
            instanceId: instanceA, deviceName: "rt-host-A", sharedSdKeys: [testSDId], approvedAt: 0)
    }

    /// Connect two MCPeerSyncSession instances using real MPC discovery.
    /// A invites B when found; B auto-accepts. Waits up to 20 s for mutual connection.
    private func connectRealSessions(
        nameA: String,
        nameB: String
    ) async -> (MCPeerSyncSession, MCPeerSyncSession) {
        let sessionA = MCPeerSyncSession(displayName: nameA)
        let sessionB = MCPeerSyncSession(displayName: nameB)

        let bothConnected = expectation(description: "both MPC sessions connected")
        bothConnected.expectedFulfillmentCount = 2
        bothConnected.assertForOverFulfill = false

        sessionA.startBrowsing(
            onPeerFound: { peer in
                if peer.id == nameB { sessionA.invitePeer(id: peer.id) }
            },
            onPeerLost: { _ in },
            onConnected: { _ in bothConnected.fulfill() }
        )
        sessionB.startBrowsing(
            onPeerFound: { _ in },
            onPeerLost: { _ in },
            onConnected: { _ in bothConnected.fulfill() }
        )

        await fulfillment(of: [bothConnected], timeout: 20)
        return (sessionA, sessionB)
    }

    /// Connect and run PeerSyncCoordinator on both sides end-to-end.
    private func runBothSidesReal(
        depsA: PeerSyncDependencies,
        depsB: PeerSyncDependencies,
        nameA: String,
        nameB: String
    ) async {
        let (sessionA, sessionB) = await connectRealSessions(nameA: nameA, nameB: nameB)
        let coordA = PeerSyncCoordinator(deps: depsA)
        let coordB = PeerSyncCoordinator(deps: depsB)
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await coordA.run(session: sessionA) }
            group.addTask { await coordB.run(session: sessionB) }
        }
    }

    // MARK: - Scenario 1: Happy path — pre-trusted, real MCSession CRDT exchange

    func testRealTransportHappyPathExchangesPendingUpdates() async throws {
        let suffix = UUID().uuidString.prefix(6)
        let instA = "rt-A-\(suffix)"
        let instB = "rt-B-\(suffix)"
        let noteA = try await CRDTManager.shared.createNewNote()
        let noteB = try await CRDTManager.shared.createNewNote()
        try preTrust(instanceA: instA, instanceB: instB)

        let depsA = makeRealTransportDeps(
            instanceId: instA, sdKey: testSDId, noteId: noteA, sdURL: tempSDURL)
        let depsB = makeRealTransportDeps(
            instanceId: instB, sdKey: testSDId, noteId: noteB, sdURL: tempSDURL)

        await runBothSidesReal(depsA: depsA, depsB: depsB, nameA: instA, nameB: instB)

        XCTAssertGreaterThan(
            try pendingRowCount(itemId: noteB), 0,
            "real-MCSession: instA must have noteB's update in peer_pending_updates after sync")
        XCTAssertGreaterThan(
            try pendingRowCount(itemId: noteA), 0,
            "real-MCSession: instB must have noteA's update in peer_pending_updates after sync")
    }

    // MARK: - Scenario 5: CRDT exchange — Q5 levels (a) and (b) via real MCSession

    func testRealTransportCRDTExchangeStoresValidUpdateBytes() async throws {
        let suffix = UUID().uuidString.prefix(6)
        let instA = "rt-A2-\(suffix)"
        let instB = "rt-B2-\(suffix)"
        let noteA = try await CRDTManager.shared.createNewNote()
        let noteB = try await CRDTManager.shared.createNewNote()
        try preTrust(instanceA: instA, instanceB: instB)

        let depsA = makeRealTransportDeps(
            instanceId: instA, sdKey: testSDId, noteId: noteA, sdURL: tempSDURL)
        let depsB = makeRealTransportDeps(
            instanceId: instB, sdKey: testSDId, noteId: noteB, sdURL: tempSDURL)

        await runBothSidesReal(depsA: depsA, depsB: depsB, nameA: instA, nameB: instB)

        // Level (a): row exists in peer_pending_updates
        let rows = try await DatabaseManager.shared.pool.read { db in
            try PeerPendingUpdateRecord.fetchAll(
                db,
                sql: "SELECT * FROM peer_pending_updates WHERE item_id = ?",
                arguments: [noteB])
        }
        XCTAssertFalse(
            rows.isEmpty,
            "real-MCSession: peer_pending_updates must have a row for noteB (Q5 level a)")

        // Level (b): bytes are a real Yjs update
        XCTAssertGreaterThan(
            rows[0].updateData.count, 2,
            "real-MCSession: stored update must be a real Yjs update (Q5 level b)")
    }

    // MARK: - Scenario 1b: Trust is persisted after first-time approval via real MCSession

    func testRealTransportFirstTimeApprovalPersistsTrust() async throws {
        let suffix = UUID().uuidString.prefix(6)
        let instA = "rt-A3-\(suffix)"
        let instB = "rt-B3-\(suffix)"
        let noteA = try await CRDTManager.shared.createNewNote()
        let noteB = try await CRDTManager.shared.createNewNote()
        // No pre-trust — approval is given via requestApproval: { _ in true }

        let depsA = makeRealTransportDeps(
            instanceId: instA, sdKey: testSDId, noteId: noteA, sdURL: tempSDURL,
            requestApprovalResult: true)
        let depsB = makeRealTransportDeps(
            instanceId: instB, sdKey: testSDId, noteId: noteB, sdURL: tempSDURL,
            requestApprovalResult: true)

        await runBothSidesReal(depsA: depsA, depsB: depsB, nameA: instA, nameB: instB)

        let trustedA = try await DatabaseManager.shared.fetchTrustedPeer(instanceId: instA)
        let trustedB = try await DatabaseManager.shared.fetchTrustedPeer(instanceId: instB)
        XCTAssertNotNil(
            trustedA, "real-MCSession: instA must be added to trusted_peers after first-time approval")
        XCTAssertNotNil(
            trustedB, "real-MCSession: instB must be added to trusted_peers after first-time approval")
        XCTAssertGreaterThan(
            try pendingRowCount(itemId: noteB), 0,
            "real-MCSession: CRDT exchange must happen after mutual approval")
    }
}
