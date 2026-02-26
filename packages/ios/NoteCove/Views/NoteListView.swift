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
    @State private var searchResults: [Note] = []  // FTS5 search results
    @State private var isSearching = false  // True while search is in progress
    @State private var isLoading = false
    @State private var isRefreshing = false
    @State private var errorMessage: String?
    @State private var observationCancellable: AnyDatabaseCancellable?
    @State private var listRefreshTrigger = UUID()  // Forces List re-render when changed
    @State private var searchTask: _Concurrency.Task<Void, Never>?  // For debouncing search
    @State private var isSearchFocused = false  // Controls search field focus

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
    @State private var deletedTasks: [Task] = []
    @State private var projectsCache: [String: Project] = [:]  // projectId -> Project

    // Tags filtering
    @State private var showingTagsSheet = false

    // Folder path display
    @State private var allFolderInfos: [FolderInfo] = []
    @State private var storageDirectoryNames: [String: String] = [:]  // sdId -> name

    @ObservedObject private var storageManager = StorageDirectoryManager.shared
    @ObservedObject private var syncMonitor = SyncMonitor.shared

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

    init(
        folder: Folder?,
        sdId: String? = nil,
        selectedNote: Binding<Note?>,
        newlyCreatedNoteId: Binding<String?> = .constant(nil),
        tagFilters: Binding<[String: TagFilterState]> = .constant([:])
    ) {
        self.folder = folder
        self.sdId = sdId
        self._selectedNote = selectedNote
        self._newlyCreatedNoteId = newlyCreatedNoteId
        self._tagFilters = tagFilters
    }

    var body: some View {
        let _ = print("[NoteListView] body: isLoading=\(isLoading), errorMessage=\(errorMessage != nil), isInSearchMode=\(isInSearchMode), isSearching=\(isSearching), displayedNotes.count=\(displayedNotes.count)")

        Group {
            if isLoading {
                ProgressView("Loading notes...")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if let error = errorMessage {
                VStack(spacing: 16) {
                    Image(systemName: "exclamationmark.triangle")
                        .font(.largeTitle)
                        .foregroundStyle(.secondary)
                    Text(error)
                        .foregroundStyle(.secondary)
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
                                .foregroundStyle(.tertiary)
                            Text("No results found")
                                .foregroundStyle(.secondary)
                            Text("Try a different search term")
                                .font(.caption)
                                .foregroundStyle(.tertiary)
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
                                        .foregroundStyle(.secondary)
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
                        // Normal view: show notes only
                        ForEach(displayedNotes) { note in
                            NoteRowView(
                                note: note,
                                isSearchResult: isInSearchMode,
                                folderInfos: allFolderInfos,
                                sdNames: storageDirectoryNames
                            )
                            .tag(note)
                            .contextMenu {
                                // Normal context menu
                                Button {
                                    togglePinNote(note)
                                } label: {
                                    Label(note.isPinned ? "Unpin" : "Pin", systemImage: note.isPinned ? "pin.slash" : "pin")
                                }

                                Button {
                                    noteToMove = note
                                    loadAvailableFolders()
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
                        }
                    }
                }
                .id(listRefreshTrigger)  // Force full List re-render when trigger changes
                .listStyle(.plain)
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
                .refreshable {
                    await refreshNotes()
                }
            }
        }
        .onAppear {
            startObservingNotes()
            loadFolderData()
        }
        .onDisappear {
            observationCancellable?.cancel()
            deletedTasksCancellable?.cancel()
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
        .toolbar {
            // Hidden button for Cmd+F keyboard shortcut
            ToolbarItem(placement: .keyboard) {
                Button(action: { isSearchFocused = true }) {
                    EmptyView()
                }
                .keyboardShortcut("f", modifiers: .command)
            }

            ToolbarItem(placement: .primaryAction) {
                HStack(spacing: 12) {
                    // Sync status indicator
                    if syncMonitor.isSyncing {
                        ProgressView()
                            .scaleEffect(0.8)
                    } else if let lastSync = syncMonitor.lastSyncTime {
                        Button(action: { _Concurrency.Task { await refreshNotes() } }) {
                            Image(systemName: "arrow.clockwise")
                                .foregroundStyle(.secondary)
                        }
                        .help("Last synced: \(lastSync.formatted(.relative(presentation: .numeric)))")
                    }

                    // Empty Trash button (only in Recently Deleted view)
                    if isViewingRecentlyDeleted {
                        Button(action: {
                            showingEmptyTrashConfirmation = true
                        }) {
                            Label("Empty Trash", systemImage: "trash.slash")
                        }
                        .disabled(displayedDeletedItems.isEmpty)
                    }

                    // New Note button (hidden in Recently Deleted and Smart Folders)
                    if !isViewingRecentlyDeleted && !isViewingSmartFolder {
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

    /// Perform FTS5 search with debouncing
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
        searchTask = _Concurrency.Task {
            try? await _Concurrency.Task.sleep(nanoseconds: 300_000_000)  // 300ms

            // Check if cancelled
            guard !_Concurrency.Task.isCancelled else { return }

            // Perform FTS5 search
            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else {
                await MainActor.run {
                    isSearching = false
                }
                return
            }

            do {
                let results = try dbManager.searchNotesFullRecords(
                    query: trimmedQuery,
                    folderId: folder?.id,
                    searchDeleted: isViewingRecentlyDeleted
                )

                // Check if cancelled again after database query
                guard !_Concurrency.Task.isCancelled else { return }

                await MainActor.run {
                    searchResults = results.map { Note(from: $0) }
                    isSearching = false
                    print("[NoteListView] FTS5 search for '\(trimmedQuery)': \(results.count) results")
                }
            } catch {
                await MainActor.run {
                    print("[NoteListView] FTS5 search error: \(error)")
                    isSearching = false
                    // On error, fall back to empty results
                    searchResults = []
                }
            }
        }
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
        let observation: ValueObservation<ValueReducers.Fetch<[NoteRecord]>>
        if isViewingRecentlyDeleted {
            // Recently Deleted folder: get all deleted notes
            print("[NoteListView] Observing deleted notes (Recently Deleted)")
            observation = dbManager.observeDeletedNotes()
        } else if let sfId = smartFolderId {
            // Smart folder: execute smart folder query
            print("[NoteListView] Observing smart folder results: \(sfId)")
            observation = dbManager.observeSmartFolderResults(smartFolderId: sfId)
        } else if let folderId = folder?.id {
            // Folder selected: get notes in that folder (non-deleted)
            print("[NoteListView] Observing notes by folder: \(folderId)")
            observation = dbManager.observeNotesByFolder(folderId: folderId)
        } else if let sdId = sdId {
            // SD selected but no folder: get all notes in that SD (non-deleted)
            print("[NoteListView] Observing notes by SD: \(sdId)")
            observation = dbManager.observeNotesBySd(sdId: sdId)
        } else {
            // Neither: get all notes across all SDs (non-deleted)
            print("[NoteListView] Observing all notes")
            observation = dbManager.observeAllNotes()
        }

        observationCancellable = observation.start(
            in: dbManager.pool,
            onError: { error in
                _Concurrency.Task { @MainActor in
                    print("[NoteListView] Database observation error: \(error)")
                    errorMessage = "Could not load notes"
                    isLoading = false
                }
            },
            onChange: { noteRecords in
                _Concurrency.Task { @MainActor in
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
                    // This ensures title/preview updates propagate to the editor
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

        // Also observe deleted tasks when viewing Recently Deleted
        if isViewingRecentlyDeleted {
            startObservingDeletedTasks()
        } else {
            // Cancel task observation when not in Recently Deleted
            deletedTasksCancellable?.cancel()
            deletedTasks = []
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
                _Concurrency.Task { @MainActor in
                    print("[NoteListView] Deleted tasks observation error: \(error)")
                }
            },
            onChange: { taskRecords in
                _Concurrency.Task { @MainActor in
                    let newTasks = taskRecords.map { Task(from: $0) }
                    print("[NoteListView] Deleted tasks observation fired with \(newTasks.count) tasks")
                    self.deletedTasks = newTasks

                    // Load project context for tasks
                    self.loadProjectsForDeletedTasks(newTasks)
                }
            }
        )
    }

    /// Load project data for deleted tasks
    private func loadProjectsForDeletedTasks(_ tasks: [Task]) {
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
        // Check if we have an active storage directory
        guard storageManager.activeDirectory != nil else {
            print("[NoteListView] Cannot create note: no active storage directory")
            return
        }

        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                // Initialize if needed
                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                // Create the new note with the current folder
                let noteId = try await crdtManager.createNewNote(folderId: folder?.id)

                // Create a Note object for the new note
                // Use the specified sdId, or fall back to active directory
                let noteSDId = sdId ?? storageManager.activeDirectory?.id ?? "unknown"
                let newNote = Note(
                    id: noteId,
                    sdId: noteSDId,
                    title: "Untitled",
                    preview: "",
                    folderId: folder?.id,
                    createdAt: Date(),
                    modifiedAt: Date(),
                    isPinned: false
                )

                // Add to the local notes array
                notes.insert(newNote, at: 0)

                // Track as newly created so it opens in edit mode
                newlyCreatedNoteId = noteId

                // Select the new note to open it in the editor
                selectedNote = newNote

                // Notify that notes have changed
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                print("[NoteListView] Created new note: \(noteId)")
            } catch {
                print("[NoteListView] Error creating note: \(error)")
                errorMessage = "Could not create note"
            }
        }
    }

    private func refreshNotes() async {
        // Trigger sync monitor to check for changes
        // Database observation will automatically update UI when changes are detected
        await syncMonitor.triggerSync()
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

        do {
            // Match desktop query logic:
            // - Smart folder → execute smart folder query
            // - Folder selected → filter by folderId only
            // - SD selected (no folder) → filter by sdId only
            // - Neither (All Notes) → all notes
            let noteRecords: [NoteRecord]
            if let sfId = smartFolderId {
                noteRecords = try dbManager.executeSmartFolderQuery(smartFolderId: sfId)
            } else if let folderId = folder?.id {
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

    private func loadAvailableFolders() {
        // Load folders from database (populated by BackgroundSyncService)
        // Per Storage Tenets #8: "The UI should only read from the database"
        guard let activeDir = storageManager.activeDirectory else {
            availableFolders = []
            return
        }

        let sdId = activeDir.id
        let dbManager = DatabaseManager.shared

        guard dbManager.isInitialized else {
            print("[NoteListView] Database not initialized")
            availableFolders = []
            return
        }

        do {
            let folderRecords = try dbManager.fetchFolders(sdId: sdId)
            availableFolders = folderRecords.map { Folder(from: $0) }
            print("[NoteListView] Loaded \(availableFolders.count) folders for move picker")
        } catch {
            print("[NoteListView] Error loading folders: \(error)")
            availableFolders = []
        }
    }

    private func moveNote(_ note: Note, toFolder targetFolderId: String?) {
        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                // Move the note
                try crdtManager.moveNoteToFolder(noteId: note.id, folderId: targetFolderId)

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
        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                try await crdtManager.togglePinNote(noteId: note.id, sdId: note.sdId)

                print("[NoteListView] Toggled pin for note \(note.id)")
            } catch {
                print("[NoteListView] Error toggling pin: \(error)")
                errorMessage = "Could not toggle pin"
            }
        }
    }

    // MARK: - Delete/Restore Operations

    private func deleteNote(_ note: Note) {
        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                // Soft delete the note
                try await crdtManager.deleteNote(noteId: note.id, sdId: note.sdId)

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
        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                // Restore the note
                try await crdtManager.restoreNote(noteId: note.id, sdId: note.sdId)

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
        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                // Permanently delete the note
                try crdtManager.permanentlyDeleteNote(noteId: note.id, sdId: note.sdId)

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

    private func restoreTask(_ task: Task) {
        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                // Restore the task
                try await crdtManager.restoreTask(taskId: task.id, sdId: task.sdId)

                print("[NoteListView] Restored task \(task.id)")

                // Refresh the notes list
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
            } catch {
                print("[NoteListView] Error restoring task: \(error)")
                errorMessage = "Could not restore task"
            }
        }
    }

    private func permanentlyDeleteTask(_ task: Task) {
        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                // Permanently delete the task
                try crdtManager.permanentlyDeleteTask(taskId: task.id, sdId: task.sdId)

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
        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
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
                        try crdtManager.permanentlyDeleteNote(noteId: note.id, sdId: note.sdId)
                        notesDeleted += 1
                    case .task(let task, _):
                        try crdtManager.permanentlyDeleteTask(taskId: task.id, sdId: task.sdId)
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
        _Concurrency.Task { @MainActor in
            #if DEBUG
            let tTotal = CFAbsoluteTimeGetCurrent()
            #endif
            do {
                let crdtManager = CRDTManager.shared

                #if DEBUG
                let tInit = CFAbsoluteTimeGetCurrent()
                #endif
                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }
                #if DEBUG
                let initMs = (CFAbsoluteTimeGetCurrent() - tInit) * 1000
                #endif

                // Get all storage directories from StorageDirectoryManager
                let storageDirs = storageManager.registeredDirectories
                storageDirectoryNames = Dictionary(uniqueKeysWithValues: storageDirs.map { ($0.id, $0.name) })

                // Load folders from all SDs
                #if DEBUG
                let tFolders = CFAbsoluteTimeGetCurrent()
                #endif
                var allFolders: [FolderInfo] = []
                for sd in storageDirs {
                    _ = try crdtManager.loadFolderTreeState(sdId: sd.id)
                    let folders = try crdtManager.getVisibleFolders(sdId: sd.id)
                    allFolders.append(contentsOf: folders)
                    crdtManager.closeFolderTree(sdId: sd.id)
                }
                #if DEBUG
                let foldersMs = (CFAbsoluteTimeGetCurrent() - tFolders) * 1000
                #endif

                allFolderInfos = allFolders

                #if DEBUG
                let totalMs = (CFAbsoluteTimeGetCurrent() - tTotal) * 1000
                NSLog("[Startup] loadFolderData: crdtInit=%.1fms, folderTreeLoad=%.1fms, total=%.1fms (%d SDs, %d folders)",
                      initMs, foldersMs, totalMs, storageDirs.count, allFolders.count)
                #endif
            } catch {
                print("[NoteListView] Error loading folder data: \(error)")
            }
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
                    Label("All Notes", systemImage: "tray.full")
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
                    .foregroundStyle(.secondary)
                    .lineLimit(1)
            }

            // Show search snippet with highlighting, or regular preview
            if isSearchResult, let snippet = note.searchSnippet {
                SearchSnippetView(snippet: snippet)
            } else {
                Text(note.preview)
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
                    .lineLimit(2)
            }

            // Show tags if present
            if !note.tags.isEmpty {
                TagsRowView(tags: note.tags)
            }

            Text(note.modifiedAt, style: .relative)
                .font(.caption)
                .foregroundStyle(.tertiary)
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

    var body: some View {
        HStack(spacing: 4) {
            ForEach(Array(tags.prefix(maxDisplayTags)), id: \.self) { tag in
                TagChipView(tag: tag)
            }

            if tags.count > maxDisplayTags {
                Text("+\(tags.count - maxDisplayTags)")
                    .font(.caption2)
                    .foregroundStyle(.secondary)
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
    }
}
