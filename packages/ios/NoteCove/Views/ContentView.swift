import SwiftUI

/// Wraps task + project for task link navigation (avoids Swift `Task` name conflict)
struct TaskLinkDestination: Identifiable {
    let id: String
    let task: NCTask
    let project: Project
}

/// Main content view with three-column navigation
struct ContentView: View {
    @EnvironmentObject var appState: AppState
    @EnvironmentObject var storageManager: StorageDirectoryManager
    @StateObject private var syncService = BackgroundSyncService.shared
    @State private var selectedFolder: Folder?
    @State private var selectedSdId: String?  // nil = All Notes (all SDs)
    @State private var selectedNote: Note?
    @State private var newlyCreatedNoteId: String?
    @State private var navState = ContentNavigationState()
    @State private var taskDetailPath = NavigationPath()
    @State private var columnVisibility: NavigationSplitViewVisibility = .all
    @State private var showingDebug = false
    @State private var showingSettings = false
    @State private var debugTapCount = 0
    @State private var needsInitialSync = true
    @State private var showingSyncProgress = false
    @State private var showingInitialSyncFailure = false
    @State private var pendingHeadingId: String?  // Heading to scroll to after navigation
    @State private var tagFilters: [String: TagFilterState] = [:]  // Tag filtering state
    @State private var isEditorMaximized = false  // Maximize editor state (not persisted)
    @State private var isProjectMaximized = false  // Maximize project task list state (not persisted)
    @State private var taskLinkDestination: TaskLinkDestination?  // Task to show when a task link is tapped
    @State private var quickAddProject: Project?  // Project to use when new-task deep link opens CreateTaskView
    @State private var showingQuickAddTask = false  // Controls the quick-add task sheet

    // Test-only: direct navigation to first project's TaskListView (--navigate-to-projects)
    @State private var testNavProject: Project?
    private let isNavigateToProjectsMode = CommandLine.arguments.contains("--navigate-to-projects")

    var body: some View {
        Group {
            if appState.needsLegalAcceptance && appState.hasCompletedOnboarding {
                // Show standalone legal acceptance screen (existing user, terms version changed)
                // Fresh installs go through OnboardingView which has its own legal step
                StandaloneLegalAcceptanceView()
            } else if !appState.hasCompletedOnboarding {
                OnboardingView()
            } else if !storageManager.hasAccess && !storageManager.hasStorageDirectories &&
                      !CommandLine.arguments.contains("--create-test-data") {
                // No storage directories configured - show onboarding/error UI
                // Skip this check in test mode (test data setup happens async)
                accessErrorView
            } else if isNavigateToProjectsMode {
                testNavigationView
            } else {
                // A plain stack: NavigationSplitView ignores a top safeAreaInset and draws its bars over it
                VStack(spacing: 0) {
                    EncryptedSDBanners()
                    mainNavigationView
                }
                    .overlay {
                        if showingSyncProgress {
                            SyncProgressView(syncService: syncService) {
                                // User clicked "Continue in background"
                                showingSyncProgress = false
                            }
                            .background(Color(.systemBackground))
                        }
                    }
            }
        }
        .onChange(of: storageManager.hasAccess) { _, hasAccess in
            // Only start sync after onboarding completes, otherwise fullSync
            // blocks the main actor (~190ms per note) making onboarding UI laggy
            if hasAccess && needsInitialSync && appState.hasCompletedOnboarding {
                startInitialSync()
            }
        }
        .onChange(of: appState.hasCompletedOnboarding) { _, completed in
            if completed && storageManager.hasAccess && needsInitialSync {
                startInitialSync()
            }
        }
        .onAppear {
            // Start initial sync if we have access and onboarding is done
            if storageManager.hasAccess && needsInitialSync && appState.hasCompletedOnboarding {
                startInitialSync()
            }
            // Process any pending shares — but only if storage is already accessible.
            // Calling this during startup (before restoreAccess() completes) would trigger
            // ensureAccessForIntents() → a second restoreAccess() → duplicate SD registration.
            // The handleScenePhaseChange(.active) path handles the case where storage
            // becomes available after onAppear.
            if storageManager.hasAccess {
                Task { await processIncomingShare() }
            }
        }
        .alert("Sync Didn't Finish", isPresented: $showingInitialSyncFailure) {
            Button("OK", role: .cancel) {}
        } message: {
            Text("NoteCove couldn't finish loading your notes. Notes that were already loaded are available. Restart the app to try again.")
        }
    }

