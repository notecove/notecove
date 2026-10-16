import SwiftUI

/// Editable state for the editor
struct EditableStateItem: Identifiable {
    let id: String
    var name: String
    var color: String
    var isTerminal: Bool
    var sortOrder: Int
    var isNew: Bool = false
    var isDeleted: Bool = false
}

/// Editor for project workflow states
struct StateEditorView: View {
    let project: Project
    let onSave: () -> Void
    let onCancel: () -> Void

    @State private var states: [EditableStateItem] = []
    @State private var isSaving = false
    @State private var errorMessage: String?

    private let availableColors = [
        "#6B7280", // Gray
        "#EF4444", // Red
        "#F59E0B", // Amber
        "#10B981", // Emerald
        "#3B82F6", // Blue
        "#8B5CF6", // Violet
        "#EC4899", // Pink
        "#14B8A6", // Teal
        "#84CC16"  // Lime
    ]

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    ForEach($states) { $state in
                        if !state.isDeleted {
                            StateRowEditor(
                                state: $state,
                                availableColors: availableColors,
                                onDelete: {
                                    // Mark for deletion instead of removing
                                    if let index = states.firstIndex(where: { $0.id == state.id }) {
                                        states[index].isDeleted = true
                                    }
                                }
                            )
                        }
                    }
                    .onMove { source, destination in
                        states.move(fromOffsets: source, toOffset: destination)
                        updateOrders()
                    }

                    Button {
                        addState()
                    } label: {
                        Label("Add State", systemImage: "plus.circle")
                    }
                    .accessibilityLabel("Add state")
                    .accessibilityHint("Adds a new workflow state")
                } header: {
                    Text("Workflow States")
                } footer: {
                    Text("Drag to reorder. Terminal states mark tasks as complete.")
                }

                if let error = errorMessage {
                    Section {
                        Text(error)
                            .foregroundStyle(.red)
                    }
                }
            }
            .navigationTitle("Edit States")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        onCancel()
                    }
                }

                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") {
                        saveChanges()
                    }
                    .disabled(isSaving || !hasValidStates)
                }
            }
            .environment(\.editMode, .constant(.active))
            .disabled(isSaving)
            .overlay {
                if isSaving {
                    ProgressView("Saving...")
                        .padding()
                        .background(.regularMaterial)
                        .cornerRadius(10)
                }
            }
            .onAppear {
                loadStates()
            }
        }
    }

    private var hasValidStates: Bool {
        let activeStates = states.filter { !$0.isDeleted }
        return !activeStates.isEmpty && activeStates.allSatisfy { !$0.name.isEmpty }
    }

    private func loadStates() {
        states = project.states.map { state in
            EditableStateItem(
                id: state.id,
                name: state.name,
                color: state.color,
                isTerminal: state.isTerminal,
                sortOrder: state.sortOrder
            )
        }.sorted(by: { $0.sortOrder < $1.sortOrder })
    }

    private func addState() {
        let newId = Base32IdGenerator.generate()
        let color = availableColors[states.count % availableColors.count]
        let newState = EditableStateItem(
            id: newId,
            name: "New State",
            color: color,
            isTerminal: false,
            sortOrder: states.count,
            isNew: true
        )
        states.append(newState)
    }

    private func updateOrders() {
        for (index, _) in states.enumerated() {
            states[index].sortOrder = index
        }
    }

    private func saveChanges() {
        isSaving = true
        errorMessage = nil

        Task { @MainActor in
            do {
                let projectBridge = ProjectDataBridge.shared
                let sdId = project.sdId

                // Process deletions first
                for state in states where state.isDeleted && !state.isNew {
                    try await projectBridge.removeProjectState(
                        sdId: sdId,
                        projectId: project.id,
                        stateId: state.id
                    )
                }

                // Process new states
                for state in states where state.isNew && !state.isDeleted {
                    try await projectBridge.addProjectState(
                        sdId: sdId,
                        projectId: project.id,
                        stateId: state.id,
                        name: state.name,
                        color: state.color,
                        isTerminal: state.isTerminal,
                        order: state.sortOrder
                    )
                }

                // Process updates to existing states
                let originalStates = Dictionary(uniqueKeysWithValues: project.states.map { ($0.id, $0) })
                for state in states where !state.isNew && !state.isDeleted {
                    if let original = originalStates[state.id] {
                        // Only update if something changed
                        if state.name != original.name ||
                           state.color != original.color ||
                           state.isTerminal != original.isTerminal ||
                           state.sortOrder != original.sortOrder {
                            try await projectBridge.updateProjectState(
                                sdId: sdId,
                                projectId: project.id,
                                stateId: state.id,
                                name: state.name != original.name ? state.name : nil,
                                color: state.color != original.color ? state.color : nil,
                                isTerminal: state.isTerminal != original.isTerminal ? state.isTerminal : nil,
                                order: state.sortOrder != original.sortOrder ? state.sortOrder : nil
                            )
                        }
                    }
                }

                // Sync CRDT changes to the database so views that read from
                // the DB (TaskListView, ProjectDetailView) immediately see the
                // updated states. Without this, the project_states table stays
                // stale until the next background full-sync.
                try await ProjectsSyncManager.shared.syncProjects(sdId: sdId)

                isSaving = false
                onSave()
            } catch {
                errorMessage = "Failed to save: \(error.localizedDescription)"
                isSaving = false
            }
        }
    }
}

/// Row editor for a single state
struct StateRowEditor: View {
    @Binding var state: EditableStateItem
    let availableColors: [String]
    let onDelete: () -> Void

    @State private var showingColorPicker = false

    var body: some View {
        VStack(spacing: 12) {
            HStack {
                // Color picker button
                Button {
                    showingColorPicker.toggle()
                } label: {
                    Circle()
                        .fill(colorFromHex(state.color))
                        .frame(width: 24, height: 24)
                        .overlay {
                            Circle()
                                .stroke(Color.primary.opacity(0.2), lineWidth: 1)
                        }
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Color: \(state.color)")
                .accessibilityHint("Tap to open color picker")

                // Name field
                TextField("State Name", text: $state.name)
                    .accessibilityLabel("State name")

                // Terminal toggle
                Toggle("", isOn: $state.isTerminal)
                    .labelsHidden()
                    .scaleEffect(0.8)
                    .accessibilityLabel("Terminal state")
                    .accessibilityHint("Terminal states mark tasks as complete")

                Text("Terminal")
                    .font(.caption)
                    .foregroundStyle(.ncSecondary)
                    .accessibilityHidden(true)

                // Delete button
                Button(role: .destructive) {
                    onDelete()
                } label: {
                    Image(systemName: "trash")
                        .foregroundStyle(.red)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Delete state")
                .accessibilityHint("Removes this workflow state")
            }

            // Color palette
            if showingColorPicker {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 5), spacing: 8) {
                    ForEach(availableColors, id: \.self) { color in
                        Button {
                            state.color = color
                            showingColorPicker = false
                        } label: {
                            Circle()
                                .fill(colorFromHex(color))
                                .frame(width: 32, height: 32)
                                .overlay {
                                    if color == state.color {
                                        Image(systemName: "checkmark")
                                            .foregroundStyle(.white)
                                            .font(.caption.bold())
                                            .accessibilityHidden(true)
                                    }
                                }
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Color: \(color)")
                        .accessibilityHint(color == state.color ? "Currently selected" : "Tap to select this color")
                        .accessibilityAddTraits(color == state.color ? .isSelected : [])
                    }
                }
                .padding(.top, 4)
            }
        }
        .padding(.vertical, 4)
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
