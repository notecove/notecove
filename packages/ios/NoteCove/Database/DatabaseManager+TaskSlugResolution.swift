import Foundation
import GRDB

/// Mirrors packages/shared/src/utils/task-slug.ts's FormattedSlug.
struct SlugResolutionMatch: Equatable {
    let taskId: String
    let title: String
    let slugFull: String
    let slugShort: String
    let uniquePrefix: String
    let rest: String
}

enum SlugResolutionType: String {
    case exact
    case ambiguous
    case notFound = "not_found"
}

/// Mirrors packages/shared/src/utils/task-slug.ts's SlugResolutionResult, as produced by
/// desktop's TaskRepository.getTaskBySlug / the "task:resolveSlugPrefix" IPC handler.
struct SlugResolutionResult: Equatable {
    let type: SlugResolutionType
    let matches: [SlugResolutionMatch]
}

extension DatabaseManager {
    /// Resolves a project slug prefix + partial task ID against the local iOS cache.
    /// Swift-side equivalent of desktop's TaskRepository.getTaskBySlug
    /// (packages/desktop/src/main/database/task-repository.ts), used to back the
    /// "resolveSlugPrefix" bridge endpoint for ticket autolink (gh#130 Phase 6).
    ///
    /// Project lookup is case-insensitive and excludes deleted/purged projects.
    /// Task ID prefix matching is case-insensitive. `slug_short`/`slug_full` are read
    /// directly from the `tasks` table (iOS precomputes and persists these at write time),
    /// so this does not recompute `uniquePrefixLength` the way desktop does on read.
    nonisolated func resolveTaskSlugPrefix(projectSlugPrefix: String, partialId: String) throws -> SlugResolutionResult {
        let project = try poolForCRUD.read { db in
            try ProjectRecord.fetchOne(db, sql: """
                SELECT * FROM projects
                WHERE LOWER(slug_prefix) = LOWER(?) AND deleted = 0 AND purged = 0
            """, arguments: [projectSlugPrefix])
        }
        guard let project else {
            return SlugResolutionResult(type: .notFound, matches: [])
        }

        let normalizedPartialId = partialId.lowercased()
        let rows = try poolForCRUD.read { db in
            try Row.fetchAll(db, sql: """
                SELECT t.note_id, n.title, t.slug_short, t.slug_full
                FROM tasks t
                INNER JOIN notes n ON t.note_id = n.id
                WHERE t.project_id = ? AND n.deleted = 0
            """, arguments: [project.id])
        }

        let matches: [SlugResolutionMatch] = rows.compactMap { row in
            let taskId: String = row["note_id"]
            guard taskId.lowercased().hasPrefix(normalizedPartialId) else { return nil }
            let slugFull: String = row["slug_full"]
            let (uniquePrefix, rest) = Self.splitSlugFull(slugFull, projectSlugPrefix: project.slugPrefix)
            return SlugResolutionMatch(
                taskId: taskId,
                title: row["title"],
                slugFull: slugFull,
                slugShort: row["slug_short"],
                uniquePrefix: uniquePrefix,
                rest: rest
            )
        }

        switch matches.count {
        case 0:
            return SlugResolutionResult(type: .notFound, matches: [])
        case 1:
            return SlugResolutionResult(type: .exact, matches: matches)
        default:
            return SlugResolutionResult(type: .ambiguous, matches: matches)
        }
    }

    /// Returns the slug prefixes of all active (non-deleted, non-purged) projects, across every
    /// storage directory. Swift-side equivalent of desktop's `window.electronAPI.project.list()`
    /// used by TicketAutolink.ts's getKnownProjectSlugPrefixes, backing the
    /// "getKnownProjectSlugPrefixes" bridge endpoint for ticket autolink (gh#130 Phase 7).
    nonisolated func getKnownProjectSlugPrefixes() throws -> [String] {
        try poolForCRUD.read { db in
            try String.fetchAll(db, sql: """
                SELECT slug_prefix FROM projects WHERE deleted = 0 AND purged = 0
            """)
        }
    }

    /// Splits "{projectSlugPrefix}-{uniquePrefix}:{rest}" into (uniquePrefix, rest),
    /// mirroring how formatTaskSlug in packages/shared/src/utils/task-slug.ts builds slug_full.
    nonisolated private static func splitSlugFull(_ slugFull: String, projectSlugPrefix: String) -> (uniquePrefix: String, rest: String) {
        let withoutPrefix = slugFull.hasPrefix("\(projectSlugPrefix)-")
            ? String(slugFull.dropFirst(projectSlugPrefix.count + 1))
            : slugFull
        guard let colonIndex = withoutPrefix.firstIndex(of: ":") else {
            return (withoutPrefix, "")
        }
        let uniquePrefix = String(withoutPrefix[withoutPrefix.startIndex..<colonIndex])
        let rest = String(withoutPrefix[withoutPrefix.index(after: colonIndex)...])
        return (uniquePrefix, rest)
    }
}
