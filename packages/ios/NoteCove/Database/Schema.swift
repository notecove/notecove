import Foundation
import GRDB

// MARK: - Schema Version

/// Database schema version
/// Matches desktop schema for compatibility
let schemaVersion = 35

// MARK: - Note Record

/// Note cache entry
/// Cached data extracted from CRDT for fast access
struct NoteRecord: Codable, FetchableRecord, PersistableRecord, Identifiable {
    var id: String
    var title: String
    var sdId: String
    var folderId: String?
    var created: Int64
    var modified: Int64
    var deleted: Bool
    var pinned: Bool
    var contentPreview: String
    var contentText: String
    var headingsJson: String?
    var listPosition: String?

    static let databaseTableName = "notes"

    enum CodingKeys: String, CodingKey {
        case id, title
        case sdId = "sd_id"
        case folderId = "folder_id"
        case created, modified, deleted, pinned
        case contentPreview = "content_preview"
        case contentText = "content_text"
        case headingsJson = "headings_json"
        case listPosition = "list_position"
    }

    enum Columns: String, ColumnExpression {
        case id, title, sdId = "sd_id", folderId = "folder_id"
        case created, modified, deleted, pinned
        case contentPreview = "content_preview", contentText = "content_text"
        case headingsJson = "headings_json"
        case listPosition = "list_position"
    }
}

// MARK: - Folder Record

/// Folder cache entry
struct FolderRecord: Codable, FetchableRecord, PersistableRecord, Identifiable {
    var id: String
    var name: String
    var parentId: String?
    var sdId: String
    var order: Int
    var deleted: Bool

    static let databaseTableName = "folders"

    enum CodingKeys: String, CodingKey {
        case id, name
        case parentId = "parent_id"
        case sdId = "sd_id"
        case order, deleted
    }

    enum Columns: String, ColumnExpression {
        case id, name, parentId = "parent_id", sdId = "sd_id", order, deleted
    }
}

// MARK: - Storage Directory Record

/// Storage Directory entry
struct StorageDirRecord: Codable, FetchableRecord, PersistableRecord, Identifiable {
    var id: String
    var name: String
    var path: String
    var uuid: String?
    var created: Int64
    var isActive: Bool
    var keepDownloaded: Bool

    static let databaseTableName = "storage_dirs"

    enum CodingKeys: String, CodingKey {
        case id, name, path, uuid, created
        case isActive = "is_active"
        case keepDownloaded = "keep_downloaded"
    }

    enum Columns: String, ColumnExpression {
        case id, name, path, uuid, created, isActive = "is_active", keepDownloaded = "keep_downloaded"
    }
}

// MARK: - Tag Record

/// Tag definition
struct TagRecord: Codable, FetchableRecord, PersistableRecord, Identifiable {
    var id: String
    var name: String

    static let databaseTableName = "tags"

    enum Columns: String, ColumnExpression {
        case id, name
    }
}

// MARK: - Note-Tag Association

/// Note-Tag association
struct NoteTagRecord: Codable, FetchableRecord, PersistableRecord {
    var noteId: String
    var tagId: String

    static let databaseTableName = "note_tags"

    enum CodingKeys: String, CodingKey {
        case noteId = "note_id"
        case tagId = "tag_id"
    }

    enum Columns: String, ColumnExpression {
        case noteId = "note_id", tagId = "tag_id"
    }
}

// MARK: - App State Record

/// App state key-value pairs
struct AppStateRecord: Codable, FetchableRecord, PersistableRecord {
    var key: String
    var value: String

    static let databaseTableName = "app_state"

    enum Columns: String, ColumnExpression {
        case key, value
    }
}

// MARK: - App State Keys

/// Common app state keys (subset relevant to iOS)
enum AppStateKey: String {
    case instanceId = "instanceId"
    case lastOpenedNote = "lastOpenedNote"
    case themeMode = "themeMode"
    case selectedFolderId = "selectedFolderId"
    case username = "username"
    case userHandle = "userHandle"
    case noteScrollPositions = "noteScrollPositions"
    case semanticSearchEnabled = "semanticSearchEnabled"
}

// MARK: - Schema Version Record

/// Schema version tracking
struct SchemaVersionRecord: Codable, FetchableRecord, PersistableRecord {
    var version: Int
    var appliedAt: Int64
    var description: String

    static let databaseTableName = "schema_version"

