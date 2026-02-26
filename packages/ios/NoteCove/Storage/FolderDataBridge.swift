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
        try CRDTManager.shared.createFolder(sdId: sdId, parentId: parentId, name: name)
    }

    func renameFolder(sdId: String, folderId: String, newName: String) throws {
        try CRDTManager.shared.renameFolder(sdId: sdId, folderId: folderId, newName: newName)
    }

    @discardableResult
    func deleteFolder(sdId: String, folderId: String) throws -> String? {
        try CRDTManager.shared.deleteFolder(sdId: sdId, folderId: folderId)
    }

    func moveFolder(sdId: String, folderId: String, newParentId: String?) throws {
        try CRDTManager.shared.moveFolder(sdId: sdId, folderId: folderId, newParentId: newParentId)
    }

    func reorderFolder(sdId: String, folderId: String, newIndex: Int) throws {
        try CRDTManager.shared.reorderFolder(sdId: sdId, folderId: folderId, newIndex: newIndex)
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
