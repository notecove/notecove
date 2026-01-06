import SwiftUI

/// Wrapper to make Folder? work with List selection
/// We use the folder ID string, with empty string for "All Notes" (nil folder)
struct FolderSelection: Hashable {
    let id: String  // Empty string = All Notes, otherwise folder ID

    static let allNotes = FolderSelection(id: "")

    init(from folder: Folder?) {
        self.id = folder?.id ?? ""
    }

    init(id: String) {
        self.id = id
    }
}

/// Sidebar view showing folder hierarchy
struct FolderTreeView: View {
    @Binding var selectedFolder: Folder?
    var onSelect: (() -> Void)?  // Called when user selects any item (for navigation)
    @State private var folders: [Folder] = []
    @State private var expandedFolders: Set<String> = []
    @State private var isLoading = false
    @State private var errorMessage: String?
    @State private var selection: FolderSelection? = .allNotes

    // Folder management state
    @State private var showingNewFolderAlert = false
    @State private var showingRenameAlert = false
    @State private var showingDeleteConfirmation = false
    @State private var showingMovePicker = false
    @State private var newFolderName = ""
    @State private var renameFolderName = ""
    @State private var folderToRename: Folder?
    @State private var folderToDelete: Folder?
    @State private var folderToMove: Folder?
    @State private var parentForNewFolder: Folder?

    @ObservedObject private var storageManager = StorageDirectoryManager.shared

