import Foundation

extension String {
    func appendToFile(at url: URL) throws {
        if FileManager.default.fileExists(atPath: url.path) {
            let handle = try FileHandle(forWritingTo: url)
            handle.seekToEndOfFile()
            if let data = self.data(using: .utf8) {
                handle.write(data)
            }
            handle.closeFile()
        } else {
            try self.write(to: url, atomically: true, encoding: .utf8)
        }
    }
}

/// Test data setup for UI tests
/// On simulator: Uses shared macOS test storage directory populated by desktop app
/// On device: Creates empty test storage directory
@MainActor
class TestDataSetup {

    static func createTestData() async throws {
        let logFile = URL(fileURLWithPath: "/tmp/notecove-test-data.log")
        func log(_ message: String) {
            let timestamped = "\(Date()): \(message)\n"
            try? timestamped.appendToFile(at: logFile)
            NSLog("[TestDataSetup] \(message)")
        }

        log("🧪 Creating test data...")

        // Ensure storage directory is registered (may have been done in AppState.init or not)
        let storageDir: StorageDirectoryInfo
        if let activeDir = StorageDirectoryManager.shared.activeDirectory {
            log("Found active storage directory: \(activeDir.name) (\(activeDir.id))")
            storageDir = activeDir

            // Clean up stale data from previous test runs that used this same SD ID.
            // Since AppState.init now uses a fixed GUID, the DB may still have old folders,
            // notes, and projects from prior runs. Delete them so tests start with clean data.
            let sdId = activeDir.id
            log("Cleaning up stale DB data for SD: \(sdId)")
            try? DatabaseManager.shared.deleteAllDataForSD(id: sdId)
            log("DB cleanup complete for SD: \(sdId)")

            // Also clean up the filesystem test storage so CRDT files don't accumulate.
            if let sdURL = activeDir.url {
                for subdir in ["folders", "tasks", "projects", "notes", "virtual-folders"] {
                    let subdirURL = sdURL.appendingPathComponent(subdir)
                    if let files = try? FileManager.default.contentsOfDirectory(atPath: subdirURL.path) {
                        for file in files {
                            try? FileManager.default.removeItem(at: subdirURL.appendingPathComponent(file))
                        }
                    }
                }
                log("Filesystem cleanup complete for: \(sdURL.path)")
            }
        } else {
            log("No active directory, registering test storage...")
            #if targetEnvironment(simulator)
            // Use Documents directory so the desktop E2E test can locate the SD via
            // `xcrun simctl get_app_container <udid> <bundle> data`.
            let documentsURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
            if let encrypted = try await registerEncryptedStorage(in: documentsURL, log: log) {
                storageDir = encrypted
            } else {
            let testStorageURL = documentsURL.appendingPathComponent("notecove-test-storage")

            // Create directories if needed
            try? FileManager.default.createDirectory(at: testStorageURL, withIntermediateDirectories: true)
            try? FileManager.default.createDirectory(at: testStorageURL.appendingPathComponent("folders"), withIntermediateDirectories: true)
            try? FileManager.default.createDirectory(at: testStorageURL.appendingPathComponent("tasks"), withIntermediateDirectories: true)
            try? FileManager.default.createDirectory(at: testStorageURL.appendingPathComponent("projects"), withIntermediateDirectories: true)

            // Register directory
            let guid = UUID().uuidString
            StorageDirectoryManager.shared.registerTestDirectory(
                at: testStorageURL,
                id: guid,
                name: "Test Storage"
            )

            guard let registered = StorageDirectoryManager.shared.activeDirectory else {
                NSLog("[TestDataSetup] ❌ Failed to register storage directory")
                throw NSError(domain: "TestDataSetup", code: 1, userInfo: [NSLocalizedDescriptionKey: "Failed to register storage directory"])
            }
            storageDir = registered
            NSLog("[TestDataSetup] ✅ Registered storage directory: \(storageDir.id)")
            }
            #else
            NSLog("[TestDataSetup] ❌ Test data creation only supported on simulator")
            throw NSError(domain: "TestDataSetup", code: 1, userInfo: [NSLocalizedDescriptionKey: "Test data creation only supported on simulator"])
            #endif
        }

        // Create test projects
        log("About to call createTestProjects with sdId: \(storageDir.id)")
        try await createTestProjects(sdId: storageDir.id)
        log("createTestProjects completed successfully")

        // Create test folders for folder move UI tests
        log("About to call createTestFolders with sdId: \(storageDir.id)")
        let workFolderId = try await createTestFolders(sdId: storageDir.id)
        log("createTestFolders completed successfully")

        // Create test notes in Work folder for note-move UI tests
        log("About to call createTestNotes with sdId: \(storageDir.id)")
        try await createTestNotes(sdId: storageDir.id, workFolderId: workFolderId)
        log("createTestNotes completed successfully")

        // Sync newly created notes to the database so they appear in NoteListView.
        // Notes are created via CRDT (filesystem) but the note list reads from the DB.
        log("About to run second fullSync to sync notes to DB...")
        try? await BackgroundSyncService.shared.fullSync()
        log("Second fullSync completed")

        // Seed tags so the sidebar tag pills (and their accessibility labels) are reachable by the
        // accessibility UITests. Tags normally come from note content; written to the DB cache directly.
        do {
            let dbManager = DatabaseManager.shared
            if var note = try dbManager.getNotesBySd(sdId: storageDir.id).first {
                note.contentText += " #alpha-tag #beta-tag"
                try dbManager.upsertNote(note)
                log("✅ Seeded tags on note \(note.id)")
            }
        } catch {
            log("❌ Failed to seed tags: \(error)")
        }

        // Notify UI to reload — FolderTreeView now uses GRDB observation so no
        // foldersDidChange post is needed; NoteListView still uses notesDidChange.
        NotificationCenter.default.post(name: .notesDidChange, object: nil)
        log("Posted notesDidChange notification")

        // Write completion marker so the desktop E2E test can verify setup finished.
        // Marker path: <SD>/.e2e/test-data-complete.json
        if storageDir.encryption.kind != .plain {
            // An encrypted SD takes no stray plaintext, so its marker lives beside it, not inside
            writeEncryptedMarker(for: storageDir, log: log)
        } else if let sdURL = storageDir.url {
            let e2eDir = sdURL.appendingPathComponent(".e2e")
            let markerURL = e2eDir.appendingPathComponent("test-data-complete.json")
            try? FileManager.default.createDirectory(at: e2eDir, withIntermediateDirectories: true)
            let markerContent = "{\"completed\":true,\"sdId\":\"\(storageDir.id)\",\"timestamp\":\"\(Date())\"}"
            try? markerContent.write(to: markerURL, atomically: true, encoding: .utf8)
            log("✅ Wrote test-data-complete.json marker to \(markerURL.path)")
        } else {
            log("⚠️ Could not write marker: storageDir.url is nil")
        }
    }

