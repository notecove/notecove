import SwiftUI

/**
 * Debug utilities view for testing shared utilities
 *
 * Available only in DEBUG builds. Provides UI for:
 * - Tag extraction testing
 * - Folder path building
 * - Note state inspection
 *
 * Access via Settings > Debug Utilities (DEBUG builds only)
 */
#if DEBUG
struct DebugUtilitiesView: View {
    @State private var selectedTab = 0

    var body: some View {
        NavigationView {
            TabView(selection: $selectedTab) {
                TagExtractionTester()
                    .tabItem {
                        Label("Tags", systemImage: "number")
                    }
                    .tag(0)

                FolderPathTester()
                    .tabItem {
                        Label("Paths", systemImage: "folder")
                    }
                    .tag(1)

                NoteStateInspector()
                    .tabItem {
                        Label("Notes", systemImage: "doc.text")
                    }
                    .tag(2)
            }
            .navigationTitle("Debug Utilities")
            .navigationBarTitleDisplayMode(.inline)
        }
    }
}

// MARK: - Tag Extraction Tester

struct TagExtractionTester: View {
    @State private var inputText = "Try typing some #tags in this #example text"
    @State private var extractedTags: [String] = []

    var body: some View {
        List {
            Section("Input Text") {
                TextEditor(text: $inputText)
                    .frame(minHeight: 100)
                    .font(.body)
                    .onChange(of: inputText) { _, newValue in
                        extractTags(from: newValue)
                    }

                Button("Extract Tags") {
                    extractTags(from: inputText)
                }
                .buttonStyle(.borderedProminent)
            }

            Section("Extracted Tags (\(extractedTags.count))") {
                if extractedTags.isEmpty {
                    Text("No tags found")
                        .foregroundColor(.secondary)
                        .italic()
                } else {
                    ForEach(extractedTags, id: \.self) { tag in
                        HStack {
                            Text("#\(tag)")
                                .font(.body)
                            Spacer()
                            Text("Tag")
                                .font(.caption)
                                .foregroundColor(.secondary)
                        }
                    }
                }
            }

            Section("Examples") {
                Button("Simple Tags") {
                    inputText = "This has #work and #personal tags"
                }
                Button("Multiple Tags") {
                    inputText = "#project #urgent #followup #review"
                }
                Button("Mixed Content") {
                    inputText = """
                    Meeting notes for #Q1-planning
                    - Review #budget for next quarter
                    - Discuss #hiring priorities
                    - Plan #product roadmap
                    """
                }
            }
        }
        .onAppear {
            extractTags(from: inputText)
        }
    }

    private func extractTags(from text: String) {
        let bridge = SharedUtilitiesBridge.shared
        extractedTags = bridge.extractTags(from: text)
        DebugLogger.logTagExtraction(text: text, tags: extractedTags)
    }
}

// MARK: - Folder Path Tester

struct FolderPathTester: View {
    @State private var selectedFolderId: String?
    @State private var folderPath = ""
    @State private var notePath: String?
    @State private var sdName = "My Notes"
    @State private var useSDName = true

    // Sample folder hierarchy
    private let sampleFolders: [FolderInfo] = [
        FolderInfo(
            id: "folder-1",
            name: "Work",
            parentId: nil,
            sdId: "sd-1",
            order: 0,
            deleted: false
        ),
        FolderInfo(
            id: "folder-2",
            name: "Projects",
            parentId: "folder-1",
            sdId: "sd-1",
            order: 0,
            deleted: false
        ),
        FolderInfo(
            id: "folder-3",
            name: "2024",
            parentId: "folder-2",
            sdId: "sd-1",
            order: 0,
            deleted: false
        ),
        FolderInfo(
            id: "folder-4",
            name: "Personal",
            parentId: nil,
            sdId: "sd-1",
            order: 1,
            deleted: false
        ),
        FolderInfo(
            id: "folder-5",
            name: "Health",
            parentId: "folder-4",
            sdId: "sd-1",
            order: 0,
            deleted: false
        ),
    ]

