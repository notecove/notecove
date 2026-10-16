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

                AppStateDebugger()
                    .tabItem {
                        Label("App State", systemImage: "gearshape.2")
                    }
                    .tag(3)

                DebugPathRegistration()
                    .tabItem {
                        Label("Path Reg", systemImage: "externaldrive")
                    }
                    .tag(4)

                SmartFolderDebugger()
                    .tabItem {
                        Label("Smart Folders", systemImage: "folder.badge.gearshape")
                    }
                    .tag(5)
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
                .accessibilityLabel("Extract tags")
                .accessibilityHint("Extracts hashtags from the input text")
            }

            Section("Extracted Tags (\(extractedTags.count))") {
                if extractedTags.isEmpty {
                    Text("No tags found")
                        .foregroundColor(.ncSecondary)
                        .italic()
                } else {
                    ForEach(extractedTags, id: \.self) { tag in
                        HStack {
                            Text("#\(tag)")
                                .font(.body)
                            Spacer()
                            Text("Tag")
                                .font(.caption)
                                .foregroundColor(.ncSecondary)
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
                                    .accessibilityHidden(true)
                            }
                        }
                    }
                    .accessibilityLabel(folder.name)
                    .accessibilityHint("Select this folder to build its path")
                    .accessibilityAddTraits(selectedFolderId == folder.id ? .isSelected : [])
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
                            .foregroundColor(.ncSecondary)
                        Text(folderPath.isEmpty ? "(none)" : folderPath)
                            .font(.body)
                    }

                    VStack(alignment: .leading, spacing: 8) {
                        Text("Note Path:")
                            .font(.caption)
                            .foregroundColor(.ncSecondary)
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
    @EnvironmentObject private var crdtManager: CRDTManager

    var body: some View {
        List {
            Section("Instructions") {
                Text("This inspector shows the internal state of notes from the database.")
                    .font(.caption)
                    .foregroundColor(.ncSecondary)
            }

            Section("Recent Notes") {
                Text("Note inspection coming soon")
                    .foregroundColor(.ncSecondary)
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
        _ = StorageDirectoryManager.shared
        DebugLogger.info("Logging active storage directories...", category: .storage)
        // Storage directories are managed internally
        DebugLogger.debug("Storage manager active", category: .storage)
    }

    private func logCRDTBridgeState() {
        DebugLogger.info("CRDT Bridge State", category: .crdt)
        DebugLogger.debug("  Initialized: \(crdtManager.isInitialized)", category: .crdt)
        if let bridge = crdtManager.getBridge() {
            let openDocs = bridge.invokeMethod("getOpenDocumentCount", withArguments: [])
            DebugLogger.debug("  Open documents: \(openDocs?.toInt32() ?? 0)", category: .crdt)
        }
    }
}

// MARK: - App State Debugger

struct AppStateDebugger: View {
    @State private var acceptedVersion: String = ""
    @State private var currentVersion: String = ""
    @State private var hasCompletedOnboarding: Bool = false
    @State private var showSetVersionSheet: Bool = false
    @State private var newVersionInput: String = ""

    var body: some View {
        List {
            Section("Legal Acceptance Status") {
                LabeledContent("Current Version") {
                    Text(currentVersion.isEmpty ? "Loading..." : currentVersion)
                        .foregroundStyle(.ncSecondary)
                }

                LabeledContent("Accepted Version") {
                    Text(acceptedVersion.isEmpty ? "Not accepted" : acceptedVersion)
                        .foregroundStyle(acceptedVersion.isEmpty ? .red : .green)
                }

                LabeledContent("Status") {
                    Text(acceptedVersion == currentVersion ? "Up to date" : "Needs acceptance")
                        .foregroundStyle(acceptedVersion == currentVersion ? .green : .orange)
                }
            }

            Section("Onboarding Status") {
                LabeledContent("Completed") {
                    Text(hasCompletedOnboarding ? "Yes" : "No")
                        .foregroundStyle(hasCompletedOnboarding ? .green : .orange)
                }
            }

            Section("Test Actions") {
                Button("Set Accepted Version...") {
                    newVersionInput = acceptedVersion
                    showSetVersionSheet = true
                }

                Button("Reset Legal Acceptance", role: .destructive) {
                    resetLegalAcceptance()
                }
            }

            Section("Quick Tests") {
                Button("Simulate Upgrade (set to 1.0.0)") {
                    setAcceptedVersion("1.0.0")
                }
                .disabled(currentVersion == "1.0.0")

                Button("Set to Current Version") {
                    setAcceptedVersion(currentVersion)
                }
                .disabled(acceptedVersion == currentVersion)
            }

            Section {
                Text("Tip: After changing the accepted version, kill and restart the app to see the legal acceptance screen.")
                    .font(.caption)
                    .foregroundStyle(.ncSecondary)
            }
        }
        .onAppear {
            loadState()
        }
        .sheet(isPresented: $showSetVersionSheet) {
            NavigationView {
                Form {
                    Section {
                        TextField("Version", text: $newVersionInput)
                            .autocapitalization(.none)
                    } header: {
                        Text("Accepted Version")
                    } footer: {
                        Text("Enter any version string (e.g., 1.0.0, 1.0.1, 2.0.0)")
                    }

                    Section("Examples") {
                        Button("1.0.0") { newVersionInput = "1.0.0" }
                        Button("1.0.1") { newVersionInput = "1.0.1" }
                        Button("2.0.0") { newVersionInput = "2.0.0" }
                    }
                }
                .navigationTitle("Set Accepted Version")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") {
                            showSetVersionSheet = false
                        }
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Set") {
                            setAcceptedVersion(newVersionInput)
                            showSetVersionSheet = false
                        }
                        .disabled(newVersionInput.isEmpty)
                    }
                }
            }
        }
    }

    private func loadState() {
        currentVersion = LegalVersionManager.shared.getCurrentLegalVersion()
        acceptedVersion = UserDefaults.standard.string(forKey: "acceptedTermsVersion") ?? ""
        hasCompletedOnboarding = UserDefaults.standard.bool(forKey: "hasCompletedOnboarding")
    }

    private func setAcceptedVersion(_ version: String) {
        if version.isEmpty {
            UserDefaults.standard.removeObject(forKey: "acceptedTermsVersion")
            print("[AppStateDebugger] Legal acceptance cleared")
        } else {
            UserDefaults.standard.set(version, forKey: "acceptedTermsVersion")
            print("[AppStateDebugger] Legal acceptance set to: \(version)")
        }
        loadState()
    }

    private func resetLegalAcceptance() {
        LegalAcceptanceManager.shared.resetAcceptance()
        print("[AppStateDebugger] Legal acceptance reset")
        loadState()
    }
}

