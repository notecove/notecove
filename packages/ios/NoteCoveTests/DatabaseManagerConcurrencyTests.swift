import XCTest
@testable import NoteCove

/// GREEN: DatabaseManager's GRDB-backed CRUD methods are callable without a MainActor
/// hop — GRDB's DatabasePool is itself thread-safe for concurrent reads/writes, and none of
/// these methods touch @Published state or UIKit. DatabaseManager's CRUD methods are now
/// `nonisolated` (the class itself stays @MainActor for its @Published/UIKit-facing members),
/// so the calls below are plain nonisolated calls with no `await MainActor.run` hop.
final class DatabaseManagerConcurrencyTests: XCTestCase {
    override func setUp() async throws {
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("DatabaseManagerConcurrencyTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        let dbURL = tempDir.appendingPathComponent("test.sqlite")
        try await DatabaseManager.shared.setupDatabase(at: dbURL)
    }

    override func tearDown() async throws {
        await DatabaseManager.shared.reset()
    }

    func test_fetchNote_reachableWithoutMainActorHop() throws {
        // No `await MainActor.run { ... }` and no `await` at all — a plain
        // nonisolated call directly on `.shared`.
        _ = try DatabaseManager.shared.fetchNote(id: "non-existent")
    }

    func test_getTask_reachableWithoutMainActorHop() throws {
        _ = try DatabaseManager.shared.getTask(id: "non-existent")
    }
}
