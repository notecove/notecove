import AppIntents
import Foundation

// MARK: - SmartFolderEntity

/// An AppEntity representing a single smart folder, for use in widget configuration.
struct SmartFolderEntity: AppEntity {
    let id: String
    let name: String
    let icon: String

    nonisolated(unsafe) static var typeDisplayRepresentation = TypeDisplayRepresentation(name: "Smart Folder")
    nonisolated(unsafe) static var defaultQuery = SmartFolderIntentQuery()

    var displayRepresentation: DisplayRepresentation {
        DisplayRepresentation(title: LocalizedStringResource(stringLiteral: name))
    }
}

// MARK: - SmartFolderIntentQuery

struct SmartFolderIntentQuery: EntityQuery {

    func entities(for identifiers: [String]) async throws -> [SmartFolderEntity] {
        guard let url = findDatabaseURL() else { return [] }
        return try fetchEntities(from: url).filter { identifiers.contains($0.id) }
    }

    func suggestedEntities() async throws -> [SmartFolderEntity] {
        guard let url = findDatabaseURL() else { return [] }
        return try fetchEntities(from: url)
    }

    /// Testable entry point: fetch entities from an explicit database URL.
    func fetchEntities(from databaseURL: URL) throws -> [SmartFolderEntity] {
        let reader = try WidgetDatabaseReader(databaseURL: databaseURL)
        return try reader.fetchSmartFolders().map {
            SmartFolderEntity(id: $0.id, name: $0.name, icon: $0.icon)
        }
    }

    // MARK: - Private

    private func findDatabaseURL() -> URL? {
        let appGroupId = "group.io.notecove.NoteCove"
        guard let container = FileManager.default.containerURL(
            forSecurityApplicationGroupIdentifier: appGroupId
        ) else { return nil }

        // Preferred: use the profile ID written by the main app on launch
        if let profileId = UserDefaults(suiteName: appGroupId)?.string(forKey: "NoteCove.Widget.ActiveProfileID") {
            let url = container.appendingPathComponent("profiles/\(profileId)/notecove.db")
            if FileManager.default.fileExists(atPath: url.path) {
                return url
            }
        }

        // Fallback: scan profiles/ directory for the most recently modified database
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
