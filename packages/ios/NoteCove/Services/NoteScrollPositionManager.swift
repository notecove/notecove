import Foundation
import CoreGraphics

struct NoteScrollState: Codable {
    var scrollTop: CGFloat
    var cursorOffset: Int

    init(scrollTop: CGFloat, cursorOffset: Int = 0) {
        self.scrollTop = scrollTop
        self.cursorOffset = cursorOffset
    }
}

/// Persists and restores per-note scroll and cursor positions across app restarts.
/// Mirrors the desktop useNoteScrollPosition hook behaviour.
@MainActor
final class NoteScrollPositionManager {
    static let shared = NoteScrollPositionManager()

    private var cache: [(noteId: String, state: NoteScrollState)] = []
    private var cacheLoaded = false
    private var saveTimer: Timer?
    private let maxTrackedNotes = 100
    private let saveDebounceSeconds: TimeInterval = 1.0

    /// Injectable writer for testing — when set, replaces the real DatabaseManager write.
    var appStateWriter: ((AppStateKey, String) throws -> Void)?

    /// Whether a debounced save is currently pending.
    var hasPendingSave: Bool { saveTimer != nil }

    private init() {}

    // MARK: - Record

    /// Record or update the scroll position for a note. cursorOffset is preserved if not provided.
    func record(noteId: String, scrollTop: CGFloat, cursorOffset: Int? = nil) {
        if let idx = cache.firstIndex(where: { $0.noteId == noteId }) {
            let existingCursor = cursorOffset ?? cache[idx].state.cursorOffset
            cache[idx] = (noteId: noteId, state: NoteScrollState(scrollTop: scrollTop, cursorOffset: existingCursor))
        } else {
            cache.append((noteId: noteId, state: NoteScrollState(scrollTop: scrollTop, cursorOffset: cursorOffset ?? 0)))
        }
        scheduleSave()
    }

    /// Update only the cursor offset for a note, preserving the existing scroll position.
    func recordCursor(noteId: String, cursorOffset: Int) {
        if let idx = cache.firstIndex(where: { $0.noteId == noteId }) {
            cache[idx].state.cursorOffset = cursorOffset
        } else {
            cache.append((noteId: noteId, state: NoteScrollState(scrollTop: 0, cursorOffset: cursorOffset)))
        }
        scheduleSave()
    }

    // MARK: - Retrieve

    func getState(noteId: String) -> NoteScrollState? {
        return cache.first(where: { $0.noteId == noteId })?.state
    }

    // MARK: - Persistence

    func loadIfNeeded() {
        guard !cacheLoaded else { return }
        _ = try? loadFromDBSync()
    }

    /// Synchronous DB load — for use in tests and on app foreground.
    @discardableResult
    func loadFromDBSync() throws -> Bool {
        guard let json = try DatabaseManager.shared.getAppState(key: .noteScrollPositions),
              let data = json.data(using: .utf8) else {
            cacheLoaded = true
            return false
        }

        let decoded = try JSONDecoder().decode([String: NoteScrollState].self, from: data)

        // Merge: in-memory entries win over DB entries (they're more recent)
        let existingIds = Set(cache.map { $0.noteId })
        for (noteId, state) in decoded where !existingIds.contains(noteId) {
            cache.append((noteId: noteId, state: state))
        }

        cacheLoaded = true
        return true
    }

    /// Flush cache to DB immediately (bypasses debounce). Used on note switch and in tests.
    @discardableResult
    func saveNow() throws -> Bool {
        saveTimer?.invalidate()
        saveTimer = nil
        return try persistToDatabase()
    }

    // MARK: - Testing

    func resetForTesting() {
        saveTimer?.invalidate()
        saveTimer = nil
        cache = []
        cacheLoaded = false
    }

    // MARK: - Private

    private func scheduleSave() {
        saveTimer?.invalidate()
        saveTimer = Timer.scheduledTimer(withTimeInterval: saveDebounceSeconds, repeats: false) { [weak self] _ in
            Task { @MainActor [weak self] in
                _ = try? self?.persistToDatabase()
            }
        }
    }

    @discardableResult
    private func persistToDatabase() throws -> Bool {
        // Evict oldest entries if over limit
        if cache.count > maxTrackedNotes {
            cache = Array(cache.suffix(maxTrackedNotes))
        }

        var dict: [String: NoteScrollState] = [:]
        for entry in cache {
            dict[entry.noteId] = entry.state
        }

        let data = try JSONEncoder().encode(dict)
        guard let json = String(data: data, encoding: .utf8) else { return false }
        let writer = appStateWriter ?? { key, value in
            try DatabaseManager.shared.setAppState(key: key, value: value)
        }
        try writer(.noteScrollPositions, json)
        return true
    }
}
