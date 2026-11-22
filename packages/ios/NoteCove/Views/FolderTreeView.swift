import GRDB
import SwiftUI


/// Selection type for folder tree
/// Tracks both SD and folder selection, and a special projects-mode flag.
struct FolderSelection: Hashable {
    let sdId: String?  // nil = All Notes (or all-SDs projects when isProjectsMode)
    let folderId: String?  // nil = SD root or All Notes
    let isProjectsMode: Bool  // true = this selection enters Projects mode for sdId

    static let allNotes = FolderSelection(sdId: nil, folderId: nil)

    /// Create selection from folder (legacy compatibility)
    init(from folder: Folder?) {
        if let folder = folder {
            self.sdId = folder.sdId
            self.folderId = folder.id
        } else {
            self.sdId = nil
            self.folderId = nil
        }
        self.isProjectsMode = false
    }

    /// Create selection for an SD (no folder selected)
    init(sdId: String) {
        self.sdId = sdId
        self.folderId = nil
        self.isProjectsMode = false
    }

    /// Create selection for a specific folder in an SD
    init(sdId: String?, folderId: String?) {
        self.sdId = sdId
        self.folderId = folderId
        self.isProjectsMode = false
    }

    /// Create selection for projects mode (optionally scoped to a single SD)
    init(projectsSdId: String?) {
        self.sdId = projectsSdId
        self.folderId = nil
        self.isProjectsMode = true
    }
}

/// Identifies a pending "New Smart Folder" sheet request for a given SD.
/// Using `.sheet(item:)` (one optional) rather than a boolean + separate `sdId` pair
/// ties presentation state and payload together atomically, avoiding dismiss-timing
/// bugs when the view also hosts several other `.sheet`/`.alert` modifiers.
private struct NewSmartFolderRequest: Identifiable {
    let sdId: String
    var id: String { sdId }
}

/// Sidebar view showing folder hierarchy across multiple SDs
struct FolderTreeView: View {
    @Binding var selectedFolder: Folder?
    @Binding var selectedSdId: String?
    @Binding var tagFilters: [String: TagFilterState]
    @Binding var isShowingProjects: Bool
    @Binding var selectedProjectSdId: String?
    var onSelect: (() -> Void)?  // Called when user selects any item (for navigation)

    @State private var folders: [Folder] = []
    @State private var expandedSDs: Set<String> = []  // Which SDs are expanded
    @State private var expandedFolders: Set<String> = []
    @State private var folderObservationCancellable: AnyDatabaseCancellable?

    @Environment(\.colorSchemeContrast) private var colorSchemeContrast
    @State private var isLoading = false
    @State private var errorMessage: String?
    @State private var selection: FolderSelection? = .allNotes

    // Folder management state
    @State private var showingNewFolderAlert = false
    @State private var showingRenameAlert = false
    @State private var showingDeleteConfirmation = false
    @State private var newFolderName = ""
    @State private var renameFolderName = ""
    @State private var folderToRename: Folder?
    @State private var folderToDelete: Folder?
    @State private var folderToMove: Folder?
    @State private var parentForNewFolder: Folder?
    @State private var sdForNewFolder: String?

    // SD management state
    @State private var showingRemoveSDConfirmation = false
    @State private var sdToRemove: StorageDirectoryInfo?
    @State private var showingAddStorage = false
    @State private var newSmartFolderRequest: NewSmartFolderRequest?
    @State private var editingSmartFolder: SmartFolder?
    @State private var deletedNoteCount = 0
    @State private var tagCounts: [(tag: String, count: Int)] = []

    @ObservedObject private var storageManager = StorageDirectoryManager.shared
    @ObservedObject private var lockObserver = SDLockObserver.shared