    private func startInitialSync() {
        NSLog("🚀 [ContentView] startInitialSync called")
        needsInitialSync = false

        // Check if database has any item records (notes or tasks) from a previous session.
        // Cold start only if both are empty (per ADR/storage/startup-sync-strategy.md).
        let dbManager = DatabaseManager.shared
        let coldStart = (try? dbManager.isColdStart()) ?? true
        NSLog("💾 [ContentView] Cold start check: isColdStart=%@", coldStart ? "true" : "false")
        if coldStart {
            // Database is empty - show sync progress
            NSLog("📊 [ContentView] Showing sync progress UI")
            showingSyncProgress = true
            // NoteListView is alive behind the overlay and has been receiving GRDB updates as
            // notes were inserted, so it is always safe to dismiss. Pending iCloud downloads
            // sync in the background.
            Task {
                if await InitialSyncOverlay.run(
                    sync: { try await syncService.fullSync() },
                    dismiss: { showingSyncProgress = false }) != nil {
                    showingInitialSyncFailure = true
                }
            }
        } else {
            // Database has items - incremental sync only (warm start)
            NSLog("🔄 [ContentView] Starting incremental sync (warm start)")
            Task {
                do {
                    try await syncService.incrementalSync()
                    NSLog("✅ [ContentView] Incremental sync complete")
                } catch {
                    NSLog("❌ [ContentView] Incremental sync failed: %@", error.localizedDescription)
                    print("[ContentView] Incremental sync failed: \(error)")
                }
            }
        }
    }

    // MARK: - Test Navigation View (--navigate-to-projects)

    /// Standalone view used only in XCUITest mode with --navigate-to-projects.
    /// Bypasses NavigationSplitView and shows TaskListView for the first project.
    @ViewBuilder private var testNavigationView: some View {
        if let project = testNavProject {
            NavigationStack {
                TaskListView(project: project, isProjectMaximized: .constant(false))
            }
        } else {
            ProgressView("Setting up test data...")
                .onAppear { pollForTestProject() }
        }
    }

    /// Poll the DB every 0.5s until the first project appears (created by TestDataSetup).
    private func pollForTestProject() {
        Task {
            while testNavProject == nil {
                try? await Task.sleep(nanoseconds: 500_000_000)
                guard let sdId = StorageDirectoryManager.shared.activeDirectory?.id,
                      let records = try? DatabaseManager.shared.getProjects(sdId: sdId),
                      let record = records.first else { continue }
                var project = Project(from: record)
                if let states = try? DatabaseManager.shared.getProjectStates(projectId: project.id) {
                    project.states = states
                }
                if let types = try? DatabaseManager.shared.getProjectTypes(projectId: project.id) {
                    project.types = types
                }
                await MainActor.run { testNavProject = project }
            }
        }
    }

    // MARK: - Main Navigation View