    enum CodingKeys: String, CodingKey {
        case version
        case appliedAt = "applied_at"
        case description
    }

    enum Columns: String, ColumnExpression {
        case version, appliedAt = "applied_at", description
    }
}

// MARK: - Note Sync State

/// Note sync state for CRDT documents
struct NoteSyncStateRecord: Codable, FetchableRecord, PersistableRecord {
    var noteId: String
    var sdId: String
    var vectorClock: String
    var documentState: Data
    var updatedAt: Int64

    static let databaseTableName = "note_sync_state"

    enum CodingKeys: String, CodingKey {
        case noteId = "note_id"
        case sdId = "sd_id"
        case vectorClock = "vector_clock"
        case documentState = "document_state"
        case updatedAt = "updated_at"
    }

    enum Columns: String, ColumnExpression {
        case noteId = "note_id", sdId = "sd_id", vectorClock = "vector_clock"
        case documentState = "document_state", updatedAt = "updated_at"
    }
}

// MARK: - Folder Sync State

/// Folder tree sync state
struct FolderSyncStateRecord: Codable, FetchableRecord, PersistableRecord {
    var sdId: String
    var vectorClock: String
    var documentState: Data
    var updatedAt: Int64

    static let databaseTableName = "folder_sync_state"

    enum CodingKeys: String, CodingKey {
        case sdId = "sd_id"
        case vectorClock = "vector_clock"
        case documentState = "document_state"
        case updatedAt = "updated_at"
    }

    enum Columns: String, ColumnExpression {
        case sdId = "sd_id", vectorClock = "vector_clock"
        case documentState = "document_state", updatedAt = "updated_at"
    }
}

// MARK: - Image Cache Record

/// Image metadata cache
struct ImageCacheRecord: Codable, FetchableRecord, PersistableRecord, Identifiable {
    var id: String
    var sdId: String
    var filename: String
    var mimeType: String
    var width: Int?
    var height: Int?
    var size: Int64
    var created: Int64

    static let databaseTableName = "images"

    enum CodingKeys: String, CodingKey {
        case id
        case sdId = "sd_id"
        case filename
        case mimeType = "mime_type"
        case width, height, size, created
    }

    enum Columns: String, ColumnExpression {
        case id, sdId = "sd_id", filename, mimeType = "mime_type"
        case width, height, size, created
    }
}

// MARK: - FTS5 Search Result

/// Search result from FTS5 query
struct SearchResult: Codable, FetchableRecord {
    var noteId: String
    var title: String
    var snippet: String
    var rank: Double

    enum CodingKeys: String, CodingKey {
        case noteId = "note_id"
        case title, snippet, rank
    }

    enum Columns: String, ColumnExpression {
        case noteId = "note_id", title, snippet, rank
    }
}

// MARK: - Note With Search Info

/// Full note record with search snippet and rank
/// Used when searching to get both note data and search context
struct NoteWithSearchInfo: Codable, FetchableRecord {
    var id: String
    var title: String
    var sdId: String
    var folderId: String?
    var created: Int64
    var modified: Int64
    var deleted: Bool
    var pinned: Bool
    var contentPreview: String
    var contentText: String
    var searchSnippet: String
    var searchRank: Double

    enum CodingKeys: String, CodingKey {
        case id, title
        case sdId = "sd_id"
        case folderId = "folder_id"
        case created, modified, deleted, pinned
        case contentPreview = "content_preview"
        case contentText = "content_text"
        case searchSnippet = "search_snippet"
        case searchRank = "search_rank"
    }
}

// MARK: - Project Record

/// Project cache entry
struct ProjectRecord: Codable, FetchableRecord, PersistableRecord, Identifiable {
    var id: String
    var sdId: String
    var name: String
    var slugPrefix: String
    var description: String?
    var defaultFolderId: String?
    var deleted: Bool
    var purged: Bool
    var created: Int64
    var modified: Int64
    var sortOrder: Int

    static let databaseTableName = "projects"

    enum CodingKeys: String, CodingKey {
        case id
        case sdId = "sd_id"
        case name
        case slugPrefix = "slug_prefix"
        case description
        case defaultFolderId = "default_folder_id"
        case deleted, purged, created, modified
        case sortOrder = "sort_order"
    }

    enum Columns: String, ColumnExpression {
        case id, sdId = "sd_id", name, slugPrefix = "slug_prefix"
        case description
        case defaultFolderId = "default_folder_id"
        case deleted, purged, created, modified
        case sortOrder = "sort_order"
    }
}

