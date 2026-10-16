import SwiftUI
import Combine
import GRDB

/// List of notes, optionally filtered by folder and/or SD
struct NoteListView: View {
    let folder: Folder?
    let sdId: String?  // nil = All SDs
    @Binding var selectedNote: Note?
    @Binding var newlyCreatedNoteId: String?
    @Binding var tagFilters: [String: TagFilterState]
    @State private var notes: [Note] = []
    @State private var searchText = ""
    @State private var searchResults: [Note] = []  // FTS5 or semantic search results
    @State private var isSearching = false  // True while search is in progress
    @State private var useSemanticSearch: Bool = (try? DatabaseManager.shared.isSemanticSearchEnabled()) ?? true
    @State private var isLoading = false
    @State private var isRefreshing = false
    @State private var errorMessage: String?
    @State private var observationCancellable: AnyDatabaseCancellable?
    @State private var listRefreshTrigger = UUID()  // Forces List re-render when changed
    @State private var searchTask: _Concurrency.Task<Void, Never>?  // For debouncing search
    @State private var isSearchFocused = false  // Controls search field focus
    @State private var isCreatingNoteFromWidget = false  // Prevents concurrent widget-triggered creates

    // Move to folder state
    @State private var noteToMove: Note?
    @State private var showingMoveSheet = false
    @State private var availableFolders: [Folder] = []

    // Note info state
    @State private var noteForInfo: Note?
    @State private var showingNoteInfo = false

    // Delete state
    @State private var noteToDelete: Note?
    @State private var showingDeleteConfirmation = false
    @State private var noteToRestore: Note?
    @State private var noteToPermanentlyDelete: Note?
    @State private var showingPermanentDeleteConfirmation = false
    @State private var showingEmptyTrashConfirmation = false

    // Deleted items state (for Recently Deleted view showing both notes and tasks)
    @State private var deletedItems: [DeletedItem] = []
    @State private var deletedTasksCancellable: AnyDatabaseCancellable?
    @State private var deletedTasks: [NCTask] = []
    @State private var projectsCache: [String: Project] = [:]  // projectId -> Project

    // Folder tasks state (for normal folder view interleaving)
    @State private var folderTasks: [NCTask] = []
    @State private var folderTasksCancellable: AnyDatabaseCancellable?

    // New Task from note list
    @State private var showingCreateTask = false
    @State private var selectedProjectForTask: Project?
    @State private var projectsForPicker: [Project] = []
    @State private var showingProjectPicker = false
    @State private var showingNoProjectsAlert = false

    // Tags filtering
    @State private var showingTagsSheet = false

    // Folder path display
    @State private var allFolderInfos: [FolderInfo] = []
    @State private var storageDirectoryNames: [String: String] = [:]  // sdId -> name

    @EnvironmentObject private var appState: AppState
    @ObservedObject private var storageManager = StorageDirectoryManager.shared

    /// Whether we're currently in search mode (searchText is not empty)
    private var isInSearchMode: Bool {
        !searchText.trimmingCharacters(in: .whitespaces).isEmpty
    }

    /// Whether we're viewing the Recently Deleted folder
    private var isViewingRecentlyDeleted: Bool {
        guard let folder = folder else {
            return false
        }
        return SharedUtilitiesBridge.shared.isRecentlyDeletedFolder(folderId: folder.id)
    }

    /// Whether we're viewing a smart folder
    private var isViewingSmartFolder: Bool {
        guard let folder = folder else {
            return false
        }
        return folder.id.hasPrefix("smart-folder:")
    }

    /// Extract the smart folder ID from the prefixed folder ID
    private var smartFolderId: String? {
        guard isViewingSmartFolder, let folder = folder else { return nil }
        return String(folder.id.dropFirst("smart-folder:".count))
    }

    var onTaskTapped: ((NCTask, Project) -> Void)?

    init(
        folder: Folder?,
        sdId: String? = nil,
        selectedNote: Binding<Note?>,
        newlyCreatedNoteId: Binding<String?> = .constant(nil),
        tagFilters: Binding<[String: TagFilterState]> = .constant([:]),
        onTaskTapped: ((NCTask, Project) -> Void)? = nil
    ) {
        self.folder = folder
        self.sdId = sdId
        self._selectedNote = selectedNote
        self._newlyCreatedNoteId = newlyCreatedNoteId
        self._tagFilters = tagFilters
        self.onTaskTapped = onTaskTapped
    }

