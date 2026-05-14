import XCTest
@testable import NoteCove

// MARK: - Test Helpers

final class MockTrustedPeers: TrustedPeersPort, @unchecked Sendable {
    private var store: [String: TrustedPeer] = [:]
    private let lock = NSLock()
    var addCalled: [(TrustedPeer)] = []

    func findByInstanceId(_ instanceId: String) async throws -> TrustedPeer? {
        lock.withLock { store[instanceId] }
    }

    func add(_ peer: TrustedPeer) async throws {
        lock.withLock {
            store[peer.instanceId] = peer
            addCalled.append(peer)
        }
    }

    func preset(_ peer: TrustedPeer) {
        lock.withLock { store[peer.instanceId] = peer }
    }
}

final class MockPeerPendingUpdates: PeerPendingUpdatesPort, @unchecked Sendable {
    var inserted: [ReceivedUpdate] = []
    private let lock = NSLock()

    func insert(_ update: ReceivedUpdate) async throws {
        lock.withLock { inserted.append(update) }
    }
}

func makeDeps(
    instanceId: String = "local-instance",
    hostname: String = "local-host",
    localSdKeys: [String] = ["sd-A", "sd-B"],
    trustedPeers: MockTrustedPeers = MockTrustedPeers(),
    peerPendingUpdates: MockPeerPendingUpdates = MockPeerPendingUpdates(),
    recentItems: [ActivityItem] = [],
    stateVector: Data? = nil,
    missingUpdates: [MissingUpdate] = [],
    applied: UnsafeMutablePointer<[ReceivedUpdate]>? = nil,
    catalogRecords: [CatalogRecord] = [],
    upserted: UnsafeMutablePointer<[CatalogRecord]>? = nil,
    requestApprovalResult: Bool = true
) -> PeerSyncDependencies {
    PeerSyncDependencies(
        instanceId: instanceId,
        hostname: hostname,
        appVersion: "1.0.0",
        localSdKeys: localSdKeys,
        trustedPeers: trustedPeers,
        peerPendingUpdates: peerPendingUpdates,
        getRecentItems: { _, _ in recentItems },
        getStateVector: { _, _ in stateVector },
        computeMissingUpdates: { _, _, _ in missingUpdates },
        applyUpdate: { update in
            applied?.pointee.append(update)
        },
        getCatalogRecords: { _ in catalogRecords },
        upsertRecord: { record in
            upserted?.pointee.append(record)
        },
        requestApproval: { _ in requestApprovalResult }
    )
}

func runBothSides(depsA: PeerSyncDependencies, depsB: PeerSyncDependencies) async {
    let (sessionA, sessionB) = MockPeerSyncSession.createPair()
    let coordA = PeerSyncCoordinator(deps: depsA)
    let coordB = PeerSyncCoordinator(deps: depsB)
    await withTaskGroup(of: Void.self) { group in
        group.addTask { await coordA.run(session: sessionA) }
        group.addTask { await coordB.run(session: sessionB) }
    }
}

/// Wraps a MockPeerSyncSession and intercepts outgoing sync_complete messages.
/// Instead of delivering sync_complete to the peer, it closes the peer's session.
/// This deterministically simulates the MCSession race where the peer disconnects
/// before delivering their sync_complete (e.g. mcSession.disconnect() drops buffered frames).
final class SyncCompleteDropperSession: PeerSyncSession, @unchecked Sendable {
    private let inner: MockPeerSyncSession
    private let peerToClose: MockPeerSyncSession

    var closed: Bool { inner.closed }

    init(inner: MockPeerSyncSession, peerToClose: MockPeerSyncSession) {
        self.inner = inner
        self.peerToClose = peerToClose
    }

    func onMessage(_ handler: @escaping @Sendable (Data) -> Void) { inner.onMessage(handler) }
    func onClose(_ handler: @escaping @Sendable () -> Void) { inner.onClose(handler) }
    func close() { inner.close() }

