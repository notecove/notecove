import SwiftUI

/// Sidebar section showing smart folders for a storage directory
struct SmartFoldersSidebarSection: View {
    let sdId: String

    @State private var smartFolders: [SmartFolder] = []
    @State private var isExpanded = true
    @State private var showingCreateSheet = false
    @State private var editingFolder: SmartFolder?
    @State private var deletingFolder: SmartFolder?

    @Environment(\.accessibilityReduceMotion) private var reduceMotion
    @Environment(\.colorSchemeContrast) private var colorSchemeContrast

    var body: some View {
        Group {
            // Section header (always show so user can create)
            HStack(spacing: 4) {
                Button {
                    if reduceMotion {
                        isExpanded.toggle()
                    } else {
                        withAnimation { isExpanded.toggle() }
                    }
                } label: {
                    Image(systemName: isExpanded ? "chevron.down" : "chevron.right")
                        .font(.caption)
                        .foregroundStyle(.ncSecondary)
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel(isExpanded ? "Collapse smart folders" : "Expand smart folders")
                .accessibilityHint("Double tap to \(isExpanded ? "collapse" : "expand") the smart folders section")

                Label("Smart Folders", systemImage: "line.3.horizontal.decrease")
                    .fontWeight(.medium)
                    .foregroundStyle(.ncSecondary)
                    .font(.caption)
                    .accessibilityLabel("Smart Folders section")

                Spacer()

                Button {
                    showingCreateSheet = true
                } label: {
                    Image(systemName: "plus")
                        .font(.caption)
                        .foregroundStyle(.ncSecondary)
                        .frame(minWidth: 44, minHeight: 44)
                        .contentShape(Rectangle())
                }
                .buttonStyle(.plain)
                .accessibilityLabel("New smart folder")
                .accessibilityHint("Double tap to create a new smart folder")
            }
            .padding(.leading, 20)
            .padding(.trailing, 8)
            .background(colorSchemeContrast == .increased ? Color(.systemBackground) : Color.clear)

            if isExpanded {
                ForEach(smartFolders) { folder in
                    smartFolderRow(folder)
                }
            }
        }
        .onAppear { loadData() }
        .onReceive(NotificationCenter.default.publisher(for: .smartFoldersDidChange)) { _ in
            loadData()
        }
        .sheet(isPresented: $showingCreateSheet) {
            SmartFolderEditorView(
                sdId: sdId,
                existingFolder: nil,
                onSave: { showingCreateSheet = false },
                onCancel: { showingCreateSheet = false }
            )
        }
        .sheet(item: $editingFolder) { folder in
            SmartFolderEditorView(
                sdId: sdId,
                existingFolder: folder,
                onSave: { editingFolder = nil },
                onCancel: { editingFolder = nil }
            )
        }
        .alert("Delete Smart Folder?", isPresented: Binding(
            get: { deletingFolder != nil },
            set: { if !$0 { deletingFolder = nil } }
        )) {
            Button("Delete", role: .destructive) {
                if let folder = deletingFolder {
                    deleteSmartFolder(folder)
                }
                deletingFolder = nil
            }
            Button("Cancel", role: .cancel) {
                deletingFolder = nil
            }
        } message: {
            if let folder = deletingFolder {
                Text("Are you sure you want to delete \"\(folder.name)\"?")
            }
        }
    }

    @ViewBuilder
    private func smartFolderRow(_ folder: SmartFolder) -> some View {
        let smartFolderId = "smart-folder:\(folder.id)"

        HStack(spacing: 4) {
            // Indent: 20 inside SD + 20 for no chevron
            Spacer().frame(width: 40)
            Spacer().frame(width: 20)

            Label(folder.name, systemImage: folder.icon.systemImage)
        }
        .tag(FolderSelection(sdId: sdId, folderId: smartFolderId))
        .contextMenu {
            Button {
                editingFolder = folder
            } label: {
                Label("Edit", systemImage: "pencil")
            }

            Button(role: .destructive) {
                deletingFolder = folder
            } label: {
                Label("Delete", systemImage: "trash")
            }
        }
    }

    // MARK: - Data Loading

    func loadData() {
        Task { @MainActor in
            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else {
                smartFolders = []
                return
            }

            do {
                let records = try dbManager.fetchSmartFolders(sdId: sdId)
                smartFolders = records.map { SmartFolder(from: $0) }
            } catch {
                NSLog("[SmartFoldersSidebarSection] Error loading smart folders: \(error)")
                smartFolders = []
            }
        }
    }

    // MARK: - Delete

    private func deleteSmartFolder(_ folder: SmartFolder) {
        Task { @MainActor in
            do {
                try await FolderDataBridge.shared.deleteSmartFolder(sdId: sdId, folderId: folder.id)
                try DatabaseManager.shared.deleteSmartFolder(id: folder.id)
                NotificationCenter.default.post(name: .smartFoldersDidChange, object: nil)
            } catch {
                NSLog("[SmartFoldersSidebarSection] Delete error: \(error)")
            }
        }
    }
}