    var body: some View {
        List(selection: $selection) {
            // All Notes option
            Label("All Notes", systemImage: "tray.full")
                .tag(FolderSelection.allNotes)

            if isLoading {
                ProgressView("Loading folders...")
            } else if let error = errorMessage {
                Text(error)
                    .foregroundColor(.secondary)
                    .font(.caption)
            } else {
                // Flatten the folder tree for display
                ForEach(visibleFolders, id: \.folder.id) { item in
                    HStack(spacing: 4) {
                        // Indent
                        if item.depth > 0 {
                            Spacer()
                                .frame(width: CGFloat(item.depth) * 20)
                        }

                        // Expand/collapse for folders with children
                        if item.hasChildren {
                            Button {
                                toggleExpand(item.folder.id)
                            } label: {
                                Image(systemName: expandedFolders.contains(item.folder.id) ? "chevron.down" : "chevron.right")
                                    .font(.system(size: 12, weight: .medium))
                                    .foregroundStyle(.secondary)
                                    .frame(width: 20, height: 20)
                            }
                            .buttonStyle(.plain)
                        } else {
                            Spacer().frame(width: 20)
                        }

                        Label(item.folder.name, systemImage: "folder")
                    }
                    .tag(FolderSelection(id: item.folder.id))
                    .contextMenu {
                        Button {
                            parentForNewFolder = item.folder
                            newFolderName = ""
                            showingNewFolderAlert = true
                        } label: {
                            Label("New Subfolder", systemImage: "folder.badge.plus")
                        }

                        Divider()

                        Button {
                            folderToRename = item.folder
                            renameFolderName = item.folder.name
                            showingRenameAlert = true
                        } label: {
                            Label("Rename", systemImage: "pencil")
                        }

                        Button {
                            folderToMove = item.folder
                            showingMovePicker = true
                        } label: {
                            Label("Move to Folder", systemImage: "folder.badge.gear")
                        }

                        Divider()

                        // Reorder options
                        let siblings = getSiblings(of: item.folder)
                        let currentIndex = siblings.firstIndex { $0.id == item.folder.id } ?? 0

                        Button {
                            reorderFolder(item.folder, toIndex: currentIndex - 1)
                        } label: {
                            Label("Move Up", systemImage: "arrow.up")
                        }
                        .disabled(currentIndex == 0)

                        Button {
                            reorderFolder(item.folder, toIndex: currentIndex + 1)
                        } label: {
                            Label("Move Down", systemImage: "arrow.down")
                        }
                        .disabled(currentIndex >= siblings.count - 1)

                        Divider()

                        Button(role: .destructive) {
                            folderToDelete = item.folder
                            showingDeleteConfirmation = true
                        } label: {
                            Label("Delete", systemImage: "trash")
                        }
                    }
                }
            }
        }
        .listStyle(.sidebar)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Button {
                    parentForNewFolder = nil
                    newFolderName = ""
                    showingNewFolderAlert = true
                } label: {
                    Label("New Folder", systemImage: "folder.badge.plus")
                }
            }
        }
        .alert("New Folder", isPresented: $showingNewFolderAlert) {
            TextField("Folder name", text: $newFolderName)
            Button("Cancel", role: .cancel) {}
            Button("Create") {
                createFolder()
            }
            .disabled(newFolderName.trimmingCharacters(in: .whitespaces).isEmpty)
        } message: {
            if let parent = parentForNewFolder {
                Text("Create a new folder in \"\(parent.name)\"")
            } else {
                Text("Create a new folder at the root level")
            }
        }
        .alert("Rename Folder", isPresented: $showingRenameAlert) {
            TextField("Folder name", text: $renameFolderName)
            Button("Cancel", role: .cancel) {}
            Button("Rename") {
                renameFolder()
            }
            .disabled(renameFolderName.trimmingCharacters(in: .whitespaces).isEmpty)
        } message: {
            if let folder = folderToRename {
                Text("Rename \"\(folder.name)\"")
            }
        }
        .confirmationDialog(
            "Delete Folder",
            isPresented: $showingDeleteConfirmation,
            titleVisibility: .visible
        ) {
            Button("Delete", role: .destructive) {
                deleteFolder()
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            if let folder = folderToDelete {
                Text("Are you sure you want to delete \"\(folder.name)\"? Notes in this folder will be moved to All Notes.")
            }
        }
        .sheet(isPresented: $showingMovePicker) {
            if let folder = folderToMove {
                MoveFolderPickerView(
                    folderToMove: folder,
                    allFolders: folders,
                    onMove: { newParentId in
                        moveFolder(folder, to: newParentId)
                    }
                )
            }
        }
        .onChange(of: selection) { _, newValue in
            // Sync selection back to selectedFolder binding
            if let sel = newValue {
                if sel.id.isEmpty {
                    selectedFolder = nil
                } else {
                    selectedFolder = folders.first { $0.id == sel.id }
                }
                // Notify parent that selection was made (for iPhone navigation)
                onSelect?()
            }
        }
        .onChange(of: selectedFolder) { _, newFolder in
            // Sync selectedFolder to selection
            selection = FolderSelection(from: newFolder)
        }
        .onAppear {
            loadFolders()
            selection = FolderSelection(from: selectedFolder)
        }
        .onChange(of: storageManager.activeDirectory?.id) { _, _ in
            loadFolders()
        }
        .onReceive(NotificationCenter.default.publisher(for: .foldersDidChange)) { _ in
            loadFolders()
        }
    }

    private func toggleExpand(_ folderId: String) {
        if expandedFolders.contains(folderId) {
            expandedFolders.remove(folderId)
        } else {
            expandedFolders.insert(folderId)
        }
    }

    // MARK: - Folder Actions

    private func createFolder() {
        guard let activeDir = storageManager.activeDirectory else { return }
        let sdId = activeDir.id
        let name = newFolderName.trimmingCharacters(in: .whitespaces)
        guard !name.isEmpty else { return }

        Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                // Ensure folder tree is loaded
                _ = try crdtManager.loadFolderTreeState(sdId: sdId)

                // Create the folder
                _ = try crdtManager.createFolder(
                    sdId: sdId,
                    parentId: parentForNewFolder?.id,
                    name: name
                )

                // Close the folder tree
                crdtManager.closeFolderTree(sdId: sdId)

                // If parent folder exists, expand it to show the new folder
                if let parentId = parentForNewFolder?.id {
                    expandedFolders.insert(parentId)
                }

                // Reload folders
                loadFolders()

                // Post notification for other views
                NotificationCenter.default.post(name: .foldersDidChange, object: nil)
            } catch {
                print("[FolderTreeView] Error creating folder: \(error)")
                errorMessage = "Failed to create folder"
            }
        }
    }

    private func renameFolder() {
        guard let folder = folderToRename,
              let activeDir = storageManager.activeDirectory else { return }
        let sdId = activeDir.id
        let name = renameFolderName.trimmingCharacters(in: .whitespaces)
        guard !name.isEmpty else { return }

        Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                // Ensure folder tree is loaded
                _ = try crdtManager.loadFolderTreeState(sdId: sdId)

                // Rename the folder
                try crdtManager.renameFolder(sdId: sdId, folderId: folder.id, newName: name)

                // Close the folder tree
                crdtManager.closeFolderTree(sdId: sdId)

                // Reload folders
                loadFolders()

                // Post notification for other views
                NotificationCenter.default.post(name: .foldersDidChange, object: nil)
            } catch {
                print("[FolderTreeView] Error renaming folder: \(error)")
                errorMessage = "Failed to rename folder"
            }
        }
    }

    private func deleteFolder() {
        guard let folder = folderToDelete,
              let activeDir = storageManager.activeDirectory else { return }
        let sdId = activeDir.id

        Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                // Ensure folder tree is loaded
                _ = try crdtManager.loadFolderTreeState(sdId: sdId)

                // Delete the folder and get parent for note migration
                let parentId = try crdtManager.deleteFolder(sdId: sdId, folderId: folder.id)

                // Migrate notes from deleted folder to its parent
                let dbManager = DatabaseManager.shared
                if dbManager.isInitialized {
                    let notesInFolder = try dbManager.fetchNotes(folderId: folder.id)
                    for note in notesInFolder {
                        try crdtManager.moveNoteToFolder(noteId: note.id, folderId: parentId)
                    }
                }

                // Close the folder tree
                crdtManager.closeFolderTree(sdId: sdId)

                // If the deleted folder was selected, clear selection
                if selectedFolder?.id == folder.id {
                    selectedFolder = nil
                    selection = .allNotes
                }

                // Reload folders
                loadFolders()

                // Post notification for other views
                NotificationCenter.default.post(name: .foldersDidChange, object: nil)
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
            } catch {
                print("[FolderTreeView] Error deleting folder: \(error)")
                errorMessage = "Failed to delete folder"
            }
        }
    }

    private func moveFolder(_ folder: Folder, to newParentId: String?) {
        guard let activeDir = storageManager.activeDirectory else { return }
        let sdId = activeDir.id

        Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                // Ensure folder tree is loaded
                _ = try crdtManager.loadFolderTreeState(sdId: sdId)

                // Move the folder
                try crdtManager.moveFolder(sdId: sdId, folderId: folder.id, newParentId: newParentId)

                // Close the folder tree
                crdtManager.closeFolderTree(sdId: sdId)

                // Expand the new parent to show the moved folder
                if let parentId = newParentId {
                    expandedFolders.insert(parentId)
                }

                // Reload folders
                loadFolders()

                // Post notification for other views
                NotificationCenter.default.post(name: .foldersDidChange, object: nil)
            } catch {
                print("[FolderTreeView] Error moving folder: \(error)")
                errorMessage = "Failed to move folder"
            }
        }
    }

    /// Get sibling folders (folders with the same parent)
    private func getSiblings(of folder: Folder) -> [Folder] {
        return folders
            .filter { $0.parentId == folder.parentId }
            .sorted { $0.order < $1.order }
    }

    private func reorderFolder(_ folder: Folder, toIndex newIndex: Int) {
        guard let activeDir = storageManager.activeDirectory else { return }
        let sdId = activeDir.id

        Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                // Ensure folder tree is loaded
                _ = try crdtManager.loadFolderTreeState(sdId: sdId)

                // Reorder the folder
                try crdtManager.reorderFolder(sdId: sdId, folderId: folder.id, newIndex: newIndex)

                // Close the folder tree
                crdtManager.closeFolderTree(sdId: sdId)

                // Reload folders
                loadFolders()

                // Post notification for other views
                NotificationCenter.default.post(name: .foldersDidChange, object: nil)
            } catch {
                print("[FolderTreeView] Error reordering folder: \(error)")
                errorMessage = "Failed to reorder folder"
            }
        }
    }

    /// Flattened list of visible folders with depth info
    private var visibleFolders: [FolderListItem] {
        var result: [FolderListItem] = []
        let roots = folders.filter { $0.parentId == nil }.sorted { $0.order < $1.order }
        for folder in roots {
            appendFolder(folder, depth: 0, to: &result)
        }
        return result
    }

    private func appendFolder(_ folder: Folder, depth: Int, to result: inout [FolderListItem]) {
        let children = folders.filter { $0.parentId == folder.id }.sorted { $0.order < $1.order }
        result.append(FolderListItem(folder: folder, depth: depth, hasChildren: !children.isEmpty))

        if expandedFolders.contains(folder.id) {
            for child in children {
                appendFolder(child, depth: depth + 1, to: &result)
            }
        }
    }

    private func loadFolders() {
        // Check if we have an active storage directory
        guard let activeDir = storageManager.activeDirectory else {
            // Fall back to sample data when no storage directory
            folders = SampleData.folders
            return
        }

        let sdId = activeDir.id
        isLoading = true
        errorMessage = nil

        Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                // Initialize if needed
                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                // Load folder tree from CRDT
                _ = try crdtManager.loadFolderTreeState(sdId: sdId)

                // Get visible folders and convert to Folder model
                let folderInfos = try crdtManager.getVisibleFolders(sdId: sdId)
                folders = folderInfos.map { Folder(from: $0) }

                // Close the folder tree to free memory (we have the data now)
                crdtManager.closeFolderTree(sdId: sdId)

                isLoading = false
            } catch {
                print("[FolderTreeView] Error loading folders: \(error)")
                errorMessage = "Could not load folders"
                // Fall back to sample data
                folders = SampleData.folders
                isLoading = false
            }
        }
    }
}

