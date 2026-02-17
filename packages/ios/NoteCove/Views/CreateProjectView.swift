import SwiftUI

/// Form for creating a new project
struct CreateProjectView: View {
    let sdId: String
    let onCreated: (String) -> Void  // Called with project ID on success
    let onCancel: () -> Void

    @State private var name = ""
    @State private var slugPrefix = ""
    @State private var isCreating = false
    @State private var errorMessage: String?
    @State private var slugError: String?

    // Default states
    @State private var states: [EditableState] = [
        EditableState(id: "todo", name: "To Do", color: "#6B7280", isTerminal: false),
        EditableState(id: "in-progress", name: "In Progress", color: "#3B82F6", isTerminal: false),
        EditableState(id: "done", name: "Done", color: "#10B981", isTerminal: true)
    ]

    // Default types
    @State private var types: [EditableType] = [
        EditableType(id: "bug", name: "Bug", icon: "bug"),
        EditableType(id: "feature", name: "Feature", icon: "sparkles"),
        EditableType(id: "task", name: "Task", icon: "checklist")
    ]

    private var isValid: Bool {
        !name.isEmpty && !slugPrefix.isEmpty && slugError == nil && !states.isEmpty
    }

    var body: some View {
        NavigationStack {
            Form {
                // Basic Info
                Section("Project Info") {
                    TextField("Project Name", text: $name)
                        .textInputAutocapitalization(.words)
                        .accessibilityIdentifier("ProjectNameField")

                    VStack(alignment: .leading, spacing: 4) {
                        TextField("Slug Prefix (e.g., TSK)", text: $slugPrefix)
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                            .accessibilityIdentifier("SlugPrefixField")
                            .onChange(of: slugPrefix) { _, newValue in
                                validateSlugPrefix(newValue)
                            }

                        if let error = slugError {
                            Text(error)
                                .font(.caption)
                                .foregroundStyle(.red)
                        } else if !slugPrefix.isEmpty {
                            Text("Tasks will be numbered like \(slugPrefix)-1, \(slugPrefix)-2, etc.")
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                    }
                }

                // States
                Section {
                    ForEach(states.indices, id: \.self) { index in
                        HStack {
                            Circle()
                                .fill(colorFromHex(states[index].color))
                                .frame(width: 12, height: 12)

                            Text(states[index].name)

                            Spacer()

                            if states[index].isTerminal {
                                Text("Terminal")
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                    .onDelete { indexSet in
                        states.remove(atOffsets: indexSet)
                    }
                } header: {
                    HStack {
                        Text("Workflow States")
                        Spacer()
                        Button {
                            addState()
                        } label: {
                            Image(systemName: "plus.circle")
                        }
                    }
                } footer: {
                    Text("States define your workflow. Terminal states (like Done) mark tasks as complete.")
                }

                // Types
                Section {
                    ForEach(types.indices, id: \.self) { index in
                        HStack {
                            Image(systemName: types[index].icon)
                                .foregroundStyle(.secondary)
                                .frame(width: 20)

                            Text(types[index].name)
                        }
                    }
                    .onDelete { indexSet in
                        types.remove(atOffsets: indexSet)
                    }
                } header: {
                    HStack {
                        Text("Task Types")
                        Spacer()
                        Button {
                            addType()
                        } label: {
                            Image(systemName: "plus.circle")
                        }
                    }
                } footer: {
                    Text("Types help categorize tasks (e.g., Bug, Feature, Task).")
                }

                // Error message
                if let error = errorMessage {
                    Section {
                        Text(error)
                            .foregroundStyle(.red)
                    }
                }
            }
            .navigationTitle("New Project")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        onCancel()
                    }
                }

                ToolbarItem(placement: .confirmationAction) {
                    Button("Create") {
                        createProject()
                    }
                    .disabled(!isValid || isCreating)
                }
            }
            .disabled(isCreating)
            .overlay {
                if isCreating {
                    ProgressView("Creating project...")
                        .padding()
                        .background(.regularMaterial)
                        .cornerRadius(10)
                }
            }
        }
    }

    private func validateSlugPrefix(_ value: String) {
        if value.isEmpty {
            slugError = nil
            return
        }

        // Check for valid characters (alphanumeric and underscore only)
        let validCharacters = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "_"))
        if value.unicodeScalars.contains(where: { !validCharacters.contains($0) }) {
            slugError = "Only letters, numbers, and underscores allowed"
            return
        }

        // Check length
        if value.count > 10 {
            slugError = "Maximum 10 characters"
            return
        }

        // Check for lowercase requirement (auto-convert)
        if value != value.uppercased() {
            // Auto-uppercase
            slugPrefix = value.uppercased()
        }

        slugError = nil
    }

    private func addState() {
        let newId = UUID().uuidString.lowercased().prefix(8)
        let colors = ["#EF4444", "#F59E0B", "#10B981", "#3B82F6", "#8B5CF6", "#EC4899"]
        let color = colors[states.count % colors.count]
        states.append(EditableState(id: String(newId), name: "New State", color: color, isTerminal: false))
    }

    private func addType() {
        let newId = UUID().uuidString.lowercased().prefix(8)
        let icons = ["doc", "bookmark", "flag", "star", "tag", "folder"]
        let icon = icons[types.count % icons.count]
        types.append(EditableType(id: String(newId), name: "New Type", icon: icon))
    }

    private func createProject() {
        isCreating = true
        errorMessage = nil

        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                // Convert states to config format
                let stateConfigs = states.enumerated().map { index, state in
                    ProjectStateConfig(
                        id: state.id,
                        name: state.name,
                        color: state.color,
                        isTerminal: state.isTerminal,
                        order: index
                    )
                }

                // Convert types to config format
                let typeConfigs = types.enumerated().map { index, type in
                    ProjectTypeConfig(
                        id: type.id,
                        name: type.name,
                        icon: type.icon,
                        order: index
                    )
                }

                // Create project
                let projectId = try crdtManager.createProject(
                    sdId: sdId,
                    name: name,
                    slugPrefix: slugPrefix,
                    defaultFolderId: nil,
                    states: stateConfigs,
                    types: typeConfigs
                )

                NSLog("[CreateProjectView] Created project: \(projectId)")

                // Trigger sync
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                isCreating = false
                onCreated(projectId)
            } catch {
                NSLog("[CreateProjectView] Error creating project: \(error)")
                errorMessage = "Failed to create project: \(error.localizedDescription)"
                isCreating = false
            }
        }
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

/// Editable state for the form
struct EditableState: Identifiable {
    let id: String
    var name: String
    var color: String
    var isTerminal: Bool
}

/// Editable type for the form
struct EditableType: Identifiable {
    let id: String
    var name: String
    var icon: String
}