    var body: some View {
        let _ = print("[NoteListView] body: isLoading=\(isLoading), errorMessage=\(errorMessage != nil), isInSearchMode=\(isInSearchMode), isSearching=\(isSearching), displayedNotes.count=\(displayedNotes.count)")

        Group {
            if isLoading {
                ProgressView("Loading notes...")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                    .accessibilityIdentifier("NoteListView-Loading")
            } else if let error = errorMessage {
                VStack(spacing: 16) {
                    Image(systemName: "exclamationmark.triangle")
                        .font(.largeTitle)
                        .foregroundStyle(.ncSecondary)
                    Text(error)
                        .foregroundStyle(.ncSecondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                List(selection: $selectedNote) {
                    if isInSearchMode && isSearching {
                        // Show loading indicator while searching
                        HStack {
                            Spacer()
                            ProgressView()
                                .padding()
                            Spacer()
                        }
                    } else if isInSearchMode && displayedNotes.isEmpty {
                        // Show empty state for no search results
                        VStack(spacing: 12) {
                            Image(systemName: "magnifyingglass")
                                .font(.title)
                                .foregroundStyle(.ncTertiary)
                            Text("No results found")
                                .foregroundStyle(.ncSecondary)
                            Text("Try a different search term")
                                .font(.caption)
                                .foregroundStyle(.ncTertiary)
                        }
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 40)
                        .listRowBackground(Color.clear)
                    } else if isViewingRecentlyDeleted {
                        // Recently Deleted: show both notes and tasks
                        ForEach(displayedDeletedItems) { item in
                            switch item {
                            case .note(let note):
                                NoteRowView(
                                    note: note,
                                    isSearchResult: false,
                                    folderInfos: allFolderInfos,
                                    sdNames: storageDirectoryNames
                                )
                                .tag(note)
                                .contextMenu {
                                    Button {
                                        noteToRestore = note
                                        restoreNote(note)
                                    } label: {
                                        Label("Restore", systemImage: "arrow.uturn.backward")
                                    }

                                    Button(role: .destructive) {
                                        noteToPermanentlyDelete = note
                                        showingPermanentDeleteConfirmation = true
                                    } label: {
                                        Label("Delete Permanently", systemImage: "trash")
                                    }
                                }
                                .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                    Button {
                                        noteToRestore = note
                                        restoreNote(note)
                                    } label: {
                                        Label("Restore", systemImage: "arrow.uturn.backward")
                                    }
                                    .tint(.blue)

                                    Button(role: .destructive) {
                                        noteToPermanentlyDelete = note
                                        showingPermanentDeleteConfirmation = true
                                    } label: {
                                        Label("Delete Permanently", systemImage: "trash")
                                    }
                                    .tint(.red)
                                }

                            case .task(let task, let project):
                                if let project = project {
                                    NavigationLink(destination: TaskDetailView(task: task, project: project)) {
                                        DeletedTaskRowView(task: task, project: project)
                                    }
                                    .contextMenu {
                                        Button {
                                            restoreTask(task)
                                        } label: {
                                            Label("Restore", systemImage: "arrow.uturn.backward")
                                        }

                                        Button(role: .destructive) {
                                            permanentlyDeleteTask(task)
                                        } label: {
                                            Label("Delete Permanently", systemImage: "trash")
                                        }
                                    }
                                    .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                        Button {
                                            restoreTask(task)
                                        } label: {
                                            Label("Restore", systemImage: "arrow.uturn.backward")
                                        }
                                        .tint(.blue)

                                        Button(role: .destructive) {
                                            permanentlyDeleteTask(task)
                                        } label: {
                                            Label("Delete Permanently", systemImage: "trash")
                                        }
                                        .tint(.red)
                                    }
                                } else {
                                    // Project was deleted - show task but disable navigation
                                    DeletedTaskRowView(task: task, project: nil)
                                        .foregroundStyle(.ncSecondary)
                                        .contextMenu {
                                            Button(role: .destructive) {
                                                permanentlyDeleteTask(task)
                                            } label: {
                                                Label("Delete Permanently", systemImage: "trash")
                                            }
                                        }
                                        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                            Button(role: .destructive) {
                                                permanentlyDeleteTask(task)
                                            } label: {
                                                Label("Delete Permanently", systemImage: "trash")
                                            }
                                            .tint(.red)
                                        }
                                }
                            }
                        }
                    } else {
                        // Normal view: show notes and tasks interleaved by modified date
                        ForEach(displayedFolderItems) { item in
                            switch item {
                            case .note(let note):
                                NoteRowView(
                                    note: note,
                                    isSearchResult: isInSearchMode,
                                    folderInfos: allFolderInfos,
                                    sdNames: storageDirectoryNames
                                )
                                .tag(note)
                                .accessibilityIdentifier("NoteRow-\(note.id)")
                                .contextMenu {
                                    Button {
                                        togglePinNote(note)
                                    } label: {
                                        Label(note.isPinned ? "Unpin" : "Pin", systemImage: note.isPinned ? "pin.slash" : "pin")
                                    }

                                    Button {
                                        noteToMove = note
                                        loadAvailableFolders(for: note)
                                        showingMoveSheet = true
                                    } label: {
                                        Label("Move to Folder", systemImage: "folder")
                                    }

                                    Divider()

                                    Button {
                                        noteForInfo = note
                                        showingNoteInfo = true
                                    } label: {
                                        Label("Note Info", systemImage: "info.circle")
                                    }

                                    Divider()

                                    Button(role: .destructive) {
                                        noteToDelete = note
                                        showingDeleteConfirmation = true
                                    } label: {
                                        Label("Delete", systemImage: "trash")
                                    }
                                }
                                .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                    Button(role: .destructive) {
                                        noteToDelete = note
                                        showingDeleteConfirmation = true
                                    } label: {
                                        Label("Delete", systemImage: "trash")
                                    }
                                    .tint(.red)
                                }

                            case .task(let task, let project):
                                if let project = project {
                                    TaskRowView(task: task, project: project)
                                        .contentShape(Rectangle())
                                        .onTapGesture {
                                            onTaskTapped?(task, project)
                                        }
                                        .swipeActions(edge: .trailing, allowsFullSwipe: true) {
                                            Button(role: .destructive) {
                                                // Soft-delete the task
                                                Task { @MainActor in
                                                    do {
                                                        if !TaskDataBridge.shared.isInitialized {
                                                            try await TaskDataBridge.shared.initialize()
                                                        }
                                                        try await TaskDataBridge.shared.deleteTask(taskId: task.id, sdId: task.sdId)
                                                        NotificationCenter.default.post(name: .notesDidChange, object: nil)
                                                    } catch {
                                                        print("[NoteListView] Error deleting folder task: \(error)")
                                                    }
                                                }
                                            } label: {
                                                Label("Delete", systemImage: "trash")
                                            }
                                            .tint(.red)
                                        }
                                }
                            }
                        }
                    }
                }
                .id(listRefreshTrigger)  // Force full List re-render when trigger changes
                .listStyle(.plain)
                .accessibilityIdentifier("NoteListView-List")
                .accessibilityValue("noteCount:\(displayedFolderItems.count),folder:\(folder?.id ?? "nil")")
                .sheet(isPresented: $showingMoveSheet) {
                    NavigationStack {
                        FolderPickerView(
                            folders: availableFolders,
                            currentFolderId: noteToMove?.folderId,
                            onSelect: { targetFolderId in
                                if let note = noteToMove {
                                    moveNote(note, toFolder: targetFolderId)
                                }
                                showingMoveSheet = false
                            }
                        )
                        .navigationTitle("Move to Folder")
                        .navigationBarTitleDisplayMode(.inline)
                        .toolbar {
                            ToolbarItem(placement: .cancellationAction) {
                                Button("Cancel") {
                                    showingMoveSheet = false
                                }
                            }
                        }
                    }
                    .presentationDetents([.medium, .large])
                }
                .sheet(isPresented: $showingNoteInfo) {
                    if let note = noteForInfo {
                        NoteInfoView(noteId: note.id)
                            .presentationDetents([.large])
                     }
                }
                .sheet(isPresented: $showingTagsSheet) {
                    TagsSheetView(notes: displayedNotes, tagFilters: $tagFilters)
                }
                .confirmationDialog(
                    "Move note to Recently Deleted?",
                    isPresented: $showingDeleteConfirmation,
                    titleVisibility: .visible,
                    presenting: noteToDelete
                ) { note in
                    Button("Delete", role: .destructive) {
                        deleteNote(note)
                    }
                    Button("Cancel", role: .cancel) {}
                }
                .confirmationDialog(
                    "Permanently delete this note? This cannot be undone.",
                    isPresented: $showingPermanentDeleteConfirmation,
                    titleVisibility: .visible,
                    presenting: noteToPermanentlyDelete
                ) { note in
                    Button("Delete Permanently", role: .destructive) {
                        permanentlyDeleteNote(note)
                    }
                    Button("Cancel", role: .cancel) {}
                }
                .confirmationDialog(
                    "Empty Trash? This will permanently delete all \(displayedDeletedItems.count) items. This cannot be undone.",
                    isPresented: $showingEmptyTrashConfirmation,
                    titleVisibility: .visible
                ) {
                    Button("Empty Trash", role: .destructive) {
                        emptyTrash()
                    }
                    Button("Cancel", role: .cancel) {}
                }
                .searchable(text: $searchText, isPresented: $isSearchFocused, prompt: "Search notes")
                .onChange(of: searchText) { _, newValue in
                    performSearch(query: newValue)
                }
                .onChange(of: useSemanticSearch) { _, _ in
                    if isInSearchMode {
                        performSearch(query: searchText)
                    }
                }
            }
        }
        .onAppear {
            startObservingNotes()
            loadFolderData()
            processPendingNewNoteRequest()
        }
        .onDisappear {
            observationCancellable?.cancel()
            deletedTasksCancellable?.cancel()
            folderTasksCancellable?.cancel()
        }
        .onChange(of: folder?.id) { _, _ in
            // Restart observation with new folder filter
            startObservingNotes()
        }
        .onChange(of: sdId) { _, _ in
            // Restart observation with new SD filter
            startObservingNotes()
        }
        .onChange(of: storageManager.activeDirectory?.id) { _, _ in
            startObservingNotes()
        }
        .onChange(of: storageManager.hasStorageDirectories) { _, hasDirectories in
            if hasDirectories {
                // Re-trigger observation now that SDs are available
                // (replaces sample data shown before SDs were loaded)
                startObservingNotes()
            }
        }
        .onReceive(NotificationCenter.default.publisher(for: .notesDidChange)) { _ in
            // Force refresh when notes change notification is received
            // This ensures we catch changes even if GRDB observation misses them
            refreshNotesFromDatabase()
            refreshSelectedNote()
        }
        .onReceive(NotificationCenter.default.publisher(for: .storageAccessResumed)) { _ in
            processPendingNewNoteRequest()
        }
        .onChange(of: appState.pendingNewNoteRequest) { _, _ in
            processPendingNewNoteRequest()
        }
        .sheet(item: $selectedProjectForTask) { project in
            CreateTaskView(project: project) { _ in
                selectedProjectForTask = nil
            }
        }
        .confirmationDialog("Choose Project", isPresented: $showingProjectPicker, titleVisibility: .visible) {
            ForEach(projectsForPicker) { project in
                Button(project.name) {
                    selectedProjectForTask = project
                }
            }
            Button("Cancel", role: .cancel) {}
        }
        .alert("No Projects", isPresented: $showingNoProjectsAlert) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("Create a project first to add tasks.")
        }
        .toolbar {
            // Semantic search toggle — visible alongside the search bar when searching
            if isSearchFocused || isInSearchMode {
                ToolbarItem(placement: .secondaryAction) {
                    Button {
                        useSemanticSearch.toggle()
                    } label: {
                        Label(
                            useSemanticSearch ? "Semantic" : "Keyword",
                            systemImage: useSemanticSearch ? "sparkle.magnifyingglass" : "magnifyingglass"
                        )
                    }
                    .tint(useSemanticSearch ? .purple : .secondary)
                    .help(useSemanticSearch ? "Switch to keyword search" : "Switch to semantic search")
                }
            }

            // Hidden button for Cmd+F keyboard shortcut
            ToolbarItem(placement: .keyboard) {
                Button(action: { isSearchFocused = true }) {
                    EmptyView()
                }
                .keyboardShortcut("f", modifiers: .command)
            }

            // Hidden button for Cmd+Delete: delete selected note
            ToolbarItem(placement: .keyboard) {
                Button(action: {
                    if let note = selectedNote, !isViewingRecentlyDeleted {
                        noteToDelete = note
                        showingDeleteConfirmation = true
                    }
                }) {
                    EmptyView()
                }
                .keyboardShortcut(.delete, modifiers: .command)
            }

            ToolbarItem(placement: .primaryAction) {
                HStack(spacing: 12) {
                    // Empty Trash button (only in Recently Deleted view)
                    if isViewingRecentlyDeleted {
                        Button(action: {
                            showingEmptyTrashConfirmation = true
                        }) {
                            Label("Empty Trash", systemImage: "trash.slash")
                        }
                        .disabled(displayedDeletedItems.isEmpty)
                    }

                    // New Note and New Task buttons (hidden in Recently Deleted and Smart Folders)
                    if !isViewingRecentlyDeleted && !isViewingSmartFolder {
                        Button(action: handleNewTask) {
                            Label("New Task", systemImage: "checklist")
                        }

                        Button(action: createNewNote) {
                            Label("New Note", systemImage: "square.and.pencil")
                        }
                        .keyboardShortcut("n", modifiers: .command)
                    }
                }
            }
        }
    }

    /// Notes to display - either search results or filtered notes
    private var displayedNotes: [Note] {
        print("[NoteListView] displayedNotes computed: isInSearchMode=\(isInSearchMode), notes.count=\(notes.count), isViewingRecentlyDeleted=\(isViewingRecentlyDeleted)")

        if isInSearchMode {
            // In search mode, return FTS5 search results (already sorted by relevance)
            // Filter by SD if specified
            var results = searchResults
            if let sdId = sdId {
                results = results.filter { $0.sdId == sdId }
            }
            print("[NoteListView] displayedNotes returning \(results.count) search results")
            return results
        } else {
            // Normal mode: filter by folder and/or SD, then sort by pinned/modified
            var result = notes
            print("[NoteListView] displayedNotes: starting with \(result.count) notes")

            // Filter by SD if selected (nil = All Notes from all SDs)
            // Skip for smart folders — query already scopes by SD
            if let sdId = sdId, !sdId.isEmpty, !isViewingSmartFolder {
                result = result.filter { $0.sdId == sdId }
                print("[NoteListView] displayedNotes: after SD filter (\(sdId)): \(result.count) notes")
            }

            // Filter by folder if selected (but not for Recently Deleted or Smart Folders - already filtered by DB query)
            if let folder = folder, !isViewingRecentlyDeleted && !isViewingSmartFolder {
                result = result.filter { $0.folderId == folder.id }
                print("[NoteListView] displayedNotes: after folder filter (\(folder.id)): \(result.count) notes")
            }

            // Filter by tags if active filters exist
            if !tagFilters.isEmpty {
                let includedTags = Set(tagFilters.filter { $0.value == .include }.keys)
                let excludedTags = Set(tagFilters.filter { $0.value == .exclude }.keys)
                result = TagFilterer.filterNotes(result, includedTags: includedTags, excludedTags: excludedTags)
                print("[NoteListView] displayedNotes: after tag filter (include: \(includedTags), exclude: \(excludedTags)): \(result.count) notes")
            }

            // Sort: pinned first, then by modified date
            // Skip for smart folders — query already handles sort order
            if isViewingSmartFolder {
                print("[NoteListView] displayedNotes returning \(result.count) notes (smart folder, pre-sorted)")
                return result
            }
            let sorted = result.sorted { lhs, rhs in
                if lhs.isPinned != rhs.isPinned {
                    return lhs.isPinned
                }
                return lhs.modifiedAt > rhs.modifiedAt
            }
            print("[NoteListView] displayedNotes returning \(sorted.count) notes")
            return sorted
        }
    }



    /// Notes and tasks interleaved by modified date for normal folder/SD/AllNotes views
    private var displayedFolderItems: [FolderContentItem] {
        var items: [FolderContentItem] = displayedNotes.map { .note($0) }
        for task in folderTasks {
            let project = projectsCache[task.projectId]
            items.append(.task(task, project: project))
        }
        items.sort { lhs, rhs in
            if lhs.isPinned != rhs.isPinned { return lhs.isPinned }
            return lhs.modifiedAt > rhs.modifiedAt
        }
        return items
    }

    /// Deleted items to display (notes + tasks) for Recently Deleted view
    private var displayedDeletedItems: [DeletedItem] {
        // Combine deleted notes and tasks, sorted by modified date
        var items: [DeletedItem] = []

        // Add deleted notes
        for note in notes {
            items.append(.note(note))
        }

        // Add deleted tasks with their project context
        for task in deletedTasks {
            let project = projectsCache[task.projectId]
            items.append(.task(task, project: project))
        }

        // Sort by modified date (most recent first)
        items.sort { $0.modifiedAt > $1.modifiedAt }

        print("[NoteListView] displayedDeletedItems: \(notes.count) notes + \(deletedTasks.count) tasks = \(items.count) items")
        return items
    }

    /// Perform search with debouncing. Routes to semantic or FTS5 based on toggle.
    private func performSearch(query: String) {
        // Cancel any pending search
        searchTask?.cancel()

        let trimmedQuery = query.trimmingCharacters(in: .whitespaces)

        // If query is empty, clear search results
        if trimmedQuery.isEmpty {
            searchResults = []
            isSearching = false
            return
        }

        // Debounce: wait 300ms before searching
        isSearching = true
        let semanticMode = useSemanticSearch
        searchTask = Task {
            try? await Task.sleep(nanoseconds: 300_000_000)  // 300ms

            // Check if cancelled
            guard !Task.isCancelled else { return }

            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else {
                await MainActor.run {
                    isSearching = false
                }
                return
            }

            do {
                let noteResults: [Note]
                if semanticMode {
                    noteResults = try await performSemanticSearch(query: trimmedQuery, dbManager: dbManager)
                } else {
                    noteResults = try performFTSSearch(query: trimmedQuery, dbManager: dbManager)
                }

                // Check if cancelled again after the query
                guard !Task.isCancelled else { return }

                await MainActor.run {
                    searchResults = noteResults
                    isSearching = false
                    print("[NoteListView] \(semanticMode ? "Semantic" : "FTS5") search for '\(trimmedQuery)': \(noteResults.count) results")
                }
            } catch {
                await MainActor.run {
                    print("[NoteListView] Search error: \(error)")
                    isSearching = false
                    searchResults = []
                }
            }
        }
    }

    private func performFTSSearch(query: String, dbManager: DatabaseManager) throws -> [Note] {
        let records = try dbManager.searchNotesFullRecords(
            query: query,
            folderId: folder?.id,
            searchDeleted: isViewingRecentlyDeleted
        )
        return records.map { Note(from: $0) }
    }

    private func performSemanticSearch(query: String, dbManager: DatabaseManager) async throws -> [Note] {
        let semanticResults = try await SemanticSearchService.shared.search(
            query: query,
            folderId: folder?.id,
            sdId: sdId
        )
        guard !semanticResults.isEmpty else { return [] }

        // Fetch note records in ranked order
        var notes: [Note] = []
        for result in semanticResults {
            if let record = try dbManager.fetchNote(id: result.noteId) {
                notes.append(Note(from: record))
            }
        }
        return notes
    }

    private func startObservingNotes() {
        #if DEBUG
        let tObserve = CFAbsoluteTimeGetCurrent()
        #endif
        var firstCallbackReceived = false

        // Cancel any existing observation
        observationCancellable?.cancel()

        print("[NoteListView] startObservingNotes called, hasStorageDirectories=\(storageManager.hasStorageDirectories)")

        // Check if we have storage directories configured
        guard storageManager.hasStorageDirectories else {
            // Fall back to sample data when no storage directory
            print("[NoteListView] No storage directories, falling back to SampleData")
            notes = SampleData.notes
            return
        }

        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else {
            // Database not ready yet - will be called again when it's ready
            print("[NoteListView] Database not initialized, deferring observation")
            isLoading = true
            return
        }

        isLoading = true
        errorMessage = nil

        // Create observation for notes matching desktop logic:
        // - Recently Deleted folder → deleted notes only
        // - Smart folder → execute smart folder query
        // - Folder selected → filter by folderId only (non-deleted)
        // - SD selected (no folder) → filter by sdId only (non-deleted)
        // - Neither (All Notes) → all notes (non-deleted)
        if isViewingRecentlyDeleted {
            // Recently Deleted folder: get all deleted notes
            print("[NoteListView] Observing deleted notes (Recently Deleted)")
            let observation = dbManager.observeDeletedNotes()
            observationCancellable = observation.start(
                in: dbManager.pool,
                scheduling: .immediate,
                onError: { error in
                    Task { @MainActor in
                        print("[NoteListView] Database observation error: \(error)")
                        errorMessage = "Could not load notes"
                        isLoading = false
                    }
                },
                onChange: { noteRecords in
                    Task { @MainActor in
                        notes = noteRecords.map { Note(from: $0) }
                        isLoading = false
                    }
                }
            )
            startObservingDeletedTasks()
            stopObservingFolderTasks()
        } else if let sfId = smartFolderId {
            // Smart folder: use separated observation to correctly split notes vs tasks
            print("[NoteListView] Observing smart folder items (separated): \(sfId)")
            let observation = dbManager.observeSmartFolderItemsSeparated(smartFolderId: sfId)
            observationCancellable = observation.start(
                in: dbManager.pool,
                scheduling: .immediate,
                onError: { error in
                    Task { @MainActor in
                        print("[NoteListView] Smart folder observation error: \(error)")
                        errorMessage = "Could not load smart folder"
                        isLoading = false
                    }
                },
                onChange: { items in
                    Task { @MainActor in
                        if !firstCallbackReceived {
                            firstCallbackReceived = true
                            #if DEBUG
                            let firstCallbackMs = (CFAbsoluteTimeGetCurrent() - tObserve) * 1000
                            NSLog("[Startup] firstListRender=%.1fms (%d notes, %d tasks)", firstCallbackMs, items.notes.count, items.tasks.count)
                            #endif
                        }
                        notes = items.notes.map { Note(from: $0) }
                        let newTasks = items.tasks.map { NCTask(from: $0) }
                        folderTasks = newTasks
                        loadProjectsForFolderTasks(newTasks)
                        isLoading = false
                    }
                }
            )
            deletedTasksCancellable?.cancel()
            deletedTasks = []
        } else {
            // Normal note observation (folder / SD / All Notes)
            let observation: ValueObservation<ValueReducers.Fetch<[NoteRecord]>>
            if let folderId = folder?.id {
                print("[NoteListView] Observing notes by folder: \(folderId)")
                observation = dbManager.observeNotesByFolder(folderId: folderId)
            } else if let sdId = sdId {
                print("[NoteListView] Observing notes by SD: \(sdId)")
                observation = dbManager.observeNotesBySd(sdId: sdId)
            } else {
                print("[NoteListView] Observing all notes")
                observation = dbManager.observeAllNotes()
            }

            observationCancellable = observation.start(
                in: dbManager.pool,
                scheduling: .immediate,
                onError: { error in
                    Task { @MainActor in
                        print("[NoteListView] Database observation error: \(error)")
                        errorMessage = "Could not load notes"
                        isLoading = false
                    }
                },
                onChange: { noteRecords in
                    Task { @MainActor in
                        if !firstCallbackReceived {
                            firstCallbackReceived = true
                            #if DEBUG
                            let firstCallbackMs = (CFAbsoluteTimeGetCurrent() - tObserve) * 1000
                            NSLog("[Startup] firstListRender=%.1fms (%d notes)", firstCallbackMs, noteRecords.count)
                            #endif
                        }

                        let newNotes = noteRecords.map { Note(from: $0) }
                        print("[NoteListView] GRDB observation fired with \(newNotes.count) notes")
                        if let first = newNotes.first {
                            print("[NoteListView] GRDB first note title: '\(first.title)'")
                        }
                        notes = newNotes
                        print("[NoteListView] Set notes state variable to \(newNotes.count) notes")

                        // Update polling group with visible note IDs for priority tracking
                        if let activeSdId = storageManager.activeDirectory?.id {
                            BackgroundSyncService.shared.updateVisibleNotes(
                                newNotes.map { $0.id },
                                sdId: activeSdId
                            )
                        }

                        // Update selectedNote if it exists in the new data
                        if let currentSelected = selectedNote,
                           let updatedNote = newNotes.first(where: { $0.id == currentSelected.id }) {
                            if updatedNote.title != currentSelected.title ||
                               updatedNote.preview != currentSelected.preview ||
                               updatedNote.modifiedAt != currentSelected.modifiedAt {
                                selectedNote = updatedNote
                            }
                        }

                        isLoading = false
                        print("[NoteListView] Set isLoading = false")
                    }
                }
            )
            deletedTasksCancellable?.cancel()
            deletedTasks = []
            startObservingFolderTasks()
        }
    }

    // MARK: - Folder Tasks Observation

    private func stopObservingFolderTasks() {
        folderTasksCancellable?.cancel()
        folderTasks = []
    }

    /// Start observing tasks for the current folder/SD/AllNotes context.
    /// Smart folders and Recently Deleted do not show folder tasks.
    private func startObservingFolderTasks() {
        folderTasksCancellable?.cancel()

        // Only show tasks in normal folder/SD/AllNotes views
        guard !isViewingRecentlyDeleted && !isViewingSmartFolder else {
            folderTasks = []
            return
        }

        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else { return }

        let observation: ValueObservation<ValueReducers.Fetch<[TaskRecord]>>
        if let folderId = folder?.id {
            observation = dbManager.observeTasksByFolder(folderId: folderId)
        } else if let sdId = sdId {
            observation = dbManager.observeTasksBySd(sdId: sdId)
        } else {
            // All Notes: no folder/SD filter — tasks from all SDs would be too many; skip
            folderTasks = []
            return
        }

        folderTasksCancellable = observation.start(
            in: dbManager.pool,
            onError: { error in
                print("[NoteListView] Folder tasks observation error: \(error)")
            },
            onChange: { taskRecords in
                Task { @MainActor in
                    let newTasks = taskRecords.map { NCTask(from: $0) }
                    self.folderTasks = newTasks
                    self.loadProjectsForFolderTasks(newTasks)
                }
            }
        )
    }

    /// Load project context for folder tasks (for display in TaskRowView)
    private func loadProjectsForFolderTasks(_ tasks: [NCTask]) {
        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else { return }

        // Find project IDs not yet cached
        let uncachedIds = Array(Set(tasks.map { $0.projectId }).filter { projectsCache[$0] == nil })
        guard !uncachedIds.isEmpty else { return }

        do {
            // Batch-load states and types for all uncached projects
            let allStates = try dbManager.getAllProjectStates(projectIds: uncachedIds)
            let allTypes = try dbManager.getAllProjectTypes(projectIds: uncachedIds)

            for projectId in uncachedIds {
                if let record = try dbManager.getProject(id: projectId) {
                    var project = Project(from: record)
                    project.states = allStates[projectId] ?? []
                    project.types = allTypes[projectId] ?? []
                    projectsCache[projectId] = project
                }
            }
        } catch {
            print("[NoteListView] Error batch-loading projects for folder tasks: \(error)")
        }
    }

    /// Start observing deleted tasks for Recently Deleted view
    private func startObservingDeletedTasks() {
        deletedTasksCancellable?.cancel()

        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else { return }

        print("[NoteListView] Starting deleted tasks observation")

        let observation = dbManager.observeDeletedTasks()
        deletedTasksCancellable = observation.start(
            in: dbManager.pool,
            onError: { error in
                Task { @MainActor in
                    print("[NoteListView] Deleted tasks observation error: \(error)")
                }
            },
            onChange: { taskRecords in
                Task { @MainActor in
                    let newTasks = taskRecords.map { NCTask(from: $0) }
                    print("[NoteListView] Deleted tasks observation fired with \(newTasks.count) tasks")
                    self.deletedTasks = newTasks

                    // Load project context for tasks
                    self.loadProjectsForDeletedTasks(newTasks)
                }
            }
        )
    }

    /// Load project data for deleted tasks
    private func loadProjectsForDeletedTasks(_ tasks: [NCTask]) {
        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else { return }

        // Get unique project IDs
        let projectIds = Set(tasks.map { $0.projectId })

        for projectId in projectIds {
            // Skip if already cached
            guard projectsCache[projectId] == nil else { continue }

            do {
                if let projectRecord = try dbManager.getProject(id: projectId) {
                    projectsCache[projectId] = Project(from: projectRecord)
                }
            } catch {
                print("[NoteListView] Error loading project \(projectId): \(error)")
            }
        }
    }

    private func createNewNote() {
        createNewNote(inFolder: folder?.id)
    }

    private func createNewNote(inFolder targetFolderId: String?) {
        guard storageManager.hasAccess else {
            NSLog("[NoteListView] createNewNote: no file-system access yet")
            return
        }

        NSLog("[NoteListView] createNewNote: spawning task folderId=%@", targetFolderId ?? "nil")
        Task { @MainActor in
            do {
                let noteBridge = NoteDataBridge.shared

                // Initialize if needed
                if !noteBridge.isInitialized {
                    NSLog("[NoteListView] createNewNote: initializing CRDT bridge")
                    try await noteBridge.initialize()
                    NSLog("[NoteListView] createNewNote: CRDT bridge initialized")
                }

                NSLog("[NoteListView] createNewNote: calling noteBridge.createNewNote")
                // Create the new note in the target folder
                let noteId = try await noteBridge.createNewNote(folderId: targetFolderId)
                NSLog("[NoteListView] createNewNote: noteId=%@", noteId)

                // Create a Note object for the new note
                // Use the specified sdId, or fall back to active directory
                let noteSDId = sdId ?? storageManager.activeDirectory?.id ?? "unknown"
                let newNote = Note(
                    id: noteId,
                    sdId: noteSDId,
                    title: "Untitled",
                    preview: "",
                    folderId: targetFolderId,
                    createdAt: Date(),
                    modifiedAt: Date(),
                    isPinned: false
                )

                // Add to the local notes array so List(selection:) can find it immediately
                notes.insert(newNote, at: 0)

                // Track as newly created so it opens in edit mode
                newlyCreatedNoteId = noteId

                // Select the new note to open it in the editor
                selectedNote = newNote
                NSLog("[NoteListView] createNewNote: selectedNote set to %@, newlyCreatedNoteId=%@", noteId, noteId)

                // Notify that notes have changed
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                NSLog("[NoteListView] createNewNote: complete, noteId=%@", noteId)
            } catch {
                NSLog("[NoteListView] Error creating note: %@", error.localizedDescription)
                print("[NoteListView] Error creating note (full): \(error)")
                errorMessage = "Could not create note"
            }
        }
    }

    /// Processes a widget-triggered new-note request. Does NOT consume the request upfront —
    /// it is cleared only after the note is successfully created, so a permission failure
    /// (security-scoped access not yet restored) retries automatically on the next
    /// .storageAccessResumed notification.
    private func processPendingNewNoteRequest() {
        NSLog("[NoteListView] processPendingNewNoteRequest: request=%@, isCreating=%@",
              appState.pendingNewNoteRequest.map { $0.id.uuidString } ?? "nil",
              isCreatingNoteFromWidget ? "true" : "false")
        guard appState.pendingNewNoteRequest != nil else { return }
        guard !isCreatingNoteFromWidget else { return }
        isCreatingNoteFromWidget = true

        let request = appState.pendingNewNoteRequest!
        NSLog("[NoteListView] processPendingNewNoteRequest: attempting createNewNote folderId=%@",
              request.folderId ?? "nil")

        Task { @MainActor in
            defer { isCreatingNoteFromWidget = false }
            do {
                let noteBridge = NoteDataBridge.shared
                if !noteBridge.isInitialized {
                    NSLog("[NoteListView] processPendingNewNoteRequest: initializing CRDT bridge")
                    try await noteBridge.initialize()
                }
                NSLog("[NoteListView] processPendingNewNoteRequest: calling noteBridge.createNewNote")
                let noteId = try await noteBridge.createNewNote(folderId: request.folderId)
                NSLog("[NoteListView] processPendingNewNoteRequest: created noteId=%@", noteId)

                // Clear request only on success
                appState.pendingNewNoteRequest = nil

                let noteSDId = sdId ?? storageManager.activeDirectory?.id ?? "unknown"
                let newNote = Note(id: noteId, sdId: noteSDId, title: "Untitled", preview: "",
                                   folderId: request.folderId, createdAt: Date(), modifiedAt: Date(), isPinned: false)
                notes.insert(newNote, at: 0)
                newlyCreatedNoteId = noteId
                selectedNote = newNote
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
                NSLog("[NoteListView] processPendingNewNoteRequest: selectedNote set, navigation triggered")
            } catch {
                // Don't clear the request — it stays pending for retry on next .storageAccessResumed
                NSLog("[NoteListView] processPendingNewNoteRequest: attempt failed, will retry: %@",
                      error.localizedDescription)
            }
        }
    }

    private func handleNewTask() {
        Task { @MainActor in
            do {
                let dbManager = DatabaseManager.shared
                let records = try dbManager.pool.read { db in
                    try ProjectRecord
                        .filter(ProjectRecord.Columns.deleted == false)
                        .filter(ProjectRecord.Columns.purged == false)
                        .order(ProjectRecord.Columns.sortOrder.asc, ProjectRecord.Columns.modified.desc)
                        .fetchAll(db)
                }

                if records.isEmpty {
                    showingNoProjectsAlert = true
                    return
                }

                let projects: [Project] = records.compactMap { try? dbManager.getFullProject(id: $0.id) }

                if projects.count == 1 {
                    selectedProjectForTask = projects[0]
                } else {
                    projectsForPicker = projects
                    showingProjectPicker = true
                }
            } catch {
                print("[NoteListView] Error loading projects for new task: \(error)")
            }
        }
    }



    /// Refresh the selected note from the database
    /// Called when we receive a notesDidChange notification
    private func refreshSelectedNote() {
        guard let currentSelected = selectedNote else { return }

        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else { return }

        do {
            if let updatedRecord = try dbManager.fetchNote(id: currentSelected.id) {
                let updatedNote = Note(from: updatedRecord)
                if updatedNote.title != currentSelected.title ||
                   updatedNote.preview != currentSelected.preview ||
                   updatedNote.modifiedAt != currentSelected.modifiedAt {
                    print("[NoteListView] Refreshing selectedNote: title changed from '\(currentSelected.title)' to '\(updatedNote.title)'")
                    selectedNote = updatedNote
                }
            }
        } catch {
            print("[NoteListView] Error refreshing selected note: \(error)")
        }
    }

    /// Refresh all notes from the database
    /// Called as a backup when GRDB observation might miss changes
    private func refreshNotesFromDatabase() {
        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else { return }

        // Smart folders are handled entirely by the GRDB ValueObservation in startObservingNotes.
        // Manually refreshing would incorrectly set `notes` to include task notes, causing
        // items to appear as both NoteRowView and TaskRowView.
        if isViewingSmartFolder { return }

        do {
            // Match desktop query logic:
            // - Folder selected → filter by folderId only
            // - SD selected (no folder) → filter by sdId only
            // - Neither (All Notes) → all notes
            let noteRecords: [NoteRecord]
            if let folderId = folder?.id {
                noteRecords = try dbManager.getNotesByFolder(folderId: folderId)
            } else if let sdId = sdId {
                noteRecords = try dbManager.getNotesBySd(sdId: sdId)
            } else {
                noteRecords = try dbManager.getAllNotes()
            }
            let newNotes = noteRecords.map { Note(from: $0) }

            // Check if anything actually changed
            let hasChanges = notes.count != newNotes.count || zip(notes, newNotes).contains { old, new in
                old.id != new.id ||
                old.title != new.title ||
                old.preview != new.preview ||
                old.modifiedAt != new.modifiedAt ||
                old.isPinned != new.isPinned
            }

            guard hasChanges else { return }

            print("[NoteListView] Manual refresh: \(newNotes.count) notes, changes detected")

            // Replace the array and force List to re-render
            notes = newNotes
            listRefreshTrigger = UUID()
        } catch {
            print("[NoteListView] Error refreshing notes from database: \(error)")
        }
    }

    // MARK: - Move to Folder

    /// Populate availableFolders for the move picker.
    /// Uses FolderStore (already loaded by FolderTreeView) for instant access.
    /// Falls back to a direct DB query if the store is empty (cold-start).
    private func loadAvailableFolders(for note: Note) {
        let cached = FolderStore.shared.foldersForSD(note.sdId)
        if !cached.isEmpty {
            availableFolders = cached
            return
        }

        // Cold-start fallback: FolderStore not yet populated, load from DB.
        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else {
            print("[NoteListView] Database not initialized")
            availableFolders = []
            return
        }

        do {
            let folderRecords = try dbManager.fetchFolders(sdId: note.sdId)
            availableFolders = folderRecords.map { Folder(from: $0) }
            print("[NoteListView] Cold-start folder load: \(availableFolders.count) folders")
        } catch {
            print("[NoteListView] Error loading folders: \(error)")
            availableFolders = []
        }
    }

    private func moveNote(_ note: Note, toFolder targetFolderId: String?) {
        Task { @MainActor in
            do {
                if !NoteDataBridge.shared.isInitialized {
                    try await NoteDataBridge.shared.initialize()
                }

                // Move the note
                try await NoteDataBridge.shared.moveNoteToFolder(noteId: note.id, sdId: note.sdId, folderId: targetFolderId)

                print("[NoteListView] Moved note \(note.id) to folder: \(targetFolderId ?? "All Notes")")

                // Refresh the notes list
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
            } catch {
                print("[NoteListView] Error moving note: \(error)")
                errorMessage = "Could not move note"
            }
        }
    }

    // MARK: - Pin Operation

    private func togglePinNote(_ note: Note) {
        Task { @MainActor in
            do {
                if !NoteDataBridge.shared.isInitialized {
                    try await NoteDataBridge.shared.initialize()
                }

                try await NoteDataBridge.shared.togglePinNote(noteId: note.id, sdId: note.sdId)

                print("[NoteListView] Toggled pin for note \(note.id)")
            } catch {
                print("[NoteListView] Error toggling pin: \(error)")
                errorMessage = "Could not toggle pin"
            }
        }
    }

    // MARK: - Delete/Restore Operations

    private func deleteNote(_ note: Note) {
        Task { @MainActor in
            do {
                if !NoteDataBridge.shared.isInitialized {
                    try await NoteDataBridge.shared.initialize()
                }

                // Soft delete the note
                try await NoteDataBridge.shared.deleteNote(noteId: note.id, sdId: note.sdId)

                print("[NoteListView] Deleted note \(note.id)")

                // Clear selection if this was the selected note
                if selectedNote?.id == note.id {
                    selectedNote = nil
                }

                // Refresh the notes list
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
            } catch {
                print("[NoteListView] Error deleting note: \(error)")
                errorMessage = "Could not delete note"
            }
        }
    }

    private func restoreNote(_ note: Note) {
        Task { @MainActor in
            do {
                if !NoteDataBridge.shared.isInitialized {
                    try await NoteDataBridge.shared.initialize()
                }

                // Restore the note
                try await NoteDataBridge.shared.restoreNote(noteId: note.id, sdId: note.sdId)

                print("[NoteListView] Restored note \(note.id)")

                // Refresh the notes list
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
            } catch {
                print("[NoteListView] Error restoring note: \(error)")
                errorMessage = "Could not restore note"
            }
        }
    }

    private func permanentlyDeleteNote(_ note: Note) {
        Task { @MainActor in
            do {
                if !NoteDataBridge.shared.isInitialized {
                    try await NoteDataBridge.shared.initialize()
                }

                // Permanently delete the note
                try await NoteDataBridge.shared.permanentlyDeleteNote(noteId: note.id, sdId: note.sdId)

                print("[NoteListView] Permanently deleted note \(note.id)")

                // Clear selection if this was the selected note
                if selectedNote?.id == note.id {
                    selectedNote = nil
                }

                // Refresh the notes list
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
            } catch {
                print("[NoteListView] Error permanently deleting note: \(error)")
                errorMessage = "Could not permanently delete note"
            }
        }
    }

    private func restoreTask(_ task: NCTask) {
        Task { @MainActor in
            do {
                if !TaskDataBridge.shared.isInitialized {
                    try await TaskDataBridge.shared.initialize()
                }

                // Restore the task
                try await TaskDataBridge.shared.restoreTask(taskId: task.id, sdId: task.sdId)

                print("[NoteListView] Restored task \(task.id)")

                // Refresh the notes list
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
            } catch {
                print("[NoteListView] Error restoring task: \(error)")
                errorMessage = "Could not restore task"
            }
        }
    }

    private func permanentlyDeleteTask(_ task: NCTask) {
        Task { @MainActor in
            do {
                if !TaskDataBridge.shared.isInitialized {
                    try await TaskDataBridge.shared.initialize()
                }

                // Permanently delete the task
                try await TaskDataBridge.shared.permanentlyDeleteTask(taskId: task.id, sdId: task.sdId)

                print("[NoteListView] Permanently deleted task \(task.id)")

                // Refresh the notes list
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
            } catch {
                print("[NoteListView] Error permanently deleting task: \(error)")
                errorMessage = "Could not permanently delete task"
            }
        }
    }

    private func emptyTrash() {
        Task { @MainActor in
            do {
                if !NoteDataBridge.shared.isInitialized {
                    try await NoteDataBridge.shared.initialize()
                }
                if !TaskDataBridge.shared.isInitialized {
                    try await TaskDataBridge.shared.initialize()
                }

                // Get all deleted items (notes and tasks)
                let itemsToDelete = displayedDeletedItems

                var notesDeleted = 0
                var tasksDeleted = 0

                print("[NoteListView] Empty Trash: permanently deleting \(itemsToDelete.count) items")

                // Permanently delete each item
                for item in itemsToDelete {
                    switch item {
                    case .note(let note):
                        try await NoteDataBridge.shared.permanentlyDeleteNote(noteId: note.id, sdId: note.sdId)
                        notesDeleted += 1
                    case .task(let task, _):
                        try await TaskDataBridge.shared.permanentlyDeleteTask(taskId: task.id, sdId: task.sdId)
                        tasksDeleted += 1
                    }
                }

                print("[NoteListView] Empty Trash: deleted \(notesDeleted) notes and \(tasksDeleted) tasks")

                // Clear selection
                selectedNote = nil

                // Refresh the notes list
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
            } catch {
                print("[NoteListView] Error emptying trash: \(error)")
                errorMessage = "Could not empty trash"
            }
        }
    }

    // MARK: - Folder Path Display

    private func loadFolderData() {
        // Load folders directly from the DB for breadcrumb path building.
        // Previously went through the CRDT/JS bridge (loadFolderTreeState + getVisibleFolders)
        // on every onAppear, which was a JS-engine operation costing 500ms-1s per navigation.
        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else { return }

        let storageDirs = storageManager.registeredDirectories
        storageDirectoryNames = Dictionary(uniqueKeysWithValues: storageDirs.map { ($0.id, $0.name) })

        do {
            let records = try dbManager.fetchFolders()
            allFolderInfos = records.map {
                FolderInfo(id: $0.id, name: $0.name, parentId: $0.parentId,
                           sdId: $0.sdId, order: $0.order, deleted: $0.deleted)
            }
        } catch {
            print("[NoteListView] Error loading folder data: \(error)")
        }
    }
}

