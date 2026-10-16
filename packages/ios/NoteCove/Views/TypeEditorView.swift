import SwiftUI

/// Editable type for the editor
struct EditableTypeItem: Identifiable {
    let id: String
    var name: String
    var icon: String
    var sortOrder: Int
    var isNew: Bool = false
    var isDeleted: Bool = false
}

/// Editor for project task types
struct TypeEditorView: View {
    let project: Project
    let onSave: () -> Void
    let onCancel: () -> Void

    @State private var types: [EditableTypeItem] = []
    @State private var isSaving = false
    @State private var errorMessage: String?

    private let availableIcons = [
        "bug", "sparkles", "checklist", "doc", "bookmark",
        "flag", "star", "tag", "folder", "gear",
        "wrench", "hammer", "lightbulb", "bolt", "shield"
    ]

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    ForEach($types) { $type in
                        if !type.isDeleted {
                            TypeRowEditor(
                                type: $type,
                                availableIcons: availableIcons,
                                onDelete: {
                                    if let index = types.firstIndex(where: { $0.id == type.id }) {
                                        types[index].isDeleted = true
                                    }
                                }
                            )
                        }
                    }
                    .onMove { source, destination in
                        types.move(fromOffsets: source, toOffset: destination)
                        updateOrders()
                    }

                    Button {
                        addType()
                    } label: {
                        Label("Add Type", systemImage: "plus.circle")
                    }
                    .accessibilityLabel("Add type")
                    .accessibilityHint("Adds a new task type")
                } header: {
                    Text("Task Types")
                } footer: {
                    Text("Types help categorize tasks (e.g., Bug, Feature, Task).")
                }

                if let error = errorMessage {
                    Section {
                        Text(error)
                            .foregroundStyle(.red)
                    }
                }
            }
            .navigationTitle("Edit Types")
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
                    .disabled(isSaving || !hasValidTypes)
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
                loadTypes()
            }
        }
    }

    private var hasValidTypes: Bool {
        let activeTypes = types.filter { !$0.isDeleted }
        return activeTypes.allSatisfy { !$0.name.isEmpty }
    }

    private func loadTypes() {
        types = project.types.map { type in
            EditableTypeItem(
                id: type.id,
                name: type.name,
                icon: type.icon ?? "tag",
                sortOrder: type.sortOrder
            )
        }.sorted(by: { $0.sortOrder < $1.sortOrder })
    }

    private func addType() {
        let newId = Base32IdGenerator.generate()
        let icon = availableIcons[types.count % availableIcons.count]
        let newType = EditableTypeItem(
            id: newId,
            name: "New Type",
            icon: icon,
            sortOrder: types.count,
            isNew: true
        )
        types.append(newType)
    }

    private func updateOrders() {
        for (index, _) in types.enumerated() {
            types[index].sortOrder = index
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
                for type in types where type.isDeleted && !type.isNew {
                    try await projectBridge.removeProjectType(
                        sdId: sdId,
                        projectId: project.id,
                        typeId: type.id
                    )
                }

                // Process new types
                for type in types where type.isNew && !type.isDeleted {
                    try await projectBridge.addProjectType(
                        sdId: sdId,
                        projectId: project.id,
                        typeId: type.id,
                        name: type.name,
                        icon: type.icon,
                        order: type.sortOrder
                    )
                }

                // Process updates to existing types
                let originalTypes = Dictionary(uniqueKeysWithValues: project.types.map { ($0.id, $0) })
                for type in types where !type.isNew && !type.isDeleted {
                    if let original = originalTypes[type.id] {
                        // Only update if something changed
                        if type.name != original.name ||
                           type.icon != original.icon ||
                           type.sortOrder != original.sortOrder {
                            try await projectBridge.updateProjectType(
                                sdId: sdId,
                                projectId: project.id,
                                typeId: type.id,
                                name: type.name != original.name ? type.name : nil,
                                icon: type.icon != original.icon ? type.icon : nil,
                                order: type.sortOrder != original.sortOrder ? type.sortOrder : nil
                            )
                        }
                    }
                }

                isSaving = false
                onSave()
            } catch {
                errorMessage = "Failed to save: \(error.localizedDescription)"
                isSaving = false
            }
        }
    }
}

/// Row editor for a single type
struct TypeRowEditor: View {
    @Binding var type: EditableTypeItem
    let availableIcons: [String]
    let onDelete: () -> Void

    @State private var showingIconPicker = false

    var body: some View {
        VStack(spacing: 12) {
            HStack {
                // Icon picker button
                Button {
                    showingIconPicker.toggle()
                } label: {
                    Image(systemName: type.icon)
                        .foregroundStyle(.ncSecondary)
                        .frame(width: 32, height: 32)
                        .background(Color.secondary.opacity(0.1))
                        .cornerRadius(6)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Icon: \(type.icon)")
                .accessibilityHint("Tap to change the type icon")

                // Name field
                TextField("Type Name", text: $type.name)
                    .accessibilityLabel("Type name")

                Spacer()

                // Delete button
                Button(role: .destructive) {
                    onDelete()
                } label: {
                    Image(systemName: "trash")
                        .foregroundStyle(.red)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Delete type")
                .accessibilityHint("Removes this task type")
            }

            // Icon palette
            if showingIconPicker {
                LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 5), spacing: 8) {
                    ForEach(availableIcons, id: \.self) { icon in
                        Button {
                            type.icon = icon
                            showingIconPicker = false
                        } label: {
                            Image(systemName: icon)
                                .foregroundStyle(icon == type.icon ? .blue : .secondary)
                                .frame(width: 32, height: 32)
                                .background(icon == type.icon ? Color.blue.opacity(0.1) : Color.clear)
                                .cornerRadius(6)
                        }
                        .buttonStyle(.plain)
                        .accessibilityLabel("Icon: \(icon)")
                        .accessibilityHint(icon == type.icon ? "Currently selected" : "Tap to select this icon")
                        .accessibilityAddTraits(icon == type.icon ? .isSelected : [])
                    }
                }
                .padding(.top, 4)
            }
        }
        .padding(.vertical, 4)
    }
}
