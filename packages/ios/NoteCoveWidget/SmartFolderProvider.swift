import WidgetKit
import AppIntents

// MARK: - SmartFolderProvider

struct SmartFolderProvider: AppIntentTimelineProvider {
    typealias Intent = SmartFolderWidgetIntent
    typealias Entry = SmartFolderEntry

    func placeholder(in context: Context) -> SmartFolderEntry {
        SmartFolderEntry(
            date: Date(),
            configuration: SmartFolderWidgetIntent(),
            folderName: "My Tasks",
            folderIcon: "star",
            items: [
                WidgetDisplayItem(id: "p1", title: "Fix login bug", preview: nil,
                                  kind: .task(stateColor: "#3B82F6", stateName: "In Progress")),
                WidgetDisplayItem(id: "p2", title: "Update docs", preview: "Review the API…",
                                  kind: .note),
                WidgetDisplayItem(id: "p3", title: "Write release notes", preview: nil,
                                  kind: .task(stateColor: "#10B981", stateName: "Done")),
            ],
            smartFolderId: ""
        )
    }

    func snapshot(for configuration: SmartFolderWidgetIntent, in context: Context) async -> SmartFolderEntry {
        NSLog("[Widget] snapshot called, family=\(context.family), isPreview=\(context.isPreview)")
        do {
            let entry = try buildEntry(for: configuration, maxItems: maxItems(for: context.family, showTitle: configuration.showTitle))
            NSLog("[Widget] snapshot success: folder=%@, items=%d", entry.folderName, entry.items.count)
            return entry
        } catch {
            NSLog("[Widget] snapshot error: %@", error.localizedDescription)
            return placeholder(in: context)
        }
    }

    func timeline(for configuration: SmartFolderWidgetIntent, in context: Context) async -> Timeline<SmartFolderEntry> {
        NSLog("[Widget] timeline called, family=\(context.family)")
        let entry: SmartFolderEntry
        do {
            entry = try buildEntry(for: configuration, maxItems: maxItems(for: context.family, showTitle: configuration.showTitle))
            NSLog("[Widget] timeline success: folder=%@, items=%d", entry.folderName, entry.items.count)
        } catch {
            NSLog("[Widget] timeline error: %@", error.localizedDescription)
            entry = placeholder(in: context)
        }
        // Refresh every 15 minutes
        let nextUpdate = Calendar.current.date(byAdding: .minute, value: 15, to: Date()) ?? Date()
        return Timeline(entries: [entry], policy: .after(nextUpdate))
    }

    // MARK: - Testable entry builder

    /// Builds an entry from a resolved database URL. Exposed for unit tests.
    func buildEntry(from databaseURL: URL, intent: SmartFolderWidgetIntent, maxItems: Int) throws -> SmartFolderEntry {
        let reader = try WidgetDatabaseReader(databaseURL: databaseURL)

        // Resolve folder: use the configured entity, or fall back to the first available folder
        let folderRecord: SmartFolderRecord?
        if let entityId = intent.smartFolder?.id {
            folderRecord = try reader.fetchSmartFolders().first { $0.id == entityId }
        } else {
            folderRecord = try reader.fetchSmartFolders().first
        }

        guard let folder = folderRecord else {
            return SmartFolderEntry(
                date: Date(),
                configuration: intent,
                folderName: "No folder selected",
                folderIcon: "folder",
                items: [],
                smartFolderId: ""
            )
        }

        let items = try reader.fetchOrderedWidgetItems(for: folder, maxItems: maxItems)
        return SmartFolderEntry(
            date: Date(),
            configuration: intent,
            folderName: folder.name,
            folderIcon: folder.icon,
            items: items,
            smartFolderId: folder.id
        )
    }

    // MARK: - Private

    private func buildEntry(for intent: SmartFolderWidgetIntent, maxItems: Int) throws -> SmartFolderEntry {
        guard let dbURL = findDatabaseURL() else {
            throw CocoaError(.fileNoSuchFile)
        }
        return try buildEntry(from: dbURL, intent: intent, maxItems: maxItems)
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

        // Fallback: most recently modified profile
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

    func maxItems(for family: WidgetFamily, showTitle: Bool) -> Int {
        switch family {
        case .systemSmall:          return showTitle ? 2 : 3
        case .systemMedium:         return showTitle ? 2 : 3
        case .systemLarge:          return showTitle ? 6 : 7
        case .systemExtraLarge:     return showTitle ? 6 : 7
        case .accessoryRectangular: return 2
        default:                    return 3
        }
    }
}