    /// `--seed-ticket-autolink-fixture`: writes a deterministic project + task fixture directly
    /// to the local DB cache (bypassing CRDT) for TicketAutolinkUITests (gh#130 Phase 7) to drive
    /// the real ticket-autolink extension end-to-end — Swift's getKnownProjectSlugPrefixes /
    /// resolveSlugPrefix bridge endpoints, the TS resolution + auto-link/picker logic, and the
    /// live WKWebView rendering. CRDT task creation assigns a random ID with no way for a test
    /// to request one, so the ambiguous-match scenario (two task IDs sharing a prefix) can't be
    /// engineered through the normal create-task flow; writing the DB cache rows directly, the
    /// same rows saveTask's sync path would produce, sidesteps that without touching CRDT.
    static func createTicketAutolinkFixture() throws {
        let dbManager = DatabaseManager.shared
        let sdId = "ticket-autolink-fixture-sd"
        let projectId = "ticket-autolink-fixture-project"
        let now = Date()

        try dbManager.saveProject(Project(
            id: projectId,
            sdId: sdId,
            name: "Autolink Fixture",
            slugPrefix: "ATL",
            defaultFolderId: nil,
            deleted: false,
            purged: false,
            createdAt: now,
            modifiedAt: now
        ))

        // Ticket-autolink's candidate scanner only recognizes partial ids drawn from the
        // Crockford Base32 alphabet (excludes i/l/o/u — see CANDIDATE_PATTERN in
        // ticket-autolink.ts) — these ids are deliberately built only from that alphabet
        // so the UI test's typed text is actually recognized as a candidate at all.
        //
        // Ids must also be exactly 26 characters: TASK_LINK_PATTERN (task-link-patterns.ts),
        // which converts the auto-inserted [[T:id|title]] syntax into an actual chip, only
        // matches a 22-26 char id — a too-short id (as these originally were) silently never
        // converts, leaving the raw bracket text and no chip.
        try dbManager.saveTask(NCTask(
            id: "task42a0000000000000000000",
            sdId: sdId,
            title: "Fixture Unique Task",
            projectId: projectId,
            stateId: "fixture-todo",
            slugShort: "ATL-task42a",
            slugFull: "ATL-task42a:0000000000000000000",
            createdAt: now,
            modifiedAt: now
        ))

        // Both IDs deliberately share the "ambtsk" prefix so a partial id as short as
        // "ambtsk" resolves to both tasks, exercising the disambiguation-picker path.
        try dbManager.saveTask(NCTask(
            id: "ambtska0000000000000000000",
            sdId: sdId,
            title: "Fixture Ambiguous One",
            projectId: projectId,
            stateId: "fixture-todo",
            slugShort: "ATL-ambtska",
            slugFull: "ATL-ambtska:0000000000000000000",
            createdAt: now,
            modifiedAt: now
        ))
        try dbManager.saveTask(NCTask(
            id: "ambtskb0000000000000000000",
            sdId: sdId,
            title: "Fixture Ambiguous Two",
            projectId: projectId,
            stateId: "fixture-todo",
            slugShort: "ATL-ambtskb",
            slugFull: "ATL-ambtskb:0000000000000000000",
            createdAt: now,
            modifiedAt: now
        ))
    }