// MARK: - Debug Path Registration

/// Register a storage directory by raw filesystem path (simulator only).
/// The simulator runs natively on macOS, so host paths are directly accessible.
struct DebugPathRegistration: View {
    @State private var pathInput = ""
    @State private var statusMessage = ""
    @State private var isError = false

    var body: some View {
        List {
            Section {
                Text("Enter a host Mac filesystem path to register as a storage directory. " +
                     "The folder must contain an SD_ID file.")
                    .font(.caption)
                    .foregroundColor(.ncSecondary)
            }

            Section("Path") {
                TextField("/path/to/storage-directory", text: $pathInput)
                    .autocapitalization(.none)
                    .disableAutocorrection(true)
                    .font(.system(.body, design: .monospaced))

                Button("Register Path") {
                    registerPath()
                }
                .disabled(pathInput.trimmingCharacters(in: .whitespaces).isEmpty)
                .accessibilityLabel("Register path")
                .accessibilityHint("Registers the entered filesystem path as a storage directory")
            }

            if !statusMessage.isEmpty {
                Section("Status") {
                    Text(statusMessage)
                        .foregroundColor(isError ? .red : .green)
                        .font(.caption)
                }
            }

            Section("Registered Directories") {
                let dirs = StorageDirectoryManager.shared.registeredDirectories
                if dirs.isEmpty {
                    Text("None")
                        .foregroundColor(.ncSecondary)
                        .italic()
                } else {
                    ForEach(dirs) { dir in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(dir.name).font(.body)
                            Text(dir.id).font(.caption2).foregroundColor(.ncSecondary)
                            if let url = dir.url {
                                Text(url.path).font(.caption2).foregroundColor(.ncSecondary)
                            }
                        }
                    }
                }
            }
        }
    }

    private func registerPath() {
        let path = pathInput.trimmingCharacters(in: .whitespaces)
        let url = URL(fileURLWithPath: path)
        let fm = FileManager.default

        // Check directory exists
        var isDir: ObjCBool = false
        guard fm.fileExists(atPath: path, isDirectory: &isDir), isDir.boolValue else {
            statusMessage = "Directory not found: \(path)"
            isError = true
            return
        }

        // Read SD_ID
        let sdIdURL = url.appendingPathComponent("SD_ID")
        guard fm.fileExists(atPath: sdIdURL.path) else {
            statusMessage = "No SD_ID file found in \(path)"
            isError = true
            return
        }

        guard let sdId = try? String(contentsOf: sdIdURL, encoding: .utf8)
            .trimmingCharacters(in: .whitespacesAndNewlines),
              !sdId.isEmpty
        else {
            statusMessage = "SD_ID file is empty or unreadable"
            isError = true
            return
        }

        // Read SD-TYPE (optional)
        let sdTypeURL = url.appendingPathComponent("SD-TYPE")
        let sdType = (try? String(contentsOf: sdTypeURL, encoding: .utf8)
            .trimmingCharacters(in: .whitespacesAndNewlines)) ?? "local"

        let name = url.lastPathComponent

        // Register using the test helper (bypasses security scoping)
        StorageDirectoryManager.shared.registerTestDirectory(at: url, id: sdId, name: name)

        // Trigger a full sync so notes/tasks are loaded
        Task {
            try? await BackgroundSyncService.shared.fullSync()
        }

        statusMessage = "Registered '\(name)' (id: \(sdId), type: \(sdType))"
        isError = false
        NSLog("[DebugPathRegistration] Registered path: %@ with SD_ID: %@", path, sdId)
    }
}

