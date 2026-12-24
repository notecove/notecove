import SwiftUI

/// Form for creating a new project
struct CreateProjectView: View {
    let sdId: String
    let onCreated: (String) -> Void  // Called with project ID on success
    let onCancel: () -> Void

    @State private var name = ""
    @State private var slugPrefix = ""
    @State private var projectDescription = ""
    @State private var slugManuallyEdited = false
    @FocusState private var slugFieldFocused: Bool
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

    private let availableColors = [
        "#6B7280", "#EF4444", "#F59E0B", "#10B981",
        "#3B82F6", "#8B5CF6", "#EC4899", "#14B8A6", "#84CC16"
    ]

    /// Canonical icon IDs from the shared icon system (TASK_TYPE_ICONS)
    private let availableIcons = [
        "bug", "feature", "chore", "task", "question",
        "docs", "security", "performance", "config"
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
                        .onChange(of: name) { _, newValue in
                            if !slugManuallyEdited {
                                slugPrefix = generateSlugPrefix(newValue)
                            }
                        }

                    VStack(alignment: .leading, spacing: 4) {
                        TextField("Slug Prefix (e.g., TSK)", text: $slugPrefix)
                            .textInputAutocapitalization(.characters)
                            .autocorrectionDisabled()
                            .accessibilityIdentifier("SlugPrefixField")
                            .focused($slugFieldFocused)
                            .onChange(of: slugPrefix) { _, newValue in
                                // Only lock out auto-updates when the user is actually
                                // typing in the slug field; programmatic updates from the
                                // name field arrive with slugFieldFocused == false.
                                if slugFieldFocused {
                                    slugManuallyEdited = true
                                }
                                validateSlugPrefix(newValue)
                            }

                        if let error = slugError {
                            Text(error)
                                .font(.caption)
                                .foregroundStyle(.red)
                        } else if !slugPrefix.isEmpty {
                            Text("Tasks will have IDs like \(slugPrefix)-asd, \(slugPrefix)-wyz, etc.")
                                .font(.caption)
                                .foregroundStyle(.ncSecondary)
                        }
                    }

                    TextField("Description (optional)", text: $projectDescription, axis: .vertical)
                        .lineLimit(2...4)
                        .accessibilityIdentifier("ProjectDescriptionField")
                }

                // States
                Section {
                    ForEach($states) { $state in
                        stateRow(state: $state)
                    }
                    .onDelete { indexSet in
                        states.remove(atOffsets: indexSet)
                    }
                    .onMove { source, destination in
                        states.move(fromOffsets: source, toOffset: destination)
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
                        .accessibilityLabel("Add State")
                        .accessibilityHint("Add a new workflow state")
                    }
                } footer: {
                    Text("States define your workflow. Terminal states (like Done) mark tasks as complete.")
                }

                // Types
                Section {
                    ForEach($types) { $type in
                        typeRow(type: $type)
                    }
                    .onDelete { indexSet in
                        types.remove(atOffsets: indexSet)
                    }
                    .onMove { source, destination in
                        types.move(fromOffsets: source, toOffset: destination)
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
                        .accessibilityLabel("Add Type")
                        .accessibilityHint("Add a new task type")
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
            .environment(\.editMode, .constant(.active))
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

    // MARK: - State Row

    @ViewBuilder
    private func stateRow(state: Binding<EditableState>) -> some View {
        DisclosureGroup {
            // Name
            TextField("State Name", text: state.name)

            // Color picker
            LazyVGrid(columns: Array(repeating: GridItem(.fixed(36)), count: 5), spacing: 8) {
                ForEach(availableColors, id: \.self) { hex in
                    Circle()
                        .fill(colorFromHex(hex))
                        .frame(width: 28, height: 28)
                        .overlay(
                            Circle()
                                .strokeBorder(Color.primary, lineWidth: state.wrappedValue.color == hex ? 2 : 0)
                        )
                        .onTapGesture { state.wrappedValue.color = hex }
                        .accessibilityLabel("Color \(hex)")
                        .accessibilityHint(state.wrappedValue.color == hex ? "Selected" : "Tap to select")
                        .accessibilityAddTraits(state.wrappedValue.color == hex ? .isSelected : [])
                }
            }
            .padding(.vertical, 4)

            // Terminal toggle
            Toggle("Terminal State", isOn: state.isTerminal)
        } label: {
            HStack(spacing: 8) {
                Circle()
                    .fill(colorFromHex(state.wrappedValue.color))
                    .frame(width: 12, height: 12)

                Text(state.wrappedValue.name.isEmpty ? "Untitled" : state.wrappedValue.name)

                Spacer()

                if state.wrappedValue.isTerminal {
                    Text("Terminal")
                        .font(.caption)
                        .foregroundStyle(.ncSecondary)
                }
            }
        }
    }

    // MARK: - Type Row

    @ViewBuilder
    private func typeRow(type: Binding<EditableType>) -> some View {
        DisclosureGroup {
            // Name
            TextField("Type Name", text: type.name)

            // Icon picker
            LazyVGrid(columns: Array(repeating: GridItem(.fixed(44)), count: 5), spacing: 8) {
                ForEach(availableIcons, id: \.self) { iconId in
                    Image(systemName: iconIdToSFSymbol(iconId))
                        .frame(width: 36, height: 36)
                        .background(type.wrappedValue.icon == iconId
                            ? Color.accentColor.opacity(0.2) : Color.clear)
                        .cornerRadius(6)
                        .onTapGesture { type.wrappedValue.icon = iconId }
                        .accessibilityLabel(iconId.capitalized)
                        .accessibilityHint(type.wrappedValue.icon == iconId ? "Selected" : "Tap to select")
                        .accessibilityAddTraits(type.wrappedValue.icon == iconId ? .isSelected : [])
                }
            }
            .padding(.vertical, 4)
        } label: {
            HStack(spacing: 8) {
                Image(systemName: iconIdToSFSymbol(type.wrappedValue.icon))
                    .foregroundStyle(.ncSecondary)
                    .frame(width: 20)

                Text(type.wrappedValue.name.isEmpty ? "Untitled" : type.wrappedValue.name)
            }
        }
    }

    // MARK: - Slug Generation

    private func generateSlugPrefix(_ projectName: String) -> String {
        generateSlugPrefixFromName(projectName)
    }

    private func validateSlugPrefix(_ value: String) {
        if value.isEmpty {
            slugError = nil
            return
        }

        let validCharacters = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "_"))
        if value.unicodeScalars.contains(where: { !validCharacters.contains($0) }) {
            slugError = "Only letters, numbers, and underscores allowed"
            return
        }

        if value.count > 10 {
            slugError = "Maximum 10 characters"
            return
        }

        if value != value.uppercased() {
            slugPrefix = value.uppercased()
        }

        slugError = nil
    }

