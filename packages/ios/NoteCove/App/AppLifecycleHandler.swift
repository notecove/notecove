import Foundation
import GRDB

/// Protocol allowing lifecycle handler to flush scroll positions without coupling to the concrete manager.
@MainActor
protocol ScrollPositionFlushing: AnyObject {
    @discardableResult func saveNow() throws -> Bool
}

extension NoteScrollPositionManager: ScrollPositionFlushing {}

/// Handles database-safety lifecycle events (flush + GRDB suspension) on scene phase changes.
/// Extracted from NoteCoveApp for testability.
@MainActor
final class AppLifecycleHandler {
    private let flusher: ScrollPositionFlushing

    init(flusher: ScrollPositionFlushing = NoteScrollPositionManager.shared) {
        self.flusher = flusher
    }

    /// Call when the app enters background. Flushes pending writes then suspends the database.
    /// Order is critical: flush BEFORE posting suspendNotification.
    func handleBackground() {
        _ = try? flusher.saveNow()
        NotificationCenter.default.post(name: Database.suspendNotification, object: nil)
    }

    /// Call when the app becomes active. Resumes the database.
    func handleActive() {
        NotificationCenter.default.post(name: Database.resumeNotification, object: nil)
    }
}