/// Item for flattened folder list
private struct FolderListItem {
    let folder: Folder
    let depth: Int
    let hasChildren: Bool
}

/// Picker view for selecting a destination folder when moving a folder
struct MoveFolderPickerView: View {
    let folderToMove: Folder
    let allFolders: [Folder]
    let onMove: (String?) -> Void

    @Environment(\.dismiss) private var dismiss

    var body: some View {
        NavigationStack {
            List {
                // Option to move to root level
                Button {
                    dismiss()
                    onMove(nil)
                } label: {
                    Label("Root Level", systemImage: "tray.full")
                }
                .disabled(folderToMove.parentId == nil)

                // Available destination folders
                ForEach(availableDestinations, id: \.folder.id) { item in
                    Button {
                        dismiss()
                        onMove(item.folder.id)
                    } label: {
                        HStack {
                            if item.depth > 0 {
                                Spacer()
                                    .frame(width: CGFloat(item.depth) * 20)
                            }
                            Label(item.folder.name, systemImage: "folder")
                        }
                    }
                    .disabled(item.folder.id == folderToMove.parentId)
                }
            }
            .navigationTitle("Move \"\(folderToMove.name)\"")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        dismiss()
                    }
                }
            }
        }
    }

    /// Get valid destination folders (excluding the folder being moved and its descendants)
    private var availableDestinations: [FolderListItem] {
        // Get descendants of the folder being moved (can't move into itself or children)
        let descendantIds = getDescendantIds(of: folderToMove.id)
        let excludedIds = descendantIds.union([folderToMove.id])

        // Filter folders
        let validFolders = allFolders.filter { !excludedIds.contains($0.id) }

        // Build flattened list with depth info
        var result: [FolderListItem] = []
        let roots = validFolders.filter { $0.parentId == nil }.sorted { $0.order < $1.order }
        for folder in roots {
            appendFolder(folder, depth: 0, validFolders: validFolders, to: &result)
        }
        return result
    }

    private func getDescendantIds(of folderId: String) -> Set<String> {
        var descendants = Set<String>()
        var queue = [folderId]

        while !queue.isEmpty {
            let currentId = queue.removeFirst()
            let children = allFolders.filter { $0.parentId == currentId }
            for child in children {
                descendants.insert(child.id)
                queue.append(child.id)
            }
        }

        return descendants
    }

    private func appendFolder(_ folder: Folder, depth: Int, validFolders: [Folder], to result: inout [FolderListItem]) {
        let children = validFolders.filter { $0.parentId == folder.id }.sorted { $0.order < $1.order }
        result.append(FolderListItem(folder: folder, depth: depth, hasChildren: !children.isEmpty))

        for child in children {
            appendFolder(child, depth: depth + 1, validFolders: validFolders, to: &result)
        }
    }
}

#Preview {
    NavigationSplitView {
        FolderTreeView(selectedFolder: .constant(nil))
    } detail: {
        Text("Detail")
    }
}
