import Foundation
import GRDB

// MARK: - Filter & Sort Config Models

/// Matches the TypeScript FilterConfig from smart-folder-types.ts
struct SmartFolderFilterConfig: Codable {
    let version: Int
    let itemTypes: [String]  // "note", "task"
    let folderIds: [String]?
    let includeSubfolders: Bool
    let tagFilter: TagFilterConfig?
    let textSearch: String?
    let createdAfter: Int64?
    let createdBefore: Int64?
    let modifiedAfter: Int64?
    let modifiedBefore: Int64?
    let task: TaskFilterConfig?
    let combineMode: String  // "and" or "or"
}

struct TagFilterConfig: Codable {
    let includeTagIds: [String]?
    let excludeTagIds: [String]?
}

struct TaskFilterConfig: Codable {
    let projectIds: [String]?
    let stateIds: [String]?
    let isTerminal: Bool?
    let typeIds: [String]?
    let minPriority: Int?
    let maxPriority: Int?
    let hasParent: Bool?
    let hasChildren: Bool?
    let hasBlockers: Bool?
    let hasUncompletedBlockers: Bool?
    let colors: [String]?
}

/// Matches the TypeScript SortConfig from smart-folder-types.ts
struct SmartFolderSortConfig: Codable {
    let field: String  // "title", "created", "modified", "state", "priority", "type", "project", "manual"
    let direction: String  // "asc" or "desc"
    let secondaryField: String?
    let secondaryDirection: String?
}

// MARK: - Query Builder

/// Builds SQL queries for smart folder results.
/// Simplified iOS version of the TypeScript query-builder.ts
enum SmartFolderQueryBuilder {

    struct QueryResult {
        let sql: String
        let params: [DatabaseValueConvertible]
    }

    /// Build a smart folder query from filter and sort JSON strings
    static func buildQuery(
        filterJson: String,
        sortJson: String,
        sdId: String
    ) -> QueryResult? {
        guard let filterData = filterJson.data(using: .utf8),
              let sortData = sortJson.data(using: .utf8) else {
            NSLog("[SmartFolderQueryBuilder] Failed to convert JSON strings to data")
            return nil
        }

        let decoder = JSONDecoder()
        guard let filter = try? decoder.decode(SmartFolderFilterConfig.self, from: filterData),
              let sort = try? decoder.decode(SmartFolderSortConfig.self, from: sortData) else {
            NSLog("[SmartFolderQueryBuilder] Failed to decode filter/sort JSON")
            return nil
        }

        return buildQuery(filter: filter, sort: sort, sdId: sdId)
    }

