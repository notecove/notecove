import AppIntents
import Foundation

// MARK: - WidgetFolderEntity

/// An AppEntity representing a single folder, for use in widget configuration.
struct WidgetFolderEntity: AppEntity {
    let id: String
    /// The folder's own name (used in the widget face).
    let name: String
    /// Full ancestor path shown in the picker, e.g. "Work / Projects / Active".
    let path: String

    nonisolated(unsafe) static var typeDisplayRepresentation = TypeDisplayRepresentation(name: "Folder")
    nonisolated(unsafe) static var defaultQuery = WidgetFolderQuery()

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: LocalizedStringResource(stringLiteral: path))
    }
}

// MARK: - WidgetFolderQuery

struct WidgetFolderQuery: EntityQuery {

    func entities(for identifiers: [String]) async throws -> [WidgetFolderEntity] {
        guard let url = findDatabaseURL() else { return [] }
        return try fetchEntities(from: url).filter { identifiers.contains($0.id) }
    }

    func suggestedEntities() async throws -> [WidgetFolderEntity] {
        guard let url = findDatabaseURL() else { return [] }
        return try fetchEntities(from: url)
    }

    /// Testable entry point: fetch entities from an explicit database URL.
    func fetchEntities(from databaseURL: URL) throws -> [WidgetFolderEntity] {
        let reader = try WidgetDatabaseReader(databaseURL: databaseURL)
        let records = try reader.fetchFolders()
        let byId = Dictionary(uniqueKeysWithValues: records.map { ($0.id, $0) })

        func buildPath(for record: FolderRecord) -> String {
            var parts: [String] = []
            var current: FolderRecord? = record
            var depth = 0
            while let c = current, depth < 20 {
                parts.insert(c.name, at: 0)
                current = c.parentId.flatMap { byId[$0] }
                depth += 1
            }
            return parts.joined(separator: " / ")
        }

        return records
            .map { WidgetFolderEntity(id: $0.id, name: $0.name, path: buildPath(for: $0)) }
            .sorted { $0.path.localizedCaseInsensitiveCompare($1.path) == .orderedAscending }
    }

    // MARK: - Private

    private func findDatabaseURL() -> URL? {
        let appGroupId = "group.io.notecove.NoteCove"
        guard let container = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupId
        ) else { return nil }

        if let profileId = UserDefaults(suiteName: appGroupId)?.string(forKey: "NoteCove.Widget.ActiveProfileID") {
            let url = container.appendingPathComponent("profiles/\(profileId)/notecove.db")
            if FileManager.default.fileExists(atPath: url.path) {
                return url
            }
        }

        let profilesDir = container.appendingPathComponent("profiles")
        guard let dirs = try? FileManager.default.contentsOfDirectory(
            at: profilesDir,
            includingPropertiesForKeys: [.contentModificationDateKey],
            options: .skipsHiddenFiles
        ) else { return nil }

        return dirs
            .sorted { a, b in
                let dateA = (try? a.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
                let dateB = (try? b.resourceValues(forKeys: [.contentModificationDateKey]).contentModificationDate) ?? .distantPast
                return dateA > dateB
            }
            .compactMap { dir -> URL? in
                let candidate = dir.appendingPathComponent("notecove.db")
                return FileManager.default.fileExists(atPath: candidate.path) ? candidate : nil
            }
            .first
    }
}
