import XCTest
@testable import NoteCove

/// The storage components, running against an SD registered as encrypted, must leave only NCE1
/// ciphertext on disk and still read their own data back.
@MainActor
final class EncryptedSDComponentTests: XCTestCase {
    private var root: URL!
    private let registry = SDKeyRegistry.shared

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("enc-sd-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        registry.registerUnlocked(root: root, keyId: SDCrypto.randomBytes(16), contentKey: SDCrypto.randomBytes(32))
    }

    override func tearDownWithError() throws {
        registry.unregister(root: root)
        try? FileManager.default.removeItem(at: root)
    }

    private func assertCiphertextOnDisk(_ url: URL, secret: String, file: StaticString = #filePath, line: UInt = #line) throws {
        let raw = try Data(contentsOf: url)
        XCTAssertEqual(raw.prefix(4), Data("NCE1".utf8), "\(url.lastPathComponent) is not NCE1", file: file, line: line)
        XCTAssertNil(raw.range(of: Data(secret.utf8)), "\(url.lastPathComponent) holds plaintext", file: file, line: line)
    }

    func testActivityLoggerWritesCiphertextAndReloadsItsSequenceNumbers() throws {
        let logger = ActivityLogger.shared
        logger.resetForTesting()
        let dir = root.appendingPathComponent("activity")
        logger.configureForTesting(profileId: "p1", instanceId: "i1", activityDir: dir)
        let n = logger.getNextSequenceNumber(itemType: .note, itemId: "SECRETNOTEID")
        logger.recordActivity(itemType: .note, itemId: "SECRETNOTEID", sequenceNumber: n)
        logger.recordActivity(itemType: .note, itemId: "SECRETNOTEID", sequenceNumber: n + 1)

        let logFile = try XCTUnwrap(logger.getLogPath())
        try assertCiphertextOnDisk(logFile, secret: "SECRETNOTEID")

        // A fresh start reads the sequence numbers back through decryption
        logger.resetForTesting()
        logger.configureForTesting(profileId: "p1", instanceId: "i1", activityDir: dir)
        XCTAssertEqual(logger.getNextSequenceNumber(itemType: .note, itemId: "SECRETNOTEID"), n + 2)
        logger.resetForTesting()
    }

    func testDeletionLoggerWritesCiphertextAndReadsBack() throws {
        let logger = DeletionLogger.shared
        logger.resetForTesting()
        logger.configureForTesting(profileId: "p1", instanceId: "i1", storageDir: root)
        let clock = ["i1": VectorClockEntry(sequence: 1, offset: 0, file: "i1.log")]
        logger.recordDeletion(itemType: "note", itemId: "SECRETDELETED", timestamp: 42, vectorClock: clock)
        logger.recordDeletion(itemType: "note", itemId: "SECRETDELETED2", timestamp: 43, vectorClock: clock)

        try assertCiphertextOnDisk(try XCTUnwrap(logger.getLogPath()), secret: "SECRETDELETED")
        XCTAssertEqual(logger.readDeletions().map(\.itemId), ["SECRETDELETED", "SECRETDELETED2"])
        XCTAssertEqual(DeletionLogger.readAllDeletions(sdURL: root).count, 2)
        logger.resetForTesting()
    }

    func testSyncManifestIsWrittenAsCiphertext() async throws {
        let dbURL = FileManager.default.temporaryDirectory.appendingPathComponent("enc-manifest-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: dbURL)
        defer { DatabaseManager.shared.reset(); try? FileManager.default.removeItem(at: dbURL) }

        let file = try await SyncManifestWriter(dbManager: .shared, sdURL: root, sdId: "SECRETSDID").write()
        try assertCiphertextOnDisk(file, secret: "SECRETSDID")
        let json = try JSONSerialization.jsonObject(with: SDFileGateway.shared.readFile(file)) as? [String: Any]
        XCTAssertEqual(json?["sdId"] as? String, "SECRETSDID")
    }
}