    /// `--encrypted-test-data` with `--e2e-passphrase=<passphrase>`: the e2e SD is an encrypted storage directory at
    /// `Documents/notecove-test-storage-encrypted`. A folder that is already an SD (the host copied one in) is attached
    /// and unlocked; otherwise a new one is created. Returns nil when the flag is absent.
    private static func registerEncryptedStorage(
        in documentsURL: URL, log: (String) -> Void
    ) async throws -> StorageDirectoryInfo? {
        let args = CommandLine.arguments
        guard args.contains("--encrypted-test-data") else { return nil }
        guard let passphrase = args.first(where: { $0.hasPrefix("--e2e-passphrase=") })?
            .dropFirst("--e2e-passphrase=".count), !passphrase.isEmpty
        else {
            throw NSError(domain: "TestDataSetup", code: 2, userInfo: [NSLocalizedDescriptionKey: "--e2e-passphrase= is required"])
        }
        // The host may name the folder (`--encrypted-sd-path=`): a simulator app reads and writes host paths, and a
        // reinstalled app gets a new container, so the host cannot rely on copying into the old one
        let url: URL
        if let hostPath = args.first(where: { $0.hasPrefix("--encrypted-sd-path=") })?.dropFirst("--encrypted-sd-path=".count),
           !hostPath.isEmpty {
            url = URL(fileURLWithPath: String(hostPath), isDirectory: true)
        } else {
            url = documentsURL.appendingPathComponent(encryptedTestStorageName)
        }
        let setup = EncryptedSDSetup(argon2: SDArgon2Params(memoryKiB: 1024, iterations: 1, parallelism: 1))
        let sdId: String
        if FileManager.default.fileExists(atPath: url.appendingPathComponent("SD_ID").path) {
            guard let existingId = StorageDirectory.readSDId(from: url) else {
                throw NSError(domain: "TestDataSetup", code: 3, userInfo: [NSLocalizedDescriptionKey: "attached SD has no id"])
            }
            let result = await setup.unlock(root: url, sdId: existingId, secret: .passphrase(String(passphrase)), remember: nil)
            guard case .unlocked = result else {
                throw NSError(domain: "TestDataSetup", code: 4, userInfo: [NSLocalizedDescriptionKey: "unlock failed: \(result)"])
            }
            sdId = existingId
            log("Attached and unlocked encrypted SD \(sdId)")
        } else {
            try? FileManager.default.removeItem(at: url)
            sdId = try await setup.create(at: url, passphrase: String(passphrase)).sdId
            log("Created encrypted SD \(sdId)")
        }
        let info = SDEncryptionDetector.inspect(url)
        SDEncryptionDetector.apply(info, to: url)
        StorageDirectoryManager.shared.registerTestDirectory(at: url, id: sdId, name: "Encrypted Test Storage", encryption: info)
        return StorageDirectoryManager.shared.activeDirectory
    }

