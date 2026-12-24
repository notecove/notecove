import SwiftUI

/// Project detail/settings view
struct ProjectDetailView: View {
    @State private var project: Project
    private let projectId: String

    init(project: Project) {
        self._project = State(initialValue: project)
        self.projectId = project.id
    }

    @State private var projectName: String = ""
    @State private var projectDescription: String = ""
    @State private var isEditingName = false
    @State private var isEditingDescription = false
    @State private var showingStateEditor = false
    @State private var showingTypeEditor = false
    @State private var showingArchiveConfirm = false
    @State private var taskCount: Int = 0
    @State private var errorMessage: String?
    @State private var isLoading = false

    @ObservedObject private var storageManager = StorageDirectoryManager.shared
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        Form {
            // Project Info Section
            Section(header: Text("Project Info").foregroundStyle(.ncSecondary)) {
                HStack {
                    Circle()
                        .fill(colorFromSlug(project.slugPrefix))
                        .frame(width: 16, height: 16)

                    if isEditingName {
                        TextField("Project Name", text: $projectName)
                            .textInputAutocapitalization(.words)
                            .onSubmit {
                                saveName()
                            }
                    } else {
                        Text(projectName)
                            .font(.headline)
                    }

                    Spacer()

                    Button {
                        if isEditingName {
                            saveName()
                        } else {
                            isEditingName = true
                        }
                    } label: {
                        Image(systemName: isEditingName ? "checkmark.circle.fill" : "pencil")
                            .foregroundStyle(isEditingName ? .green : .secondary)
                    }
                    .accessibilityLabel(isEditingName ? "Save Name" : "Edit Name")
                    .accessibilityHint(isEditingName ? "Save the project name" : "Edit the project name")
                }

                // Description
                VStack(alignment: .leading, spacing: 4) {
                    HStack {
                        Text("Description")
                            .foregroundStyle(.ncSecondary)
                        Spacer()
                        Button {
                            if isEditingDescription {
                                saveDescription()
                            } else {
                                isEditingDescription = true
                            }
                        } label: {
                            Image(systemName: isEditingDescription ? "checkmark.circle.fill" : "pencil")
                                .foregroundStyle(isEditingDescription ? .green : .secondary)
                        }
                        .accessibilityLabel(isEditingDescription ? "Save Description" : "Edit Description")
                        .accessibilityHint(isEditingDescription ? "Save the project description" : "Edit the project description")
                    }

                    if isEditingDescription {
                        TextField("Add a description...", text: $projectDescription, axis: .vertical)
                            .lineLimit(2...4)
                            .onSubmit {
                                saveDescription()
                            }
                    } else if let desc = project.description, !desc.isEmpty {
                        Text(desc)
                            .font(.subheadline)
                            .foregroundStyle(.ncSecondary)
                    } else {
                        Text("No description")
                            .font(.subheadline)
                            .foregroundStyle(.ncTertiary)
                    }
                }

                HStack {
                    Text("Slug Prefix")
                        .foregroundStyle(.ncSecondary)
                    Spacer()
                    Text(project.slugPrefix)
                        .font(.system(.body, design: .monospaced))
                }

                HStack {
                    Text("Storage")
                        .foregroundStyle(.ncSecondary)
                    Spacer()
                    Text(storageManager.getDirectory(id: project.sdId)?.name ?? project.sdId)
                        .foregroundStyle(.ncSecondary)
                }

                HStack {
                    Text("Tasks")
                        .foregroundStyle(.ncSecondary)
                    Spacer()
                    Text("\(taskCount)")
                }
            }

            // Workflow States Section
            Section {
                ForEach(project.states.sorted(by: { $0.sortOrder < $1.sortOrder })) { state in
                    HStack {
                        Circle()
                            .fill(colorFromHex(state.color))
                            .frame(width: 12, height: 12)

                        Text(state.name)

                        Spacer()

                        if state.isTerminal {
                            Text("Terminal")
                                .font(.caption)
                                .foregroundStyle(.ncSecondary)
                        }
                    }
                }
            } header: {
                HStack {
                    Text("Workflow States")
                    Spacer()
                    Button {
                        showingStateEditor = true
                    } label: {
                        Text("Edit")
                            .font(.subheadline)
                    }
                    .accessibilityLabel("Edit Workflow States")
                    .accessibilityHint("Edit the workflow states for this project")
                    .accessibilityIdentifier("EditStatesButton")
                }
            } footer: {
                Text("States define your workflow. Terminal states mark tasks as complete.")
            }

            // Task Types Section
            Section {
                ForEach(project.types.sorted(by: { $0.sortOrder < $1.sortOrder })) { type in
                    HStack {
                        Image(systemName: iconIdToSFSymbol(type.icon))
                            .foregroundStyle(.ncSecondary)
                            .frame(width: 24)

                        Text(type.name)
                    }
                }
            } header: {
                HStack {
                    Text("Task Types")
                    Spacer()
                    Button {
                        showingTypeEditor = true
                    } label: {
                        Text("Edit")
                            .font(.subheadline)
                    }
                    .accessibilityLabel("Edit Task Types")
                    .accessibilityHint("Edit the task types for this project")
                    .accessibilityIdentifier("EditTypesButton")
                }
            } footer: {
                Text("Types help categorize tasks (e.g., Bug, Feature, Task).")
            }

            // Danger Zone
            Section(header: Text("Danger Zone").foregroundStyle(.ncSecondary)) {
                Button(role: .destructive) {
                    showingArchiveConfirm = true
                } label: {
                    HStack {
                        Image(systemName: "archivebox")
                        Text("Archive Project")
                    }
                }
            }

            // Error message
            if let error = errorMessage {
                Section {
                    Text(error)
                        .foregroundStyle(.red)
                }
            }
        }
        .navigationTitle("Project Settings")
        .navigationBarTitleDisplayMode(.inline)
        .onAppear {
            projectName = project.name
            projectDescription = project.description ?? ""
            loadTaskCount()
            refreshProject()
        }
        .onReceive(NotificationCenter.default.publisher(for: .notesDidChange)) { _ in
            refreshProject()
        }
        .sheet(isPresented: $showingStateEditor) {
            StateEditorView(
                project: project,
                onSave: {
                    // Dismiss and trigger refresh
                    showingStateEditor = false
                    NotificationCenter.default.post(name: .notesDidChange, object: nil)
                },
                onCancel: {
                    showingStateEditor = false
                }
            )
        }
        .sheet(isPresented: $showingTypeEditor) {
            TypeEditorView(
                project: project,
                onSave: {
                    showingTypeEditor = false
                    NotificationCenter.default.post(name: .notesDidChange, object: nil)
                },
                onCancel: {
                    showingTypeEditor = false
                }
            )
        }
        .alert("Archive Project", isPresented: $showingArchiveConfirm) {
            Button("Cancel", role: .cancel) { }
            Button("Archive", role: .destructive) {
                archiveProject()
            }
        } message: {
            Text("This will hide the project and its tasks. You can restore it later.")
        }
        .disabled(isLoading)
        .overlay {
            if isLoading {
                ProgressView()
                    .padding()
                    .background(.regularMaterial)
                    .cornerRadius(10)
            }
        }
    }

    private func refreshProject() {
        if let fresh = try? DatabaseManager.shared.getFullProject(id: projectId) {
            project = fresh
            projectName = fresh.name
            projectDescription = fresh.description ?? ""
        }
    }

    private func loadTaskCount() {
        do {
            let tasks = try DatabaseManager.shared.getTasks(projectId: project.id)
            taskCount = tasks.count
        } catch {
            NSLog("[ProjectDetailView] Error loading task count: \(error)")
            taskCount = 0
        }
    }

    private func saveName() {
        guard !projectName.isEmpty, projectName != project.name else {
            isEditingName = false
            projectName = project.name
            return
        }

        isLoading = true
        errorMessage = nil

        Task { @MainActor in
            do {
                try await ProjectDataBridge.shared.updateProject(
                    sdId: project.sdId,
                    projectId: project.id,
                    name: projectName
                )
                isEditingName = false
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
                Task.detached { try? await BackgroundSyncService.shared.fullSync() }
            } catch {
                errorMessage = "Failed to update name: \(error.localizedDescription)"
                projectName = project.name
            }
            isLoading = false
        }
    }

    private func saveDescription() {
        let newDesc = projectDescription.trimmingCharacters(in: .whitespacesAndNewlines)
        let currentDesc = project.description ?? ""
        guard newDesc != currentDesc else {
            isEditingDescription = false
            return
        }

        isLoading = true
        errorMessage = nil

        Task { @MainActor in
            do {
                try await ProjectDataBridge.shared.updateProject(
                    sdId: project.sdId,
                    projectId: project.id,
                    description: newDesc.isEmpty ? "" : newDesc
                )
                isEditingDescription = false
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
                Task.detached { try? await BackgroundSyncService.shared.fullSync() }
            } catch {
                errorMessage = "Failed to update description: \(error.localizedDescription)"
                projectDescription = currentDesc
            }
            isLoading = false
        }
    }

    private func archiveProject() {
        isLoading = true
        errorMessage = nil

        Task { @MainActor in
            do {
                try await ProjectDataBridge.shared.archiveProject(
                    sdId: project.sdId,
                    projectId: project.id
                )
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
                Task.detached { try? await BackgroundSyncService.shared.fullSync() }
                dismiss()
            } catch {
                errorMessage = "Failed to archive: \(error.localizedDescription)"
            }
            isLoading = false
        }
    }

    private func colorFromSlug(_ string: String) -> Color {
        let hash = abs(string.hashValue)
        let hue = Double(hash % 360) / 360.0
        return Color(hue: hue, saturation: 0.6, brightness: 0.8)
    }

    private func colorFromHex(_ hex: String) -> Color {
        var hexSanitized = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        hexSanitized = hexSanitized.replacingOccurrences(of: "#", with: "")

        var rgb: UInt64 = 0
        Scanner(string: hexSanitized).scanHexInt64(&rgb)

        let r = Double((rgb & 0xFF0000) >> 16) / 255.0
        let g = Double((rgb & 0x00FF00) >> 8) / 255.0
        let b = Double(rgb & 0x0000FF) / 255.0

        return Color(red: r, green: g, blue: b)
    }
}
