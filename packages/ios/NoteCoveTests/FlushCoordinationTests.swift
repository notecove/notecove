import XCTest
@testable import NoteCove

/// Tests for the flush-completion coordination in NoteEditorBridge.
/// Step 12: Replace 50ms sleep with proper auto-save coordination.
@MainActor
final class FlushCoordinationTests: XCTestCase {

    /// Verify that awaitFlushCompletion() returns promptly when
    /// didReceiveFlushComplete() is called (i.e., it doesn't wait for the 200ms timeout).
    func testFlushCompletesWhenSignaled() async {
        let bridge = NoteEditorBridge.shared

        // Schedule a signal after a short delay — runs on MainActor
        // while awaitFlushCompletion() is suspended.
        _Concurrency.Task { @MainActor in
            try? await _Concurrency.Task.sleep(nanoseconds: 10_000_000) // 10ms
            bridge.didReceiveFlushComplete()
        }

        let start = CFAbsoluteTimeGetCurrent()
        await bridge.awaitFlushCompletion()
        let elapsed = (CFAbsoluteTimeGetCurrent() - start) * 1000

        // Should complete quickly (via signal), not hit the 200ms timeout
        XCTAssertLessThan(elapsed, 100, "Flush should complete via signal, not timeout (took \(elapsed)ms)")
    }

    /// Verify that awaitFlushCompletion() returns after ~200ms if
    /// didReceiveFlushComplete() is never called (safety timeout).
    func testFlushTimesOutWhenNotSignaled() async {
        let bridge = NoteEditorBridge.shared

        let start = CFAbsoluteTimeGetCurrent()
        await bridge.awaitFlushCompletion()
        let elapsed = (CFAbsoluteTimeGetCurrent() - start) * 1000

        // Should take ~200ms (the safety timeout); allow generous lower bound for timer imprecision on CI
        XCTAssertGreaterThan(elapsed, 100, "Flush should wait for timeout (~200ms), took \(elapsed)ms")
        XCTAssertLessThan(elapsed, 400, "Flush should not take much longer than 200ms, took \(elapsed)ms")
    }

    /// Verify that calling didReceiveFlushComplete() when no continuation
    /// is pending is a safe no-op (no crash).
    func testDidReceiveFlushCompleteIdempotent() {
        let bridge = NoteEditorBridge.shared
        // Should not crash when called with no pending continuation
        bridge.didReceiveFlushComplete()
        bridge.didReceiveFlushComplete()
    }
}