    static let encryptedTestStorageName = "notecove-test-storage-encrypted"

    /// Written beside the encrypted SD (`<sd path>.e2e.json`)
    private static func writeEncryptedMarker(for sd: StorageDirectoryInfo, log: (String) -> Void) {
        guard let sdURL = sd.url else { return }
        let marker = URL(fileURLWithPath: sdURL.path + ".e2e.json")
        let noteCount = (try? DatabaseManager.shared.getNotesBySd(sdId: sd.id).count) ?? -1
        let content = "{\"completed\":true,\"sdId\":\"\(sd.id)\",\"noteCount\":\(noteCount)}"
        try? content.write(to: marker, atomically: true, encoding: .utf8)
        log("✅ Wrote encrypted e2e marker to \(marker.path)")
    }

    /// Create test projects with tasks
    private static func createTestProjects(sdId: String) async throws {
        let logFile = URL(fileURLWithPath: "/tmp/notecove-test-data.log")
        func log(_ message: String) {
            let timestamped = "\(Date()): \(message)\n"
            try? timestamped.appendToFile(at: logFile)
            NSLog("[TestDataSetup] \(message)")
        }

        log("📁 Creating test projects...")

        let crdtManager = CRDTManager.shared
        log("Got CRDT manager, isInitialized: \(crdtManager.isInitialized)")

        // Initialize CRDT if needed
        if !crdtManager.isInitialized {
            log("Initializing CRDT manager...")
            try await crdtManager.initialize()
            log("CRDT manager initialized")
        }

        // Create/open the projects document for this SD
        log("Getting bridge...")
        guard let bridge = crdtManager.getBridge() else {
            log("❌ Bridge not available")
            throw NSError(domain: "TestDataSetup", code: 1, userInfo: [NSLocalizedDescriptionKey: "Bridge not available"])
        }
        log("Got bridge")

        log("Creating projects doc for SD: \(sdId)")
        bridge.invokeMethod("createProjectsDoc", withArguments: [sdId])
        log("Created projects doc")

        // Create 3 test projects
        let projects = [
            ("Test Project Alpha", "TPA"),
            ("Test Project Beta", "TPB"),
            ("Test Project Gamma", "TPG")
        ]

        log("About to create \(projects.count) projects")
        var alphaProjectId: String?
        // Comment seeded on Alpha task 1; written to the DB cache after fullSync (FK needs the task row).
        var seededComment: CommentThreadRecord?
        var betaProjectId: String?
        for (name, slugPrefix) in projects {
            do {
                log("Creating project: \(name)")
                let projectId = try await crdtManager.createProject(
                    sdId: sdId,
                    name: name,
                    slugPrefix: slugPrefix
                )
                if name == "Test Project Alpha" {
                    alphaProjectId = projectId
                } else if name == "Test Project Beta" {
                    betaProjectId = projectId
                }
                log("  ✅ Created project: \(name) (\(projectId))")
            } catch {
                log("  ❌ Failed to create project \(name): \(error)")
            }
        }

        // Add a state and task to Alpha so the kanban board is accessible in UITests
        if let alphaId = alphaProjectId {
            log("Adding state, types, and task to Test Project Alpha (\(alphaId))...")
            do {
                let stateId = "alpha-todo"
                try await crdtManager.addProjectState(
                    sdId: sdId,
                    projectId: alphaId,
                    stateId: stateId,
                    name: "To Do",
                    color: "blue",
                    isTerminal: false,
                    order: 0
                )
                log("  ✅ Added state 'To Do' to Alpha")

                // A board makes the kanban header (New Board / Board Settings) render; the
                // accessibility UITests (AccessibilityB2) need those controls on screen.
                try await crdtManager.addBoard(
                    sdId: sdId,
                    projectId: alphaId,
                    board: KanbanBoardConfig(
                        id: "alpha-board",
                        name: "Alpha Board",
                        boardType: "state-based",
                        columns: [
                            KanbanColumnConfig(
                                id: "alpha-col-todo", name: "To Do", stateId: stateId,
                                filter: nil, color: nil, sortOrder: 0)
                        ]
                    )
                )
                log("  ✅ Added board to Alpha")

                // A custom-filter board (GH #50) so UITests can reach the filter editor
                // (tags/depths/subtree/dates) that only shows for non-state-based boards.
                try await crdtManager.addBoard(
                    sdId: sdId,
                    projectId: alphaId,
                    board: KanbanBoardConfig(
                        id: "alpha-custom-board",
                        name: "Custom Board",
                        boardType: "custom",
                        columns: [
                            KanbanColumnConfig(
                                id: "alpha-custom-col-filtered", name: "Filtered", stateId: nil,
                                filter: nil, color: nil, sortOrder: 0)
                        ]
                    )
                )
                log("  ✅ Added custom board to Alpha")

                // Add types unique to Alpha — used by TypePickerUITests to verify isolation
                try await crdtManager.addProjectType(
                    sdId: sdId,
                    projectId: alphaId,
                    typeId: "alpha-bug",
                    name: "Alpha Bug",
                    icon: "🐛",
                    order: 0
                )
                try await crdtManager.addProjectType(
                    sdId: sdId,
                    projectId: alphaId,
                    typeId: "alpha-feature",
                    name: "Alpha Feature",
                    icon: "✨",
                    order: 1
                )
                log("  ✅ Added types Alpha Bug, Alpha Feature to Alpha")

                // Create 15 tasks so the list is long enough for scroll-position tests
                for i in 1...15 {
                    let taskId = try await crdtManager.createNewTask()
                    try await crdtManager.updateTaskTitle(taskId: taskId, sdId: sdId, title: "Alpha Test Task \(i)")
                    try await crdtManager.moveTaskToProject(
                        taskId: taskId,
                        sdId: sdId,
                        projectId: alphaId,
                        stateId: stateId,
                        typeId: nil,
                        folderId: nil
                    )
                    if i == 1 {
                        // Seed one comment thread so comment-panel UI (Resolve/Delete buttons) is
                        // reachable by the accessibility UITests (AccessibilityB4).
                        // The task doc must be open (loaded) before a comment can be added to it.
                        _ = try await TaskDataBridge.shared.loadTaskState(taskId: taskId, sdId: sdId)
                        let input = CommentThreadInput(
                            noteId: taskId,
                            anchorStartBase64: "",
                            anchorEndBase64: "",
                            originalText: "",
                            authorId: "test-author",
                            authorName: "Test Author",
                            authorHandle: "@tester",
                            content: "Seeded test comment"
                        )
                        let threadId = try await TaskDataBridge.shared.addCommentThread(
                            noteId: taskId, thread: input, sdId: sdId, itemType: "task")
                        let nowMs = Int64(Date().timeIntervalSince1970 * 1000)
                        seededComment = CommentThreadRecord(
                            id: threadId, noteId: taskId, anchorStart: Data(), anchorEnd: Data(),
                            originalText: "", authorId: "test-author", authorName: "Test Author",
                            authorHandle: "@tester", content: "Seeded test comment",
                            created: nowMs, modified: nowMs, resolved: false,
                            resolvedBy: nil, resolvedAt: nil)
                        await TaskDataBridge.shared.closeTask(taskId: taskId)
                    }
                }
                log("  ✅ Created 15 tasks in Alpha (task 1 has a seeded comment)")
            } catch {
                log("  ❌ Failed to set up Alpha state/task: \(error)")
            }
        }

        // Add types unique to Beta — different from Alpha's types to catch cross-project contamination
        if let betaId = betaProjectId {
            log("Adding types to Test Project Beta (\(betaId))...")
            do {
                try await crdtManager.addProjectType(
                    sdId: sdId,
                    projectId: betaId,
                    typeId: "beta-task",
                    name: "Beta Task",
                    icon: "📋",
                    order: 0
                )
                try await crdtManager.addProjectType(
                    sdId: sdId,
                    projectId: betaId,
                    typeId: "beta-chore",
                    name: "Beta Chore",
                    icon: "🧹",
                    order: 1
                )
                log("  ✅ Added types Beta Task, Beta Chore to Beta")
            } catch {
                log("  ❌ Failed to set up Beta types: \(error)")
            }
        }

        // Write project IDs to /tmp so UITests can navigate to them by exact identifier
        let testProjectIds: [String: String] = [
            "alphaId": alphaProjectId ?? "",
            "betaId": betaProjectId ?? ""
        ]
        if let data = try? JSONSerialization.data(withJSONObject: testProjectIds),
           let json = String(data: data, encoding: .utf8) {
            let idsFile = URL(fileURLWithPath: "/tmp/notecove-type-picker-test-ids.json")
            try? json.write(to: idsFile, atomically: true, encoding: .utf8)
            log("  ✅ Wrote type-picker test project IDs to \(idsFile.path)")
        }

        // Trigger sync to populate database with newly created projects and tasks.
        // Note: with the fixed SD GUID and DB cleanup in registerTestStorageDirectorySync(),
        // fullSync() is now fast because syncItemsForNonActiveSDs() has 0 stale SDs to process.
        log("About to run fullSync...")
        try? await BackgroundSyncService.shared.fullSync()
        log("fullSync completed")

        if let seededComment {
            do {
                try DatabaseManager.shared.upsertCommentThread(seededComment)
                log("  ✅ Seeded comment written to DB cache")
            } catch {
                log("  ❌ Failed to write seeded comment to DB: \(error)")
            }
        }

        log("✅ Test projects created")
    }

