import Foundation

/// One tappable autocomplete result for the comment composer (GH #53).
struct CommentSuggestion: Identifiable, Equatable {
    let id: String
    /// Primary text, read by VoiceOver
    let label: String
    let detail: String?
    /// Text that replaces the typed trigger (@query, :query, [[query)
    let insertText: String
}

/// Looks up @mentions, :emoji:, [[notes]] and [[T:tasks]] for the composer. Tokens are
/// plain text in the comment, in the same formats the desktop composer writes.
enum CommentSuggestionProvider {
    // MARK: Token formats (pure)

    static func mentionToken(handle: String) -> String {
        "@\(handle.hasPrefix("@") ? String(handle.dropFirst()) : handle) "
    }

    static func noteToken(id: String, title: String) -> String { "[[\(id)|\(title)]] " }

    static func taskToken(id: String, title: String) -> String { "[[T:\(id)|\(title)]] " }

    static func filterEmoji(_ all: [(String, String)], query: String, limit: Int) -> [CommentSuggestion] {
        let q = query.lowercased()
        let matched = all.filter { $0.0.contains(q) }.sorted { a, b in
            let aPrefix = a.0.hasPrefix(q), bPrefix = b.0.hasPrefix(q)
            if aPrefix != bPrefix { return aPrefix }
            return a.0 < b.0
        }
        return matched.prefix(limit).map {
            CommentSuggestion(id: "emoji:\($0.0)", label: ":\($0.0):", detail: $0.1, insertText: "\($0.1) ")
        }
    }

    // MARK: Lookups

    @MainActor static func suggestions(for trigger: CommentComposerModel.Trigger) -> [CommentSuggestion] {
        switch trigger.kind {
        case .emoji: return emoji(query: trigger.query)
        case .mention: return mentions(query: trigger.query)
        case .note: return notes(query: trigger.query)
        case .task: return tasks(query: trigger.query)
        }
    }

    static func emoji(query: String) -> [CommentSuggestion] {
        filterEmoji(emojiPairs(), query: query, limit: 12)
    }

    /// All (shortcode, unicode) pairs from the bundled emoji data.
    static func emojiPairs() -> [(String, String)] {
        guard let url = EmojiRenderer.appBundle.url(forResource: "emojis", withExtension: "json"),
              let data = try? Data(contentsOf: url),
              let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              let emojis = json["emojis"] as? [[String: Any]]
        else { return [] }
        return emojis.compactMap { item -> (String, String)? in
            guard let shortcode = item["shortcode"] as? String, let unicode = item["unicode"] as? String else { return nil }
            return (shortcode, unicode)
        }
    }

    @MainActor static func mentions(query: String) -> [CommentSuggestion] {
        let db = DatabaseManager.shared
        guard db.isInitialized else { return [] }
        var users: [(handle: String, name: String)] = []
        if let handle = try? db.getAppState(key: .userHandle), !handle.isEmpty {
            users.append((handle, (try? db.getAppState(key: .username)) ?? "You"))
        }
        for presence in (try? db.getAllProfilePresences()) ?? [] {
            guard let handle = presence.username, !handle.isEmpty else { continue }
            users.append((handle, presence.username ?? presence.profileName ?? handle))
        }
        return users
            .filter { query.isEmpty || $0.handle.localizedCaseInsensitiveContains(query) || $0.name.localizedCaseInsensitiveContains(query) }
            .prefix(8)
            .map { CommentSuggestion(id: "user:\($0.handle)", label: "@\($0.handle)", detail: $0.name, insertText: mentionToken(handle: $0.handle)) }
    }

    @MainActor static func notes(query: String) -> [CommentSuggestion] {
        let db = DatabaseManager.shared
        guard db.isInitialized, let all = try? db.fetchNotes() else { return [] }
        let q = query.lowercased()
        return all
            .filter { q.isEmpty || $0.title.lowercased().contains(q) || $0.contentPreview.lowercased().contains(q) }
            .prefix(8)
            .map { CommentSuggestion(id: "note:\($0.id)", label: $0.title, detail: nil, insertText: noteToken(id: $0.id, title: $0.title)) }
    }

    @MainActor static func tasks(query: String) -> [CommentSuggestion] {
        let db = DatabaseManager.shared
        guard db.isInitialized, let all = try? db.getAllTasks() else { return [] }
        let q = query.lowercased()
        return all
            .filter { q.isEmpty || $0.title.lowercased().contains(q) || $0.slugShort.lowercased().contains(q) }
            .prefix(8)
            .map { CommentSuggestion(id: "task:\($0.id)", label: $0.title, detail: $0.slugShort, insertText: taskToken(id: $0.id, title: $0.title)) }
    }
}