    private var mainNavigationView: some View {
        NavigationSplitView(columnVisibility: Binding(
            get: {
                if isEditorMaximized { return .detailOnly }
                if isProjectMaximized && navState.isShowingProjects { return .detailOnly }
                return columnVisibility
            },
            set: { newValue in
                // Only update columnVisibility when no maximize is active for the current mode
                if !isEditorMaximized && !(isProjectMaximized && navState.isShowingProjects) {
                    columnVisibility = newValue
                }
            }
        )) {
            // Sidebar: Folder tree
            FolderTreeView(
                selectedFolder: $selectedFolder,
                selectedSdId: $selectedSdId,
                tagFilters: $tagFilters,
                isShowingProjects: $navState.isShowingProjects,
                selectedProjectSdId: $navState.selectedProjectSdId
            ) {
                // On iPhone only, programmatically navigate to content column when folder selected
                if UIDevice.current.userInterfaceIdiom == .phone {
                    columnVisibility = .doubleColumn
                }
            }
            .navigationTitle("Folders")
            .toolbar {
                ToolbarItem(placement: .bottomBar) {
                    HStack {
                        // Settings button
                        Button(action: { showingSettings = true }) {
                            Image(systemName: "gearshape")
                        }
                        .accessibilityLabel("Settings")
                        .accessibilityHint("Double tap to open app settings")

                        Spacer()

                        // Hidden debug access: tap 5 times to reveal
                        Button(action: handleDebugTap) {
                            Image(systemName: "ant")
                                .foregroundStyle(.ncTertiary)
                        }
                        .accessibilityLabel("Debug")
                        .accessibilityHint("Tap five times to open debug panel")
                    }
                }
            }
        } content: {
            // Middle column: Note list or Project list depending on navigation mode
            if navState.isShowingProjects {
                ProjectListView(
                    sdId: navState.selectedProjectSdId,
                    selectedProject: $navState.selectedProject
                )
            } else {
                NoteListView(
                    folder: selectedFolder,
                    sdId: selectedSdId,
                    selectedNote: $selectedNote,
                    newlyCreatedNoteId: $newlyCreatedNoteId,
                    tagFilters: $tagFilters,
                    onTaskTapped: { task, project in
                        navigateToTask(id: task.id)
                    }
                )
                .navigationTitle(navigationTitle)
            }
        } detail: {
            if navState.isShowingProjects {
                // Projects mode: TaskListView needs its own NavigationStack so its
                // internal NavigationLinks (for TaskDetailView) have a stack to push onto.
                NavigationStack(path: $taskDetailPath) {
                    if let project = navState.selectedProject {
                        // .id(project.id) forces SwiftUI to destroy and recreate TaskListView
                        // whenever the selected project changes, keeping @State project and
                        // projectId in sync so refreshProject() always fetches the right data.
                        TaskListView(
                            project: project,
                            isProjectMaximized: $isProjectMaximized,
                            onNoteLinkClicked: { noteId, headingId in
                                taskDetailPath = NavigationPath()
                                navState.exitProjects()
                                navigateToNote(id: noteId, headingId: headingId)
                            },
                            onTaskLinkClicked: { taskId in
                                navigateToTask(id: taskId)
                            },
                            onFolderLinkClicked: { folderId in
                                taskDetailPath = NavigationPath()
                                navState.exitProjects()
                                navigateToFolder(id: folderId)
                            }
                        )
                        .id(project.id)
                    } else {
                        noProjectSelectedView
                    }
                }
                .onChange(of: navState.selectedProject?.id) { _, _ in
                    taskDetailPath = NavigationPath()
                    isProjectMaximized = false
                }
            } else {
                // Notes mode: show note editor
                if let note = selectedNote {
                    NoteEditorView(
                        note: note,
                        startInEditMode: note.id == newlyCreatedNoteId,
                        pendingHeadingId: pendingHeadingId,
                        isMaximized: $isEditorMaximized,
                        onNoteLinkClicked: { linkedNoteId, headingId in
                            navigateToNote(id: linkedNoteId, headingId: headingId)
                        },
                        onTaskLinkClicked: { taskId in
                            navigateToTask(id: taskId)
                        },
                        onFolderLinkClicked: { folderId in
                            navigateToFolder(id: folderId)
                        }
                    )
                    .id(note.id)  // Force SwiftUI to reset @State when note changes
                    .onChange(of: note.id) { _, newNoteId in
                        // Clear newlyCreatedNoteId when navigating to a DIFFERENT note
                        // Don't clear if we're navigating TO the newly created note
                        if newlyCreatedNoteId != nil && newlyCreatedNoteId != newNoteId {
                            newlyCreatedNoteId = nil
                        }
                        // Clear pendingHeadingId after note changes
                        // (it will have been used during the previous navigation)
                        DispatchQueue.main.asyncAfter(deadline: .now() + 0.5) {
                            pendingHeadingId = nil
                        }
                    }
                    .onAppear {
                        // Clear newlyCreatedNoteId after editor has had time to load and activate
                        // 2 seconds is enough for the editor to initialize and enter edit mode
                        if newlyCreatedNoteId != nil {
                            DispatchQueue.main.asyncAfter(deadline: .now() + 2.0) {
                                newlyCreatedNoteId = nil
                            }
                        }
                    }
                } else {
                    noNoteSelectedView
                }
            }
        }
        .navigationSplitViewStyle(.balanced)
        .onChange(of: selectedNote?.id) { _, _ in
            isEditorMaximized = false
        }
        .onChange(of: appState.pendingDeepLink) { _, destination in
            guard let destination else { return }
            appState.pendingDeepLink = nil
            switch destination {
            case .note(let id):
                navState.exitProjectsForNavigation()
                navigateToNote(id: id)
            case .task(let id):
                navigateToTask(id: id)
            case .newTask(let projectId):
                navigateToNewTask(projectId: projectId)
            case .smartFolder(let sfId):
                navState.exitProjectsForNavigation()
                navigateToSmartFolder(id: sfId)
            case .folder(let id, _):
                navState.exitProjectsForNavigation()
                navigateToFolder(id: id)
            case .newNote(let folderId):
                navigateToNewNote(folderId: folderId)
            case .incomingShare:
                Task {
                    await processIncomingShare()
                }
            }
        }
        .sheet(isPresented: $showingSettings) {
            SettingsView()
        }
        .sheet(isPresented: $showingDebug) {
            DebugView()
        }
        .sheet(isPresented: $showingQuickAddTask) {
            if let project = quickAddProject {
                CreateTaskView(project: project) { _ in
                    showingQuickAddTask = false
                }
            }
        }
        .sheet(item: $taskLinkDestination) { destination in
            NavigationStack {
                TaskDetailView(
                    task: destination.task,
                    project: destination.project,
                    onNoteLinkClicked: { noteId, headingId in
                        taskLinkDestination = nil
                        navigateToNote(id: noteId, headingId: headingId)
                    },
                    onTaskLinkClicked: { taskId in
                        navigateToTask(id: taskId)
                    },
                    onFolderLinkClicked: { folderId in
                        taskLinkDestination = nil
                        navigateToFolder(id: folderId)
                    }
                )
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Done") {
                            taskLinkDestination = nil
                        }
                        .accessibilityLabel("Done")
                        .accessibilityHint("Double tap to dismiss the task detail")
                    }
                }
            }
        }
    }

    /// Navigation title based on current selection
    private var navigationTitle: String {
        print("[ContentView] Computing navigationTitle: selectedFolder=\(selectedFolder?.name ?? "nil"), selectedFolder.id=\(selectedFolder?.id ?? "nil"), selectedSdId=\(selectedSdId ?? "nil")")

        if let folder = selectedFolder {
            // Check if this is the Recently Deleted folder
            let bridge = SharedUtilitiesBridge.shared
            let isRecentlyDeleted = bridge.isRecentlyDeletedFolder(folderId: folder.id)
            let isSmartFolder = folder.id.hasPrefix("smart-folder:")
            print("[ContentView] selectedFolder exists: id=\(folder.id), name=\(folder.name), isRecentlyDeleted=\(isRecentlyDeleted), isSmartFolder=\(isSmartFolder)")

            if isRecentlyDeleted {
                return "Recently Deleted"
            }
            return folder.name
        } else if let sdId = selectedSdId,
                  let sd = storageManager.getDirectory(id: sdId) {
            print("[ContentView] No folder, using SD: \(sd.name)")
            return sd.name
        } else {
            print("[ContentView] No folder and no SD, using 'All Notes and Tasks'")
            return "All Notes and Tasks"
        }
    }

    private func handleDebugTap() {
        debugTapCount += 1
        if debugTapCount >= 5 {
            debugTapCount = 0
            showingDebug = true
        }

        // Reset tap count after 2 seconds of inactivity
        DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
            if debugTapCount > 0 && debugTapCount < 5 {
                debugTapCount = 0
            }
        }
    }

    /// Navigate to a note by ID (for inter-note links)
    /// - Parameters:
    ///   - id: The note ID to navigate to
    ///   - headingId: Optional heading ID to scroll to after loading
    private func navigateToNote(id: String, headingId: String? = nil) {
        print("[ContentView] Navigating to note: \(id), heading: \(headingId ?? "nil")")

        // Store pending heading for scroll after navigation
        pendingHeadingId = headingId

        // Look up the note from the database
        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else {
            print("[ContentView] Database not initialized, cannot navigate")
            return
        }

        do {
            if let noteRecord = try dbManager.fetchNote(id: id) {
                // Convert to Note and select it
                let note = Note(from: noteRecord)
                selectedNote = note

                // Update selected folder if note is in a different folder
                if let folderId = note.folderId {
                    if selectedFolder?.id != folderId {
                        // Could optionally update selectedFolder here
                        // For now, just navigate to the note
                    }
                }

                print("[ContentView] Successfully navigated to note: \(note.title)")
            } else {
                print("[ContentView] Note not found: \(id)")
            }
        } catch {
            print("[ContentView] Error navigating to note: \(error)")
        }
    }

    /// Navigate to a task by its ID (opens TaskDetailView as a sheet)
    private func navigateToTask(id: String) {
        print("[ContentView] Navigating to task: \(id)")

        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else {
            print("[ContentView] Database not initialized, cannot navigate to task")
            return
        }

        do {
            guard let taskRecord = try dbManager.getTask(id: id) else {
                print("[ContentView] Task not found: \(id)")
                return
            }
            guard let project = try dbManager.getFullProject(id: taskRecord.projectId) else {
                print("[ContentView] Project not found for task: \(taskRecord.projectId)")
                return
            }

            let task = NCTask(from: taskRecord)
            taskLinkDestination = TaskLinkDestination(id: task.id, task: task, project: project)
            print("[ContentView] Successfully opening task: \(taskRecord.title)")
        } catch {
            print("[ContentView] Error navigating to task: \(error)")
        }
    }

    /// Navigate to a folder by its ID (selects the folder in the sidebar)
    private func navigateToFolder(id: String) {
        print("[ContentView] Navigating to folder: \(id)")

        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else {
            print("[ContentView] Database not initialized, cannot navigate to folder")
            return
        }

        do {
            guard let folderRecord = try dbManager.fetchFolder(id: id) else {
                print("[ContentView] Folder not found: \(id)")
                return
            }
            let folder = Folder(from: folderRecord)
            selectedFolder = folder
            print("[ContentView] Successfully navigated to folder: \(folderRecord.name)")
        } catch {
            print("[ContentView] Error navigating to folder: \(error)")
        }
    }

    /// Open the new task creation form, optionally pre-selecting a project by ID.
    /// Falls back to the first available project if no projectId is provided or the project is not found.
    /// Silently does nothing if no projects exist.
    private func navigateToNewTask(projectId: String?) {
        print("[ContentView] navigateToNewTask projectId=\(projectId ?? "nil")")

        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else {
            print("[ContentView] Database not initialized, cannot open new task form")
            return
        }

        do {
            let project: Project?
            if let pid = projectId {
                project = try dbManager.getFullProject(id: pid)
            } else {
                project = nil
            }

            // Fall back to the first available project if the requested one wasn't found
            let resolved: Project?
            if let p = project {
                resolved = p
            } else {
                guard let activeSD = StorageDirectoryManager.shared.activeDirectory else {
                    print("[ContentView] No active SD, cannot resolve project for new task")
                    return
                }
                let records = try dbManager.getProjects(sdId: activeSD.id)
                if let first = records.first {
                    resolved = try dbManager.getFullProject(id: first.id)
                } else {
                    resolved = nil
                }
            }

            guard let finalProject = resolved else {
                print("[ContentView] No project available for new task form")
                return
            }

            quickAddProject = finalProject
            showingQuickAddTask = true
            print("[ContentView] Opening quick-add task form for project: \(finalProject.name)")
        } catch {
            print("[ContentView] Error resolving project for new task: \(error)")
        }
    }

    private func navigateToNewNote(folderId: String?) {
        NSLog("[ContentView] navigateToNewNote folderId=%@", folderId ?? "nil")
        navState.exitProjectsForNavigation()
        appState.pendingNewNoteRequest = NewNoteRequest(folderId: folderId)
        NSLog("[ContentView] navigateToNewNote: pendingNewNoteRequest set id=%@", appState.pendingNewNoteRequest?.id.uuidString ?? "nil")
    }

    /// Processes the next pending incoming share and navigates to the created note.
    private func processIncomingShare() async {
        let handler = IncomingShareHandler(intentService: IntentService.shared)
        do {
            if let noteId = try await handler.processAll() {
                appState.pendingDeepLink = .note(id: noteId)
            }
        } catch {
            NSLog("[ContentView] processIncomingShare error: %@", error.localizedDescription)
        }
    }

    private func navigateToSmartFolder(id: String) {
        print("[ContentView] Navigating to smart folder: \(id)")

        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else {
            print("[ContentView] Database not initialized, cannot navigate to smart folder")
            return
        }

        do {
            guard let record = try dbManager.fetchSmartFolder(id: id) else {
                print("[ContentView] Smart folder not found: \(id)")
                return
            }
            selectedFolder = Folder(
                id: "smart-folder:\(record.id)",
                sdId: record.sdId,
                name: record.name,
                parentId: nil,
                order: 0
            )
            print("[ContentView] Successfully navigated to smart folder: \(record.name)")
        } catch {
            print("[ContentView] Error navigating to smart folder: \(error)")
        }
    }

    // MARK: - Error Views

    private var accessErrorView: some View {
        VStack(spacing: 24) {
            Image(systemName: errorIcon)
                .font(.system(size: 60))
                .foregroundStyle(errorColor)
                .accessibilityLabel(errorTitle)
                .accessibilityHidden(false)

            Text(errorTitle)
                .font(.title2)
                .fontWeight(.semibold)

            if let error = storageManager.accessError {
                VStack(spacing: 8) {
                    Text(error.errorDescription ?? "Unknown error")
                        .foregroundStyle(.ncSecondary)
                        .multilineTextAlignment(.center)

                    if let suggestion = error.recoverySuggestion {
                        Text(suggestion)
                            .font(.callout)
                            .foregroundStyle(.ncTertiary)
                            .multilineTextAlignment(.center)
                    }
                }
                .padding(.horizontal)
            }

            Button("Select Folder Again") {
                appState.resetOnboarding()
            }
            .glassButton(prominent: true)
            .accessibilityLabel("Select folder again")
            .accessibilityHint("Double tap to restart the folder selection process")
        }
        .padding()
    }

    private var errorIcon: String {
        guard let error = storageManager.accessError else {
            return "folder.badge.questionmark"
        }

        switch error {
        case .bookmarkStale:
            return "clock.badge.exclamationmark"
        case .accessDenied, .notAccessible:
            return "lock.shield"
        case .iCloudNotConfigured:
            return "icloud.slash"
        case .folderNotFound:
            return "folder.badge.minus"
        default:
            return "folder.badge.questionmark"
        }
    }

    private var errorColor: Color {
        guard let error = storageManager.accessError else {
            return .orange
        }

        switch error {
        case .bookmarkStale, .accessDenied, .notAccessible:
            return .orange
        case .iCloudNotConfigured:
            return .blue
        default:
            return .red
        }
    }

    private var errorTitle: String {
        guard let error = storageManager.accessError else {
            return "Storage Access Required"
        }

        switch error {
        case .bookmarkStale:
            return "Access Expired"
        case .accessDenied, .notAccessible:
            return "Access Denied"
        case .iCloudNotConfigured:
            return "iCloud Not Set Up"
        case .folderNotFound:
            return "Folder Not Found"
        default:
            return "Storage Access Required"
        }
    }

    private var noNoteSelectedView: some View {
        VStack(spacing: 16) {
            Image(systemName: "doc.text")
                .font(.system(size: 48))
                .foregroundStyle(.ncSecondary)
                .accessibilityHidden(true)

            Text("Select a note")
                .font(.title3)
                .foregroundStyle(.ncSecondary)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("No note selected. Select a note from the list.")
    }

    private var noProjectSelectedView: some View {
        VStack(spacing: 16) {
            Image(systemName: "folder.badge.gearshape")
                .font(.system(size: 48))
                .foregroundStyle(.ncSecondary)
                .accessibilityHidden(true)

            Text("Select a project")
                .font(.title3)
                .foregroundStyle(.ncSecondary)
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("No project selected. Select a project from the list.")
    }
}

#Preview {
    ContentView()
        .environmentObject(AppState())
        .environmentObject(StorageDirectoryManager.shared)
}