    /// Create test folders for folder move UI tests.
    /// Creates a "Work" root folder and a "Reports" child folder under it.
    /// Returns the ID of the "Work" folder.
    @discardableResult
    private static func createTestFolders(sdId: String) async throws -> String {
        let logFile = URL(fileURLWithPath: "/tmp/notecove-test-data.log")
        func log(_ message: String) {
            let timestamped = "\(Date()): \(message)\n"
            try? timestamped.appendToFile(at: logFile)
            NSLog("[TestDataSetup] \(message)")
        }

        log("📂 Creating test folders...")

        let folderBridge = FolderDataBridge.shared

        // Open the folder tree (idempotent — creates tree in JS and loads any existing log files)
        do {
            _ = try await folderBridge.loadFolderTreeState(sdId: sdId)
            log("  ✅ Opened folder tree")
        } catch {
            log("  ❌ Failed to open folder tree: \(error)")
            throw error
        }

        var workId: String
        do {
            // Create "Work" root folder
            workId = try await folderBridge.createFolder(sdId: sdId, parentId: nil, name: "Work")
            log("  ✅ Created folder 'Work' (\(workId))")

            // Create "Reports" as child of "Work"
            _ = try await folderBridge.createFolder(sdId: sdId, parentId: workId, name: "Reports")
            log("  ✅ Created folder 'Reports' under Work")
        } catch {
            log("  ❌ Failed to create folders: \(error)")
            await folderBridge.closeFolderTree(sdId: sdId)
            throw error
        }

        await folderBridge.closeFolderTree(sdId: sdId)

        // FolderTreeView uses GRDB observation — DB write above triggers automatic reload.

        log("✅ Test folders created")
        return workId
    }