// MARK: - Project State Record

/// Project state configuration
struct ProjectStateRecord: Codable, FetchableRecord, PersistableRecord, Identifiable {
    var id: String
    var projectId: String
    var name: String
    var color: String
    var isTerminal: Bool
    var sortOrder: Int

    static let databaseTableName = "project_states"

    enum CodingKeys: String, CodingKey {
        case id
        case projectId = "project_id"
        case name, color
        case isTerminal = "is_terminal"
        case sortOrder = "sort_order"
    }

    enum Columns: String, ColumnExpression {
        case id, projectId = "project_id", name, color
        case isTerminal = "is_terminal", sortOrder = "sort_order"
    }
}

// MARK: - Project Type Record

/// Project type configuration
struct ProjectTypeRecord: Codable, FetchableRecord, PersistableRecord, Identifiable {
    var id: String
    var projectId: String
    var name: String
    var icon: String?
    var sortOrder: Int

    static let databaseTableName = "project_types"

    enum CodingKeys: String, CodingKey {
        case id
        case projectId = "project_id"
        case name, icon
        case sortOrder = "sort_order"
    }

    enum Columns: String, ColumnExpression {
        case id, projectId = "project_id", name, icon
        case sortOrder = "sort_order"
    }
}

// MARK: - Project Board Record

/// Kanban board configuration cache
struct ProjectBoardRecord: Codable, FetchableRecord, PersistableRecord, Identifiable {
    var id: String
    var projectId: String
    var name: String
    var boardType: String
    var sortOrder: Int

    static let databaseTableName = "kanban_boards"

    enum CodingKeys: String, CodingKey {
        case id
        case projectId = "project_id"
        case name
        case boardType = "board_type"
        case sortOrder = "sort_order"
    }

    enum Columns: String, ColumnExpression {
        case id, projectId = "project_id", name
        case boardType = "board_type", sortOrder = "sort_order"
    }
}

// MARK: - Project Board Column Record

/// Kanban board column configuration cache
struct ProjectBoardColumnRecord: Codable, FetchableRecord, PersistableRecord, Identifiable {
    var id: String
    var boardId: String
    var projectId: String
    var name: String
    var sortOrder: Int
    var color: String?
    var stateId: String?
    var filterJson: String?
    /// JSON column sort (GH #54); nil means unsorted (manual order)
    var sortJson: String?

    static let databaseTableName = "kanban_columns"

    enum CodingKeys: String, CodingKey {
        case id
        case boardId = "board_id"
        case projectId = "project_id"
        case name
        case sortOrder = "sort_order"
        case color
        case stateId = "state_id"
        case filterJson = "filter_json"
        case sortJson = "sort_json"
    }

    enum Columns: String, ColumnExpression {
        case id, boardId = "board_id", projectId = "project_id"
        case name, sortOrder = "sort_order", color
        case stateId = "state_id", filterJson = "filter_json", sortJson = "sort_json"
    }
}

// MARK: - Task Board Position Record

/// Task position within a Kanban board column
struct TaskBoardPositionRecord: Codable, FetchableRecord, PersistableRecord {
    var taskId: String
    var boardId: String
    var projectId: String
    var columnId: String
    var position: Double

    static let databaseTableName = "task_board_positions"

    enum CodingKeys: String, CodingKey {
        case taskId = "task_id"
        case boardId = "board_id"
        case projectId = "project_id"
        case columnId = "column_id"
        case position
    }

    enum Columns: String, ColumnExpression {
        case taskId = "task_id", boardId = "board_id"
        case projectId = "project_id", columnId = "column_id"
        case position
    }
}

// MARK: - Task Record

/// Task cache entry (extends notes with task metadata)
struct TaskRecord: Codable, FetchableRecord, PersistableRecord, Identifiable {
    var id: String  // Maps to note_id column (PK referencing notes.id)
    var sdId: String  // From joined notes table
    var title: String  // From joined notes table
    var folderId: String?  // From joined notes table
    var projectId: String
    var stateId: String
    var typeId: String?
    var typeIdsJson: String?  // JSON array of type IDs for multi-type support
    var priority: Int?  // 1-5
    var parentTaskId: String?
    var assigneeId: String?
    var position: String?  // Fractional index for ordering within views
    var listPosition: String?  // Fractional index for manual list ordering
    var slugShort: String  // e.g., "TSK-abc" (iOS-specific cached field)
    var slugFull: String   // e.g., "TSK-abc:defghijk..." (iOS-specific cached field)
    var childCount: Int  // iOS-specific cached field
    var blockerCount: Int  // Uncompleted blocker count (iOS-specific cached field)
    var totalBlockerCount: Int  // Total blocker count regardless of completion (iOS-specific cached field)
    var discoveredFromCount: Int  // iOS-specific cached field
    var created: Int64
    var modified: Int64
    var hasDescription: Bool  // Derived from content_preview being non-empty