/// Folder picker for move-to-folder feature
struct FolderPickerView: View {
    let folders: [Folder]
    let currentFolderId: String?
    let onSelect: (String?) -> Void

    var body: some View {
        List {
            // "All Notes" option (root level)
            Button {
                onSelect(nil)
            } label: {
                HStack {
                    Label("All Notes and Tasks", systemImage: "tray.full")
                        .foregroundStyle(currentFolderId == nil ? .secondary : .primary)
                    Spacer()
                    if currentFolderId == nil {
                        Image(systemName: "checkmark")
                            .foregroundStyle(.blue)
                    }
                }
            }

            // Folder hierarchy
            ForEach(sortedFolders) { folder in
                Button {
                    onSelect(folder.id)
                } label: {
                    HStack {
                        // Indent based on depth
                        let depth = folderDepth(folder)
                        if depth > 0 {
                            Spacer()
                                .frame(width: CGFloat(depth) * 20)
                        }

                        Label(folder.name, systemImage: "folder")
                            .foregroundStyle(currentFolderId == folder.id ? .secondary : .primary)

                        Spacer()

                        if currentFolderId == folder.id {
                            Image(systemName: "checkmark")
                                .foregroundStyle(.blue)
                        }
                    }
                }
            }
        }
    }

    /// Folders sorted in tree order
    private var sortedFolders: [Folder] {
        var result: [Folder] = []
        let roots = folders.filter { $0.parentId == nil }.sorted { $0.order < $1.order }
        for folder in roots {
            appendFolder(folder, to: &result)
        }
        return result
    }

