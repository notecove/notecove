import Foundation

/// Bridge for folder operations — Views call this instead of CRDTManager directly.
/// See ADR/architecture/data-flow.md: UI writes go through middle layer (bridges).
@MainActor
final class FolderDataBridge {
    static let shared = FolderDataBridge()
    private init() {}

    // MARK: - Initialization

    var isInitialized: Bool {
        CRDTManager.shared.isInitialized
    }

    func initialize() throws {
        try CRDTManager.shared.initialize()
    }

    func getVisibleFolders(sdId: String) throws -> [FolderInfo] {
        try CRDTManager.shared.getVisibleFolders(sdId: sdId)
    }

    // MARK: - Folder Tree

    @discardableResult
    func loadFolderTreeState(sdId: String) throws -> String {
        try CRDTManager.shared.loadFolderTreeState(sdId: sdId)
    }

    // MARK: - Folder CRUD

    @discardableResult
    func createFolder(sdId: String, parentId: String?, name: String) throws -> String {
        let folderId = try CRDTManager.shared.createFolder(sdId: sdId, parentId: parentId, name: name)
        try syncOpenFolderTreeToDatabase(sdId: sdId)
        return folderId
    }

    func renameFolder(sdId: String, folderId: String, newName: String) throws {
        try CRDTManager.shared.renameFolder(sdId: sdId, folderId: folderId, newName: newName)
        try syncOpenFolderTreeToDatabase(sdId: sdId)
    }

    @discardableResult
    func deleteFolder(sdId: String, folderId: String) throws -> String? {
        // Capture folder info before deletion so we can mark it deleted in DB afterward.
        // (extractFolders only returns visible/non-deleted folders, so we must read it first.)
        let foldersBefore = (try? CRDTManager.shared.extractFolders(sdId: sdId)) ?? []
        let deletedFolderInfo = foldersBefore.first { $0.id == folderId }

        let parentId = try CRDTManager.shared.deleteFolder(sdId: sdId, folderId: folderId)

        // Sync remaining visible folders
        try syncOpenFolderTreeToDatabase(sdId: sdId)

        // Explicitly mark the deleted folder in DB with deleted=true
        if let folder = deletedFolderInfo {
            try DatabaseManager.shared.upsertFolder(FolderRecord(
                id: folder.id,
                name: folder.name,
                parentId: folder.parentId,
                sdId: folder.sdId,
                order: folder.order,
                deleted: true
            ))
        }

        return parentId
    }

    func moveFolder(sdId: String, folderId: String, newParentId: String?) throws {
        try CRDTManager.shared.moveFolder(sdId: sdId, folderId: folderId, newParentId: newParentId)
        try syncOpenFolderTreeToDatabase(sdId: sdId)
    }

    func reorderFolder(sdId: String, folderId: String, newIndex: Int) throws {
        try CRDTManager.shared.reorderFolder(sdId: sdId, folderId: folderId, newIndex: newIndex)
        try syncOpenFolderTreeToDatabase(sdId: sdId)
    }

    // MARK: - DB Sync (private)

    /// Sync the currently open folder tree to the DB.
    /// Called after every CRDT mutation while the tree is still open.
    /// Note: extractFolders returns only visible (non-deleted) folders.
    /// Deleted folders must be handled explicitly — see deleteFolder above.
    private func syncOpenFolderTreeToDatabase(sdId: String) throws {
        let folders = try CRDTManager.shared.extractFolders(sdId: sdId)
        let db = DatabaseManager.shared
        for folder in folders {
            try db.upsertFolder(FolderRecord(
                id: folder.id,
                name: folder.name,
                parentId: folder.parentId,
                sdId: folder.sdId,
                order: folder.order,
                deleted: folder.deleted
            ))
        }
    }

    func closeFolderTree(sdId: String) {
        CRDTManager.shared.closeFolderTree(sdId: sdId)
    }

    // MARK: - Smart Folders

    @discardableResult
    func createSmartFolder(sdId: String, name: String, icon: String, filterJson: String, sortJson: String) throws -> String {
        try CRDTManager.shared.createSmartFolder(sdId: sdId, name: name, icon: icon, filterJson: filterJson, sortJson: sortJson)
    }

    func updateSmartFolder(sdId: String, folderId: String, name: String?, icon: String?, filterJson: String?, sortJson: String?) throws {
        try CRDTManager.shared.updateSmartFolder(sdId: sdId, folderId: folderId, name: name, icon: icon, filterJson: filterJson, sortJson: sortJson)
    }

    func deleteSmartFolder(sdId: String, folderId: String) throws {
        try CRDTManager.shared.deleteSmartFolder(sdId: sdId, folderId: folderId)
    }
}
