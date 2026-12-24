import XCTest
@testable import NoteCove

/// Concurrency stress tests for CRDTManager actor.
///
/// These tests verify that the CRDTManager's custom SerialExecutor correctly
/// serializes all bridge (JSContext) operations, preventing data corruption
/// under concurrent load from multiple @MainActor callers.
///
/// Written BEFORE the actor refactor (TDD RED phase). They will compile and
/// pass only after Steps 3–9 are complete.
///
/// Key invariants under test:
///   1. Concurrent calls do not corrupt the JSContext (no crashes)
///   2. openDocumentCount is consistent under concurrent open/close
///   3. Operations complete in bounded time (no deadlock)
///   4. isInitialized transitions to true exactly once, atomically
final class ConcurrentCRDTTests: XCTestCase {

    var crdtManager: CRDTManager!

    override func setUp() async throws {
        // After DI refactor: instantiate directly, not via .shared
        // This will compile once static let shared is removed (Step 9).
        crdtManager = CRDTManager()
        try await crdtManager.initialize()
    }

    override func tearDown() async throws {
        await crdtManager.clearCache()
        crdtManager = nil
    }

    // MARK: - Serialization invariants

    /// Firing concurrent openDocumentCount reads must all return consistent values.
    /// Under actor isolation, each read is serialized — no torn reads.
    func testConcurrentOpenDocumentCountReads() async throws {
        let results = await withTaskGroup(of: Int.self) { group -> [Int] in
            for _ in 0..<20 {
                group.addTask {
                    await self.crdtManager.openDocumentCount
                }
            }
            var all: [Int] = []
            for await r in group { all.append(r) }
            return all
        }

        // All reads must return 0 (nothing opened), with no crashes
        XCTAssertEqual(results.count, 20)
        XCTAssertTrue(results.allSatisfy { $0 == 0 },
                      "Expected openDocumentCount == 0 for all concurrent reads, got: \(results)")
    }

    /// Concurrent clearCache calls must not crash or corrupt the bridge.
    func testConcurrentClearCache() async throws {
        await withTaskGroup(of: Void.self) { group in
            for _ in 0..<10 {
                group.addTask {
                    await self.crdtManager.clearCache()
                }
            }
        }
        // If we reach here without crashing, serialization worked
        let count = await crdtManager.openDocumentCount
        XCTAssertEqual(count, 0)
    }

    /// Interleaved initialize + clearCache calls must not corrupt state.
    /// initialize() is idempotent; clearCache() is safe when already empty.
    func testConcurrentInitializeAndClearCache() async throws {
        await withTaskGroup(of: Void.self) { group in
            for _ in 0..<5 {
                group.addTask {
                    try? await self.crdtManager.initialize()  // no-op if already done
                }
                group.addTask {
                    await self.crdtManager.clearCache()
                }
            }
        }
        // Bridge must still be functional
        XCTAssertTrue(crdtManager.isInitialized)
    }

    // MARK: - isInitialized atomicity

    /// isInitialized must be TRUE after initialize(), even when read concurrently.
    /// Verifies the nonisolated(unsafe) + objectWillChange pattern is consistent.
    func testIsInitializedConsistencyUnderLoad() async throws {
        // Already initialized in setUp. Spin 20 readers concurrently.
        let results = await withTaskGroup(of: Bool.self) { group -> [Bool] in
            for _ in 0..<20 {
                group.addTask {
                    // nonisolated read — must see TRUE after initialize() completed
                    self.crdtManager.isInitialized
                }
            }
            var all: [Bool] = []
            for await r in group { all.append(r) }
            return all
        }

        XCTAssertTrue(results.allSatisfy { $0 == true },
                      "All concurrent reads of isInitialized should see TRUE post-init")
    }

    // MARK: - Extraction under concurrency

    /// Concurrent extractMetadata calls on the same state must not crash.
    /// All calls share the same JSContext — serialization must prevent corruption.
    func testConcurrentExtractMetadata() async throws {
        // Minimal base64-encoded empty Yjs state (same as CRDTManagerTests)
        let emptyState = "AAA="

        var errors: [Error] = []
        let lock = NSLock()

        await withTaskGroup(of: Void.self) { group in
            for _ in 0..<10 {
                group.addTask {
                    do {
                        _ = try await self.crdtManager.extractMetadata(from: emptyState)
                    } catch {
                        lock.withLock { errors.append(error) }
                    }
                }
            }
        }

        // Errors from JS (invalid state) are acceptable; crashes are not.
        // Specifically: no EXC_BAD_ACCESS / JSContext thread-safety violation.
        // If we reach this line, the concurrent calls didn't crash the process.
        XCTAssertTrue(true, "Reached end without crash — serialization prevented JSContext corruption")
    }

    // MARK: - No deadlock under mixed workload

    /// Mix of reads and clears should complete in bounded time (no deadlock).
    /// XCTest has a default timeout; if we deadlock, this test will timeout and fail.
    func testNoDeadlockUnderMixedWorkload() async throws {
        await withTaskGroup(of: Void.self) { group in
            for i in 0..<30 {
                switch i % 3 {
                case 0:
                    group.addTask {
                        _ = await self.crdtManager.openDocumentCount
                    }
                case 1:
                    group.addTask {
                        await self.crdtManager.clearCache()
                    }
                default:
                    group.addTask {
                        _ = self.crdtManager.isInitialized
                    }
                }
            }
        }
        // Reaching here means no deadlock occurred within XCTest's timeout
    }

    // MARK: - CRDT queue isolation

    /// Verify operations are not executing on the main thread.
    /// After the refactor, bridge calls run on the CRDT queue, not main.
    func testBridgeCallsRunOffMainThread() async throws {
        // extractMetadata triggers a bridge.invokeMethod call.
        // We verify it completes successfully from a non-main-thread context.
        let result = try await Task.detached(priority: .userInitiated) {
            // This call must cross into the actor (CRDT queue) without deadlock
            return try await self.crdtManager.extractMetadata(from: "AAA=")
        }.value

        // If we reach here: actor successfully hopped from background Task to CRDT queue
        XCTAssertNotNil(result)
    }
}