    static let databaseTableName = "tasks"

    enum CodingKeys: String, CodingKey {
        case id = "note_id"
        case sdId = "sd_id"
        case title
        case folderId = "folder_id"
        case projectId = "project_id"
        case stateId = "state_id"
        case typeId = "type_id"
        case typeIdsJson = "type_ids_json"
        case priority
        case parentTaskId = "parent_task_id"
        case assigneeId = "assignee_id"
        case position
        case listPosition = "list_position"
        case slugShort = "slug_short"
        case slugFull = "slug_full"
        case childCount = "child_count"
        case blockerCount = "blocker_count"
        case totalBlockerCount = "total_blocker_count"
        case discoveredFromCount = "discovered_from_count"
        case created, modified
        case hasDescription = "has_description"
    }

    enum Columns: String, ColumnExpression {
        case id = "note_id", sdId = "sd_id", title, folderId = "folder_id"
        case projectId = "project_id", stateId = "state_id", typeId = "type_id"
        case priority, parentTaskId = "parent_task_id"
        case assigneeId = "assignee_id"
        case position, listPosition = "list_position"
        case slugShort = "slug_short", slugFull = "slug_full"
        case childCount = "child_count", blockerCount = "blocker_count"
        case totalBlockerCount = "total_blocker_count"
        case discoveredFromCount = "discovered_from_count"
        case created, modified
        case hasDescription = "has_description"
    }
}

// MARK: - Projects Sync State

/// Projects sync state for CRDT documents
/// Schema matches desktop: vector_clock + document_state (v9 migration)
struct ProjectsSyncStateRecord: Codable, FetchableRecord, PersistableRecord {
    var sdId: String
    var vectorClock: String
    var documentState: Data
    var updatedAt: Int64

    static let databaseTableName = "projects_sync_state"

    enum CodingKeys: String, CodingKey {
        case sdId = "sd_id"
        case vectorClock = "vector_clock"
        case documentState = "document_state"
        case updatedAt = "updated_at"
    }

    enum Columns: String, ColumnExpression {
        case sdId = "sd_id"
        case vectorClock = "vector_clock"
        case documentState = "document_state"
        case updatedAt = "updated_at"
    }
}

// MARK: - Comment Thread Record

/// Comment thread cache entry (matches desktop schema)
struct CommentThreadRecord: Codable, FetchableRecord, PersistableRecord, Identifiable {
    var id: String
    var noteId: String
    var anchorStart: Data
    var anchorEnd: Data
    var originalText: String
    var authorId: String
    var authorName: String
    var authorHandle: String
    var content: String
    var contentJson: String? = nil
    var created: Int64
    var modified: Int64
    var resolved: Bool
    var resolvedBy: String?
    var resolvedAt: Int64?

    static let databaseTableName = "comment_threads"

    enum CodingKeys: String, CodingKey {
        case id
        case noteId = "note_id"
        case anchorStart = "anchor_start"
        case anchorEnd = "anchor_end"
        case originalText = "original_text"
        case authorId = "author_id"
        case authorName = "author_name"
        case authorHandle = "author_handle"
        case content, created, modified, resolved
        case contentJson = "content_json"
        case resolvedBy = "resolved_by"
        case resolvedAt = "resolved_at"
    }

    enum Columns: String, ColumnExpression {
        case id, noteId = "note_id"
        case anchorStart = "anchor_start", anchorEnd = "anchor_end"
        case originalText = "original_text"
        case authorId = "author_id", authorName = "author_name", authorHandle = "author_handle"
        case content, created, modified, resolved
        case contentJson = "content_json"
        case resolvedBy = "resolved_by", resolvedAt = "resolved_at"
    }
}

// MARK: - Comment Reply Record