    /// Create test notes for note-move and maximize-state UI tests.
    /// Creates two notes in the Work folder so maximize-state tests can navigate between them.
    private static func createTestNotes(sdId: String, workFolderId: String) async throws {
        let logFile = URL(fileURLWithPath: "/tmp/notecove-test-data.log")
        func log(_ message: String) {
            let timestamped = "\(Date()): \(message)\n"
            try? timestamped.appendToFile(at: logFile)
            NSLog("[TestDataSetup] \(message)")
        }

        log("📝 Creating test notes...")

        let noteBridge = NoteDataBridge.shared
        if !noteBridge.isInitialized {
            try await noteBridge.initialize()
        }

        do {
            let noteId1 = try await noteBridge.createNewNote(folderId: workFolderId)
            log("  ✅ Created note 1 in Work folder (\(noteId1))")

            let noteId2 = try await noteBridge.createNewNote(folderId: workFolderId)
            log("  ✅ Created note 2 in Work folder (\(noteId2))")

            // Write note IDs to /tmp so UITests can open them by deep link without hardcoding.
            // noteId1 is used by WidgetDeepLinkUITests to simulate a widget cold-launch tap.
            let noteIds: [String: String] = ["deepLinkTestNoteId": noteId1, "noteId2": noteId2]
            if let data = try? JSONSerialization.data(withJSONObject: noteIds),
               let json = String(data: data, encoding: .utf8) {
                let idsFile = URL(fileURLWithPath: "/tmp/notecove-deep-link-test-ids.json")
                try? json.write(to: idsFile, atomically: true, encoding: .utf8)
                log("  ✅ Wrote deep-link test note IDs to \(idsFile.path)")
            }

            // Verify notes are in DB immediately after creation
            if let notesInFolder = try? DatabaseManager.shared.getNotesByFolder(folderId: workFolderId) {
                log("  🔍 DB check: found \(notesInFolder.count) notes with folder_id=\(workFolderId)")
                for n in notesInFolder {
                    log("     note: id=\(n.id), deleted=\(n.deleted), sdId=\(n.sdId), folderId=\(n.folderId ?? "nil")")
                }
            } else {
                log("  ❌ DB check failed: getNotesByFolder threw")
            }

            // Also check all notes in the SD
            if let allNotes = try? DatabaseManager.shared.getNotesBySd(sdId: sdId) {
                log("  🔍 DB check: found \(allNotes.count) total notes for sdId=\(sdId)")
            }
        } catch {
            log("  ❌ Failed to create test notes: \(error)")
            throw error
        }

        log("✅ Test notes created")
    }