    /// Build a smart folder query from parsed config
    static func buildQuery(
        filter: SmartFolderFilterConfig,
        sort: SmartFolderSortConfig,
        sdId: String
    ) -> QueryResult {
        var conditions: [String] = []
        var params: [DatabaseValueConvertible] = []

        // Always exclude deleted notes
        conditions.append("n.deleted = 0")

        // Scope to this SD
        conditions.append("n.sd_id = ?")
        params.append(sdId)

        // Item type filtering
        let hasNotes = filter.itemTypes.contains("note")
        let hasTasks = filter.itemTypes.contains("task")

        if hasNotes && !hasTasks {
            // Notes only: exclude notes that are tasks
            conditions.append("NOT EXISTS (SELECT 1 FROM tasks t WHERE t.note_id = n.id)")
        } else if hasTasks && !hasNotes {
            // Tasks only: only notes that are tasks
            conditions.append("EXISTS (SELECT 1 FROM tasks t WHERE t.note_id = n.id)")
        }
        // If both, no additional filter needed

        // Folder filtering
        if let folderIds = filter.folderIds, !folderIds.isEmpty {
            if filter.includeSubfolders {
                // Recursive CTE for subfolder traversal
                let placeholders = folderIds.map { _ in "?" }.joined(separator: ", ")
                // We'll prepend the CTE to the final query
                conditions.append("""
                    n.folder_id IN (
                        WITH RECURSIVE folder_tree AS (
                            SELECT id FROM folders WHERE id IN (\(placeholders)) AND deleted = 0
                            UNION ALL
                            SELECT f.id FROM folders f
                            JOIN folder_tree ft ON f.parent_id = ft.id
                            WHERE f.deleted = 0
                        )
                        SELECT id FROM folder_tree
                    )
                    """)
                params.append(contentsOf: folderIds)
            } else {
                let placeholders = folderIds.map { _ in "?" }.joined(separator: ", ")
                conditions.append("n.folder_id IN (\(placeholders))")
                params.append(contentsOf: folderIds)
            }
        }

        // Tag filtering
        if let tagFilter = filter.tagFilter {
            if let includeTags = tagFilter.includeTagIds, !includeTags.isEmpty {
                let placeholders = includeTags.map { _ in "?" }.joined(separator: ", ")
                conditions.append("""
                    n.id IN (
                        SELECT note_id FROM note_tags
                        WHERE tag_id IN (\(placeholders))
                        GROUP BY note_id
                        HAVING COUNT(DISTINCT tag_id) = ?
                    )
                    """)
                params.append(contentsOf: includeTags)
                params.append(includeTags.count)
            }

            if let excludeTags = tagFilter.excludeTagIds, !excludeTags.isEmpty {
                let placeholders = excludeTags.map { _ in "?" }.joined(separator: ", ")
                conditions.append("""
                    n.id NOT IN (
                        SELECT note_id FROM note_tags
                        WHERE tag_id IN (\(placeholders))
                    )
                    """)
                params.append(contentsOf: excludeTags)
            }
        }

        // Date range filters
        if let createdAfter = filter.createdAfter {
            conditions.append("n.created >= ?")
            params.append(createdAfter)
        }
        if let createdBefore = filter.createdBefore {
            conditions.append("n.created <= ?")
            params.append(createdBefore)
        }
        if let modifiedAfter = filter.modifiedAfter {
            conditions.append("n.modified >= ?")
            params.append(modifiedAfter)
        }
        if let modifiedBefore = filter.modifiedBefore {
            conditions.append("n.modified <= ?")
            params.append(modifiedBefore)
        }

        // Task-specific filters (applied via subquery on tasks table)
        if let taskFilter = filter.task, hasTasks {
            var taskConditions: [String] = []

            if let projectIds = taskFilter.projectIds, !projectIds.isEmpty {
                let placeholders = projectIds.map { _ in "?" }.joined(separator: ", ")
                taskConditions.append("t2.project_id IN (\(placeholders))")
                params.append(contentsOf: projectIds)
            }

            if let stateIds = taskFilter.stateIds, !stateIds.isEmpty {
                let placeholders = stateIds.map { _ in "?" }.joined(separator: ", ")
                taskConditions.append("t2.state_id IN (\(placeholders))")
                params.append(contentsOf: stateIds)
            }

            if let isTerminal = taskFilter.isTerminal {
                taskConditions.append("""
                    EXISTS (
                        SELECT 1 FROM project_states ps
                        WHERE ps.id = t2.state_id AND ps.project_id = t2.project_id
                        AND ps.is_terminal = ?
                    )
                    """)
                params.append(isTerminal ? 1 : 0)
            }

            if let typeIds = taskFilter.typeIds, !typeIds.isEmpty {
                let placeholders = typeIds.map { _ in "?" }.joined(separator: ", ")
                taskConditions.append("t2.type_id IN (\(placeholders))")
                params.append(contentsOf: typeIds)
            }

            if let minPriority = taskFilter.minPriority {
                taskConditions.append("t2.priority >= ?")
                params.append(minPriority)
            }

            if let maxPriority = taskFilter.maxPriority {
                taskConditions.append("t2.priority <= ?")
                params.append(maxPriority)
            }

            if let colors = taskFilter.colors, !colors.isEmpty {
                let placeholders = colors.map { _ in "?" }.joined(separator: ", ")
                taskConditions.append("t2.color IN (\(placeholders))")
                params.append(contentsOf: colors)
            }

            if let hasParent = taskFilter.hasParent {
                taskConditions.append(hasParent
                    ? "t2.parent_task_id IS NOT NULL"
                    : "t2.parent_task_id IS NULL")
            }

            if !taskConditions.isEmpty {
                let joined = taskConditions.joined(separator: " AND ")
                conditions.append("""
                    EXISTS (
                        SELECT 1 FROM tasks t2 WHERE t2.note_id = n.id AND \(joined)
                    )
                    """)
            }
        }

        // Build WHERE clause
        let joiner = filter.combineMode == "or" ? " OR " : " AND "
        // Mandatory conditions (deleted=0, sd_id) always use AND
        let mandatoryConditions = conditions.prefix(2)
        let optionalConditions = Array(conditions.dropFirst(2))

        let whereClause: String
        if optionalConditions.isEmpty {
            whereClause = mandatoryConditions.joined(separator: " AND ")
        } else if filter.combineMode == "or" {
            whereClause = mandatoryConditions.joined(separator: " AND ")
                + " AND (" + optionalConditions.joined(separator: joiner) + ")"
        } else {
            whereClause = (Array(mandatoryConditions) + optionalConditions).joined(separator: " AND ")
        }

        // Build ORDER BY clause
        let orderBy = buildSortSQL(sort: sort)

        // Build final query - return NoteRecord columns
        let sql = """
            SELECT n.id, n.title, n.sd_id, n.folder_id, n.created, n.modified,
                   n.deleted, n.pinned, n.content_preview, n.content_text
            FROM notes n
            WHERE \(whereClause)
            ORDER BY \(orderBy)
            """

        return QueryResult(sql: sql, params: params)
    }

    // MARK: - Sort SQL

    private static func buildSortSQL(sort: SmartFolderSortConfig) -> String {
        var parts: [String] = []

        // Pinned first
        parts.append("n.pinned DESC")

        // Primary sort
        parts.append(sortFieldSQL(field: sort.field, direction: sort.direction))

        // Secondary sort
        if let secondaryField = sort.secondaryField,
           let secondaryDirection = sort.secondaryDirection {
            parts.append(sortFieldSQL(field: secondaryField, direction: secondaryDirection))
        }

        return parts.joined(separator: ", ")
    }

    private static func sortFieldSQL(field: String, direction: String) -> String {
        let dir = direction.uppercased() == "ASC" ? "ASC" : "DESC"
        switch field {
        case "title":
            return "n.title COLLATE NOCASE \(dir)"
        case "created":
            return "n.created \(dir)"
        case "modified":
            return "n.modified \(dir)"
        default:
            // Default to modified desc for unknown fields
            return "n.modified \(dir)"
        }
    }
}
