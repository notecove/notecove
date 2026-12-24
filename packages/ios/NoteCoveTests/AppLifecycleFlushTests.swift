import XCTest
import GRDB
@testable import NoteCove

@MainActor
final class AppLifecycleFlushTests: XCTestCase {

    private final class MockFlusher: ScrollPositionFlushing {
        var saveNowCallCount = 0
        func saveNow() throws -> Bool {
            saveNowCallCount += 1
            return true
        }
    }

    func testBackgroundHandlerFlushesScrollPositions() {
        let mock = MockFlusher()
        let handler = AppLifecycleHandler(flusher: mock)

        handler.handleBackground()

        XCTAssertEqual(mock.saveNowCallCount, 1, "handleBackground() should call saveNow() exactly once")
    }

    func testBackgroundHandlerFlushesBeforeSuspendNotification() {
        let mock = MockFlusher()
        let handler = AppLifecycleHandler(flusher: mock)

        var flushCalledBeforeSuspend = false
        let expectation = expectation(description: "suspend notification posted")

        let observer = NotificationCenter.default.addObserver(
            forName: Database.suspendNotification,
            object: nil,
            queue: .main
        ) { _ in
            flushCalledBeforeSuspend = mock.saveNowCallCount > 0
            expectation.fulfill()
        }
        defer { NotificationCenter.default.removeObserver(observer) }

        handler.handleBackground()
        waitForExpectations(timeout: 1.0)

        XCTAssertTrue(
            flushCalledBeforeSuspend,
            "saveNow() must be called before Database.suspendNotification is posted"
        )
    }

    func testActiveHandlerPostsResumeNotification() {
        let mock = MockFlusher()
        let handler = AppLifecycleHandler(flusher: mock)

        let expectation = expectation(description: "resume notification posted")
        let observer = NotificationCenter.default.addObserver(
            forName: Database.resumeNotification,
            object: nil,
            queue: .main
        ) { _ in
            expectation.fulfill()
        }
        defer { NotificationCenter.default.removeObserver(observer) }

        handler.handleActive()
        waitForExpectations(timeout: 1.0)
    }
}
