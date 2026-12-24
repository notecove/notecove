import SwiftUI
import Combine
import GRDB

/// List of projects for a storage directory (or all SDs when sdId is nil)
struct ProjectListView: View {
    let sdId: String?  // nil = all SDs
    @Binding var selectedProject: Project?
    @State private var projects: [Project] = []
    @State private var isLoading = false
    @State private var errorMessage: String?
    @State private var observationCancellable: AnyDatabaseCancellable?
    @State private var showingCreateProject = false
    @State private var showArchived = false
    @State private var projectToPurge: Project?
    @State private var purgeTaskCount: Int = 0
    @State private var showingPurgeConfirmation = false
    @State private var isPurging = false
    // Local list selection drives compact-mode navigation (content → detail column on iPhone).
    // Without this, tapping a project row on iPhone sets selectedProject but the
    // NavigationSplitView never pushes to the detail column.
    @State private var listSelection: String?

    @ObservedObject private var dbManager = DatabaseManager.shared
    @ObservedObject private var storageManager = StorageDirectoryManager.shared

    var body: some View {
        Group {
            if isLoading {
                ProgressView("Loading projects...")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if let error = errorMessage {
                VStack(spacing: 16) {
                    Image(systemName: "exclamationmark.triangle")
                        .font(.largeTitle)
                        .foregroundStyle(.ncSecondary)
                    Text(error)
                        .foregroundStyle(.ncSecondary)
                    Button("Retry") {
                        startObservingProjects()
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if projects.isEmpty {
                VStack(spacing: 16) {
                    Image(systemName: "folder.badge.gearshape")
                        .font(.largeTitle)
                        .foregroundStyle(.ncSecondary)
                    Text("No Projects")
                        .font(.title2)
                        .foregroundStyle(.ncSecondary)
                    Text("Create a project to start tracking tasks")
                        .font(.subheadline)
                        .foregroundStyle(.ncTertiary)
                        .multilineTextAlignment(.center)

                    Button {
                        showingCreateProject = true
                    } label: {
                        Label("Create Project", systemImage: "plus")
                    }
                    .buttonStyle(.borderedProminent)
                    .padding(.top, 8)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                List(projects, selection: $listSelection) { project in
                    if project.deleted {
                        // Archived project row — no navigation, just restore action
                        HStack {
                            ProjectRowView(project: project)
                                .opacity(0.5)

                            Spacer()

                            Text("Archived")
                                .font(.caption)
                                .foregroundStyle(.orange)
                                .padding(.horizontal, 6)
                                .padding(.vertical, 2)
                                .background(.orange.opacity(0.15))
                                .cornerRadius(4)
                        }
                        .accessibilityLabel("\(project.name), Archived")
                        .accessibilityIdentifier("ArchivedProjectCell_\(project.id)")
                        .swipeActions(edge: .trailing) {
                            Button(role: .destructive) {
                                preparePurge(project)
                            } label: {
                                Label("Purge", systemImage: "trash.fill")
                            }
                            .tint(.red)
                            .accessibilityIdentifier("PurgeButton_\(project.id)")

                            Button {
                                restoreProject(project)
                            } label: {
                                Label("Restore", systemImage: "arrow.uturn.backward")
                            }
                            .tint(.green)
                        }
                    } else {
                        Button {
                            selectedProject = project
                            listSelection = project.id
                        } label: {
                            ProjectRowView(project: project)
                        }
                        .buttonStyle(.plain)
                        .tag(project.id)
                        .listRowBackground(
                            selectedProject?.id == project.id
                                ? Color.accentColor.opacity(0.15)
                                : Color.clear
                        )
                        .accessibilityLabel(project.name)
                        .accessibilityIdentifier("ProjectCell_\(project.id)")
                        .swipeActions(edge: .trailing) {
                            NavigationLink(destination: ProjectDetailView(project: project)) {
                                Label("Settings", systemImage: "gear")
                            }
                            .tint(.blue)
                        }
                    }
                }
            }
        }
        .navigationTitle("Projects")
        .toolbar {
            ToolbarItem(placement: .primaryAction) {
                HStack(spacing: 12) {
                    Button {
                        showArchived.toggle()
                        startObservingProjects()
                    } label: {
                        Image(systemName: showArchived ? "archivebox.fill" : "archivebox")
                    }
                    .accessibilityLabel(showArchived ? "Hide Archived" : "Show Archived")
                    .accessibilityIdentifier("ShowArchivedToggle")

                    Button {
                        showingCreateProject = true
                    } label: {
                        Image(systemName: "plus")
                    }
                    .accessibilityLabel("Create Project")
                    .accessibilityHint("Create a new project")
                }
            }
        }
        .sheet(isPresented: $showingCreateProject) {
            let effectiveSdId = sdId ?? storageManager.activeDirectory?.id
                ?? storageManager.registeredDirectories.first?.id ?? ""
            CreateProjectView(
                sdId: effectiveSdId,
                onCreated: { projectId in
                    NSLog("[ProjectListView] Project created: \(projectId)")
                    showingCreateProject = false
                },
                onCancel: {
                    showingCreateProject = false
                }
            )
        }
        .alert("Purge Project", isPresented: $showingPurgeConfirmation) {
            Button("Cancel", role: .cancel) {
                projectToPurge = nil
            }
            Button("Purge", role: .destructive) {
                if let project = projectToPurge {
                    executePurge(project)
                }
            }
            .accessibilityIdentifier("ConfirmPurgeButton")
        } message: {
            if let project = projectToPurge {
                Text("Permanently delete \"\(project.name)\" and \(purgeTaskCount) task\(purgeTaskCount == 1 ? "" : "s")? This cannot be undone.")
            }
        }
        .onAppear {
            NSLog("[ProjectListView] onAppear for SD: \(sdId)")
            startObservingProjects()
        }
        .onDisappear {
            NSLog("[ProjectListView] onDisappear")
            observationCancellable?.cancel()
        }
        // Sync list selection → selectedProject binding so compact-mode navigation push works.
        .onChange(of: listSelection) { _, newId in
            if let id = newId {
                selectedProject = projects.first { $0.id == id }
            }
        }
        // Sync selectedProject → list selection (e.g. when set externally or cleared).
        .onChange(of: selectedProject?.id) { _, newId in
            listSelection = newId
        }
    }

    private func logToFile(_ message: String) {
        let logFile = URL(fileURLWithPath: "/tmp/project-list-view.log")
        let timestamped = "\(Date()): \(message)\n"
        if FileManager.default.fileExists(atPath: logFile.path) {
            if let handle = try? FileHandle(forWritingTo: logFile) {
                handle.seekToEndOfFile()
                if let data = timestamped.data(using: .utf8) {
                    handle.write(data)
                }
                handle.closeFile()
            }
        } else {
            try? timestamped.write(to: logFile, atomically: true, encoding: .utf8)
        }
    }

    private func preparePurge(_ project: Project) {
        do {
            let taskIds = try DatabaseManager.shared.getTaskIdsForProject(projectId: project.id)
            purgeTaskCount = taskIds.count
            projectToPurge = project
            showingPurgeConfirmation = true
        } catch {
            NSLog("[ProjectListView] Error getting task count for purge: \(error)")
            errorMessage = "Failed to prepare purge: \(error.localizedDescription)"
        }
    }

    private func executePurge(_ project: Project) {
        guard !isPurging else { return }
        isPurging = true
        Task { @MainActor in
            do {
                let deletedCount = try await ProjectDataBridge.shared.purgeProject(sdId: project.sdId, projectId: project.id)
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
                Task.detached { try? await BackgroundSyncService.shared.fullSync() }
                NSLog("[ProjectListView] Purged project: \(project.name), deleted \(deletedCount) tasks")
            } catch {
                NSLog("[ProjectListView] Error purging project: \(error)")
                errorMessage = "Failed to purge project: \(error.localizedDescription)"
            }
            projectToPurge = nil
            isPurging = false
        }
    }

    private func restoreProject(_ project: Project) {
        Task { @MainActor in
            do {
                try await ProjectDataBridge.shared.restoreProject(sdId: project.sdId, projectId: project.id)
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
                Task.detached { try? await BackgroundSyncService.shared.fullSync() }
                NSLog("[ProjectListView] Restored project: \(project.name)")
            } catch {
                NSLog("[ProjectListView] Error restoring project: \(error)")
                errorMessage = "Failed to restore project: \(error.localizedDescription)"
            }
        }
    }

    private func startObservingProjects() {
        isLoading = true
        errorMessage = nil
        observationCancellable?.cancel()

        logToFile("[ProjectListView] Starting to observe projects for SD: \(sdId)")
        NSLog("[ProjectListView] Starting to observe projects for SD: \(sdId)")

        let observation: ValueObservation<ValueReducers.Fetch<[ProjectRecord]>>
        if let sdId = sdId {
            observation = dbManager.observeProjects(sdId: sdId, includeDeleted: showArchived)
        } else {
            observation = dbManager.observeAllProjects(includeDeleted: showArchived)
        }
        observationCancellable = observation.start(
            in: dbManager.pool,
            onError: { error in
                NSLog("[ProjectListView] Observation error: \(error)")
                Task { @MainActor in
                    self.errorMessage = "Failed to load projects: \(error.localizedDescription)"
                    self.isLoading = false
                }
            },
            onChange: { projectRecords in
                self.logToFile("⚠️⚠️⚠️ Received \(projectRecords.count) projects from database observation")
                NSLog("[ProjectListView] ⚠️⚠️⚠️ Received \(projectRecords.count) projects from database observation")
                for record in projectRecords {
                    self.logToFile("  - Project: '\(record.name)' (id: \(record.id))")
                    NSLog("[ProjectListView]   - Project: '\(record.name)' (id: \(record.id))")
                }
                Task { @MainActor in
                    // Batch-load states and types for all projects in 2 queries
                    let projectIds = projectRecords.map { $0.id }
                    let allStates = (try? DatabaseManager.shared.getAllProjectStates(projectIds: projectIds)) ?? [:]
                    let allTypes = (try? DatabaseManager.shared.getAllProjectTypes(projectIds: projectIds)) ?? [:]

                    self.projects = projectRecords.compactMap { record in
                        var project = Project(from: record)
                        project.states = allStates[project.id] ?? []
                        project.types = allTypes[project.id] ?? []

                        NSLog("[ProjectListView] Loaded project \(project.name): \(project.states.count) states, \(project.types.count) types")

                        return project
                    }
                    self.logToFile("⚠️⚠️⚠️ Final UI projects array has \(self.projects.count) projects")
                    NSLog("[ProjectListView] ⚠️⚠️⚠️ Final UI projects array has \(self.projects.count) projects")
                    for project in self.projects {
                        self.logToFile("  - UI Project: '\(project.name)'")
                        NSLog("[ProjectListView]   - UI Project: '\(project.name)'")
                    }
                    self.isLoading = false
                }
            }
        )
    }
}

/// Row view for a single project
struct ProjectRowView: View {
    let project: Project

    var body: some View {
        HStack(spacing: 12) {
            // Project color indicator
            Circle()
                .fill(colorFromHex(project.slugPrefix))
                .frame(width: 12, height: 12)

            VStack(alignment: .leading, spacing: 4) {
                Text(project.name)
                    .font(.headline)

                HStack(spacing: 4) {
                    Text(project.slugPrefix)
                        .font(.caption)
                        .foregroundStyle(.ncSecondary)

                    if !project.states.isEmpty {
                        Text("•")
                            .font(.caption)
                            .foregroundStyle(.ncTertiary)
                        Text("\(project.states.count) states")
                            .font(.caption)
                            .foregroundStyle(.ncTertiary)
                    }
                }
            }

            Spacer()

            Image(systemName: "chevron.right")
                .font(.caption)
                .foregroundStyle(.ncTertiary)
        }
        .padding(.vertical, 4)
        .accessibilityLabel(project.name)
    }

    /// Convert a string to a color (simple hash-based color generation)
    private func colorFromHex(_ string: String) -> Color {
        // Use the slug prefix to generate a consistent color
        let hash = abs(string.hashValue)
        let hue = Double(hash % 360) / 360.0
        return Color(hue: hue, saturation: 0.6, brightness: 0.8)
    }
}