    private func appendFolder(_ folder: Folder, to result: inout [Folder]) {
        result.append(folder)
        let children = folders.filter { $0.parentId == folder.id }.sorted { $0.order < $1.order }
        for child in children {
            appendFolder(child, to: &result)
        }
    }

    private func folderDepth(_ folder: Folder) -> Int {
        var depth = 0
        var currentId = folder.parentId
        while let parentId = currentId {
            depth += 1
            currentId = folders.first { $0.id == parentId }?.parentId
        }
        return depth
    }
}

/// A single note row in the list
struct NoteRowView: View {
    let note: Note
    var isSearchResult: Bool = false
    var folderInfos: [FolderInfo] = []
    var sdNames: [String: String] = [:]

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack {
                if note.isPinned {
                    Image(systemName: "pin.fill")
                        .font(.caption)
                        .foregroundStyle(.orange)
                }

                Text(EmojiRenderer.render(note.title))
                    .font(.headline)
                    .lineLimit(1)
            }

            // Show folder path if available
            if let folderPath = getFolderPath() {
                Text(folderPath)
                    .font(.caption)
                    .foregroundStyle(.ncSecondary)
                    .lineLimit(1)
            }

            // Show search snippet with highlighting, or regular preview
            if isSearchResult, let snippet = note.searchSnippet {
                SearchSnippetView(snippet: snippet)
            } else {
                Text(note.preview)
                    .font(.subheadline)
                    .foregroundStyle(.ncSecondary)
                    .lineLimit(2)
            }

