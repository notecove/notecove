import XCTest
@testable import NoteCove

@MainActor
final class CloudDownloadWaiterTests: XCTestCase {
    var testDir: URL!

    override func setUpWithError() throws {
        testDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("test-cdw-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: testDir, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: testDir)
    }

    // MARK: - Immediate completion

    func testReturnsImmediatelyWhenCountIsZero() async {
        let waiter = CloudDownloadWaiter(getPendingCount: { _ in 0 })
        let result = await waiter.wait(directory: testDir, timeout: 5, pollInterval: 0.1, onCount: { _ in })
        XCTAssertTrue(result, "Should return true when count is already 0")
    }

    func testCallsOnCountWithZeroBeforeReturningTrue() async {
        var receivedCounts: [Int] = []
        let waiter = CloudDownloadWaiter(getPendingCount: { _ in 0 })
        let result = await waiter.wait(directory: testDir, timeout: 5, pollInterval: 0.1) { count in
            receivedCounts.append(count)
        }
        XCTAssertTrue(result)
        XCTAssertEqual(receivedCounts, [0], "onCount must be called with 0 before returning true")
    }

    // MARK: - Polling to completion

    func testReturnsWhenCountDropsToZero() async {
        var callCount = 0
        // Return 3 on first two calls, then 0
        let waiter = CloudDownloadWaiter(getPendingCount: { _ in
            callCount += 1
            return callCount <= 2 ? 3 : 0
        })
        let result = await waiter.wait(directory: testDir, timeout: 5, pollInterval: 0.05, onCount: { _ in })
        XCTAssertTrue(result)
        XCTAssertGreaterThanOrEqual(callCount, 3)
    }

    func testCallbackReceivesDecreasingCounts() async {
        var callCount = 0
        var receivedCounts: [Int] = []
        // Return 3, 2, 1, 0
        let waiter = CloudDownloadWaiter(getPendingCount: { _ in
            let c = callCount
            callCount += 1
            return max(0, 3 - c)
        })
        _ = await waiter.wait(directory: testDir, timeout: 5, pollInterval: 0.05) { count in
            receivedCounts.append(count)
        }
        XCTAssertEqual(receivedCounts, [3, 2, 1, 0])
    }

    // MARK: - Timeout

    func testReturnsFalseOnTimeout() async {
        let waiter = CloudDownloadWaiter(getPendingCount: { _ in 5 })
        let result = await waiter.wait(directory: testDir, timeout: 0.15, pollInterval: 0.05, onCount: { _ in })
        XCTAssertFalse(result, "Should return false when files never finish downloading")
    }

    func testPassesCorrectDirectoryToPendingCount() async {
        var capturedURL: URL?
        let waiter = CloudDownloadWaiter(getPendingCount: { url in
            capturedURL = url
            return 0
        })
        _ = await waiter.wait(directory: testDir, timeout: 5, pollInterval: 0.1, onCount: { _ in })
        XCTAssertEqual(capturedURL, testDir)
    }
}
