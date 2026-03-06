import Foundation

/**
 * Swift bridge to shared utility functions
 *
 * Provides access to utility functions from @notecove/shared package
 * that are exposed through the JavaScript bridge.
 *
 * These utilities ensure iOS and Desktop use the same logic for:
 * - Tag extraction
 * - Folder path building
 */
@MainActor
final class SharedUtilitiesBridge {
    static let shared = SharedUtilitiesBridge()

    private init() {}

    /// Extract tags from text content.
    /// Tags are words prefixed with # (e.g., #project, #work)
    /// - Parameter text: The text content to extract tags from
    /// - Returns: Array of tag strings (without the # prefix)
    func extractTags(from text: String) -> [String] {
        guard let bridge = CRDTManager.shared.getBridge() else {
            NSLog("[SharedUtilitiesBridge] Bridge not initialized, returning empty tags")
            return []
        }

        guard let result = bridge.invokeMethod("extractTags", withArguments: [text]) else {
            NSLog("[SharedUtilitiesBridge] extractTags returned nil")
            return []
        }

        // Deduplicate while preserving order of first occurrence
        let all = result.toArray() as? [String] ?? []
        var seen = Set<String>()
        return all.filter { seen.insert($0).inserted }
    }

    /// Build a folder path from a folder ID and folder list.
    /// Returns the path as a string with folders separated by " / "
    /// - Parameters:
    ///   - folderId: The ID of the folder
    ///   - folders: Array of folder info
    /// - Returns: Folder path string (e.g., "Work / Projects / 2024")
    func buildFolderPath(folderId: String, folders: [FolderInfo]) -> String {
        guard let bridge = CRDTManager.shared.getBridge() else {
            NSLog("[SharedUtilitiesBridge] Bridge not initialized, returning empty path")
            return ""
        }

        // Convert folders to JavaScript-compatible format
        let foldersJS = folders.map { folder in
            [
                "id": folder.id,
                "name": folder.name,
                "parentId": folder.parentId as Any,
            ]
        }

        guard let result = bridge.invokeMethod(
            "buildFolderPath",
            withArguments: [folderId, foldersJS]
        ) else {
            NSLog("[SharedUtilitiesBridge] buildFolderPath returned nil")
            return ""
        }

        return result.toString() ?? ""
    }

    /// Get the full folder path for a note, including the storage directory name.
    /// Returns nil if there's no path to display.
    /// - Parameters:
    ///   - folderId: The folder ID for the note (or nil for root)
    ///   - sdName: The storage directory name (or nil)
    ///   - folders: Array of folder info
    /// - Returns: Full path string or nil (e.g., "My Notes / Work / Projects")
    func getFolderPathForNote(
        folderId: String?,
        sdName: String?,
        folders: [FolderInfo]
    ) -> String? {
        guard let bridge = CRDTManager.shared.getBridge() else {
            NSLog("[SharedUtilitiesBridge] Bridge not initialized, returning nil")
            return nil
        }

        // Convert folders to JavaScript-compatible format
        let foldersJS = folders.map { folder in
            [
                "id": folder.id,
                "name": folder.name,
                "parentId": folder.parentId as Any,
            ]
        }

        // Use NSNull for nil values in JavaScript
        let folderIdArg: Any = folderId ?? NSNull()
        let sdNameArg: Any = sdName ?? NSNull()

        guard let result = bridge.invokeMethod(
            "getFolderPathForNote",
            withArguments: [folderIdArg, sdNameArg, foldersJS]
        ) else {
            NSLog("[SharedUtilitiesBridge] getFolderPathForNote returned nil")
            return nil
        }

        // Check if result is null/undefined
        if result.isNull || result.isUndefined {
            return nil
        }

        return result.toString()
    }

    /// Get the folder ID for the Recently Deleted virtual folder.
    /// In single SD mode, returns "recently-deleted".
    /// In multi-SD mode, returns "recently-deleted:{sdId}".
    /// - Parameter sdId: Optional Storage Directory ID for multi-SD mode
    /// - Returns: The folder ID for the Recently Deleted folder
    func getRecentlyDeletedFolderId(sdId: String?) -> String {
        guard let bridge = CRDTManager.shared.getBridge() else {
            NSLog("[SharedUtilitiesBridge] Bridge not initialized, returning default recently deleted ID")
            return sdId != nil ? "recently-deleted:\(sdId!)" : "recently-deleted"
        }

        let sdIdArg: Any = sdId ?? NSNull()
        NSLog("[SharedUtilitiesBridge] getRecentlyDeletedFolderId calling JS with sdIdArg: \(sdIdArg)")

        guard let result = bridge.invokeMethod(
            "getRecentlyDeletedFolderId",
            withArguments: [sdIdArg]
        ) else {
            NSLog("[SharedUtilitiesBridge] getRecentlyDeletedFolderId returned nil")
            return sdId != nil ? "recently-deleted:\(sdId!)" : "recently-deleted"
        }

        NSLog("[SharedUtilitiesBridge] getRecentlyDeletedFolderId JS result: \(result), isUndefined: \(result.isUndefined), isNull: \(result.isNull)")

        // Check if result is null/undefined
        if result.isNull || result.isUndefined {
            NSLog("[SharedUtilitiesBridge] getRecentlyDeletedFolderId result is null/undefined, using fallback")
            return sdId != nil ? "recently-deleted:\(sdId!)" : "recently-deleted"
        }

        let folderId = result.toString() ?? "recently-deleted"
        NSLog("[SharedUtilitiesBridge] getRecentlyDeletedFolderId returning: \(folderId)")
        return folderId
    }

    /// Check if a folder ID represents a Recently Deleted virtual folder.
    /// - Parameter folderId: The folder ID to check
    /// - Returns: True if this is a Recently Deleted folder ID
    func isRecentlyDeletedFolder(folderId: String) -> Bool {
        guard let bridge = CRDTManager.shared.getBridge() else {
            NSLog("[SharedUtilitiesBridge] Bridge not initialized, using fallback check")
            return folderId == "recently-deleted" || folderId.hasPrefix("recently-deleted:")
        }

        guard let result = bridge.invokeMethod(
            "isRecentlyDeletedFolder",
            withArguments: [folderId]
        ) else {
            NSLog("[SharedUtilitiesBridge] isRecentlyDeletedFolder returned nil")
            return folderId == "recently-deleted" || folderId.hasPrefix("recently-deleted:")
        }

        return result.toBool()
    }
}

// MARK: - FolderInfo Conversion Extension

extension FolderInfo {
    /// Convert CRDTManager's FolderInfo to a simpler format for JavaScript
    var jsDictionary: [String: Any] {
        return [
            "id": id,
            "name": name,
            "parentId": parentId as Any,
        ]
    }
}