    private func addState() {
        let newId = Base32IdGenerator.generate()
        let color = availableColors[states.count % availableColors.count]
        states.append(EditableState(id: newId, name: "", color: color, isTerminal: false))
    }

    private func addType() {
        let newId = Base32IdGenerator.generate()
        let icon = availableIcons[types.count % availableIcons.count]
        types.append(EditableType(id: newId, name: "", icon: icon))
    }

    private func createProject() {
        isCreating = true
        errorMessage = nil

        Task { @MainActor in
            do {
                let projectBridge = ProjectDataBridge.shared

                if !projectBridge.isInitialized {
                    try await projectBridge.initialize()
                }

                // Convert states to config format
                let stateConfigs = states.enumerated().map { index, state in
                    ProjectStateConfig(
                        id: state.id,
                        name: state.name,
                        color: state.color,
                        isTerminal: state.isTerminal,
                        sortOrder: index
                    )
                }

                // Convert types to config format
                let typeConfigs = types.enumerated().map { index, type in
                    ProjectTypeConfig(
                        id: type.id,
                        name: type.name,
                        icon: type.icon,
                        sortOrder: index
                    )
                }

                // Create project
                let projectId = try await projectBridge.createProject(
                    sdId: sdId,
                    name: name,
                    slugPrefix: slugPrefix,
                    description: projectDescription.isEmpty ? nil : projectDescription,
                    defaultFolderId: nil,
                    states: stateConfigs,
                    types: typeConfigs
                )

                NSLog("[CreateProjectView] Created project: \(projectId)")

                // Trigger UI refresh: sync projects directly so the list updates immediately.
                // Full sync is also scheduled, but syncProjects alone is enough for the project
                // to appear in ProjectListView. Retry up to 3 times with a short delay on I/O error.
                NotificationCenter.default.post(name: .notesDidChange, object: nil)
                Task { @MainActor in
                    for attempt in 1...3 {
                        do {
                            try await ProjectsSyncManager.shared.syncProjects(sdId: sdId)
                            NSLog("[CreateProjectView] Project synced to DB on attempt \(attempt)")
                            break
                        } catch {
                            NSLog("[CreateProjectView] Sync attempt \(attempt) failed: \(error). Retrying...")
                            if attempt < 3 {
                                try? await Task.sleep(nanoseconds: 500_000_000) // 0.5s
                            }
                        }
                    }
                }
                Task.detached { try? await BackgroundSyncService.shared.fullSync() }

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

// MARK: - Slug Generation Utility

/// Generate a slug prefix from the project name, matching desktop behavior.
/// Single word: first 3-4 letters. Multiple words: first letter of each (up to 4).
func generateSlugPrefixFromName(_ projectName: String) -> String {
    let words = projectName.trimmingCharacters(in: .whitespacesAndNewlines)
        .split(separator: " ")
        .map(String.init)

    if words.count == 1, let word = words.first {
        return String(word.prefix(4)).uppercased()
    }

    return words.prefix(4)
        .compactMap { $0.first.map(String.init) }
        .joined()
        .uppercased()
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
