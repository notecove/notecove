import Foundation

/// Represents a note in the database cache
struct Note: Identifiable, Hashable, Equatable {
    let id: String
    var title: String
    var preview: String
    var folderId: String?
    var createdAt: Date
    var modifiedAt: Date
    var isPinned: Bool

    /// Tags extracted from note content (#hashtags)
    var tags: [String]

    /// Search snippet with highlighted matches (HTML with <mark> tags)
    /// Only populated when note comes from a search result
    var searchSnippet: String?

    /// Search relevance rank (lower is more relevant, from BM25)
    /// Only populated when note comes from a search result
    var searchRank: Double?

    // MARK: - Initialization

    /// Standard initializer with optional search fields defaulting to nil
    init(
        id: String,
        title: String,
        preview: String,
        folderId: String? = nil,
        createdAt: Date,
        modifiedAt: Date,
        isPinned: Bool,
        tags: [String] = [],
        searchSnippet: String? = nil,
        searchRank: Double? = nil
    ) {
        self.id = id
        self.title = title
        self.preview = preview
        self.folderId = folderId
        self.createdAt = createdAt
        self.modifiedAt = modifiedAt
        self.isPinned = isPinned
        self.tags = tags
        self.searchSnippet = searchSnippet
        self.searchRank = searchRank
    }

    // MARK: - Hashable

    func hash(into hasher: inout Hasher) {
        hasher.combine(id)
    }

    static func == (lhs: Note, rhs: Note) -> Bool {
        lhs.id == rhs.id
    }
}

// MARK: - Database Row Conversion

extension Note {
    /// Initialize from database row (GRDB)
    init(row: [String: Any]) {
        self.id = row["id"] as? String ?? ""
        self.title = row["title"] as? String ?? ""
        self.preview = row["content_preview"] as? String ?? ""
        self.folderId = row["folder_id"] as? String
        self.createdAt = Date(timeIntervalSince1970: TimeInterval(row["created"] as? Int ?? 0) / 1000)
        self.modifiedAt = Date(timeIntervalSince1970: TimeInterval(row["modified"] as? Int ?? 0) / 1000)
        self.isPinned = (row["pinned"] as? Int ?? 0) == 1
        // Extract tags from content_text if available
        let contentText = row["content_text"] as? String ?? ""
        self.tags = TagExtractor.extractTags(from: contentText)
        self.searchSnippet = nil
        self.searchRank = nil
    }
}

// MARK: - CRDT Conversion

extension Note {
    /// Initialize from CRDT NoteInfo
    /// Note: NoteInfo is metadata-only, so tags are not available here
    init(from noteInfo: NoteInfo) {
        self.id = noteInfo.id
        self.title = noteInfo.title
        self.preview = noteInfo.preview
        self.folderId = noteInfo.folderId
        self.createdAt = noteInfo.createdAt
        self.modifiedAt = noteInfo.modifiedAt
        self.isPinned = noteInfo.pinned
        self.tags = [] // Tags require full content, not available in NoteInfo
        self.searchSnippet = nil
        self.searchRank = nil
    }
}

// MARK: - Database Record Conversion

extension Note {
    /// Initialize from database NoteRecord
    init(from record: NoteRecord) {
        self.id = record.id
        self.title = record.title
        self.preview = record.contentPreview
        self.folderId = record.folderId
        self.createdAt = Date(timeIntervalSince1970: TimeInterval(record.created) / 1000)
        self.modifiedAt = Date(timeIntervalSince1970: TimeInterval(record.modified) / 1000)
        self.isPinned = record.pinned
        self.tags = TagExtractor.extractTags(from: record.contentText)
        self.searchSnippet = nil
        self.searchRank = nil
    }
}

// MARK: - Search Result Conversion

extension Note {
    /// Initialize from search result with snippet and rank
    init(from searchResult: NoteWithSearchInfo) {
        self.id = searchResult.id
        self.title = searchResult.title
        self.preview = searchResult.contentPreview
        self.folderId = searchResult.folderId
        self.createdAt = Date(timeIntervalSince1970: TimeInterval(searchResult.created) / 1000)
        self.modifiedAt = Date(timeIntervalSince1970: TimeInterval(searchResult.modified) / 1000)
        self.isPinned = searchResult.pinned
        self.tags = TagExtractor.extractTags(from: searchResult.contentText)
        self.searchSnippet = searchResult.searchSnippet
        self.searchRank = searchResult.searchRank
    }
}
