import WidgetKit
import AppIntents

// MARK: - QuickAddProvider

struct QuickAddProvider: AppIntentTimelineProvider {
    typealias Intent = QuickAddWidgetIntent
    typealias Entry = QuickAddEntry

    func placeholder(in context: Context) -> QuickAddEntry {
        QuickAddEntry(date: Date(), projectId: nil, projectName: "My Project")
    }

    func snapshot(for configuration: QuickAddWidgetIntent, in context: Context) async -> QuickAddEntry {
        (try? buildEntry(for: configuration)) ?? QuickAddEntry(date: Date(), projectId: nil, projectName: nil)
    }

    func timeline(for configuration: QuickAddWidgetIntent, in context: Context) async -> Timeline<QuickAddEntry> {
        let entry = (try? buildEntry(for: configuration)) ?? QuickAddEntry(date: Date(), projectId: nil, projectName: nil)
        // The widget content only changes when the user reconfigures it — use .never refresh policy.
        return Timeline(entries: [entry], policy: .never)
    }

    // MARK: - Testable entry builder

    /// Builds an entry from a resolved database URL. Exposed for unit tests.
    func buildEntry(from databaseURL: URL, intent: QuickAddWidgetIntent) throws -> QuickAddEntry {
        guard let entityId = intent.project?.id else {
            return QuickAddEntry(date: Date(), projectId: nil, projectName: nil)
        }

        let reader = try WidgetDatabaseReader(databaseURL: databaseURL)
        let project = try reader.fetchProjects().first { $0.id == entityId }

        guard let project else {
            return QuickAddEntry(date: Date(), projectId: nil, projectName: nil)
        }

        return QuickAddEntry(date: Date(), projectId: project.id, projectName: project.name)
    }

    // MARK: - Private

    private func buildEntry(for intent: QuickAddWidgetIntent) throws -> QuickAddEntry {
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