/// Comment reply cache entry (matches desktop schema)
struct CommentReplyRecord: Codable, FetchableRecord, PersistableRecord, Identifiable {
    var id: String
    var threadId: String
    var authorId: String
    var authorName: String
    var authorHandle: String
    var content: String
    var contentJson: String? = nil
    var created: Int64
    var modified: Int64

    static let databaseTableName = "comment_replies"

    enum CodingKeys: String, CodingKey {
        case id
        case threadId = "thread_id"
        case authorId = "author_id"
        case authorName = "author_name"
        case authorHandle = "author_handle"
        case content, created, modified
        case contentJson = "content_json"
    }

    enum Columns: String, ColumnExpression {
        case id, threadId = "thread_id"
        case authorId = "author_id", authorName = "author_name", authorHandle = "author_handle"
        case content, created, modified
        case contentJson = "content_json"
    }
}

// MARK: - Task Relationship Record

/// Task relationship cache entry (matches desktop schema)
struct TaskRelationshipRecord: Codable, FetchableRecord, PersistableRecord {
    var taskId: String
    var relatedTaskId: String
    var relationshipType: String
    var created: Int64

    static let databaseTableName = "task_relationships"

    enum CodingKeys: String, CodingKey {
        case taskId = "task_id"
        case relatedTaskId = "related_task_id"
        case relationshipType = "relationship_type"
        case created
    }

    enum Columns: String, ColumnExpression {
        case taskId = "task_id"
        case relatedTaskId = "related_task_id"
        case relationshipType = "relationship_type"
        case created
    }
}

// MARK: - OEmbed Cache Records

/// Favicon cache entry - stores favicons as base64 data URLs
/// Keyed by domain for fast lookup
struct FaviconCacheRecord: Codable, FetchableRecord, PersistableRecord {
    var domain: String  // Primary key, e.g., "youtube.com"
    var dataUrl: String  // Base64 data URL, e.g., "data:image/png;base64,..."
    var fetchedAt: Int64  // Timestamp in milliseconds

    static let databaseTableName = "favicon_cache"

    enum CodingKeys: String, CodingKey {
        case domain
        case dataUrl = "data_url"
        case fetchedAt = "fetched_at"
    }

    enum Columns: String, ColumnExpression {
        case domain
        case dataUrl = "data_url"
        case fetchedAt = "fetched_at"
    }
}

/// Thumbnail cache entry - stores preview thumbnails as base64 data URLs
/// Keyed by original URL for exact matching
struct ThumbnailCacheRecord: Codable, FetchableRecord, PersistableRecord {
    var url: String  // Primary key - original thumbnail URL
    var dataUrl: String  // Base64 data URL
    var sizeBytes: Int  // Size for cache management
    var fetchedAt: Int64  // Timestamp in milliseconds

    static let databaseTableName = "thumbnail_cache"

    enum CodingKeys: String, CodingKey {
        case url
        case dataUrl = "data_url"
        case sizeBytes = "size_bytes"
        case fetchedAt = "fetched_at"
    }

    enum Columns: String, ColumnExpression {
        case url
        case dataUrl = "data_url"
        case sizeBytes = "size_bytes"
        case fetchedAt = "fetched_at"
    }
}

// MARK: - Smart Folder Record

/// Smart folder cache entry
struct SmartFolderRecord: Codable, FetchableRecord, PersistableRecord, Identifiable {
    var id: String
    var sdId: String
    var name: String
    var icon: String
    var filterJson: String
    var sortJson: String
    var created: Int64
    var modified: Int64
    var deleted: Bool
    var sortOrder: Int

    static let databaseTableName = "smart_folders"

    enum CodingKeys: String, CodingKey {
        case id
        case sdId = "sd_id"
        case name, icon
        case filterJson = "filter_json"
        case sortJson = "sort_json"
        case created, modified, deleted
        case sortOrder = "sort_order"
    }

    enum Columns: String, ColumnExpression {
        case id, sdId = "sd_id", name, icon
        case filterJson = "filter_json", sortJson = "sort_json"
        case created, modified, deleted
        case sortOrder = "sort_order"
    }
}

// MARK: - Smart Folder Sync State

/// Smart folder sync state for CRDT documents
struct SmartFolderSyncStateRecord: Codable, FetchableRecord, PersistableRecord {
    var sdId: String
    var vectorClock: String
    var documentState: Data
    var updatedAt: Int64

    static let databaseTableName = "smart_folder_sync_state"