            // Show tags if present
            if !note.tags.isEmpty {
                TagsRowView(tags: note.tags)
            }

            Text(note.modifiedAt, style: .relative)
                .font(.caption)
                .foregroundStyle(.ncTertiary)
        }
        .padding(.vertical, 4)
    }

    private func getFolderPath() -> String? {
        let bridge = SharedUtilitiesBridge.shared
        let sdName = sdNames[note.sdId]
        return bridge.getFolderPathForNote(
            folderId: note.folderId,
            sdName: sdName,
            folders: folderInfos
        )
    }
}

/// Displays a horizontal row of tag chips
struct TagsRowView: View {
    let tags: [String]

    /// Maximum number of tags to display before showing "+N more"
    private let maxDisplayTags = 3

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        // At accessibility sizes chips are too wide to share a row, so stack them rather than wrap text inside a chip.
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 4))
            : AnyLayout(HStackLayout(spacing: 4))
        layout {
            ForEach(Array(tags.prefix(maxDisplayTags)), id: \.self) { tag in
                TagChipView(tag: tag)
            }

            if tags.count > maxDisplayTags {
                Text("+\(tags.count - maxDisplayTags)")
                    .font(.caption2)
                    .foregroundStyle(.ncSecondary)
            }
        }
    }
}

/// A single tag chip
struct TagChipView: View {
    let tag: String