    func sendMessage(_ data: Data) async throws {
        let msgType = try? PeerMessageEncoding.decodeType(from: data)
        if msgType == .syncComplete {
            // Yield so the peer can enter its step-7 receive loop, then close it
            // instead of delivering the message — triggering sessionClosed on the peer.
            await Task.yield()
            peerToClose.close()
        } else {
            try await inner.sendMessage(data)
        }
    }
}

// MARK: - Tests

final class PeerSyncCoordinatorTests: XCTestCase {

    // MARK: - Handshake / SD Key Intersection

    func testCompletesMinimalSessionWhenSDKeysOverlap() async throws {
        let peersA = MockTrustedPeers()
        let depsA = makeDeps(localSdKeys: ["sd-A", "sd-B"], trustedPeers: peersA)
        let depsB = makeDeps(instanceId: "remote-instance", hostname: "remote-host", localSdKeys: ["sd-B", "sd-C"])

        let (sessionA, sessionB) = MockPeerSyncSession.createPair()
        let coordA = PeerSyncCoordinator(deps: depsA)
        let coordB = PeerSyncCoordinator(deps: depsB)
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await coordA.run(session: sessionA) }
            group.addTask { await coordB.run(session: sessionB) }
        }

        XCTAssertTrue(sessionA.closed)
        XCTAssertTrue(sessionB.closed)
    }

    func testClosesImmediatelyWhenNoSDKeyOverlap() async throws {
        var approvalCalledA = false
        var approvalCalledB = false

        let depsA = PeerSyncDependencies(
            instanceId: "local", hostname: "local-host", appVersion: "1.0",
            localSdKeys: ["sd-A"],
            trustedPeers: MockTrustedPeers(),
            peerPendingUpdates: MockPeerPendingUpdates(),
            getRecentItems: { _, _ in [] },
            getStateVector: { _, _ in nil },
            computeMissingUpdates: { _, _, _ in [] },
            applyUpdate: { _ in },
            getCatalogRecords: { _ in [] },
            upsertRecord: { _ in },
            requestApproval: { _ in approvalCalledA = true; return true }
        )
        let depsB = PeerSyncDependencies(
            instanceId: "remote", hostname: "remote-host", appVersion: "1.0",
            localSdKeys: ["sd-Z"],
            trustedPeers: MockTrustedPeers(),
            peerPendingUpdates: MockPeerPendingUpdates(),
            getRecentItems: { _, _ in [] },
            getStateVector: { _, _ in nil },
            computeMissingUpdates: { _, _, _ in [] },
            applyUpdate: { _ in },
            getCatalogRecords: { _ in [] },
            upsertRecord: { _ in },
            requestApproval: { _ in approvalCalledB = true; return true }
        )

        let (sessionA, sessionB) = MockPeerSyncSession.createPair()
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await PeerSyncCoordinator(deps: depsA).run(session: sessionA) }
            group.addTask { await PeerSyncCoordinator(deps: depsB).run(session: sessionB) }
        }

        XCTAssertFalse(approvalCalledA, "requestApproval should not be called when no common SDs")
        XCTAssertFalse(approvalCalledB, "requestApproval should not be called when no common SDs")
        XCTAssertTrue(sessionA.closed)
        XCTAssertTrue(sessionB.closed)
    }

    // MARK: - Approval Flow

    func testRequestsApprovalForUnknownPeer() async throws {
        var approvalCalledWith: PeerInfo?
        let depsA = PeerSyncDependencies(
            instanceId: "local", hostname: "local-host", appVersion: "1.0",
            localSdKeys: ["sd-A"],
            trustedPeers: MockTrustedPeers(),
            peerPendingUpdates: MockPeerPendingUpdates(),
            getRecentItems: { _, _ in [] },
            getStateVector: { _, _ in nil },
            computeMissingUpdates: { _, _, _ in [] },
            applyUpdate: { _ in },
            getCatalogRecords: { _ in [] },
            upsertRecord: { _ in },
            requestApproval: { info in approvalCalledWith = info; return true }
        )
        let depsB = makeDeps(instanceId: "remote-instance", localSdKeys: ["sd-A"])
        await runBothSides(depsA: depsA, depsB: depsB)

        XCTAssertEqual(approvalCalledWith?.instanceId, "remote-instance")
    }

    func testApprovalInfoIncludesRemoteAppVersion() async throws {
        var approvalCalledWith: PeerInfo?
        let depsA = PeerSyncDependencies(
            instanceId: "local", hostname: "local-host", appVersion: "1.0",
            localSdKeys: ["sd-A"],
            trustedPeers: MockTrustedPeers(),
            peerPendingUpdates: MockPeerPendingUpdates(),
            getRecentItems: { _, _ in [] },
            getStateVector: { _, _ in nil },
            computeMissingUpdates: { _, _, _ in [] },
            applyUpdate: { _ in },
            getCatalogRecords: { _ in [] },
            upsertRecord: { _ in },
            requestApproval: { info in approvalCalledWith = info; return true }
        )
        let depsB = PeerSyncDependencies(
            instanceId: "remote-instance", hostname: "remote-host", appVersion: "2.5.0",
            localSdKeys: ["sd-A"],
            trustedPeers: MockTrustedPeers(),
            peerPendingUpdates: MockPeerPendingUpdates(),
            getRecentItems: { _, _ in [] },
            getStateVector: { _, _ in nil },
            computeMissingUpdates: { _, _, _ in [] },
            applyUpdate: { _ in },
            getCatalogRecords: { _ in [] },
            upsertRecord: { _ in },
            requestApproval: { _ in true }
        )
        await runBothSides(depsA: depsA, depsB: depsB)
        XCTAssertEqual(approvalCalledWith?.appVersion, "2.5.0")
    }

    func testSkipsApprovalForAlreadyTrustedPeer() async throws {
        let peersA = MockTrustedPeers()
        peersA.preset(TrustedPeer(instanceId: "remote-instance", deviceName: "remote-host", sharedSdKeys: ["sd-A"], approvedAt: 1000))
        let peersB = MockTrustedPeers()
        peersB.preset(TrustedPeer(instanceId: "local-instance", deviceName: "local-host", sharedSdKeys: ["sd-A"], approvedAt: 1000))

        var approvalCalledA = false
        let depsA = PeerSyncDependencies(
            instanceId: "local-instance", hostname: "local-host", appVersion: "1.0",
            localSdKeys: ["sd-A"],
            trustedPeers: peersA,
            peerPendingUpdates: MockPeerPendingUpdates(),
            getRecentItems: { _, _ in [] },
            getStateVector: { _, _ in nil },
            computeMissingUpdates: { _, _, _ in [] },
            applyUpdate: { _ in },
            getCatalogRecords: { _ in [] },
            upsertRecord: { _ in },
            requestApproval: { _ in approvalCalledA = true; return true }
        )
        let depsB = makeDeps(instanceId: "remote-instance", localSdKeys: ["sd-A"], trustedPeers: peersB)
        await runBothSides(depsA: depsA, depsB: depsB)

        XCTAssertFalse(approvalCalledA, "requestApproval should not be called for trusted peer")
    }

    func testSavesTrustWhenFirstApproved() async throws {
        let peersA = MockTrustedPeers()
        let depsA = makeDeps(localSdKeys: ["sd-A"], trustedPeers: peersA)
        let depsB = makeDeps(instanceId: "remote-instance", localSdKeys: ["sd-A"])
        await runBothSides(depsA: depsA, depsB: depsB)

        XCTAssertEqual(peersA.addCalled.count, 1)
        XCTAssertEqual(peersA.addCalled.first?.instanceId, "remote-instance")
        XCTAssertEqual(peersA.addCalled.first?.sharedSdKeys, ["sd-A"])
    }

    func testClosesWhenLocalDeclines() async throws {
        let depsA = PeerSyncDependencies(
            instanceId: "local", hostname: "local-host", appVersion: "1.0",
            localSdKeys: ["sd-A"],
            trustedPeers: MockTrustedPeers(),
            peerPendingUpdates: MockPeerPendingUpdates(),
            getRecentItems: { _, _ in [] },
            getStateVector: { _, _ in nil },
            computeMissingUpdates: { _, _, _ in [] },
            applyUpdate: { _ in },
            getCatalogRecords: { _ in [] },
            upsertRecord: { _ in },
            requestApproval: { _ in false }
        )
        let peersA = MockTrustedPeers()
        let depsB = makeDeps(instanceId: "remote-instance", localSdKeys: ["sd-A"], trustedPeers: peersA)

        let (sessionA, sessionB) = MockPeerSyncSession.createPair()
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await PeerSyncCoordinator(deps: depsA).run(session: sessionA) }
            group.addTask { await PeerSyncCoordinator(deps: depsB).run(session: sessionB) }
        }

        XCTAssertTrue(sessionA.closed)
        XCTAssertTrue(sessionB.closed)
        XCTAssertEqual(peersA.addCalled.count, 0, "trust should not be saved when declined")
    }

    func testClosesWhenRemoteDeclines() async throws {
        let depsA = makeDeps(localSdKeys: ["sd-A"])
        let depsB = PeerSyncDependencies(
            instanceId: "remote-instance", hostname: "remote-host", appVersion: "1.0",
            localSdKeys: ["sd-A"],
            trustedPeers: MockTrustedPeers(),
            peerPendingUpdates: MockPeerPendingUpdates(),
            getRecentItems: { _, _ in [] },
            getStateVector: { _, _ in nil },
            computeMissingUpdates: { _, _, _ in [] },
            applyUpdate: { _ in },
            getCatalogRecords: { _ in [] },
            upsertRecord: { _ in },
            requestApproval: { _ in false }
        )

        let (sessionA, sessionB) = MockPeerSyncSession.createPair()
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await PeerSyncCoordinator(deps: depsA).run(session: sessionA) }
            group.addTask { await PeerSyncCoordinator(deps: depsB).run(session: sessionB) }
        }

        XCTAssertTrue(sessionA.closed)
        XCTAssertTrue(sessionB.closed)
    }

    // MARK: - Ring Buffer

    func testRecordsCompletedSessionInRingBuffer() async throws {
        let depsA = makeDeps(localSdKeys: ["sd-A"])
        let depsB = makeDeps(instanceId: "remote-instance", hostname: "remote-host", localSdKeys: ["sd-A"])

        let (sessionA, sessionB) = MockPeerSyncSession.createPair()
        let coordA = PeerSyncCoordinator(deps: depsA)
        await withTaskGroup(of: Void.self) { group in
            group.addTask { await coordA.run(session: sessionA) }
            group.addTask { await PeerSyncCoordinator(deps: depsB).run(session: sessionB) }
        }

        let sessions = await coordA.getRecentSessions()
        XCTAssertEqual(sessions.count, 1)
        XCTAssertEqual(sessions[0].peerInstanceId, "remote-instance")
    }

    func testCapsRingBufferAtFive() async throws {
        let coordA = PeerSyncCoordinator(deps: makeDeps(localSdKeys: ["sd-A"]))
        for i in 0..<7 {
            let depsB = makeDeps(instanceId: "remote-\(i)", localSdKeys: ["sd-A"])
            let (a, b) = MockPeerSyncSession.createPair()
            await withTaskGroup(of: Void.self) { group in
                group.addTask { await coordA.run(session: a) }
                group.addTask { await PeerSyncCoordinator(deps: depsB).run(session: b) }
            }
        }
        let sessions = await coordA.getRecentSessions()
        XCTAssertEqual(sessions.count, 5)
    }

    // MARK: - Update Transfer

    func testAppliesReceivedUpdate() async throws {
        let remoteUpdate = Data([0xab, 0xcd])
        var appliedUpdates: [ReceivedUpdate] = []
        let lock = NSLock()

        let depsA = PeerSyncDependencies(
            instanceId: "local", hostname: "local-host", appVersion: "1.0",
            localSdKeys: ["sd-A"],
            trustedPeers: MockTrustedPeers(),
            peerPendingUpdates: MockPeerPendingUpdates(),
            getRecentItems: { _, _ in [ActivityItem(itemType: "note", itemId: "note-1", lastModified: 100, sdKey: "sd-A")] },
            getStateVector: { _, _ in Data([0x01]) },
            computeMissingUpdates: { _, _, _ in [] },
            applyUpdate: { u in lock.withLock { appliedUpdates.append(u) } },
            getCatalogRecords: { _ in [] },
            upsertRecord: { _ in },
            requestApproval: { _ in true }
        )
        let depsB = PeerSyncDependencies(
            instanceId: "remote-instance", hostname: "remote-host", appVersion: "1.0",
            localSdKeys: ["sd-A"],
            trustedPeers: MockTrustedPeers(),
            peerPendingUpdates: MockPeerPendingUpdates(),
            getRecentItems: { _, _ in [ActivityItem(itemType: "note", itemId: "note-1", lastModified: 200, sdKey: "sd-A")] },
            getStateVector: { _, _ in Data([0x01, 0x02]) },
            computeMissingUpdates: { _, _, _ in [MissingUpdate(senderInstanceId: "remote-instance", senderSequence: 1, updateData: remoteUpdate)] },
            applyUpdate: { _ in },
            getCatalogRecords: { _ in [] },
            upsertRecord: { _ in },
            requestApproval: { _ in true }
        )

        await runBothSides(depsA: depsA, depsB: depsB)

        let applied = lock.withLock { appliedUpdates }
        XCTAssertTrue(applied.contains { u in
            u.itemType == "note" && u.itemId == "note-1" &&
            u.senderInstanceId == "remote-instance" && u.senderSequence == 1 &&
            u.updateData == remoteUpdate
        }, "Local side should apply update from remote")
    }

    // MARK: - Catalog Record Exchange (Step 4.5)

    func testUpsertsCatalogRecordsReceivedFromPeer() async throws {
        let noteRecord = CatalogRecord.note(CatalogRecord.NotePayload(
            id: "note-1", sdKey: "sd-A", title: "Hello", folderId: nil,
            created: 1000, modified: 2000, deleted: false, pinned: false,
            contentPreview: "p", contentText: "t",
            listPosition: nil, folderListPosition: nil, headingsJson: nil
        ))

        var upsertedByA: [CatalogRecord] = []
        let lock = NSLock()

        let depsA = makeDeps(
            localSdKeys: ["sd-A"],
            upserted: withUnsafeMutablePointer(to: &upsertedByA, { $0 })
        )
        let depsB = makeDeps(
            instanceId: "remote-instance",
            localSdKeys: ["sd-A"],
            catalogRecords: [noteRecord]
        )

        await runBothSides(depsA: depsA, depsB: depsB)
        _ = lock  // suppress unused warning

        XCTAssertEqual(upsertedByA.count, 1, "A should have upserted 1 catalog record from B")
        if case let .note(p) = upsertedByA.first {
            XCTAssertEqual(p.id, "note-1")
            XCTAssertEqual(p.title, "Hello")
        } else {
            XCTFail("Expected a note record")
        }
    }

    func testCatalogExchangeDoesNotHappenWhenNoSharedSDs() async throws {
        var upsertCalledA = false

        let depsA = PeerSyncDependencies(
            instanceId: "local", hostname: "local-host", appVersion: "1.0",
            localSdKeys: ["sd-A"],
            trustedPeers: MockTrustedPeers(),
            peerPendingUpdates: MockPeerPendingUpdates(),
            getRecentItems: { _, _ in [] },
            getStateVector: { _, _ in nil },
            computeMissingUpdates: { _, _, _ in [] },
            applyUpdate: { _ in },
            getCatalogRecords: { _ in [] },
            upsertRecord: { _ in upsertCalledA = true },
            requestApproval: { _ in true }
        )
        let depsB = makeDeps(instanceId: "remote-instance", localSdKeys: ["sd-DIFFERENT"])

        await runBothSides(depsA: depsA, depsB: depsB)

        XCTAssertFalse(upsertCalledA, "upsertRecord should not be called when no shared SDs")
    }

    func testCatalogExchangeCalledWithSharedSdKeys() async throws {
        var getCatalogCalledWithKeys: [String]?
        let lock = NSLock()

        let depsA = PeerSyncDependencies(
            instanceId: "local", hostname: "local-host", appVersion: "1.0",
            localSdKeys: ["sd-A", "sd-B"],
            trustedPeers: MockTrustedPeers(),
            peerPendingUpdates: MockPeerPendingUpdates(),
            getRecentItems: { _, _ in [] },
            getStateVector: { _, _ in nil },
            computeMissingUpdates: { _, _, _ in [] },
            applyUpdate: { _ in },
            getCatalogRecords: { keys in
                lock.withLock { getCatalogCalledWithKeys = keys }
                return []
            },
            upsertRecord: { _ in },
            requestApproval: { _ in true }
        )
        // B only knows about sd-A (shared key between A and B)
        let depsB = makeDeps(instanceId: "remote-instance", localSdKeys: ["sd-A", "sd-C"])

        await runBothSides(depsA: depsA, depsB: depsB)

        let keys = lock.withLock { getCatalogCalledWithKeys }
        XCTAssertEqual(keys?.sorted(), ["sd-A"], "getCatalogRecords should be called with shared SD keys only")
    }

    // MARK: - Session Close Race Condition (Step 7)

    func testSessionClosedInStep7TreatedAsSuccess() async throws {
        // Regression: when B finishes sending its updates and closes, MCSession fires
        // session(_:peer:didChange:) → .notConnected on A before A receives B's sync_complete.
        // A's MessageQueue.close() is called (clearing the buffer), so A's step-7 receive()
        // throws sessionClosed. This should be treated as success since the data was exchanged.
        //
        // SyncCompleteDropperSession simulates this deterministically: B's sendMessage(sync_complete)
        // closes A's session instead of delivering the message, ensuring A always hits sessionClosed.
        let depsA = makeDeps(
            instanceId: "local-instance",
            localSdKeys: ["sd-A"],
            recentItems: [ActivityItem(itemType: "note", itemId: "note-1", lastModified: 100, sdKey: "sd-A")],
            stateVector: Data([0x01])
        )
        let depsB = makeDeps(
            instanceId: "remote-instance",
            localSdKeys: ["sd-A"],
            recentItems: [ActivityItem(itemType: "note", itemId: "note-1", lastModified: 200, sdKey: "sd-A")],
            stateVector: Data([0x01, 0x02]),
            missingUpdates: [MissingUpdate(senderInstanceId: "remote-instance", senderSequence: 1, updateData: Data([0xAB, 0xCD]))]
        )

        let (innerA, innerB) = MockPeerSyncSession.createPair()
        let sessionA = innerA
        // B's session intercepts sync_complete and closes A instead of delivering the message
        let sessionB = SyncCompleteDropperSession(inner: innerB, peerToClose: innerA)

        let coordA = PeerSyncCoordinator(deps: depsA)
        let coordB = PeerSyncCoordinator(deps: depsB)

        var resultA: Result<SyncSessionRecord, Error>?
        var resultB: Result<SyncSessionRecord, Error>?
        await withTaskGroup(of: Void.self) { group in
            group.addTask { resultA = await coordA.run(session: sessionA) }
            group.addTask { resultB = await coordB.run(session: sessionB) }
        }

        switch resultA! {
        case .success: break
        case .failure(let e): XCTFail("Side A failed: \(e) — expected success when peer closes mid-step-7")
        }
        switch resultB! {
        case .success: break
        case .failure(let e): XCTFail("Side B failed: \(e)")
        }
    }
}