    var body: some View {
        List(selection: $selection) {
            // All Notes option
            Label("All Notes and Tasks", systemImage: "tray.full")
                .tag(FolderSelection.allNotes)

            // Global Projects link (all SDs)
            globalProjectsRow

            if isLoading {
                ProgressView("Loading...")
            } else if let error = errorMessage {
                Text(error)
                    .foregroundColor(.ncSecondary)
                    .font(.caption)
            } else {
                // Show each registered SD
                ForEach(storageManager.registeredDirectories) { sd in
                    sdSection(sd)
                }

                // Tags section at bottom
                TagsListSection(tagCounts: tagCounts, tagFilters: $tagFilters)
            }
        }
        .listStyle(.sidebar)
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                Menu {
                    Button {
                        // Create folder in active SD
                        if let activeSD = storageManager.activeDirectory {
                            sdForNewFolder = activeSD.id
                            parentForNewFolder = nil
                            newFolderName = ""
                            showingNewFolderAlert = true
                        }
                    } label: {
                        Label("New Folder", systemImage: "folder.badge.plus")
                    }
                    .disabled(storageManager.activeDirectory == nil)

                    Divider()

                    Button {
                        showingAddStorage = true
                    } label: {
                        Label("Add Storage", systemImage: "externaldrive.badge.plus")
                    }
                } label: {
                    Label("Add", systemImage: "plus")
                }
                .accessibilityLabel("New folder or storage")
                .accessibilityHint("Double tap to create a new folder or add a storage location")
            }
        }
        .sheet(isPresented: $showingAddStorage) {
            AddStorageView()
        }
        .sheet(item: $newSmartFolderRequest) { request in
            SmartFolderEditorView(
                sdId: request.sdId,
                existingFolder: nil,
                onSave: { newSmartFolderRequest = nil },
                onCancel: { newSmartFolderRequest = nil }
            )
        }
        .sheet(item: $editingSmartFolder) { folder in
            SmartFolderEditorView(
                sdId: folder.sdId,
                existingFolder: folder,
                onSave: { editingSmartFolder = nil },
                onCancel: { editingSmartFolder = nil }
            )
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
        .confirmationDialog(
            "Remove Storage",
            isPresented: $showingRemoveSDConfirmation,
            titleVisibility: .visible
        ) {
            Button("Remove", role: .destructive) {
                removeSD()
            }
            Button("Cancel", role: .cancel) {}
        } message: {
            if let sd = sdToRemove {
                Text("Remove \"\(sd.name)\" from NoteCove? Your notes will remain on disk.")
            }
        }
        .sheet(item: $folderToMove) { folder in
            let filtered = folders.filter { $0.sdId == folder.sdId }
            MoveFolderPickerView(
                folderToMove: folder,
                sdId: folder.sdId,
                initialFolders: filtered,
                onMove: { newParentId in
                    moveFolder(folder, to: newParentId)
                }
            )
        }
        .onChange(of: selection) { _, newValue in
            updateBindingsForSelection(newValue)
        }
        .onChange(of: selectedFolder) { _, newFolder in
            // Sync selectedFolder to selection
            if let folder = newFolder {
                selection = FolderSelection(sdId: folder.sdId, folderId: folder.id)
            }
        }
        .onAppear {
            startObservingFolders()
            loadDeletedNoteCount()
            loadTagCounts()
            // Expand all SDs by default
            for sd in storageManager.registeredDirectories {
                expandedSDs.insert(sd.id)
            }
            if let folder = selectedFolder {
                selection = FolderSelection(sdId: folder.sdId, folderId: folder.id)
            }
        }
        .onChange(of: storageManager.registeredDirectories.count) { _, _ in
            // Restart observation when SDs are added/removed so new SD headers appear immediately
            startObservingFolders()
            // Expand any new SDs
            for sd in storageManager.registeredDirectories {
                expandedSDs.insert(sd.id)
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .notesDidChange)) { _ in
            loadDeletedNoteCount()
            loadTagCounts()
        }
    }

    // MARK: - Selection Handling

    /// Update selectedFolder and selectedSdId bindings based on selection.
    /// Also manages projects mode: projects-mode selections enter projects mode;
    /// all other selections exit it so the content column shows notes.
    private func updateBindingsForSelection(_ newValue: FolderSelection?) {
        guard let sel = newValue else {
            print("[FolderTreeView] Selection cleared")
            return
        }

        // Projects-mode selection: enter projects mode and trigger navigation.
        if sel.isProjectsMode {
            isShowingProjects = true
            selectedProjectSdId = sel.sdId
            print("[FolderTreeView] Projects mode entered: sdId=\(sel.sdId ?? "all")")
            onSelect?()
            return
        }

        // Any folder/SD/AllNotes selection exits projects mode
        isShowingProjects = false
        selectedProjectSdId = nil

        print("[FolderTreeView] Selection changed: sdId=\(sel.sdId ?? "nil"), folderId=\(sel.folderId ?? "nil")")
        selectedSdId = sel.sdId

        if let folderId = sel.folderId {
            // Check if this is the Recently Deleted folder (synthetic folder)
            let bridge = SharedUtilitiesBridge.shared
            let isRecentlyDeleted = bridge.isRecentlyDeletedFolder(folderId: folderId)
            let isSmartFolder = folderId.hasPrefix("smart-folder:")
            print("[FolderTreeView] Folder selected: \(folderId), isRecentlyDeleted: \(isRecentlyDeleted), isSmartFolder: \(isSmartFolder)")

            if isRecentlyDeleted {
                // Create a synthetic folder for Recently Deleted
                let folder = Folder(
                    id: folderId,
                    sdId: sel.sdId ?? "",
                    name: "Recently Deleted",
                    parentId: nil,
                    order: 0
                )
                selectedFolder = folder
                print("[FolderTreeView] Created synthetic Recently Deleted folder: \(folder)")
            } else if isSmartFolder {
                // Create a synthetic folder for the smart folder
                let smartFolderId = String(folderId.dropFirst("smart-folder:".count))
                let dbManager = DatabaseManager.shared
                var smartFolderName = "Smart Folder"
                if dbManager.isInitialized,
                   let records = try? dbManager.fetchSmartFolders(sdId: sel.sdId ?? ""),
                   let record = records.first(where: { $0.id == smartFolderId }) {
                    smartFolderName = record.name
                }
                let folder = Folder(
                    id: folderId,
                    sdId: sel.sdId ?? "",
                    name: smartFolderName,
                    parentId: nil,
                    order: 0
                )
                selectedFolder = folder
                print("[FolderTreeView] Created synthetic smart folder: \(smartFolderName)")
            } else {
                // Regular folder from database
                selectedFolder = folders.first { $0.id == folderId }
                print("[FolderTreeView] Set selectedFolder from database: \(selectedFolder?.name ?? "nil")")
            }
        } else {
            selectedFolder = nil
            print("[FolderTreeView] Set selectedFolder to nil (SD or All Notes selected)")
        }

        // Notify parent that selection was made (for iPhone navigation)
        onSelect?()
    }

    // MARK: - SD Section

    @ViewBuilder
    private func sdSection(_ sd: StorageDirectoryInfo) -> some View {
        let isExpanded = expandedSDs.contains(sd.id)

        // SD header row
        HStack(spacing: 4) {
            Button {
                toggleExpandSD(sd.id)
            } label: {
                Image(systemName: isExpanded ? "chevron.down" : "chevron.right")
                    .font(.caption)
                    .foregroundStyle(.ncSecondary)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel(isExpanded ? "Collapse \(sd.name)" : "Expand \(sd.name)")
            .accessibilityHint("Double tap to \(isExpanded ? "collapse" : "expand") this storage location")

            Label(sd.name, systemImage: sd.type == "icloud" ? "icloud" : "externaldrive")
                .fontWeight(.medium)
            if sd.encryption.kind != .plain {
                EncryptedSDMarker(locked: lockObserver.isLocked(sd))
            }
        }
        .background(colorSchemeContrast == .increased ? Color(.systemBackground) : Color.clear)
        .tag(FolderSelection(sdId: sd.id))
        .contextMenu {
            Button {
                storageManager.setFocusedDirectory(id: sd.id)
            } label: {
                Label("Set as Active", systemImage: "checkmark.circle")
            }
            .disabled(storageManager.activeDirectory?.id == sd.id)

            Divider()

            Button {
                sdForNewFolder = sd.id
                parentForNewFolder = nil
                newFolderName = ""
                showingNewFolderAlert = true
            } label: {
                Label("New Folder", systemImage: "folder.badge.plus")
            }

            Divider()

            Button(role: .destructive) {
                sdToRemove = sd
                showingRemoveSDConfirmation = true
            } label: {
                Label("Remove Storage", systemImage: "xmark.circle")
            }
            .disabled(storageManager.registeredDirectories.count <= 1)
        }

        // Projects link for this SD
        if isExpanded {
            projectsRow(for: sd)
        }

        // Folders in this SD (when expanded)
        if isExpanded {
            let sdFolders = folders.filter { $0.sdId == sd.id }
            ForEach(visibleFolders(for: sdFolders), id: \.folder.id) { item in
                folderRow(item, in: sd)
            }

            // Smart folders for this SD
            SmartFoldersSidebarSection(
                sdId: sd.id,
                onCreateTapped: {
                    newSmartFolderRequest = NewSmartFolderRequest(sdId: sd.id)
                },
                onEditTapped: { folder in
                    editingSmartFolder = folder
                }
            )

            // Recently Deleted for this SD (always last)
            recentlyDeletedRow(for: sd)
        }
    }

    @ViewBuilder
    private func folderRow(_ item: FolderListItem, in sd: StorageDirectoryInfo) -> some View {
        HStack(spacing: 4) {
            // Indent (extra 20 for being inside SD)
            Spacer()
                .frame(width: CGFloat(item.depth + 1) * 20)

            // Expand/collapse for folders with children
            if item.hasChildren {
                let isFolderExpanded = expandedFolders.contains(item.folder.id)
                Button {
                    toggleExpand(item.folder.id)
                } label: {
                    Image(systemName: isFolderExpanded ? "chevron.down" : "chevron.right")
                        .font(.caption)
                        .foregroundStyle(.ncSecondary)
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(isFolderExpanded ? "Collapse folder" : "Expand folder")
                .accessibilityHint("Double tap to \(isFolderExpanded ? "collapse" : "expand") \(item.folder.name)")
                .accessibilityIdentifier("expand-folder-\(item.folder.name)")
            } else {
                Spacer().frame(width: 20)
            }

            Label(item.folder.name, systemImage: "folder")
        }
        .tag(FolderSelection(sdId: sd.id, folderId: item.folder.id))
        .contextMenu {
            Button {
                sdForNewFolder = sd.id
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
        .accessibilityActions {
            let siblings = getSiblings(of: item.folder)
            let currentIndex = siblings.firstIndex { $0.id == item.folder.id } ?? 0
            Button("Move to Folder") { folderToMove = item.folder }
            if currentIndex > 0 {
                Button("Move Up") { reorderFolder(item.folder, toIndex: currentIndex - 1) }
            }
            if currentIndex < siblings.count - 1 {
                Button("Move Down") { reorderFolder(item.folder, toIndex: currentIndex + 1) }
            }
        }
    }

    // MARK: - Expand/Collapse

    private func toggleExpandSD(_ sdId: String) {
        if expandedSDs.contains(sdId) {
            expandedSDs.remove(sdId)
        } else {
            expandedSDs.insert(sdId)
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
        guard let sdId = sdForNewFolder else { return }
        let name = newFolderName.trimmingCharacters(in: .whitespaces)
        guard !name.isEmpty else { return }

        // Optimistically add the new folder immediately so the sidebar responds at once.
        // The real folder (with its persisted ID) will replace this entry when the GRDB
        // observation fires after FolderDataBridge completes its CRDT pipeline.
        let optimisticId = "optimistic-\(UUID().uuidString)"
        let optimisticParentId = parentForNewFolder?.id
        let nextOrder = folders.filter { $0.sdId == sdId && $0.parentId == optimisticParentId }.count
        let optimisticFolder = Folder(
            id: optimisticId,
            sdId: sdId,
            name: name,
            parentId: optimisticParentId,
            order: nextOrder
        )
        folders.append(optimisticFolder)
        FolderStore.shared.update(folders: folders)

        // Expand the parent immediately if creating a subfolder.
        if let parentId = optimisticParentId {
            expandedFolders.insert(parentId)
        }

        Task { @MainActor in
            do {
                let folderBridge = FolderDataBridge.shared

                // Ensure folder tree is loaded
                _ = try await folderBridge.loadFolderTreeState(sdId: sdId)

                // Create the folder
                _ = try await folderBridge.createFolder(
                    sdId: sdId,
                    parentId: optimisticParentId,
                    name: name
                )

                // Close the folder tree
                await folderBridge.closeFolderTree(sdId: sdId)

                // GRDB observation fires and replaces self.folders with the real DB record,
                // removing the optimistic placeholder automatically.
            } catch {
                // Roll back: remove the optimistic entry so the sidebar stays consistent.
                folders.removeAll { $0.id == optimisticId }
                FolderStore.shared.update(folders: folders)
                print("[FolderTreeView] Error creating folder: \(error)")
                errorMessage = "Failed to create folder"
            }
        }
    }

    private func renameFolder() {
        guard let folder = folderToRename else { return }
        let sdId = folder.sdId
        let name = renameFolderName.trimmingCharacters(in: .whitespaces)
        guard !name.isEmpty else { return }

        Task { @MainActor in
            do {
                let folderBridge = FolderDataBridge.shared

                // Ensure folder tree is loaded
                _ = try await folderBridge.loadFolderTreeState(sdId: sdId)

                // Rename the folder
                try await folderBridge.renameFolder(sdId: sdId, folderId: folder.id, newName: name)

                // Close the folder tree
                await folderBridge.closeFolderTree(sdId: sdId)

                // GRDB observation will automatically fire when the DB is updated by FolderDataBridge
            } catch {
                print("[FolderTreeView] Error renaming folder: \(error)")
                errorMessage = "Failed to rename folder"
            }
        }
    }

    private func deleteFolder() {
        guard let folder = folderToDelete else { return }
        let sdId = folder.sdId

        // Optimistic UI update: remove the folder immediately so the tree reflects the deletion
        // without waiting for async CRDT/DB work to complete. Descendants become unreachable from
        // roots in visibleFolders(for:) and thus disappear too.
        folders.removeAll { $0.id == folder.id }

        Task { @MainActor in
            do {
                let folderBridge = FolderDataBridge.shared

                // Ensure folder tree is loaded
                _ = try await folderBridge.loadFolderTreeState(sdId: sdId)

                // Delete the folder and get parent for note migration
                let parentId = try await folderBridge.deleteFolder(sdId: sdId, folderId: folder.id)

                // Migrate notes from deleted folder to its parent
                let dbManager = DatabaseManager.shared
                if dbManager.isInitialized {
                    let notesInFolder = try dbManager.fetchNotes(folderId: folder.id)
                    for note in notesInFolder {
                        try await NoteDataBridge.shared.moveNoteToFolder(noteId: note.id, sdId: note.sdId, folderId: parentId)
                    }
                }

                // Close the folder tree
                await folderBridge.closeFolderTree(sdId: sdId)

                // If the deleted folder was selected, clear selection
                if selectedFolder?.id == folder.id {
                    selectedFolder = nil
                    selection = .allNotes
                }

                // GRDB observation will automatically fire when the DB is updated by FolderDataBridge
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
            } catch {
                // Restore correct state — folder was optimistically removed before the Task.
                // The delete failed so the DB still has the folder. Restart observation to
                // deliver the current DB state immediately, restoring the optimistically-removed folder.
                startObservingFolders()
                print("[FolderTreeView] Error deleting folder: \(error)")
                errorMessage = "Failed to delete folder"
            }
        }
    }

    private func moveFolder(_ folder: Folder, to newParentId: String?) {
        let sdId = folder.sdId

        Task { @MainActor in
            do {
                let folderBridge = FolderDataBridge.shared

                // Ensure folder tree is loaded
                _ = try await folderBridge.loadFolderTreeState(sdId: sdId)

                // Move the folder
                try await folderBridge.moveFolder(sdId: sdId, folderId: folder.id, newParentId: newParentId)

                // Close the folder tree
                await folderBridge.closeFolderTree(sdId: sdId)

                // Expand the new parent to show the moved folder
                if let parentId = newParentId {
                    expandedFolders.insert(parentId)
                }

                // GRDB observation will automatically fire when the DB is updated by FolderDataBridge
            } catch {
                print("[FolderTreeView] Error moving folder: \(error)")
                errorMessage = "Failed to move folder"
            }
        }
    }

    /// Get sibling folders (folders with the same parent)
    private func getSiblings(of folder: Folder) -> [Folder] {
        return folders
            .filter { $0.parentId == folder.parentId && $0.sdId == folder.sdId }
            .sorted { $0.order < $1.order }
    }

    private func reorderFolder(_ folder: Folder, toIndex newIndex: Int) {
        let sdId = folder.sdId

        Task { @MainActor in
            do {
                let folderBridge = FolderDataBridge.shared

                // Ensure folder tree is loaded
                _ = try await folderBridge.loadFolderTreeState(sdId: sdId)

                // Reorder the folder
                try await folderBridge.reorderFolder(sdId: sdId, folderId: folder.id, newIndex: newIndex)

                // Close the folder tree
                await folderBridge.closeFolderTree(sdId: sdId)

                // GRDB observation will automatically fire when the DB is updated by FolderDataBridge
            } catch {
                print("[FolderTreeView] Error reordering folder: \(error)")
                errorMessage = "Failed to reorder folder"
            }
        }
    }

    private func removeSD() {
        guard let sd = sdToRemove else { return }
        storageManager.unregisterDirectory(id: sd.id)

        // If the removed SD was selected, go back to All Notes
        if selectedSdId == sd.id {
            selectedSdId = nil
            selectedFolder = nil
            selection = .allNotes
        }

        // Restart observation so the removed SD's folders are excluded
        startObservingFolders()
    }

    // MARK: - Folder Loading

    /// Flattened list of visible folders with depth info for a given SD's folders
    private func visibleFolders(for sdFolders: [Folder]) -> [FolderListItem] {
        var result: [FolderListItem] = []
        let roots = sdFolders.filter { $0.parentId == nil }.sorted { $0.order < $1.order }
        for folder in roots {
            appendFolder(folder, depth: 0, allFolders: sdFolders, to: &result)
        }
        return result
    }

    private func appendFolder(_ folder: Folder, depth: Int, allFolders: [Folder], to result: inout [FolderListItem]) {
        let children = allFolders.filter { $0.parentId == folder.id }.sorted { $0.order < $1.order }
        result.append(FolderListItem(folder: folder, depth: depth, hasChildren: !children.isEmpty))

        if expandedFolders.contains(folder.id) {
            for child in children {
                appendFolder(child, depth: depth + 1, allFolders: allFolders, to: &result)
            }
        }
    }

    /// Start (or restart) GRDB observation of the folders table.
    /// The observation fires immediately with the current DB state, then again
    /// whenever any DB write touches the folders table (local mutations, sync, etc.).
    /// This replaces the old loadAllFolders() + foldersDidChange notification pattern.
    private func startObservingFolders() {
        // Cancel any existing observation before starting a new one
        folderObservationCancellable?.cancel()

        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else {
            print("[FolderTreeView] Database not initialized, deferring folder observation")
            return
        }

        isLoading = true
        errorMessage = nil

        let observation = dbManager.observeFolders()
        folderObservationCancellable = observation.start(
            in: dbManager.pool,
            scheduling: .immediate,
            onError: { [self] error in
                // .immediate scheduling delivers callbacks on the main queue.
                // Use assumeIsolated to update @State synchronously without an
                // async Task hop, which would delay the UI update.
                MainActor.assumeIsolated {
                    print("[FolderTreeView] GRDB folder observation error: \(error)")
                    self.errorMessage = "Could not load folders"
                    self.isLoading = false
                }
            },
            onChange: { [self] folderRecords in
                // .immediate scheduling delivers callbacks on the main queue.
                // Use assumeIsolated to update @State synchronously — no Task hop —
                // so the sidebar reflects the DB change in the same render cycle,
                // even while a createFolder/renameFolder Task is still suspended.
                MainActor.assumeIsolated {
                    let allFolders = folderRecords.map { Folder(from: $0) }
                    self.folders = allFolders
                    self.isLoading = false
                    // Keep FolderStore in sync so NoteListView/NoteEditorView can read
                    // the already-loaded list without an extra DB round-trip.
                    FolderStore.shared.update(folders: allFolders)
                }
            }
        )
    }

    // MARK: - Projects

    @ViewBuilder
    private var globalProjectsRow: some View {
        Button {
            // Route through List(selection:) so iPhone's NavigationSplitView
            // gets the same navigation push as regular folder rows.
            selection = FolderSelection(projectsSdId: nil)
        } label: {
            Label("Projects", systemImage: "folder.badge.gearshape")
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Projects")
        .accessibilityIdentifier("Projects_All")
        .listRowBackground(
            isShowingProjects && selectedProjectSdId == nil
                ? Color.accentColor.opacity(0.15)
                : Color.clear
        )
    }

    @ViewBuilder
    private func projectsRow(for sd: StorageDirectoryInfo) -> some View {
        Button {
            // Route through List(selection:) so iPhone's NavigationSplitView
            // gets the same navigation push as regular folder rows.
            selection = FolderSelection(projectsSdId: sd.id)
        } label: {
            HStack(spacing: 4) {
                // Indent (20 for being inside SD)
                Spacer()
                    .frame(width: 20)

                // No chevron for Projects (not expandable in sidebar)
                Spacer().frame(width: 20)

                Label("Projects", systemImage: "folder.badge.gearshape")

                Spacer()
            }
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Projects")
        .accessibilityIdentifier("Projects_\(sd.id)")
        .listRowBackground(
            isShowingProjects && selectedProjectSdId == sd.id
                ? Color.accentColor.opacity(0.15)
                : Color.clear
        )
    }

    // MARK: - Recently Deleted

    @ViewBuilder
    private func recentlyDeletedRow(for sd: StorageDirectoryInfo) -> some View {
        let bridge = SharedUtilitiesBridge.shared
        let recentlyDeletedId = bridge.getRecentlyDeletedFolderId(sdId: sd.id)

        HStack(spacing: 4) {
            // Indent (20 for being inside SD)
            Spacer()
                .frame(width: 20)

            // No chevron for Recently Deleted (not expandable)
            Spacer().frame(width: 20)

            Label("Recently Deleted", systemImage: "trash")

            Spacer()

            if deletedNoteCount > 0 {
                Text("\(deletedNoteCount)")
                    .font(.caption)
                    .foregroundStyle(.ncSecondary)
                    .padding(.horizontal, 6)
                    .padding(.vertical, 2)
                    .background(Color.secondary.opacity(0.2))
                    .clipShape(Capsule())
            }
        }
        .tag(FolderSelection(sdId: sd.id, folderId: recentlyDeletedId))
    }

    private func loadDeletedNoteCount() {
        Task { @MainActor in
            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else {
                deletedNoteCount = 0
                return
            }

            do {
                deletedNoteCount = try dbManager.countDeletedNotes()
            } catch {
                print("[FolderTreeView] Error loading deleted note count: \(error)")
                deletedNoteCount = 0
            }
        }
    }

    private func loadTagCounts() {
        Task { @MainActor in
            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else {
                tagCounts = []
                return
            }

            do {
                tagCounts = try dbManager.fetchTagCounts().map { (tag: $0.name, count: $0.count) }
            } catch {
                print("[FolderTreeView] Error loading tag counts: \(error)")
                tagCounts = []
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

/// Picker view for selecting a destination folder when moving a folder.
/// Uses parent-provided `initialFolders` for immediate display (no blank flash),
/// then refreshes from the DB in the background to pick up any changes from
/// other instances or from the current session's CRDT mutations.
struct MoveFolderPickerView: View {
    let folderToMove: Folder
    let sdId: String
    let onMove: (String?) -> Void

    @Environment(\.dismiss) private var dismiss
    @State private var allFolders: [Folder]

    init(folderToMove: Folder, sdId: String, initialFolders: [Folder], onMove: @escaping (String?) -> Void) {
        self.folderToMove = folderToMove
        self.sdId = sdId
        self.onMove = onMove
        _allFolders = State(initialValue: initialFolders)
    }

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
            .task {
                await refreshFromDB()
            }
        }
    }

    /// Refresh folder list from DB. Called after initial render so the picker
    /// always shows up-to-date data (e.g. after a move in the current session
    /// updated the DB via FolderDataBridge).
    @MainActor
    private func refreshFromDB() async {
        let result = try? DatabaseManager.shared.fetchFolders(sdId: sdId)
        guard let records = result, !records.isEmpty else { return }
        allFolders = records.map { Folder(from: $0) }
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
        FolderTreeView(
            selectedFolder: .constant(nil),
            selectedSdId: .constant(nil),
            tagFilters: .constant([:]),
            isShowingProjects: .constant(false),
            selectedProjectSdId: .constant(nil)
        )
    } detail: {
        Text("Detail")
    }
}