    var body: some View {
        Text("#\(tag)")
            .font(.caption2)
            .lineLimit(1)
            .foregroundStyle(.blue)
            .padding(.horizontal, 6)
            .padding(.vertical, 2)
            .background(Color.blue.opacity(0.1))
            .clipShape(Capsule())
    }
}

/// View that renders search snippet with highlighted matches
/// Parses HTML <mark> tags and renders them as highlighted text
struct SearchSnippetView: View {
    let snippet: String

    var body: some View {
        Text(attributedSnippet)
            .font(.subheadline)
            .lineLimit(2)
    }

    /// Parse the HTML snippet and create an AttributedString with highlights
    private var attributedSnippet: AttributedString {
        var result = AttributedString()

        // Parse the snippet - it contains <mark>...</mark> tags for highlights
        var remaining = snippet
        while !remaining.isEmpty {
            if let markStart = remaining.range(of: "<mark>") {
                // Add text before the mark
                let prefix = String(remaining[..<markStart.lowerBound])
                if !prefix.isEmpty {
                    var prefixAttr = AttributedString(prefix)
                    prefixAttr.foregroundColor = .secondary
                    result.append(prefixAttr)
                }

                remaining = String(remaining[markStart.upperBound...])

                // Find the closing tag
                if let markEnd = remaining.range(of: "</mark>") {
                    let highlighted = String(remaining[..<markEnd.lowerBound])
                    var highlightAttr = AttributedString(highlighted)
                    highlightAttr.foregroundColor = .primary
                    highlightAttr.backgroundColor = .yellow.opacity(0.3)
                    highlightAttr.font = .subheadline.weight(.medium)
                    result.append(highlightAttr)

                    remaining = String(remaining[markEnd.upperBound...])
                } else {
                    // No closing tag found, add rest as normal text
                    var restAttr = AttributedString(remaining)
                    restAttr.foregroundColor = .secondary
                    result.append(restAttr)
                    break
                }
            } else {
                // No more marks, add remaining text
                var restAttr = AttributedString(remaining)
                restAttr.foregroundColor = .secondary
                result.append(restAttr)
                break
            }
        }

        return result
    }
}

#Preview {
    NavigationStack {
        NoteListView(folder: nil, selectedNote: .constant(nil))
            .environmentObject(AppState())
    }
}
