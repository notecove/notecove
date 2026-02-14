import SwiftUI
import Combine
import GRDB

/// List of projects for a storage directory
struct ProjectListView: View {
    let sdId: String
    @State private var projects: [Project] = []
    @State private var isLoading = false
    @State private var errorMessage: String?
    @State private var observationCancellable: AnyDatabaseCancellable?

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
                        .foregroundStyle(.secondary)
                    Text(error)
                        .foregroundStyle(.secondary)
                    Button("Retry") {
                        startObservingProjects()
                    }
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if projects.isEmpty {
                VStack(spacing: 16) {
                    Image(systemName: "folder.badge.gearshape")
                        .font(.largeTitle)
                        .foregroundStyle(.secondary)
                    Text("No Projects")
                        .font(.title2)
                        .foregroundStyle(.secondary)
                    Text("Projects created on desktop will appear here")
                        .font(.subheadline)
                        .foregroundStyle(.tertiary)
                        .multilineTextAlignment(.center)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else {
                List(projects) { project in
                    NavigationLink(destination: TaskListView(project: project)) {
                        ProjectRowView(project: project)
                    }
                }
            }
        }
        .navigationTitle("Projects")
        .onAppear {
            NSLog("[ProjectListView] onAppear for SD: \(sdId)")
            startObservingProjects()
        }
        .onDisappear {
            NSLog("[ProjectListView] onDisappear")
            observationCancellable?.cancel()
        }
    }

    private func startObservingProjects() {
        isLoading = true
        errorMessage = nil
        observationCancellable?.cancel()

        NSLog("[ProjectListView] Starting to observe projects for SD: \(sdId)")

        let observation = dbManager.observeProjects(sdId: sdId)
        observationCancellable = observation.start(
            in: dbManager.pool,
            onError: { error in
                NSLog("[ProjectListView] Observation error: \(error)")
                _Concurrency.Task { @MainActor in
                    self.errorMessage = "Failed to load projects: \(error.localizedDescription)"
                    self.isLoading = false
                }
            },
            onChange: { projectRecords in
                NSLog("[ProjectListView] ⚠️⚠️⚠️ Received \(projectRecords.count) projects from database observation")
                for record in projectRecords {
                    NSLog("[ProjectListView]   - Project: '\(record.name)' (id: \(record.id))")
                }
                _Concurrency.Task { @MainActor in
                    // Load each project with its states and types
                    self.projects = projectRecords.compactMap { record in
                        var project = Project(from: record)

                        // Load states from database
                        if let states = try? DatabaseManager.shared.getProjectStates(projectId: project.id) {
                            project.states = states
                        }

                        // Load types from database
                        if let types = try? DatabaseManager.shared.getProjectTypes(projectId: project.id) {
                            project.types = types
                        }

                        NSLog("[ProjectListView] Loaded project \(project.name): \(project.states.count) states, \(project.types.count) types")

                        return project
                    }
                    NSLog("[ProjectListView] ⚠️⚠️⚠️ Final UI projects array has \(self.projects.count) projects")
                    for project in self.projects {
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
                        .foregroundStyle(.secondary)

                    if !project.states.isEmpty {
                        Text("•")
                            .font(.caption)
                            .foregroundStyle(.tertiary)
                        Text("\(project.states.count) states")
                            .font(.caption)
                            .foregroundStyle(.tertiary)
                    }
                }
            }

            Spacer()

            Image(systemName: "chevron.right")
                .font(.caption)
                .foregroundStyle(.tertiary)
        }
        .padding(.vertical, 4)
    }

    /// Convert a string to a color (simple hash-based color generation)
    private func colorFromHex(_ string: String) -> Color {
        // Use the slug prefix to generate a consistent color
        let hash = abs(string.hashValue)
        let hue = Double(hash % 360) / 360.0
        return Color(hue: hue, saturation: 0.6, brightness: 0.8)
    }
}
