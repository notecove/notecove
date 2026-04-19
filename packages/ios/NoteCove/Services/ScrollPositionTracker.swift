import Foundation
import WebKit

/// Holds a KVO observer for continuous WKWebView scroll capture.
/// Owned by NoteEditorView as a @StateObject so it's torn down when the view is recreated.
@MainActor
final class ScrollPositionTracker: ObservableObject {
    private var contentOffsetObserver: NSKeyValueObservation?

    /// Start observing scroll changes on the given webView, saving them via NoteScrollPositionManager.
    func setup(webView: WKWebView, noteId: String) {
        tearDown()
        contentOffsetObserver = webView.scrollView.observe(\.contentOffset, options: [.new]) { scrollView, _ in
            let y = scrollView.contentOffset.y
            guard y >= 0 else { return }
            Task { @MainActor in
                NoteScrollPositionManager.shared.record(noteId: noteId, scrollTop: y)
            }
        }
    }

    func tearDown() {
        contentOffsetObserver?.invalidate()
        contentOffsetObserver = nil
    }

    deinit {
        contentOffsetObserver?.invalidate()
    }
}
