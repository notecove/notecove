import SwiftUI

/// Sheet for selecting multiple task types from a project's type list.
struct TypeMultiSelectSheet: View {
    let types: [TypeConfig]
    let initialSelectedTypeIds: [String]
    let onDone: ([String]) -> Void

    @State private var selectedTypeIds: Set<String>
    @Environment(\.dismiss) private var dismiss

    init(types: [TypeConfig], selectedTypeIds: [String], onDone: @escaping ([String]) -> Void) {
        self.types = types
        self.initialSelectedTypeIds = selectedTypeIds
        self.onDone = onDone
        _selectedTypeIds = State(initialValue: Set(selectedTypeIds))
    }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Button {
                        selectedTypeIds.removeAll()
                    } label: {
                        HStack {
                            Text("None")
                                .foregroundStyle(.primary)
                            Spacer()
                            if selectedTypeIds.isEmpty {
                                Image(systemName: "checkmark")
                                    .foregroundStyle(.blue)
                                    .accessibilityHidden(true)
                            }
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityAddTraits(selectedTypeIds.isEmpty ? .isSelected : [])
                }

                Section("Types") {
                    ForEach(types) { type in
                        Button {
                            if selectedTypeIds.contains(type.id) {
                                selectedTypeIds.remove(type.id)
                            } else {
                                selectedTypeIds.insert(type.id)
                            }
                        } label: {
                            HStack {
                                Image(systemName: iconIdToSFSymbol(type.icon))
                                    .foregroundStyle(.ncSecondary)
                                    .frame(width: 24)
                                    .accessibilityHidden(true)
                                Text(type.name)
                                    .foregroundStyle(.primary)
                                Spacer()
                                if selectedTypeIds.contains(type.id) {
                                    Image(systemName: "checkmark")
                                        .foregroundStyle(.blue)
                                        .accessibilityHidden(true)
                                }
                            }
                        }
                        .buttonStyle(.plain)
                        .accessibilityAddTraits(selectedTypeIds.contains(type.id) ? .isSelected : [])
                    }
                }
            }
            .navigationTitle("Select Type")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        dismiss()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Done") {
                        let ordered = types.filter { selectedTypeIds.contains($0.id) }.map { $0.id }
                        onDone(ordered)
                        dismiss()
                    }
                    .fontWeight(.semibold)
                }
            }
        }
        .presentationDetents([.medium, .large])
    }
}
