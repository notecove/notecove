import WidgetKit
import AppIntents

// MARK: - NewNoteProvider

struct NewNoteProvider: AppIntentTimelineProvider {
    typealias Intent = NewNoteWidgetIntent
    typealias Entry = NewNoteEntry

    func placeholder(in context: Context) -> NewNoteEntry {
        NewNoteEntry(date: Date(), folderId: nil, folderName: "My Notes")
    }

    func snapshot(for configuration: NewNoteWidgetIntent, in context: Context) async -> NewNoteEntry {
        (try? buildEntry(for: configuration)) ?? NewNoteEntry(date: Date(), folderId: nil, folderName: nil)
    }

    func timeline(for configuration: NewNoteWidgetIntent, in context: Context) async -> Timeline<NewNoteEntry> {
        let entry = (try? buildEntry(for: configuration)) ?? NewNoteEntry(date: Date(), folderId: nil, folderName: nil)
        return Timeline(entries: [entry], policy: .never)
    }

    // MARK: - Testable entry builder

    /// Builds an entry from a resolved database URL. Exposed for unit tests.
    func buildEntry(from databaseURL: URL, intent: NewNoteWidgetIntent) throws -> NewNoteEntry {
        guard let entityId = intent.folder?.id else {
            return NewNoteEntry(date: Date(), folderId: nil, folderName: nil)
        }

        let reader = try WidgetDatabaseReader(databaseURL: databaseURL)
        let folder = try reader.fetchFolders().first { $0.id == entityId }

        guard let folder else {
            return NewNoteEntry(date: Date(), folderId: nil, folderName: nil)
        }

        return NewNoteEntry(date: Date(), folderId: folder.id, folderName: folder.name)
    }

    // MARK: - Private

    private func buildEntry(for intent: NewNoteWidgetIntent) throws -> NewNoteEntry {
        guard let dbURL = findDatabaseURL() else {
            throw CocoaError(.fileNoSuchFile)
        }
        return try buildEntry(from: dbURL, intent: intent)
    }

    private func findDatabaseURL() -> URL? {
        let appGroupId = "group.io.notecove.NoteCove"
        guard let container = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupId
        ) else { return nil }

        if let profileId = UserDefaults(suiteName: appGroupId)?.string(forKey: "NoteCove.Widget.ActiveProfileID") {
            let url = container.appendingPathComponent("profiles/\(profileId)/notecove.db")
            if FileManager.default.fileExists(atPath: url.path) { return url }
        }

        let profilesDir = container.appendingPathComponent("profiles")
        guard let dirs = try? FileManager.default.contentsOfDirectory(
            at: profilesDir,
            includingPropertiesForKeys: [.contentModificationDateKey],
            options: .skipsHiddenFiles
        ) else { return nil }

        return dirs
            .sorted {
                let a = (try? $0.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
                let b = (try? $1.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
                return a > b
            }
            .compactMap { dir -> URL? in
                let candidate = dir.appendingPathComponent("notecove.db")
                return FileManager.default.fileExists(atPath: candidate.path) ? candidate : nil
            }
            .first
    }
}
