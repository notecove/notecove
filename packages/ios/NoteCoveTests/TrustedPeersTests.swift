import XCTest
import GRDB
@testable import NoteCove

/// Tests for trusted_peers database table and operations (migration v34).
@MainActor
final class TrustedPeersTests: XCTestCase {
    var testDatabaseURL: URL!

    override func setUpWithError() throws {
        let tempDir = FileManager.default.temporaryDirectory
        testDatabaseURL = tempDir.appendingPathComponent("test-trusted-peers-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)
    }

    override func tearDownWithError() throws {
        if let url = testDatabaseURL {
            try? FileManager.default.removeItem(at: url)
        }
    }

    // MARK: - Schema Tests

    func testTrustedPeersTableExists() throws {
        let exists = try DatabaseManager.shared.pool.read { db in
            try db.tableExists("trusted_peers")
        }
        XCTAssertTrue(exists, "trusted_peers table should exist after migration v34")
    }

    // MARK: - upsertTrustedPeer / fetchTrustedPeer

    func testInsertAndFetchTrustedPeer() throws {
        try DatabaseManager.shared.upsertTrustedPeer(
            instanceId: "inst-abc",
            deviceName: "MacBook Pro",
            sharedSdKeys: ["sd-key-1", "sd-key-2"],
            approvedAt: 1_700_000_000_000
        )

        let record = try DatabaseManager.shared.fetchTrustedPeer(instanceId: "inst-abc")
        XCTAssertNotNil(record)
        XCTAssertEqual(record?.instanceId, "inst-abc")
        XCTAssertEqual(record?.deviceName, "MacBook Pro")
        XCTAssertEqual(record?.approvedAt, 1_700_000_000_000)

        let keys = try JSONDecoder().decode([String].self, from: Data(record!.sharedSdKeys.utf8))
        XCTAssertEqual(keys, ["sd-key-1", "sd-key-2"])
    }

    func testFetchReturnsNilForUnknownPeer() throws {
        let record = try DatabaseManager.shared.fetchTrustedPeer(instanceId: "nonexistent")
        XCTAssertNil(record)
    }

    func testUpsertUpdatesExistingPeer() throws {
        try DatabaseManager.shared.upsertTrustedPeer(
            instanceId: "inst-abc",
            deviceName: "Old Name",
            sharedSdKeys: ["sd-1"],
            approvedAt: 1_000
        )
        try DatabaseManager.shared.upsertTrustedPeer(
            instanceId: "inst-abc",
            deviceName: "New Name",
            sharedSdKeys: ["sd-1", "sd-2"],
            approvedAt: 2_000
        )

        let record = try DatabaseManager.shared.fetchTrustedPeer(instanceId: "inst-abc")
        XCTAssertEqual(record?.deviceName, "New Name")
        XCTAssertEqual(record?.approvedAt, 2_000)
        let keys = try JSONDecoder().decode([String].self, from: Data(record!.sharedSdKeys.utf8))
        XCTAssertEqual(keys, ["sd-1", "sd-2"])
    }

    func testEmptySharedSdKeysRoundTrips() throws {
        try DatabaseManager.shared.upsertTrustedPeer(
            instanceId: "inst-empty",
            deviceName: "iPhone",
            sharedSdKeys: [],
            approvedAt: 1_000
        )
        let record = try DatabaseManager.shared.fetchTrustedPeer(instanceId: "inst-empty")
        XCTAssertNotNil(record)
        let keys = try JSONDecoder().decode([String].self, from: Data(record!.sharedSdKeys.utf8))
        XCTAssertEqual(keys, [])
    }

    // MARK: - fetchAllTrustedPeers

    func testFetchAllReturnsEmptyWhenNoneExist() throws {
        let peers = try DatabaseManager.shared.fetchAllTrustedPeers()
        XCTAssertTrue(peers.isEmpty)
    }

    func testFetchAllReturnsAllInsertedPeers() throws {
        for i in 1...3 {
            try DatabaseManager.shared.upsertTrustedPeer(
                instanceId: "inst-\(i)",
                deviceName: "Device \(i)",
                sharedSdKeys: ["sd-\(i)"],
                approvedAt: Int64(i) * 1_000
            )
        }
        let peers = try DatabaseManager.shared.fetchAllTrustedPeers()
        XCTAssertEqual(peers.count, 3)
        let ids = peers.map(\.instanceId).sorted()
        XCTAssertEqual(ids, ["inst-1", "inst-2", "inst-3"])
    }

    // MARK: - deleteTrustedPeer

    func testDeleteRemovesPeer() throws {
        try DatabaseManager.shared.upsertTrustedPeer(
            instanceId: "inst-abc",
            deviceName: "MacBook",
            sharedSdKeys: [],
            approvedAt: 1_000
        )
        try DatabaseManager.shared.deleteTrustedPeer(instanceId: "inst-abc")
        let record = try DatabaseManager.shared.fetchTrustedPeer(instanceId: "inst-abc")
        XCTAssertNil(record)
    }

    func testDeleteIsNoOpForNonexistentPeer() throws {
        XCTAssertNoThrow(try DatabaseManager.shared.deleteTrustedPeer(instanceId: "nonexistent"))
    }

    func testDeleteDoesNotAffectOtherPeers() throws {
        try DatabaseManager.shared.upsertTrustedPeer(instanceId: "inst-1", deviceName: "A", sharedSdKeys: [], approvedAt: 1)
        try DatabaseManager.shared.upsertTrustedPeer(instanceId: "inst-2", deviceName: "B", sharedSdKeys: [], approvedAt: 2)
        try DatabaseManager.shared.deleteTrustedPeer(instanceId: "inst-1")
        let record = try DatabaseManager.shared.fetchTrustedPeer(instanceId: "inst-2")
        XCTAssertNotNil(record)
    }
}