    enum CodingKeys: String, CodingKey {
        case sdId = "sd_id"
        case vectorClock = "vector_clock"
        case documentState = "document_state"
        case updatedAt = "updated_at"
    }

    enum Columns: String, ColumnExpression {
        case sdId = "sd_id"
        case vectorClock = "vector_clock"
        case documentState = "document_state"
        case updatedAt = "updated_at"
    }
}

/// OEmbed fetch cache entry - stores raw oEmbed/OpenGraph JSON responses
/// Used for session-level deduplication and offline access
struct OEmbedFetchCacheRecord: Codable, FetchableRecord, PersistableRecord {
    var url: String  // Primary key - URL being unfurled
    var rawJson: String  // Complete oEmbed/metadata JSON
    var fetchedAt: Int64  // Timestamp in milliseconds

    static let databaseTableName = "oembed_fetch_cache"

    enum CodingKeys: String, CodingKey {
        case url
        case rawJson = "raw_json"
        case fetchedAt = "fetched_at"
    }

    enum Columns: String, ColumnExpression {
        case url
        case rawJson = "raw_json"
        case fetchedAt = "fetched_at"
    }
}

// MARK: - Note Section Embeddings

struct NoteEmbeddingRecord: Codable, FetchableRecord, PersistableRecord {
    var id: String
    var noteId: String
    var sdId: String
    var heading: String?
    var headingId: String?
    var sectionIndex: Int
    var contentHash: String
    var modelVersion: String
    var embedding: Data
    var embeddedAt: Int64

    static let databaseTableName = "note_section_embeddings"

    enum CodingKeys: String, CodingKey {
        case id
        case noteId = "note_id"
        case sdId = "sd_id"
        case heading
        case headingId = "heading_id"
        case sectionIndex = "section_index"
        case contentHash = "content_hash"
        case modelVersion = "model_version"
        case embedding
        case embeddedAt = "embedded_at"
    }

    enum Columns: String, ColumnExpression {
        case id
        case noteId = "note_id"
        case sdId = "sd_id"
        case heading
        case headingId = "heading_id"
        case sectionIndex = "section_index"
        case contentHash = "content_hash"
        case modelVersion = "model_version"
        case embedding
        case embeddedAt = "embedded_at"
    }

    /// Deserialize the stored BLOB into a [Float] vector.
    func floatVector() -> [Float] {
        embedding.withUnsafeBytes { ptr in
            Array(ptr.bindMemory(to: Float.self))
        }
    }

    /// Serialize a [Float] vector into Data for storage.
    static func data(from vector: [Float]) -> Data {
        vector.withUnsafeBytes { Data($0) }
    }
}

struct PeerPendingUpdateRecord: Codable, FetchableRecord, PersistableRecord {
    var id: String
    var itemId: String
    var itemType: String
    var senderInstanceId: String
    var senderSequence: Int64
    var updateData: Data
    var receivedAt: Int64

    static let databaseTableName = "peer_pending_updates"

    enum CodingKeys: String, CodingKey {
        case id
        case itemId = "item_id"
        case itemType = "item_type"
        case senderInstanceId = "sender_instance_id"
        case senderSequence = "sender_sequence"
        case updateData = "update_data"
        case receivedAt = "received_at"
    }

    enum Columns: String, ColumnExpression {
        case id
        case itemId = "item_id"
        case itemType = "item_type"
        case senderInstanceId = "sender_instance_id"
        case senderSequence = "sender_sequence"
        case updateData = "update_data"
        case receivedAt = "received_at"
    }
}

// MARK: - Trusted Peer Record

/// Trusted peer for MPC peer-to-peer sync.
/// Keyed by instanceId (per-installation). shared_sd_keys is a JSON-encoded array of SD uuid strings.
struct TrustedPeerRecord: Codable, FetchableRecord, PersistableRecord {
    var instanceId: String
    var deviceName: String
    var sharedSdKeys: String  // JSON-encoded [String]
    var approvedAt: Int64

    static let databaseTableName = "trusted_peers"

    enum CodingKeys: String, CodingKey {
        case instanceId = "instance_id"
        case deviceName = "device_name"
        case sharedSdKeys = "shared_sd_keys"
        case approvedAt = "approved_at"
    }

    enum Columns: String, ColumnExpression {
        case instanceId = "instance_id"
        case deviceName = "device_name"
        case sharedSdKeys = "shared_sd_keys"
        case approvedAt = "approved_at"
    }
}