    var body: some View {
        List {
            Section("Sample Folders") {
                ForEach(sampleFolders) { folder in
                    Button {
                        selectedFolderId = folder.id
                        buildPath()
                    } label: {
                        HStack {
                            Text(indentedName(for: folder))
                                .foregroundColor(.primary)
                            Spacer()
                            if selectedFolderId == folder.id {
                                Image(systemName: "checkmark")
                                    .foregroundColor(.blue)
                            }
                        }
                    }
                }
            }

            Section("Storage Directory") {
                Toggle("Include SD Name", isOn: $useSDName)
                    .onChange(of: useSDName) { _, _ in
                        buildPath()
                    }

                if useSDName {
                    TextField("SD Name", text: $sdName)
                        .onChange(of: sdName) { _, _ in
                            buildPath()
                        }
                }
            }

            if let folderId = selectedFolderId {
                Section("Results") {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Folder Path:")
                            .font(.caption)
                            .foregroundColor(.secondary)
                        Text(folderPath.isEmpty ? "(none)" : folderPath)
                            .font(.body)
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Note Path:")
                            .font(.caption)
                            .foregroundColor(.secondary)
                        Text(notePath ?? "(none)")
                            .font(.body)
                    }

                    Button("Log Path Steps") {
                        DebugLogger.logFolderPathSteps(
                            folderId: folderId,
                            folders: sampleFolders
                        )
                    }
                }
            }
        }
    }

    private func indentedName(for folder: FolderInfo) -> String {
        let level = folderLevel(folder)
        let indent = String(repeating: "  ", count: level)
        return indent + folder.name
    }

    private func folderLevel(_ folder: FolderInfo) -> Int {
        var level = 0
        var current = folder
        while let parentId = current.parentId,
              let parent = sampleFolders.first(where: { $0.id == parentId })
        {
            level += 1
            current = parent
        }
        return level
    }

    private func buildPath() {
        guard let folderId = selectedFolderId else { return }

        let bridge = SharedUtilitiesBridge.shared
        folderPath = bridge.buildFolderPath(folderId: folderId, folders: sampleFolders)
        notePath = bridge.getFolderPathForNote(
            folderId: folderId,
            sdName: useSDName ? sdName : nil,
            folders: sampleFolders
        )
    }
}

// MARK: - Note State Inspector

struct NoteStateInspector: View {
    var body: some View {
        List {
            Section("Instructions") {
                Text("This inspector shows the internal state of notes from the database.")
                    .font(.caption)
                    .foregroundColor(.secondary)
            }

            Section("Recent Notes") {
                Text("Note inspection coming soon")
                    .foregroundColor(.secondary)
                    .italic()
            }

            Section("Debug Logging") {
                Button("Log Database State") {
                    logDatabaseState()
                }

                Button("Log Active Storage Directories") {
                    logStorageDirectories()
                }

                Button("Log CRDT Bridge State") {
                    logCRDTBridgeState()
                }
            }
        }
    }

    private func logDatabaseState() {
        DebugLogger.info("Logging database state...", category: .database)
        let dbManager = DatabaseManager.shared
        DebugLogger.debug("Database manager initialized: \(dbManager.isInitialized)", category: .database)
    }

    private func logStorageDirectories() {
        let manager = StorageDirectoryManager.shared
        DebugLogger.info("Logging active storage directories...", category: .storage)
        // Storage directories are managed internally
        DebugLogger.debug("Storage manager active", category: .storage)
    }

    private func logCRDTBridgeState() {
        let crdt = CRDTManager.shared
        DebugLogger.info("CRDT Bridge State", category: .crdt)
        DebugLogger.debug("  Initialized: \(crdt.isInitialized)", category: .crdt)
        if let bridge = crdt.getBridge() {
            let openDocs = bridge.invokeMethod("getOpenDocumentCount", withArguments: [])
            DebugLogger.debug("  Open documents: \(openDocs?.toInt32() ?? 0)", category: .crdt)
        }
    }
}

// MARK: - Preview

struct DebugUtilitiesView_Previews: PreviewProvider {
    static var previews: some View {
        DebugUtilitiesView()
    }
}
#endif