// MARK: - Smart Folder Debugger

struct SmartFolderDebugInfo: Identifiable {
    let id: String
    let name: String
    let sdId: String
    let filterJson: String
    let generatedSQL: String
    let params: [String]
    let resultCount: Int
    let errorMessage: String?
    let taskCountForSD: Int
    let tagCountForSD: Int
    let taggedTaskCount: Int
    let emptyContentTaskCount: Int
    let sampleTaskContent: String
    let tagNameNoteCounts: [(String, Int)]
}

struct SmartFolderDebugger: View {
    @State private var folders: [SmartFolderDebugInfo] = []
    @State private var isLoading = false
    @State private var tableStats: String = ""

    var body: some View {
        List {
            Section("Actions") {
                Button("Refresh") {
                    load()
                }
            }

            if !tableStats.isEmpty {
                Section("Table Counts") {
                    Text(tableStats)
                        .font(.caption)
                        .fontDesign(.monospaced)
                }
            }

            if isLoading {
                Section {
                    ProgressView()
                }
            } else if folders.isEmpty {
                Section {
                    Text("No smart folders found")
                        .foregroundStyle(.ncSecondary)
                        .italic()
                }
            } else {
                ForEach(folders) { sf in
                    Section(sf.name) {
                        LabeledContent("SD", value: sf.sdId)
                        LabeledContent("Results", value: "\(sf.resultCount)")
                            .foregroundStyle(sf.errorMessage != nil ? .red : .primary)
                        LabeledContent("Tasks in SD", value: sf.taskCountForSD == -1 ? "err" : "\(sf.taskCountForSD)")
                        LabeledContent("Tags in SD (note_tags)", value: sf.tagCountForSD == -1 ? "err" : "\(sf.tagCountForSD)")
                        LabeledContent("Tagged tasks in SD", value: sf.taggedTaskCount == -1 ? "err" : "\(sf.taggedTaskCount)")
                        LabeledContent("Task notes w/ empty content", value: sf.emptyContentTaskCount == -1 ? "err" : "\(sf.emptyContentTaskCount)")
                        VStack(alignment: .leading, spacing: 2) {
                            Text("Sample task content:")
                                .font(.caption2).fontWeight(.semibold)
                            Text(sf.sampleTaskContent)
                                .font(.caption2).fontDesign(.monospaced)
                        }
                        ForEach(sf.tagNameNoteCounts, id: \.0) { (tag, count) in
                            LabeledContent("Notes with tag '\(tag)'", value: count == -1 ? "err" : "\(count)")
                        }

                        if let err = sf.errorMessage {
                            Text("Error: \(err)")
                                .font(.caption)
                                .foregroundStyle(.red)
                        }

                        VStack(alignment: .leading, spacing: 2) {
                            Text("Filter JSON:")
                                .font(.caption2)
                                .fontWeight(.semibold)
                            Text(sf.filterJson)
                                .font(.caption2)
                                .fontDesign(.monospaced)
                        }

                        VStack(alignment: .leading, spacing: 2) {
                            Text("Generated SQL:")
                                .font(.caption2)
                                .fontWeight(.semibold)
                            Text(sf.generatedSQL)
                                .font(.caption2)
                                .fontDesign(.monospaced)
                        }

                        if !sf.params.isEmpty {
                            VStack(alignment: .leading, spacing: 2) {
                                Text("Params: \(sf.params.joined(separator: ", "))")
                                    .font(.caption2)
                                    .fontDesign(.monospaced)
                            }
                        }
                    }
                }
            }
        }
        .navigationTitle("Smart Folders")
        .onAppear { load() }
    }