    /// Set up test storage on physical iOS device
    private static func setupDeviceTestStorage() async throws {
        NSLog("[TestDataSetup] Running on device - creating test storage in Documents")

        guard let documentsURL = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask).first else {
            NSLog("[TestDataSetup] ❌ Could not get documents directory")
            throw NSError(domain: "TestDataSetup", code: 1, userInfo: [NSLocalizedDescriptionKey: "Could not get documents directory"])
        }

        let testStorageURL = documentsURL.appendingPathComponent("TestStorage")

        // Create basic storage directory structure
        try FileManager.default.createDirectory(at: testStorageURL, withIntermediateDirectories: true)

        // Create required subdirectories
        let foldersDir = testStorageURL.appendingPathComponent("folders")
        let tasksDir = testStorageURL.appendingPathComponent("tasks")
        let projectsDir = testStorageURL.appendingPathComponent("projects")

        try? FileManager.default.createDirectory(at: foldersDir, withIntermediateDirectories: true)
        try? FileManager.default.createDirectory(at: tasksDir, withIntermediateDirectories: true)
        try? FileManager.default.createDirectory(at: projectsDir, withIntermediateDirectories: true)

        NSLog("[TestDataSetup] Created device test storage at: \(testStorageURL.path)")

        // Create or re-register the storage directory
        do {
            let storageInfo = try await StorageDirectoryManager.shared.createStorageDirectory(
                at: documentsURL,
                name: "TestStorage",
                type: "local"
            )

            // Set as active storage directory
            UserDefaults.standard.set(storageInfo.id, forKey: "activeStorageDirectoryId")
            try? DatabaseManager.shared.setActiveStorageDir(id: storageInfo.id)

            NSLog("[TestDataSetup] ✅ Device test storage ready: \(storageInfo.id)")
            NSLog("[TestDataSetup] 📝 NOTE: Test data must be synced to this device via iCloud")
        } catch {
            NSLog("[TestDataSetup] ❌ Failed to set up device test storage: \(error)")
            throw error
        }
    }

    /// UI-test helpers for the encrypted test storage (plaintext simulator directory, not real SD content)
    static func removeTestDirectory(_ url: URL) {
        try? FileManager.default.removeItem(at: url)
    }

    /// Marks a test SD as moved elsewhere so it opens read-only (frozen)
    static func writeFrozenMarker(in sdURL: URL) throws {
        try Data("elsewhere".utf8).write(to: sdURL.appendingPathComponent("MIGRATED_TO"))
    }
}
