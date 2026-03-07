import XCTest
@testable import NoteCove

/// Tests for combined notes+tasks sync progress
final class SyncProgressTests: XCTestCase {

    // MARK: - SyncProgress struct

    func testFractionCompleteNotesOnly() {
        // When there are no tasks, fractionComplete uses notes only
        let progress = SyncProgress(
            totalNotes: 100,
            syncedNotes: 50,
            totalTasks: 0,
            syncedTasks: 0,
            pendingDownloads: 0,
            isDownloadingFromCloud: false
        )
        XCTAssertEqual(progress.fractionComplete, 0.5, accuracy: 0.001)
    }

    func testFractionCompleteCombined() {
        // fractionComplete uses combined notes+tasks
        let progress = SyncProgress(
            totalNotes: 80,
            syncedNotes: 80,
            totalTasks: 20,
            syncedTasks: 10,
            pendingDownloads: 0,
            isDownloadingFromCloud: false
        )
        // (80 + 10) / (80 + 20) = 90/100 = 0.9
        XCTAssertEqual(progress.fractionComplete, 0.9, accuracy: 0.001)
    }

    func testFractionCompleteZeroTotal() {
        // When both totals are zero, fraction is 0 (not NaN)
        let progress = SyncProgress(
            totalNotes: 0,
            syncedNotes: 0,
            totalTasks: 0,
            syncedTasks: 0,
            pendingDownloads: 0,
            isDownloadingFromCloud: false
        )
        XCTAssertEqual(progress.fractionComplete, 0.0, accuracy: 0.001)
    }

    func testFractionCompleteAllSynced() {
        let progress = SyncProgress(
            totalNotes: 50,
            syncedNotes: 50,
            totalTasks: 30,
            syncedTasks: 30,
            pendingDownloads: 0,
            isDownloadingFromCloud: false
        )
        XCTAssertEqual(progress.fractionComplete, 1.0, accuracy: 0.001)
    }

    func testFractionCompleteTasksOnly() {
        // Edge case: zero notes, only tasks
        let progress = SyncProgress(
            totalNotes: 0,
            syncedNotes: 0,
            totalTasks: 20,
            syncedTasks: 5,
            pendingDownloads: 0,
            isDownloadingFromCloud: false
        )
        // 5 / 20 = 0.25
        XCTAssertEqual(progress.fractionComplete, 0.25, accuracy: 0.001)
    }

    // MARK: - totalItems computed property

    func testTotalItemsCombinesNotesAndTasks() {
        let progress = SyncProgress(
            totalNotes: 80,
            syncedNotes: 0,
            totalTasks: 20,
            syncedTasks: 0,
            pendingDownloads: 0,
            isDownloadingFromCloud: false
        )
        XCTAssertEqual(progress.totalItems, 100)
    }

    func testSyncedItemsCombinesNotesAndTasks() {
        let progress = SyncProgress(
            totalNotes: 80,
            syncedNotes: 60,
            totalTasks: 20,
            syncedTasks: 15,
            pendingDownloads: 0,
            isDownloadingFromCloud: false
        )
        XCTAssertEqual(progress.syncedItems, 75)
    }
}