    private func load() {
        isLoading = true
        Task { @MainActor in
            folders = loadSmartFolderDebugInfo()
            tableStats = loadTableStats()
            isLoading = false
        }
    }

    private func loadTableStats() -> String {
        let db = DatabaseManager.shared
        guard db.isInitialized else { return "DB not initialized" }
        var lines: [String] = []
        for table in ["notes", "tasks", "smart_folders", "project_states", "note_tags", "tags"] {
            if let count = try? db.getRowCount(tableName: table) {
                lines.append("\(table): \(count)")
            }
        }
        return lines.joined(separator: "\n")
    }

    private func loadSmartFolderDebugInfo() -> [SmartFolderDebugInfo] {
        let db = DatabaseManager.shared
        guard db.isInitialized,
              let allFolders = try? db.fetchAllSmartFolders() else { return [] }

        return allFolders.map { folder in
            let queryInfo = SmartFolderQueryBuilder.buildQuery(
                filterJson: folder.filterJson,
                sortJson: folder.sortJson,
                sdId: folder.sdId
            )

            var resultCount = 0
            var errorMsg: String? = nil
            do {
                let results = try db.executeSmartFolderQuery(record: folder)
                resultCount = results.count
            } catch {
                errorMsg = error.localizedDescription
            }

            let taskCountForSD = (try? db.getTaskCountForSD(sdId: folder.sdId)) ?? -1
            let tagCountForSD = (try? db.getTagCountForSD(sdId: folder.sdId)) ?? -1
            let taggedTaskCount = (try? db.getTaggedTaskCountForSD(sdId: folder.sdId)) ?? -1
            let emptyContentTaskCount = (try? db.getEmptyContentTaskCountForSD(sdId: folder.sdId)) ?? -1
            let sampleTaskContent = (try? db.sampleTaskContentText(sdId: folder.sdId)) ?? "(err)"

            // Extract tag names from filterJson
            let tagParams: [String] = {
                guard let data = folder.filterJson.data(using: .utf8),
                      let json = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
                      let tagFilter = json["tagFilter"] as? [String: Any] else { return [] }
                let includeNames = tagFilter["includeTagNames"] as? [String] ?? []
                let excludeNames = tagFilter["excludeTagNames"] as? [String] ?? []
                return includeNames + excludeNames
            }()
            let tagNameNoteCounts: [(String, Int)] = tagParams.map { tag in
                let count = (try? db.getNoteCountForTagName(tag, sdId: folder.sdId)) ?? -1
                return (tag, count)
            }

            return SmartFolderDebugInfo(
                id: folder.id, name: folder.name, sdId: folder.sdId,
                filterJson: folder.filterJson,
                generatedSQL: queryInfo?.sql ?? "(build failed — CRDT bridge not initialized?)",
                params: queryInfo?.params.map { "\($0)" } ?? [],
                resultCount: resultCount,
                errorMessage: errorMsg,
                taskCountForSD: taskCountForSD,
                tagCountForSD: tagCountForSD,
                taggedTaskCount: taggedTaskCount,
                emptyContentTaskCount: emptyContentTaskCount,
                sampleTaskContent: sampleTaskContent,
                tagNameNoteCounts: tagNameNoteCounts
            )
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
