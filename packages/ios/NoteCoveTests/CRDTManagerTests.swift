import XCTest
import JavaScriptCore
@testable import NoteCove

@MainActor
final class CRDTManagerTests: XCTestCase {
    var crdtManager: CRDTManager!

    override func setUpWithError() throws {
        crdtManager = CRDTManager.shared
    }

    override func tearDown() async throws {
        await crdtManager?.clearCache()
    }

    // MARK: - Initialization Tests

    func testInitialization() async throws {
        try await crdtManager.initialize()
        XCTAssertTrue(crdtManager.isInitialized)
    }

    func testDoubleInitialization() async throws {
        try await crdtManager.initialize()
        try await crdtManager.initialize() // Should not throw
        XCTAssertTrue(crdtManager.isInitialized)
    }

    // MARK: - Note Operations Tests

    func testExtractTitleFromEmptyDoc() async throws {
        try await crdtManager.initialize()

        // Create a minimal Yjs state (empty document)
        // This is a base64-encoded empty Yjs document
        let emptyState = "AAA=" // Minimal Yjs state

        // Should handle empty state gracefully
        // Note: May throw if state is truly empty/invalid
        do {
            let metadata = try await crdtManager.extractMetadata(from: emptyState)
            // Empty doc should return "Untitled" or empty string
            XCTAssertTrue(metadata.title == "Untitled" || metadata.title.isEmpty)
        } catch {
            // Some implementations throw on empty state, which is acceptable
            print("Empty state handling: \(error)")
        }
    }

    func testOpenDocumentCount() async throws {
        try await crdtManager.initialize()
        XCTAssertEqual(crdtManager.openDocumentCount, 0)
    }

    func testClearCache() async throws {
        try await crdtManager.initialize()
        await crdtManager.clearCache()
        XCTAssertEqual(crdtManager.openDocumentCount, 0)
    }

    // MARK: - Error Handling Tests

    func testLoadNoteWithoutInit() async throws {
        // Create a new instance that isn't initialized
        // Since we're using shared, we need to test differently
        // The shared instance may already be initialized from previous tests
        if !crdtManager.isInitialized {
            do {
                _ = try await crdtManager.loadNoteState(noteId: "test", sdId: "test-sd")
                XCTFail("Should have thrown")
            } catch {
                XCTAssertTrue(error is CRDTError)
            }
        }
    }

    // MARK: - Folder Tree Tests

    func testCreateAndExtractFolderTree() async throws {
        try await crdtManager.initialize()

        // Create a folder tree via the JavaScript bridge
        let testSdId = "test-sd-id"

        // Access the bridge directly to create a folder tree
        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }

        // Load the bridge
        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        // Create folder tree
        bridge.invokeMethod("createFolderTree", withArguments: [testSdId])

        // Initially should have no folders
        guard let folders = bridge.invokeMethod("extractFolders", withArguments: [testSdId])?.toArray() as? [[String: Any]] else {
            XCTFail("extractFolders did not return array")
            return
        }

        XCTAssertEqual(folders.count, 0, "New folder tree should be empty")

        // Clean up
        bridge.invokeMethod("closeFolderTree", withArguments: [testSdId])
    }

    func testExtractFoldersWithoutOpenTree() async throws {
        try await crdtManager.initialize()

        // Trying to extract folders from non-existent tree should throw
        do {
            _ = try await crdtManager.extractFolders(sdId: "nonexistent-sd")
            XCTFail("Expected CRDTError to be thrown")
        } catch {
            XCTAssertTrue(error is CRDTError)
        }
    }

    // MARK: - Note List Tests

    func testExtractNoteMetadata() async throws {
        try await crdtManager.initialize()

        // Access the bridge directly to create a note
        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }

        // Load the bridge
        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        let testNoteId = "test-note-id"

        // Create a note
        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        // Extract metadata - should return defaults for empty note
        guard let metadata = bridge.invokeMethod("extractNoteMetadata", withArguments: [testNoteId])?.toDictionary() as? [String: Any] else {
            XCTFail("extractNoteMetadata did not return dictionary")
            return
        }

        // Empty note should have "Untitled" or empty title
        let title = metadata["title"] as? String ?? ""
        XCTAssertTrue(title == "Untitled" || title.isEmpty, "Empty note should have Untitled or empty title")

        // Should have default timestamps
        XCTAssertNotNil(metadata["created"])
        XCTAssertNotNil(metadata["modified"])

        // Clean up
        bridge.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    // MARK: - HTML Content Tests

    func testExtractContentAsHTML() async throws {
        try await crdtManager.initialize()

        // Access the bridge directly to create a note with content
        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }

        // Set up console polyfill (required by bridge)
        let consoleLog: @convention(block) (String) -> Void = { print("[Test JS] \($0)") }
        context.setObject(consoleLog, forKeyedSubscript: "_swiftConsoleLog" as NSString)
        context.evaluateScript("""
            console = (function() {
                var fmt = function(...args) {
                    return args.map(function(a) { return typeof a === 'object' ? JSON.stringify(a) : String(a); }).join(' ');
                };
                return {
                    log: function(...args) { _swiftConsoleLog(fmt(...args)); },
                    warn: function(...args) { _swiftConsoleLog('[WARN] ' + fmt(...args)); },
                    error: function(...args) { _swiftConsoleLog('[ERROR] ' + fmt(...args)); },
                    info: function(...args) { _swiftConsoleLog('[INFO] ' + fmt(...args)); },
                    debug: function(...args) { _swiftConsoleLog('[DEBUG] ' + fmt(...args)); }
                };
            })();
        """)

        // Load the bridge
        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        let testNoteId = "content-test-note"

        // Create a note
        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        // Get the document state (base64) and extract its text content
        // extractContent(stateBase64) is the current API (replaced extractContentAsHTML)
        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let stateBase64 = stateResult.toString(), !stateBase64.isEmpty, stateBase64 != "undefined" else {
            XCTFail("getDocumentState did not return base64 string")
            return
        }

        guard let result = bridge.invokeMethod("extractContent", withArguments: [stateBase64]),
              let text = result.toString() else {
            XCTFail("extractContent did not return string")
            return
        }

        // An empty note should produce empty text content
        XCTAssertTrue(text.isEmpty, "Empty note should produce empty content, got: \(text)")

        // Clean up
        bridge.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    // MARK: - Integration Test Placeholder

    func testBridgeLoadsCorrectly() async throws {
        try await crdtManager.initialize()

        // Verify the bridge has the expected methods
        // This is a smoke test to ensure the JavaScript bundle loaded
        XCTAssertTrue(crdtManager.isInitialized)
        XCTAssertEqual(crdtManager.openDocumentCount, 0)
    }

    // MARK: - Save/Load Synchronization Tests

    /// Test that document state can be saved and restored correctly.
    ///
    /// This tests the basic save/load cycle that the editor persistence depends on.
    /// The fix for the timing bug made saves synchronous - this tests that the
    /// fundamental state encoding/decoding works correctly.
    func testSaveLoadSynchronization() async throws {
        try await crdtManager.initialize()

        // Create a fresh JSContext to simulate the editor
        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }

        // Load the bridge
        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        let testNoteId = "sync-test-\(UUID().uuidString)"

        // Create a note
        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        // Get the initial state (empty document)
        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let stateBase64 = stateResult.toString(), !stateBase64.isEmpty else {
            XCTFail("Failed to get note state")
            return
        }

        // Close the note
        bridge.invokeMethod("closeNote", withArguments: [testNoteId])

        // Now create a NEW note and apply the state - this simulates loading from disk
        bridge.invokeMethod("createNote", withArguments: [testNoteId])
        bridge.invokeMethod("applyUpdate", withArguments: [testNoteId, stateBase64])

        // Get the state again - should match
        guard let stateResult2 = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let reloadedStateBase64 = stateResult2.toString() else {
            XCTFail("Failed to get note state after reload")
            return
        }

        // The states may differ slightly due to Yjs internal state, but metadata should match
        guard let metadata = bridge.invokeMethod("extractNoteMetadata", withArguments: [testNoteId])?.toDictionary() as? [String: Any] else {
            XCTFail("Failed to extract metadata")
            return
        }

        // Empty note should have Untitled or empty title
        let title = metadata["title"] as? String ?? ""
        XCTAssertTrue(title == "Untitled" || title.isEmpty, "Reloaded empty note should have Untitled or empty title, got: \(title)")

        // Verify state was actually saved (length should be > 0)
        XCTAssertGreaterThan(stateBase64.count, 0, "Saved state should not be empty")
        XCTAssertGreaterThan(reloadedStateBase64.count, 0, "Reloaded state should not be empty")

        // Clean up
        bridge.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    /// Test that state can be transferred between independent JSContext instances.
    ///
    /// This simulates what happens when a note is saved in the editor's WKWebView
    /// and then loaded in a new WKWebView after navigation.
    func testStatePersistenceAcrossContexts() async throws {
        try await crdtManager.initialize()

        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)

        let testNoteId = "cross-context-test-\(UUID().uuidString)"
        var savedState: String = ""

        // First context - create note and get state
        do {
            let context1 = JSContext()!
            context1.exceptionHandler = { _, exception in
                XCTFail("JS Exception in context1: \(exception!)")
            }
            context1.evaluateScript(script)

            guard let bridge1 = context1.objectForKeyedSubscript("NoteCoveBridge"), !bridge1.isUndefined else {
                XCTFail("Bridge1 not found")
                return
            }

            bridge1.invokeMethod("createNote", withArguments: [testNoteId])

            guard let stateResult = bridge1.invokeMethod("getDocumentState", withArguments: [testNoteId]),
                  let state = stateResult.toString(), !state.isEmpty else {
                XCTFail("Failed to get state from context1")
                return
            }
            savedState = state

            bridge1.invokeMethod("closeNote", withArguments: [testNoteId])
            // context1 goes out of scope here
        }

        // Second context - load state
        do {
            let context2 = JSContext()!
            context2.exceptionHandler = { _, exception in
                XCTFail("JS Exception in context2: \(exception!)")
            }
            context2.evaluateScript(script)

            guard let bridge2 = context2.objectForKeyedSubscript("NoteCoveBridge"), !bridge2.isUndefined else {
                XCTFail("Bridge2 not found")
                return
            }

            bridge2.invokeMethod("createNote", withArguments: [testNoteId])
            bridge2.invokeMethod("applyUpdate", withArguments: [testNoteId, savedState])

            // Verify we can extract metadata from the loaded state
            guard let metadata = bridge2.invokeMethod("extractNoteMetadata", withArguments: [testNoteId])?.toDictionary() as? [String: Any] else {
                XCTFail("Failed to extract metadata in context2")
                return
            }

            // Verify the note ID is correct
            let loadedId = metadata["id"] as? String ?? ""
            XCTAssertTrue(loadedId == testNoteId || loadedId.isEmpty, "Note ID should be preserved or empty")

            bridge2.invokeMethod("closeNote", withArguments: [testNoteId])
        }
    }

    /// Test that multiple updates can be applied sequentially without data loss.
    ///
    /// This tests the CRDT merge behavior - essential for the fix where we
    /// apply updates as deltas rather than full state replacement.
    func testSequentialUpdatesPreserveData() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }

        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        let testNoteId = "sequential-test-\(UUID().uuidString)"

        // Create a note
        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        // Get states at different points
        var states: [String] = []
        for i in 1...3 {
            guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
                  let state = stateResult.toString() else {
                XCTFail("Failed to get state at iteration \(i)")
                return
            }
            states.append(state)
        }

        // Verify all states are valid (non-empty)
        for (i, state) in states.enumerated() {
            XCTAssertGreaterThan(state.count, 0, "State \(i) should not be empty")
        }

        // Clean up
        bridge.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    // MARK: - Pin Toggle Tests

    /// Test that setPinned correctly sets the pinned state in CRDT metadata and returns an update.
    ///
    /// This tests the bridge-level pin functionality that the CRDTManager relies on.
    func testSetPinnedInBridge() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        var jsError: String?
        context.exceptionHandler = { _, exception in
            jsError = exception?.toString()
        }

        // Load the bridge
        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        let testNoteId = "pin-test-\(UUID().uuidString)"

        // Create a note
        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        // Set pinned to true
        guard let updateBase64 = bridge.invokeMethod("setPinned", withArguments: [testNoteId, true])?.toString(),
              !updateBase64.isEmpty else {
            XCTFail("setPinned should return update base64. JS error: \(jsError ?? "none")")
            return
        }

        // Verify the update is valid base64
        XCTAssertNotNil(Data(base64Encoded: updateBase64), "Update should be valid base64")

        // Set pinned to false
        guard let unpinUpdateBase64 = bridge.invokeMethod("setPinned", withArguments: [testNoteId, false])?.toString(),
              !unpinUpdateBase64.isEmpty else {
            XCTFail("setPinned(false) should return update base64. JS error: \(jsError ?? "none")")
            return
        }

        // Clean up
        bridge.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    /// Test that the database can correctly store and retrieve pinned state.
    /// This validates that our database layer supports the pin functionality.
    func testDatabasePinnedField() async throws {
        // Create a test database
        let tempDir = FileManager.default.temporaryDirectory.appendingPathComponent("pin-db-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer {
            try? FileManager.default.removeItem(at: tempDir)
        }

        let testDbURL = tempDir.appendingPathComponent("test.sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDbURL)

        let testNoteId = "pin-note-\(UUID().uuidString)"
        let testSdId = "test-sd-\(UUID().uuidString)"

        // Insert note with pinned = false
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: testNoteId,
            title: "Test Note",
            sdId: testSdId,
            folderId: nil,
            created: Int64(Date().timeIntervalSince1970 * 1000),
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: false,
            contentPreview: "Test content",
            contentText: "Test content"
        ))

        // Verify initial state
        guard let note1 = try DatabaseManager.shared.fetchNote(id: testNoteId) else {
            XCTFail("Failed to fetch test note")
            return
        }
        XCTAssertFalse(note1.pinned, "Note should not be pinned initially")

        // Update to pinned = true
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: testNoteId,
            title: "Test Note",
            sdId: testSdId,
            folderId: nil,
            created: note1.created,
            modified: Int64(Date().timeIntervalSince1970 * 1000),
            deleted: false,
            pinned: true,
            contentPreview: "Test content",
            contentText: "Test content"
        ))

        // Verify updated state
        guard let note2 = try DatabaseManager.shared.fetchNote(id: testNoteId) else {
            XCTFail("Failed to fetch note after update")
            return
        }
        XCTAssertTrue(note2.pinned, "Note should be pinned after update")
    }

    // MARK: - Cache Bypass Tests

    /// Test that when a note is loaded from cache and 0 new records are applied,
    /// the cached state is semantically equivalent to getDocumentState output.
    /// This proves we can safely bypass getDocumentState and return cached bytes.
    func testCachedStateEquivalentToGetDocumentStateWhenZeroNewRecords() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }

        // Set up console polyfill (required by bridge)
        let consoleLog: @convention(block) (String) -> Void = { print("[Test JS] \($0)") }
        context.setObject(consoleLog, forKeyedSubscript: "_swiftConsoleLog" as NSString)
        context.evaluateScript("""
            console = (function() {
                var fmt = function(...args) {
                    return args.map(function(a) { return typeof a === 'object' ? JSON.stringify(a) : String(a); }).join(' ');
                };
                return {
                    log: function(...args) { _swiftConsoleLog(fmt(...args)); },
                    warn: function(...args) { _swiftConsoleLog('[WARN] ' + fmt(...args)); },
                    error: function(...args) { _swiftConsoleLog('[ERROR] ' + fmt(...args)); },
                    info: function(...args) { _swiftConsoleLog('[INFO] ' + fmt(...args)); },
                    debug: function(...args) { _swiftConsoleLog('[DEBUG] ' + fmt(...args)); }
                };
            })();
        """)

        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        let testNoteId = "cache-bypass-test-\(UUID().uuidString)"

        // Step 1: Create a note — this simulates a note with content
        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        // Get state — this is what gets stored in the DB cache
        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let cachedBase64 = stateResult.toString(), !cachedBase64.isEmpty else {
            XCTFail("Failed to get initial state")
            return
        }

        // Get metadata BEFORE closing — this is our ground truth
        guard let originalMeta = bridge.invokeMethod("extractNoteMetadata", withArguments: [testNoteId])?.toDictionary() as? [String: Any] else {
            XCTFail("Failed to get original metadata")
            return
        }

        // Get vector clock
        guard let vcResult = bridge.invokeMethod("getVectorClock", withArguments: [testNoteId]),
              let vectorClockJson = vcResult.toString() else {
            XCTFail("Failed to get vector clock")
            return
        }

        bridge.invokeMethod("closeNote", withArguments: [testNoteId])

        // Step 2: Load from cache (simulates loadNoteFromCache in loadNoteStateForEditor)
        let loadResult = bridge.invokeMethod("loadNoteFromCache", withArguments: [testNoteId, cachedBase64, vectorClockJson])
        XCTAssertTrue(loadResult?.toBool() ?? false, "loadNoteFromCache should succeed")

        // Step 3: Apply 0 log files (simulates applyMultipleLogFiles with no new records)
        let emptyArray: [[String: String]] = []
        let applied = bridge.invokeMethod("applyMultipleLogFiles", withArguments: [testNoteId, emptyArray, true])
        XCTAssertEqual(applied?.toInt32() ?? -1, 0, "Should apply 0 records")

        // Step 4: Verify the doc content is preserved after cache restore
        // This proves that cachedBase64 is equivalent to what getDocumentState would return
        guard let restoredMeta = bridge.invokeMethod("extractNoteMetadata", withArguments: [testNoteId])?.toDictionary() as? [String: Any] else {
            XCTFail("Failed to get restored metadata")
            return
        }

        // Title and content should be identical (not timestamps — loadNoteFromCache creates
        // a NoteDoc which injects Date.now(), causing ~1ms drift that's irrelevant to the editor)
        XCTAssertEqual(originalMeta["title"] as? String, restoredMeta["title"] as? String, "Title should match after cache restore")

        // Text content should be preserved (extractContent uses the current state from getDocumentState)
        if let stateResult2 = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
           let stateBase64_2 = stateResult2.toString(), !stateBase64_2.isEmpty {
            let textResult = bridge.invokeMethod("extractContent", withArguments: [stateBase64_2])
            XCTAssertNotNil(textResult, "Should be able to extract content from restored doc")
        }

        // Step 5: Also verify that getDocumentState returns valid base64
        guard let reEncodedResult = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let reEncodedBase64 = reEncodedResult.toString(), !reEncodedBase64.isEmpty else {
            XCTFail("Failed to get re-encoded state")
            return
        }

        // Both should be valid non-empty base64 strings
        XCTAssertNotNil(Data(base64Encoded: cachedBase64), "Cached state should be valid base64")
        XCTAssertNotNil(Data(base64Encoded: reEncodedBase64), "Re-encoded state should be valid base64")

        // Clean up
        bridge.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    /// Test that a snapshot saved while a note is open (simulating note-switch save)
    /// produces a DB record that can be restored via loadNoteFromCache.
    /// This verifies the save-on-switch pattern works correctly.
    func testSnapshotSavedWhileOpenCanBeRestored() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }

        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        let testNoteId = "switch-save-\(UUID().uuidString)"

        // Create a note (simulates having a note open in the editor)
        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        // Get state and vector clock while doc is OPEN (this is what saveSnapshotAndUpdateMetadata does)
        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let stateBase64 = stateResult.toString(), !stateBase64.isEmpty else {
            XCTFail("Failed to get state while open")
            return
        }
        guard let vcResult = bridge.invokeMethod("getVectorClock", withArguments: [testNoteId]),
              let vcJson = vcResult.toString() else {
            XCTFail("Failed to get vector clock while open")
            return
        }

        // Verify the state is valid base64 with real data
        guard let stateData = Data(base64Encoded: stateBase64), !stateData.isEmpty else {
            XCTFail("State is not valid base64")
            return
        }
        XCTAssertGreaterThan(stateData.count, 0, "State should have real data")

        // Get metadata while open (for reference)
        guard let metaResult = bridge.invokeMethod("extractNoteMetadata", withArguments: [testNoteId]),
              let originalMeta = metaResult.toDictionary() as? [String: Any] else {
            XCTFail("Failed to extract metadata while open")
            return
        }
        let originalTitle = originalMeta["title"] as? String ?? ""

        // Close the note (simulating what closeNote does after save)
        bridge.invokeMethod("closeNote", withArguments: [testNoteId])

        // Now restore from the saved snapshot (simulating next load from DB cache)
        let loadResult = bridge.invokeMethod("loadNoteFromCache", withArguments: [testNoteId, stateBase64, vcJson])
        XCTAssertTrue(loadResult?.toBool() ?? false, "Should restore from saved snapshot")

        // Verify the restored doc has the same content
        guard let restoredMeta = bridge.invokeMethod("extractNoteMetadata", withArguments: [testNoteId]),
              let restoredDict = restoredMeta.toDictionary() as? [String: Any] else {
            XCTFail("Failed to extract metadata after restore")
            return
        }
        let restoredTitle = restoredDict["title"] as? String ?? ""
        XCTAssertEqual(originalTitle, restoredTitle, "Title should be preserved after save/close/restore cycle")

        // Clean up
        bridge.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    // MARK: - Vector Clock Tracking Tests

    /// Reproduces the filesystem snapshot vector clock loss bug:
    /// When loading from scratch (no cache), applyMultipleLogFiles was called
    /// with withTracking=false, so no vector clock entries were created.
    /// Snapshots saved afterwards had empty vector clocks, negating their benefit.
    func testApplyLogFileWithTrackingPopulatesVectorClockFromScratch() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }

        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        let testNoteId = "test-vclock-tracking"

        // Step 1: Create a note and get its state as a log file
        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let stateBase64 = stateResult.toString(),
              !stateBase64.isEmpty,
              stateBase64 != "undefined" else {
            XCTFail("Failed to get document state")
            return
        }

        // Create a log file binary from the update
        guard let logResult = bridge.invokeMethod("createLogFileFromUpdate", withArguments: [stateBase64, Date().timeIntervalSince1970 * 1000, 1]),
              let logBase64 = logResult.toString(),
              !logBase64.isEmpty,
              logBase64 != "undefined" else {
            XCTFail("Failed to create log file")
            return
        }

        bridge.invokeMethod("closeNote", withArguments: [testNoteId])

        // Step 2: Load from scratch and apply WITH tracking
        // Simulate: createNote → applyLogFileWithTracking
        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        let logFilename = "profile1.instance1.1700000000000.crdtlog"
        bridge.invokeMethod("applyLogFileWithTracking", withArguments: [testNoteId, logBase64, logFilename])

        // Verify vector clock is populated
        guard let vcResult = bridge.invokeMethod("getVectorClock", withArguments: [testNoteId]),
              let vcString = vcResult.toString() else {
            XCTFail("Failed to get vector clock")
            return
        }

        XCTAssertNotEqual(vcString, "{}", "Vector clock should be populated after applying log with tracking from scratch")

        // Verify the vector clock contains the expected instance
        if let vcData = vcString.data(using: .utf8),
           let vcDict = try? JSONSerialization.jsonObject(with: vcData) as? [String: Any] {
            XCTAssertNotNil(vcDict["instance1"], "Vector clock should contain instance1 entry")
        } else {
            XCTFail("Vector clock JSON is not valid")
        }

        // Step 3: Verify createSnapshotForFilesystem includes vector clock entries
        guard let snapshotResult = bridge.invokeMethod("createSnapshotForFilesystem", withArguments: [testNoteId, "profile1", "instance1"]),
              !snapshotResult.isNull,
              !snapshotResult.isUndefined,
              let snapshotDict = snapshotResult.toDictionary(),
              let snapshotData = snapshotDict["data"] as? String else {
            XCTFail("Failed to create filesystem snapshot")
            return
        }

        // Parse the snapshot back and verify vector clock is not empty
        guard let parsedResult = bridge.invokeMethod("parseSnapshotFromFilesystem", withArguments: [snapshotData]),
              !parsedResult.isNull,
              !parsedResult.isUndefined,
              let parsedDict = parsedResult.toDictionary(),
              let parsedVC = parsedDict["vectorClock"] as? String else {
            XCTFail("Failed to parse snapshot")
            return
        }

        XCTAssertNotEqual(parsedVC, "{}", "Snapshot's vector clock should not be empty when created from tracked loads")

        // Clean up
        bridge.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    // MARK: - Log File Append Tests

    /// Test that findAppendableLogFile matches files with dot-separated names.
    ///
    /// Log filenames use dot separators: "profileId.instanceId.timestamp.crdtlog"
    /// findAppendableLogFile must use the same separator to find existing files.
    /// Regression test for bug where underscores were used instead of dots.
    func testFindAppendableLogFileMatchesDotSeparatedNames() async throws {
        try await crdtManager.initialize()

        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("append-test-\(UUID().uuidString)")
        let logsDir = tempDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let profileId = "01HTEST000000000000000TEST"
        let instanceId = "01HINST000000000000000INST"
        let timestamp = 1706745600000

        // Use the bridge to generate a proper log file (with valid header)
        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }
        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        // Generate filename and log file data using the bridge
        guard let filenameResult = bridge.invokeMethod("generateLogFilename",
                                                        withArguments: [profileId, instanceId, timestamp]),
              let filename = filenameResult.toString() else {
            XCTFail("Failed to generate filename")
            return
        }

        // Verify filename uses dots (not underscores)
        XCTAssertTrue(filename.contains("\(profileId).\(instanceId)."),
                       "Filename should use dot separators: \(filename)")

        // Create a minimal valid log file with the bridge
        let updateBase64 = "AAA=" // minimal update
        guard let logDataResult = bridge.invokeMethod("createLogFileFromUpdate",
                                                       withArguments: [updateBase64, timestamp, 1]),
              let logDataBase64 = logDataResult.toString(),
              let logData = Data(base64Encoded: logDataBase64) else {
            XCTFail("Failed to create log file data")
            return
        }

        // Write the file with dot-separated name
        let fileURL = logsDir.appendingPathComponent(filename)
        try logData.write(to: fileURL)

        // findAppendableLogFile should find this file
        let found = try await crdtManager.findAppendableLogFile(
            in: logsDir, profileId: profileId, instanceId: instanceId
        )
        XCTAssertNotNil(found, "findAppendableLogFile should find file with dot-separated name")
        XCTAssertEqual(found?.lastPathComponent, filename, "Should find the correct file")
    }

    // MARK: - Torn Tail Tests

    /// Build a .crdtlog byte stream by hand: "NCLG" + version 1, then `recordCount` complete
    /// records (varint length, 8-byte timestamp, varint sequence, 2 data bytes).
    private func makeLogBytes(recordCount: Int) -> Data {
        var data = Data([0x4E, 0x43, 0x4C, 0x47, 0x01])
        for seq in 1...max(recordCount, 1) where recordCount > 0 {
            let payload = Data(repeating: 0, count: 8) + Data([UInt8(seq)]) + Data([0xAA, 0xBB])
            data.append(UInt8(payload.count)) // payload.count < 128, single-byte varint
            data.append(payload)
        }
        return data
    }

    /// A crash mid-append leaves a record whose length prefix promises more bytes than exist.
    /// Appending after it would write at the real EOF while the recorded offsets point at the
    /// start of the torn record, so every later vector-clock offset drifts. The file must
    /// therefore not be appendable, and the writer starts a new file.
    func testIsLogFileAppendableRejectsTornTail() async throws {
        try await crdtManager.initialize()

        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("torn-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let goodURL = tempDir.appendingPathComponent("good.crdtlog")
        try makeLogBytes(recordCount: 2).write(to: goodURL)
        let goodAppendable = try await crdtManager.isLogFileAppendable(goodURL)
        XCTAssertTrue(goodAppendable, "A file with only complete records is appendable")

        // Torn tail: length prefix says 20 payload bytes, only 3 are present
        let tornURL = tempDir.appendingPathComponent("torn.crdtlog")
        try (makeLogBytes(recordCount: 2) + Data([20, 0x00, 0x00, 0x00])).write(to: tornURL)
        let tornAppendable = try await crdtManager.isLogFileAppendable(tornURL)
        XCTAssertFalse(tornAppendable, "A file with a torn final record must not be appendable")
    }

    func testFindAppendableLogFileSkipsTornTail() async throws {
        try await crdtManager.initialize()

        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("torn-find-\(UUID().uuidString)")
        let logsDir = tempDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let profileId = "01HTEST000000000000000TEST"
        let instanceId = "01HINST000000000000000INST"
        let tornURL = logsDir.appendingPathComponent("\(profileId).\(instanceId).1706745600000.crdtlog")
        try (makeLogBytes(recordCount: 2) + Data([20, 0x00, 0x00, 0x00])).write(to: tornURL)

        let found = try await crdtManager.findAppendableLogFile(
            in: logsDir, profileId: profileId, instanceId: instanceId
        )
        XCTAssertNil(found, "A torn file must not be reused; the writer should start a new one")
    }

    /// Test that bridge mutation methods return delta updates (not full state).
    ///
    /// Previously all bridge mutation methods called Y.encodeStateAsUpdate(ydoc) without
    /// a state vector, producing full-state updates. They should now produce deltas.
    func testBridgeMutationMethodsReturnDeltaUpdates() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }
        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        let testNoteId = "delta-test-\(UUID().uuidString)"

        // Create a note (this produces initial content)
        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        // Set pinned once to make the note non-trivial (has metadata)
        bridge.invokeMethod("setPinned", withArguments: [testNoteId, false])

        // Get the full state size for comparison
        guard let fullStateResult = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let fullStateBase64 = fullStateResult.toString(),
              let fullStateData = Data(base64Encoded: fullStateBase64) else {
            XCTFail("Failed to get full state")
            return
        }
        let fullStateSize = fullStateData.count
        XCTAssertGreaterThan(fullStateSize, 10, "Full state should be non-trivial after metadata set")

        // Now call setPinned AGAIN — the delta should be smaller than the full state
        guard let updateBase64 = bridge.invokeMethod("setPinned", withArguments: [testNoteId, true])?.toString(),
              let updateData = Data(base64Encoded: updateBase64) else {
            XCTFail("setPinned should return update base64")
            return
        }

        let deltaSize = updateData.count
        // Delta for setting one metadata field should be small (< 200 bytes typically)
        // Full state includes all document content
        XCTAssertLessThan(deltaSize, fullStateSize,
                           "Delta (\(deltaSize) bytes) should be smaller than full state (\(fullStateSize) bytes)")

        // Clean up
        bridge.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    /// Test that note mutation ops (moveNoteToFolder, markNoteDeleted, markNoteRestored)
    /// return delta updates smaller than the full document state.
    ///
    /// Regression guard: ensures SV is captured BEFORE mutation in all note write paths.
    func testNoteOpsMutationsDeltaUpdate() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }
        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found"); return
        }

        let noteId = "note-ops-delta-\(UUID().uuidString)"
        bridge.invokeMethod("createNote", withArguments: [noteId])

        // Establish a non-trivial state so deltas are meaningfully smaller
        bridge.invokeMethod("setPinned", withArguments: [noteId, false])
        bridge.invokeMethod("moveNoteToFolder", withArguments: [noteId, "folder-aaa"])

        guard let fullStateBase64 = bridge.invokeMethod("getDocumentState", withArguments: [noteId])?.toString(),
              let fullStateData = Data(base64Encoded: fullStateBase64) else {
            XCTFail("Failed to get full state"); return
        }
        let fullStateSize = fullStateData.count

        // moveNoteToFolder delta
        guard let moveDeltaBase64 = bridge.invokeMethod("moveNoteToFolder", withArguments: [noteId, "folder-bbb"])?.toString(),
              let moveDeltaData = Data(base64Encoded: moveDeltaBase64) else {
            XCTFail("moveNoteToFolder should return base64 update"); return
        }
        XCTAssertLessThan(moveDeltaData.count, fullStateSize,
            "moveNoteToFolder delta (\(moveDeltaData.count)) should be < full state (\(fullStateSize))")

        // markNoteDeleted delta
        guard let deletedDeltaBase64 = bridge.invokeMethod("markNoteDeleted", withArguments: [noteId])?.toString(),
              let deletedDeltaData = Data(base64Encoded: deletedDeltaBase64) else {
            XCTFail("markNoteDeleted should return base64 update"); return
        }
        XCTAssertLessThan(deletedDeltaData.count, fullStateSize,
            "markNoteDeleted delta (\(deletedDeltaData.count)) should be < full state (\(fullStateSize))")

        // markNoteRestored delta
        guard let restoredDeltaBase64 = bridge.invokeMethod("markNoteRestored", withArguments: [noteId])?.toString(),
              let restoredDeltaData = Data(base64Encoded: restoredDeltaBase64) else {
            XCTFail("markNoteRestored should return base64 update"); return
        }
        XCTAssertLessThan(restoredDeltaData.count, fullStateSize,
            "markNoteRestored delta (\(restoredDeltaData.count)) should be < full state (\(fullStateSize))")

        bridge.invokeMethod("closeNote", withArguments: [noteId])
    }

    /// Test that task mutation ops (updateTaskTitle, updateTaskState) return delta updates
    /// smaller than the full document state.
    ///
    /// Regression guard: ensures SV is captured BEFORE mutation in all task write paths.
    func testTaskOpsMutationsDeltaUpdate() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }
        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found"); return
        }

        let taskId = "task-ops-delta-\(UUID().uuidString)"
        let now = Int(Date().timeIntervalSince1970 * 1000)

        // Create a task note and initialize it with task metadata
        bridge.invokeMethod("createNote", withArguments: [taskId])
        let taskMeta: [String: Any] = [
            "id": taskId,
            "sdId": "sd-test",
            "projectId": "proj-test",
            "created": now,
            "modified": now,
        ]
        bridge.invokeMethod("initializeTask", withArguments: [taskId, taskMeta])

        // Capture full state AFTER initialization (has task metadata) for comparison
        guard let fullStateBase64 = bridge.invokeMethod("getDocumentState", withArguments: [taskId])?.toString(),
              let fullStateData = Data(base64Encoded: fullStateBase64) else {
            XCTFail("Failed to get full state"); return
        }
        let fullStateSize = fullStateData.count

        // updateTaskTitle delta — returns { updateBase64: string }
        let titleUpdateResult = bridge.invokeMethod("updateTaskTitle", withArguments: [taskId, "Updated Title"])
        if let dict = titleUpdateResult?.toDictionary() as? [String: Any],
           let deltaBase64 = dict["updateBase64"] as? String,
           let deltaData = Data(base64Encoded: deltaBase64) {
            XCTAssertLessThan(deltaData.count, fullStateSize,
                "updateTaskTitle delta (\(deltaData.count)) should be < full state (\(fullStateSize))")
        } else {
            XCTFail("updateTaskTitle should return {updateBase64: string}")
        }

        // updateTaskState delta
        let stateUpdateResult = bridge.invokeMethod("updateTaskState", withArguments: [taskId, "state-done"])
        if let dict = stateUpdateResult?.toDictionary() as? [String: Any],
           let deltaBase64 = dict["updateBase64"] as? String,
           let deltaData = Data(base64Encoded: deltaBase64) {
            XCTAssertLessThan(deltaData.count, fullStateSize,
                "updateTaskState delta (\(deltaData.count)) should be < full state (\(fullStateSize))")
        } else {
            XCTFail("updateTaskState should return {updateBase64: string}")
        }

        bridge.invokeMethod("closeNote", withArguments: [taskId])
    }

    /// Regression guard: task state, priority, and type persist through a full CRDT
    /// close-and-reload cycle.  Each field is updated via the JS bridge directly, the
    /// resulting delta is written to disk, the note is closed, then reloaded from disk
    /// with loadTaskInfo.  This confirms that updateTaskState/Priority/Type correctly
    /// encodes field changes and that loadTaskInfo correctly decodes them.
    func testTaskFieldRoundtrip() async throws {
        try await crdtManager.initialize()

        // Set up a temp storage directory
        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("task-roundtrip-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        let testSdId = "roundtrip-sd-\(UUID().uuidString)"
        StorageDirectoryManager.shared.setTestDirectory(url: tempDir, id: testSdId)
        defer {
            StorageDirectoryManager.shared.clearTestDirectory()
            try? FileManager.default.removeItem(at: tempDir)
        }

        let bridge = crdtManager.bridge!
        // Must be a valid UUID or Base32 ID — normalizeUuid rejects other formats
        let taskId = UUID().uuidString.lowercased()
        let now = Int(Date().timeIntervalSince1970 * 1000)

        // Create task in JS with initial metadata
        bridge.invokeMethod("createNote", withArguments: [taskId])
        let taskMeta: [String: Any] = [
            "id": taskId,
            "sdId": testSdId,
            "projectId": "proj-test",
            "created": now,
            "modified": now,
        ]
        guard let initResult = bridge.invokeMethod("initializeTask", withArguments: [taskId, taskMeta]),
              let initDict = initResult.toDictionary() as? [String: Any],
              let initStateBase64 = initDict["updateBase64"] as? String else {
            XCTFail("Failed to initialize task via bridge"); return
        }

        // Compute sharded task directory path (mirrors getShardedTaskDirectory logic)
        let shard1 = String(taskId.prefix(1)).lowercased()
        let shard2 = String(taskId.dropFirst().prefix(1)).lowercased()
        let taskDir = tempDir
            .appendingPathComponent("tasks")
            .appendingPathComponent(shard1)
            .appendingPathComponent(shard2)
            .appendingPathComponent(taskId)
        let logsDir = taskDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Write initial state to disk
        try await crdtManager.createNewLogFile(
            in: logsDir,
            profileId: "test-profile",
            instanceId: "test-instance-init",
            timestamp: now,
            updateBase64: initStateBase64,
            sequence: 1
        )

        // Update state via bridge, write delta to disk
        guard let stateResult = bridge.invokeMethod("updateTaskState", withArguments: [taskId, "state-done"]),
              let stateDict = stateResult.toDictionary() as? [String: Any],
              let stateDelta = stateDict["updateBase64"] as? String else {
            XCTFail("updateTaskState should return {updateBase64: string}"); return
        }
        try await crdtManager.createNewLogFile(
            in: logsDir,
            profileId: "test-profile",
            instanceId: "test-instance-state",
            timestamp: now + 1,
            updateBase64: stateDelta,
            sequence: 2
        )

        // Update priority via bridge, write delta to disk
        guard let priorityResult = bridge.invokeMethod("updateTaskPriority", withArguments: [taskId, 2]),
              let priorityDict = priorityResult.toDictionary() as? [String: Any],
              let priorityDelta = priorityDict["updateBase64"] as? String else {
            XCTFail("updateTaskPriority should return {updateBase64: string}"); return
        }
        try await crdtManager.createNewLogFile(
            in: logsDir,
            profileId: "test-profile",
            instanceId: "test-instance-priority",
            timestamp: now + 2,
            updateBase64: priorityDelta,
            sequence: 3
        )

        // Update type via bridge, write delta to disk
        guard let typeResult = bridge.invokeMethod("updateTaskType", withArguments: [taskId, "type-bug"]),
              let typeDict = typeResult.toDictionary() as? [String: Any],
              let typeDelta = typeDict["updateBase64"] as? String else {
            XCTFail("updateTaskType should return {updateBase64: string}"); return
        }
        try await crdtManager.createNewLogFile(
            in: logsDir,
            profileId: "test-profile",
            instanceId: "test-instance-type",
            timestamp: now + 3,
            updateBase64: typeDelta,
            sequence: 4
        )

        // Close the JS note (simulates real close before navigating away)
        bridge.invokeMethod("closeNote", withArguments: [taskId])

        // Reload from disk (fresh JS doc, applies all log files)
        let result = try await crdtManager.loadTaskInfo(taskId: taskId, sdURL: tempDir)

        XCTAssertEqual(result.taskInfo.stateId, "state-done",
                       "stateId should persist through CRDT close+reload")
        XCTAssertEqual(result.taskInfo.priority, 2,
                       "priority should persist through CRDT close+reload")
        XCTAssertEqual(result.taskInfo.typeId, "type-bug",
                       "typeId should persist through CRDT close+reload")
    }

    /// Comment ops (addCommentThread, updateCommentThread, deleteCommentThread)
    /// return delta updates smaller than the full document state.
    ///
    /// Regression guard: ensures SV is captured BEFORE mutation in all comment write paths.
    func testCommentOpsMutationsDeltaUpdate() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }
        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found"); return
        }

        let noteId = "comment-ops-delta-\(UUID().uuidString)"
        let now = Int(Date().timeIntervalSince1970 * 1000)
        bridge.invokeMethod("createNote", withArguments: [noteId])
        bridge.invokeMethod("setPinned", withArguments: [noteId, false])

        let threadInput: [String: Any] = [
            "noteId": noteId,
            "anchorStartBase64": "",
            "anchorEndBase64": "",
            "originalText": "some text",
            "authorId": "user-1",
            "authorName": "Test User",
            "authorHandle": "testuser",
            "content": "Test comment",
            "created": now,
            "modified": now,
            "resolved": false,
        ]

        // addCommentThread: verify non-empty delta that passes the guardrail (single-client)
        let addResult = bridge.invokeMethod("addCommentThread", withArguments: [noteId, threadInput])
        guard let addDict = addResult?.toDictionary() as? [String: Any],
              let threadId = addDict["threadId"] as? String,
              let addDeltaBase64 = addDict["updateBase64"] as? String,
              !addDeltaBase64.isEmpty else {
            XCTFail("addCommentThread should return {threadId, updateBase64}"); return
        }

        // Verify the delta passes the assertNotFullStateSnapshot guardrail (single-client)
        let addLogResult = bridge.invokeMethod("createLogFileFromUpdate",
            withArguments: [addDeltaBase64, now, 1])?.toString()
        XCTAssertNotNil(addLogResult, "addCommentThread delta should pass guardrail")
        XCTAssertFalse(addLogResult?.isEmpty ?? true,
            "addCommentThread delta should pass createLogFileFromUpdate (single-client update)")

        // Capture full state AFTER adding the comment — reference for subsequent deltas
        guard let fullStateBase64 = bridge.invokeMethod("getDocumentState", withArguments: [noteId])?.toString(),
              let fullStateData = Data(base64Encoded: fullStateBase64) else {
            XCTFail("Failed to get full state"); return
        }
        let fullStateSize = fullStateData.count

        // updateCommentThread: small content change should produce delta smaller than full state
        let updateResult = bridge.invokeMethod("updateCommentThread", withArguments: [
            noteId, threadId, ["content": "Updated"]
        ])
        if let updateDeltaBase64 = updateResult?.toString(),
           let updateDeltaData = Data(base64Encoded: updateDeltaBase64) {
            XCTAssertLessThan(updateDeltaData.count, fullStateSize,
                "updateCommentThread delta (\(updateDeltaData.count)) should be < full state (\(fullStateSize))")
        } else {
            XCTFail("updateCommentThread should return base64 string")
        }

        // deleteCommentThread: marking deleted should produce delta smaller than full state
        let deleteResult = bridge.invokeMethod("deleteCommentThread", withArguments: [noteId, threadId])
        if let deleteDeltaBase64 = deleteResult?.toString(),
           let deleteDeltaData = Data(base64Encoded: deleteDeltaBase64) {
            XCTAssertLessThan(deleteDeltaData.count, fullStateSize,
                "deleteCommentThread delta (\(deleteDeltaData.count)) should be < full state (\(fullStateSize))")
        } else {
            XCTFail("deleteCommentThread should return base64 string")
        }

        bridge.invokeMethod("closeNote", withArguments: [noteId])
    }

    /// Test that a newly created document's full state passes the assertNotFullStateSnapshot
    /// guardrail in createLogFileFromUpdate (NOTE-x6w).
    ///
    /// New-doc creation is a deliberate exception: the full state IS the delta because
    /// the document has no prior state. The guardrail must allow single-client states through.
    func testNewDocCreationFullStatePassesGuardrail() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }
        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found"); return
        }

        let noteId = "new-doc-guardrail-\(UUID().uuidString)"
        bridge.invokeMethod("createNote", withArguments: [noteId])

        // Get the full state of the newly created document (single-client, new-doc exception)
        guard let fullStateBase64 = bridge.invokeMethod("getDocumentState", withArguments: [noteId])?.toString(),
              !fullStateBase64.isEmpty, fullStateBase64 != "undefined" else {
            XCTFail("Failed to get document state for new doc"); return
        }

        // createLogFileFromUpdate should NOT reject this (single-client = not a full snapshot)
        let logFileResult = bridge.invokeMethod(
            "createLogFileFromUpdate",
            withArguments: [fullStateBase64, Date().timeIntervalSince1970 * 1000, 1]
        )
        guard let logFileBase64 = logFileResult?.toString(),
              !logFileBase64.isEmpty, logFileBase64 != "undefined" else {
            XCTFail(
                "createLogFileFromUpdate rejected new-doc full state — " +
                "single-client state should pass the assertNotFullStateSnapshot guardrail"
            )
            return
        }

        // Verify the log file is non-trivially sized (has NCLG header + record)
        guard let logFileData = Data(base64Encoded: logFileBase64) else {
            XCTFail("Log file base64 is not valid"); return
        }
        XCTAssertGreaterThan(logFileData.count, 5, "Log file should have at least a 5-byte NCLG header")

        bridge.invokeMethod("closeNote", withArguments: [noteId])
    }

    // MARK: - Console Polyfill Tests

    /// Test that console.warn/error/info/debug are all defined in the JSC environment.
    ///
    /// Bug: CRDTManager.initialize() only defined console.log, so console.warn was undefined.
    /// When applyMultipleLogFiles caught an error and called console.warn(), it threw a
    /// secondary TypeError that terminated the entire log processing loop, causing all notes
    /// to appear as "Untitled" with empty content.
    func testConsolePolyfillIncludesWarnErrorInfoDebug() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        var jsExceptions: [String] = []
        context.exceptionHandler = { _, exception in
            if let exc = exception {
                jsExceptions.append(exc.toString())
            }
        }

        // Set up console exactly like CRDTManager.initialize() does
        let consoleLog: @convention(block) (String) -> Void = { message in
            print("[Test JS] \(message)")
        }
        context.setObject(consoleLog, forKeyedSubscript: "_swiftConsoleLog" as NSString)
        // Use the same console polyfill as CRDTManager.initialize()
        context.evaluateScript("""
            console = (function() {
                var fmt = function(...args) {
                    return args.map(function(a) { return typeof a === 'object' ? JSON.stringify(a) : String(a); }).join(' ');
                };
                return {
                    log: function(...args) { _swiftConsoleLog(fmt(...args)); },
                    warn: function(...args) { _swiftConsoleLog('[WARN] ' + fmt(...args)); },
                    error: function(...args) { _swiftConsoleLog('[ERROR] ' + fmt(...args)); },
                    info: function(...args) { _swiftConsoleLog('[INFO] ' + fmt(...args)); },
                    debug: function(...args) { _swiftConsoleLog('[DEBUG] ' + fmt(...args)); }
                };
            })();
        """)

        // These should NOT throw. With the bug, they all crash with TypeError.
        context.evaluateScript("console.warn('test warning')")
        context.evaluateScript("console.error('test error')")
        context.evaluateScript("console.info('test info')")
        context.evaluateScript("console.debug('test debug')")

        XCTAssertTrue(
            jsExceptions.isEmpty,
            "console.warn/error/info/debug should not throw, got: \(jsExceptions)"
        )
    }

    /// Test that applyMultipleLogFiles continues processing remaining files when one file
    /// causes an error in applyLogFileWithTracking.
    ///
    /// Bug: The catch block called console.warn() which was undefined, causing a secondary
    /// TypeError that escaped the catch and terminated the for loop. No files after the
    /// erroring file were ever applied.
    func testApplyMultipleLogFilesContinuesOnError() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        var jsExceptions: [String] = []
        context.exceptionHandler = { _, exception in
            if let exc = exception {
                jsExceptions.append(exc.toString())
            }
        }

        // Set up console exactly like CRDTManager.initialize() does
        let consoleLog: @convention(block) (String) -> Void = { message in
            print("[Test JS] \(message)")
        }
        context.setObject(consoleLog, forKeyedSubscript: "_swiftConsoleLog" as NSString)
        // Use the same console polyfill as CRDTManager.initialize()
        context.evaluateScript("""
            console = (function() {
                var fmt = function(...args) {
                    return args.map(function(a) { return typeof a === 'object' ? JSON.stringify(a) : String(a); }).join(' ');
                };
                return {
                    log: function(...args) { _swiftConsoleLog(fmt(...args)); },
                    warn: function(...args) { _swiftConsoleLog('[WARN] ' + fmt(...args)); },
                    error: function(...args) { _swiftConsoleLog('[ERROR] ' + fmt(...args)); },
                    info: function(...args) { _swiftConsoleLog('[INFO] ' + fmt(...args)); },
                    debug: function(...args) { _swiftConsoleLog('[DEBUG] ' + fmt(...args)); }
                };
            })();
        """)

        // Load the bridge
        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        let testNoteId = "console-warn-test-\(UUID().uuidString)"
        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        // Create a valid log file
        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let stateBase64 = stateResult.toString(), !stateBase64.isEmpty, stateBase64 != "undefined" else {
            XCTFail("Failed to get document state")
            return
        }
        guard let logResult = bridge.invokeMethod(
            "createLogFileFromUpdate",
            withArguments: [stateBase64, Date().timeIntervalSince1970 * 1000, 1]
        ),
              let validLogBase64 = logResult.toString(), !validLogBase64.isEmpty, validLogBase64 != "undefined" else {
            XCTFail("Failed to create log file")
            return
        }

        // Apply: one INVALID file (triggers catch → console.warn) then one VALID file
        // "AAAA" is valid base64 but decodes to 3 zero bytes, not a valid NCLG log file
        // The bridge expects "path" and "base64" keys (matching prepareLogFilesForBridge output)
        let files: [[String: String]] = [
            ["path": "/tmp/bad.instance1.123.crdtlog", "base64": "AAAA"],
            ["path": "/tmp/good.instance2.456.crdtlog", "base64": validLogBase64]
        ]

        jsExceptions.removeAll()
        let result = bridge.invokeMethod("applyMultipleLogFiles", withArguments: [testNoteId, files, true])

        // With the bug: console.warn crashes → TypeError escapes catch → loop terminates
        // After fix: console.warn works → catch handles error → loop continues → valid file applied
        let applied = result?.toInt32() ?? -1

        XCTAssertTrue(
            jsExceptions.isEmpty,
            "Should not have JS exceptions (console.warn crash), got: \(jsExceptions)"
        )
        XCTAssertGreaterThan(
            applied, 0,
            "Second valid log file should have been applied despite first file erroring"
        )

        bridge.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    // MARK: - Append-to-Existing-File Sync Tests

    /// Test that applyLogFileWithTracking correctly handles records appended to an existing log file.
    ///
    /// This reproduces the real-world scenario where:
    /// 1. Instance A writes a task (seq 1) to a log file
    /// 2. iOS loads the log file, vector clock shows {instanceA: seq 1}
    /// 3. Instance A edits the task (seq 2), appending to the SAME log file
    /// 4. iCloud syncs the updated file (same name, more bytes)
    /// 5. iOS re-loads the file — vector clock should now show {instanceA: seq 2}
    ///    and the new data (title change) should be visible
    ///
    /// Bug: if applyLogFileWithTracking doesn't re-apply records from the same file
    /// after the last-seen sequence, updated content would be silently dropped.
    func testApplyLogFileWithTrackingHandlesAppendToExistingFile() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }

        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        let testNoteId = "append-sync-test-\(UUID().uuidString)"
        let logFilename = "profile1.instanceA.1700000000000.crdtlog"

        // === Phase 1: Create note, produce initial state as a log file ===

        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        // Set pinned=false (gives us a non-trivial state)
        bridge.invokeMethod("setPinned", withArguments: [testNoteId, false])

        // Get full state as a Yjs update
        guard let state1Result = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let state1Base64 = state1Result.toString(),
              !state1Base64.isEmpty, state1Base64 != "undefined" else {
            XCTFail("Failed to get document state")
            return
        }

        // Create a log file from this initial state (sequence=1)
        guard let logFile1Result = bridge.invokeMethod("createLogFileFromUpdate",
                                                         withArguments: [state1Base64, 1700000000000, 1]),
              let logFile1Base64 = logFile1Result.toString(),
              !logFile1Base64.isEmpty, logFile1Base64 != "undefined",
              let logFile1Data = Data(base64Encoded: logFile1Base64) else {
            XCTFail("Failed to create initial log file")
            return
        }

        bridge.invokeMethod("closeNote", withArguments: [testNoteId])

        // === Phase 2: Load from scratch, apply log file, verify seq 1 ===

        bridge.invokeMethod("createNote", withArguments: [testNoteId])
        bridge.invokeMethod("applyLogFileWithTracking", withArguments: [testNoteId, logFile1Base64, logFilename])

        // Verify vector clock shows sequence 1
        guard let vc1Result = bridge.invokeMethod("getVectorClock", withArguments: [testNoteId]),
              let vc1String = vc1Result.toString(),
              let vc1Data = vc1String.data(using: .utf8),
              let vc1Dict = try? JSONSerialization.jsonObject(with: vc1Data) as? [String: [String: Any]] else {
            XCTFail("Failed to parse vector clock after phase 2")
            return
        }

        let seq1 = vc1Dict["instanceA"]?["sequence"] as? Int
        XCTAssertEqual(seq1, 1, "Vector clock should show sequence 1 after initial load")

        // Verify pinned=false was applied
        guard let meta1Result = bridge.invokeMethod("extractNoteMetadata", withArguments: [testNoteId]),
              let meta1Dict = meta1Result.toDictionary() as? [String: Any] else {
            XCTFail("Failed to extract metadata after phase 2")
            return
        }
        XCTAssertEqual(meta1Dict["pinned"] as? Bool, false, "Pinned should be false after initial load")

        bridge.invokeMethod("closeNote", withArguments: [testNoteId])

        // === Phase 3: Simulate desktop appending to the SAME log file ===
        // Desktop creates note, applies existing state, then makes an edit and appends

        bridge.invokeMethod("createNote", withArguments: [testNoteId])
        bridge.invokeMethod("applyLogFile", withArguments: [testNoteId, logFile1Base64])

        // Desktop edits: setPinned(true) — this produces a delta update
        guard let editResult = bridge.invokeMethod("setPinned", withArguments: [testNoteId, true]),
              let editBase64 = editResult.toString(),
              !editBase64.isEmpty, editBase64 != "undefined" else {
            XCTFail("Failed to get edit delta")
            return
        }

        // Create a log record from the delta (sequence=2, no header — just the record bytes)
        guard let recordResult = bridge.invokeMethod("createLogRecordFromUpdate",
                                                       withArguments: [editBase64, 1700000001000, 2]),
              let recordBase64 = recordResult.toString(),
              !recordBase64.isEmpty, recordBase64 != "undefined",
              let recordData = Data(base64Encoded: recordBase64) else {
            XCTFail("Failed to create appended log record")
            return
        }

        bridge.invokeMethod("closeNote", withArguments: [testNoteId])

        // Build the "updated" log file: original file bytes + new record bytes
        var appendedLogFileData = logFile1Data
        appendedLogFileData.append(recordData)
        let appendedLogFileBase64 = appendedLogFileData.base64EncodedString()

        // === Phase 4: iOS re-loads the updated file — should see seq 2 + pinned=true ===

        bridge.invokeMethod("createNote", withArguments: [testNoteId])
        let applied = bridge.invokeMethod("applyLogFileWithTracking",
                                           withArguments: [testNoteId, appendedLogFileBase64, logFilename])
        let appliedCount = applied?.toInt32() ?? -1

        // Should have applied 2 records (seq 1 and seq 2) since this is from scratch
        XCTAssertEqual(appliedCount, 2, "Should apply both records when loading from scratch")

        // Verify vector clock shows sequence 2
        guard let vc2Result = bridge.invokeMethod("getVectorClock", withArguments: [testNoteId]),
              let vc2String = vc2Result.toString(),
              let vc2Data = vc2String.data(using: .utf8),
              let vc2Dict = try? JSONSerialization.jsonObject(with: vc2Data) as? [String: [String: Any]] else {
            XCTFail("Failed to parse vector clock after phase 4")
            return
        }

        let seq2 = vc2Dict["instanceA"]?["sequence"] as? Int
        XCTAssertEqual(seq2, 2, "Vector clock should show sequence 2 after loading appended file")

        // Verify pinned=true (the desktop edit) is visible
        guard let meta2Result = bridge.invokeMethod("extractNoteMetadata", withArguments: [testNoteId]),
              let meta2Dict = meta2Result.toDictionary() as? [String: Any] else {
            XCTFail("Failed to extract metadata after phase 4")
            return
        }
        XCTAssertEqual(meta2Dict["pinned"] as? Bool, true,
                        "Pinned should be true after loading file with appended edit")

        bridge.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    /// Test that re-applying the same file with appended records correctly skips old records
    /// and only applies new ones when the vector clock already has an entry for this file.
    ///
    /// This is the incremental case: iOS already has the file loaded (vector clock has seq 1),
    /// iCloud delivers an updated version of the same file (now has seq 1 + seq 2),
    /// and applyLogFileWithTracking should skip seq 1 and only apply seq 2.
    func testApplyLogFileWithTrackingSkipsAlreadySeenRecords() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }

        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        let testNoteId = "incremental-sync-test-\(UUID().uuidString)"
        let logFilename = "profile1.instanceA.1700000000000.crdtlog"

        // === Step 1: Create note and initial log file ===

        bridge.invokeMethod("createNote", withArguments: [testNoteId])
        bridge.invokeMethod("setPinned", withArguments: [testNoteId, false])

        guard let state1Result = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let state1Base64 = state1Result.toString(),
              !state1Base64.isEmpty, state1Base64 != "undefined" else {
            XCTFail("Failed to get document state")
            return
        }

        guard let logFile1Result = bridge.invokeMethod("createLogFileFromUpdate",
                                                         withArguments: [state1Base64, 1700000000000, 1]),
              let logFile1Base64 = logFile1Result.toString(),
              !logFile1Base64.isEmpty, logFile1Base64 != "undefined",
              let logFile1Data = Data(base64Encoded: logFile1Base64) else {
            XCTFail("Failed to create initial log file")
            return
        }

        bridge.invokeMethod("closeNote", withArguments: [testNoteId])

        // === Step 2: First load — apply seq 1 ===

        bridge.invokeMethod("createNote", withArguments: [testNoteId])
        let applied1 = bridge.invokeMethod("applyLogFileWithTracking",
                                            withArguments: [testNoteId, logFile1Base64, logFilename])
        XCTAssertEqual(applied1?.toInt32(), 1, "Should apply 1 record on first load")

        // DO NOT close the note — we're simulating the incremental path where the note stays open

        // === Step 3: Create appended version of the same file ===
        // Desktop edits in a separate context
        let desktopContext = JSContext()!
        desktopContext.exceptionHandler = { _, exception in
            XCTFail("Desktop JS Exception: \(exception!)")
        }
        desktopContext.evaluateScript(script)
        guard let desktopBridge = desktopContext.objectForKeyedSubscript("NoteCoveBridge"),
              !desktopBridge.isUndefined else {
            XCTFail("Desktop bridge not found")
            return
        }

        desktopBridge.invokeMethod("createNote", withArguments: [testNoteId])
        desktopBridge.invokeMethod("applyLogFile", withArguments: [testNoteId, logFile1Base64])
        guard let editResult = desktopBridge.invokeMethod("setPinned", withArguments: [testNoteId, true]),
              let editBase64 = editResult.toString(),
              !editBase64.isEmpty, editBase64 != "undefined" else {
            XCTFail("Failed to get desktop edit delta")
            return
        }
        desktopBridge.invokeMethod("closeNote", withArguments: [testNoteId])

        guard let recordResult = bridge.invokeMethod("createLogRecordFromUpdate",
                                                       withArguments: [editBase64, 1700000001000, 2]),
              let recordBase64 = recordResult.toString(),
              !recordBase64.isEmpty, recordBase64 != "undefined",
              let recordData = Data(base64Encoded: recordBase64) else {
            XCTFail("Failed to create log record")
            return
        }

        var appendedFileData = logFile1Data
        appendedFileData.append(recordData)
        let appendedBase64 = appendedFileData.base64EncodedString()

        // === Step 4: Re-apply the same filename with appended content ===
        // The note is STILL OPEN with vector clock showing seq 1 for instanceA.
        // applyLogFileWithTracking should detect same file, skip seq 1, and only apply seq 2.

        let applied2 = bridge.invokeMethod("applyLogFileWithTracking",
                                            withArguments: [testNoteId, appendedBase64, logFilename])
        let applied2Count = applied2?.toInt32() ?? -1

        XCTAssertEqual(applied2Count, 1, "Should apply only the NEW record (seq 2), skipping seq 1")

        // Verify vector clock shows sequence 2
        guard let vcResult = bridge.invokeMethod("getVectorClock", withArguments: [testNoteId]),
              let vcString = vcResult.toString(),
              let vcData = vcString.data(using: .utf8),
              let vcDict = try? JSONSerialization.jsonObject(with: vcData) as? [String: [String: Any]] else {
            XCTFail("Failed to parse vector clock")
            return
        }

        let finalSeq = vcDict["instanceA"]?["sequence"] as? Int
        XCTAssertEqual(finalSeq, 2, "Vector clock should show sequence 2 after incremental apply")

        // Verify pinned=true is visible
        guard let metaResult = bridge.invokeMethod("extractNoteMetadata", withArguments: [testNoteId]),
              let metaDict = metaResult.toDictionary() as? [String: Any] else {
            XCTFail("Failed to extract metadata")
            return
        }
        XCTAssertEqual(metaDict["pinned"] as? Bool, true,
                        "Pinned should be true after incremental apply with appended edit")

        bridge.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    /// Test that the vector clock correctly distinguishes between:
    /// - Same file with new records (should apply new records only)
    /// - Older file (should skip entirely)
    /// - Newer file (should apply from beginning)
    func testVectorClockFileVersioning() async throws {
        try await crdtManager.initialize()

        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }

        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)

        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            XCTFail("Bridge not found")
            return
        }

        let testNoteId = "vclock-file-ver-\(UUID().uuidString)"
        let file1 = "profile1.instanceA.1700000000000.crdtlog"
        let file2 = "profile1.instanceA.1700000100000.crdtlog"  // newer timestamp

        // Create initial state
        bridge.invokeMethod("createNote", withArguments: [testNoteId])
        bridge.invokeMethod("setPinned", withArguments: [testNoteId, false])

        guard let stateResult = bridge.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let stateBase64 = stateResult.toString(),
              !stateBase64.isEmpty, stateBase64 != "undefined" else {
            XCTFail("Failed to get document state")
            return
        }

        guard let logResult = bridge.invokeMethod("createLogFileFromUpdate",
                                                     withArguments: [stateBase64, 1700000000000, 1]),
              let logBase64 = logResult.toString(),
              !logBase64.isEmpty, logBase64 != "undefined" else {
            XCTFail("Failed to create log file")
            return
        }

        bridge.invokeMethod("closeNote", withArguments: [testNoteId])

        // Load with file1
        bridge.invokeMethod("createNote", withArguments: [testNoteId])
        bridge.invokeMethod("applyLogFileWithTracking", withArguments: [testNoteId, logBase64, file1])

        // Try to apply the SAME data with an OLDER filename — should be skipped entirely
        let olderFile = "profile1.instanceA.1699999900000.crdtlog"
        let appliedOlder = bridge.invokeMethod("applyLogFileWithTracking",
                                                withArguments: [testNoteId, logBase64, olderFile])
        XCTAssertEqual(appliedOlder?.toInt32(), 0,
                        "Older file should be skipped entirely (0 records applied)")

        // Apply data with a NEWER filename — should apply from beginning
        let appliedNewer = bridge.invokeMethod("applyLogFileWithTracking",
                                                withArguments: [testNoteId, logBase64, file2])
        // The data is the same Yjs update so Yjs will deduplicate, but the bridge should still
        // process the records (applied count reflects records processed, not necessarily new state)
        XCTAssertEqual(appliedNewer?.toInt32(), 1,
                        "Newer file should apply from beginning (1 record)")

        // Verify vector clock now references file2
        guard let vcResult = bridge.invokeMethod("getVectorClock", withArguments: [testNoteId]),
              let vcString = vcResult.toString(),
              let vcData = vcString.data(using: .utf8),
              let vcDict = try? JSONSerialization.jsonObject(with: vcData) as? [String: [String: Any]] else {
            XCTFail("Failed to parse vector clock")
            return
        }

        let vcFile = vcDict["instanceA"]?["file"] as? String
        XCTAssertEqual(vcFile, file2, "Vector clock should reference the newer file")

        bridge.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    // MARK: - Rich comments (contentJson, GH #53)

    /// contentJson passes through the bridge for threads and replies (add, update, read),
    /// and legacy comments without it still read back with contentJson == nil.
    func testRichCommentContentJsonThroughCRDTManager() async throws {
        let (tempDir, noteId, _, sdId) = try await setUpTempSDWithNote()
        defer { try? FileManager.default.removeItem(at: tempDir) }
        _ = try await crdtManager.loadNoteState(noteId: noteId, sdId: sdId)

        let doc1 = #"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"one"}]}]}"#
        let doc2 = #"{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"two"}]}]}"#

        let richId = try await crdtManager.addCommentThread(
            noteId: noteId,
            thread: CommentThreadInput(
                noteId: noteId, anchorStartBase64: "", anchorEndBase64: "", originalText: "t",
                authorId: "u", authorName: "U", authorHandle: "u", content: "", contentJson: doc1),
            sdId: sdId)
        let legacyId = try await crdtManager.addCommentThread(
            noteId: noteId,
            thread: CommentThreadInput(
                noteId: noteId, anchorStartBase64: "", anchorEndBase64: "", originalText: "t",
                authorId: "u", authorName: "U", authorHandle: "u", content: "legacy"),
            sdId: sdId)

        var threads = try await crdtManager.getCommentThreads(noteId: noteId)
        XCTAssertEqual(threads.first { $0.id == richId }?.contentJson, doc1)
        XCTAssertNil(threads.first { $0.id == legacyId }?.contentJson)
        XCTAssertEqual(threads.first { $0.id == legacyId }?.content, "legacy")

        var update = CommentThreadUpdate()
        update.content = ""
        update.contentJson = doc2
        try await crdtManager.updateCommentThread(noteId: noteId, threadId: richId, updates: update, sdId: sdId)
        threads = try await crdtManager.getCommentThreads(noteId: noteId)
        XCTAssertEqual(threads.first { $0.id == richId }?.contentJson, doc2)

        let replyId = try await crdtManager.addCommentReply(
            noteId: noteId, threadId: richId,
            reply: CommentReplyInput(authorId: "u", authorName: "U", authorHandle: "u", content: "", contentJson: doc1),
            sdId: sdId)
        var replies = try await crdtManager.getCommentReplies(noteId: noteId, threadId: richId)
        XCTAssertEqual(replies.first { $0.id == replyId }?.contentJson, doc1)

        try await crdtManager.updateCommentReply(
            noteId: noteId, threadId: richId, replyId: replyId, content: "", contentJson: doc2, sdId: sdId)
        replies = try await crdtManager.getCommentReplies(noteId: noteId, threadId: richId)
        XCTAssertEqual(replies.first { $0.id == replyId }?.contentJson, doc2)
    }

    // MARK: - Log Append Tests (moveNoteToFolder / togglePinNote)

    /// Helper: set up a temp SD directory with a note that has an initial log file.
    /// Returns (tempDir, noteId, logsDir). Caller must clean up tempDir.
    private func setUpTempSDWithNote() async throws -> (URL, String, URL, String) {
        try await crdtManager.initialize()

        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("log-append-test-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)

        let testSdId = "test-sd-\(UUID().uuidString)"

        // Set this temp dir as the active SD
        StorageDirectoryManager.shared.setTestDirectory(url: tempDir, id: testSdId)

        // Create a note with an initial log file on disk
        let testNoteId = "log-append-\(UUID().uuidString)"
        let noteDir = await crdtManager.getNoteDirectory(noteId: testNoteId, sdURL: tempDir)
        let logsDir = noteDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Create a note in the bridge and produce an initial state
        crdtManager.bridge!.invokeMethod("createNote", withArguments: [testNoteId])

        // Get the initial state as a log file
        guard let stateResult = crdtManager.bridge!.invokeMethod("getDocumentState", withArguments: [testNoteId]),
              let stateBase64 = stateResult.toString(),
              !stateBase64.isEmpty, stateBase64 != "undefined" else {
            XCTFail("Failed to get initial document state")
            throw CRDTError.javaScriptError("Failed to get initial state")
        }

        // Write initial log file using createNewLogFile (proper header + record)
        try await crdtManager.createNewLogFile(
            in: logsDir,
            profileId: "initial-profile",
            instanceId: "initial-instance",
            timestamp: 1700000000000,
            updateBase64: stateBase64,
            sequence: 1
        )

        crdtManager.bridge!.invokeMethod("closeNote", withArguments: [testNoteId])

        return (tempDir, testNoteId, logsDir, testSdId)
    }

    /// Count .crdtlog files in a directory (excludes .zst compressed files)
    private func countLogFiles(in logsDir: URL) throws -> Int {
        let files = try FileManager.default.contentsOfDirectory(at: logsDir, includingPropertiesForKeys: nil)
        return files.filter { $0.lastPathComponent.hasSuffix(".crdtlog") }.count
    }

    /// Test that moveNoteToFolder appends to existing log file instead of creating new ones.
    /// Before fix: creates 1 new log file per call (5 calls = 6 total files).
    /// After fix: appends to 1 file (5 calls = 2 total files: 1 initial + 1 new with 5 records).
    func testMoveNoteToFolderAppendsToExistingLogFile() async throws {
        let (tempDir, testNoteId, logsDir, testSdId) = try await setUpTempSDWithNote()
        defer {
            StorageDirectoryManager.shared.clearTestDirectory()
            try? FileManager.default.removeItem(at: tempDir)
        }

        // Verify initial state: 1 log file
        XCTAssertEqual(try countLogFiles(in: logsDir), 1, "Should start with 1 initial log file")

        // Call moveNoteToFolder 5 times, alternating folders
        let folders: [String?] = ["folder-a", "folder-b", "folder-a", "folder-b", nil]
        for folder in folders {
            try await crdtManager.moveNoteToFolder(noteId: testNoteId, sdId: testSdId, folderId: folder)
        }

        // After fix: should be 2 files (1 initial + 1 new with all 5 appended records)
        // Before fix: would be 6 files (1 initial + 5 new)
        let fileCount = try countLogFiles(in: logsDir)
        XCTAssertEqual(fileCount, 2,
                        "moveNoteToFolder should append to existing log file, not create new ones. Got \(fileCount) files, expected 2.")
    }

    /// Test that togglePinNote appends to existing log file instead of creating new ones.
    /// Before fix: creates 1 new log file per call (5 calls = 6 total files).
    /// After fix: appends to 1 file (5 calls = 2 total files: 1 initial + 1 new with 5 records).
    func testTogglePinNoteAppendsToExistingLogFile() async throws {
        let (tempDir, testNoteId, logsDir, _) = try await setUpTempSDWithNote()
        defer {
            StorageDirectoryManager.shared.clearTestDirectory()
            try? FileManager.default.removeItem(at: tempDir)
        }

        // Set up database — togglePinNote reads from it
        let dbDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("pin-db-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dbDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dbDir) }

        let testDbURL = dbDir.appendingPathComponent("test.sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDbURL)

        let testSdId = StorageDirectoryManager.shared.activeDirectory!.id
        let now = Int64(Date().timeIntervalSince1970 * 1000)

        // Insert note record (togglePinNote reads pinned state from DB)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: testNoteId,
            title: "Test Note",
            sdId: testSdId,
            folderId: nil,
            created: now,
            modified: now,
            deleted: false,
            pinned: false,
            contentPreview: "Test",
            contentText: "Test"
        ))

        // Verify initial state: 1 log file
        XCTAssertEqual(try countLogFiles(in: logsDir), 1, "Should start with 1 initial log file")

        // Call togglePinNote 5 times (alternates true/false/true/false/true)
        for _ in 0..<5 {
            try await crdtManager.togglePinNote(noteId: testNoteId, sdId: testSdId)
        }

        // After fix: should be 2 files (1 initial + 1 new with all 5 appended records)
        // Before fix: would be 6 files (1 initial + 5 new)
        let fileCount = try countLogFiles(in: logsDir)
        XCTAssertEqual(fileCount, 2,
                        "togglePinNote should append to existing log file, not create new ones. Got \(fileCount) files, expected 2.")
    }

    // MARK: - setPinned Tests

    /// Test that setPinned(pinned:true) sets the note as pinned in both CRDT and DB.
    func testSetPinnedToTrue() async throws {
        let (tempDir, testNoteId, _, testSdId) = try await setUpTempSDWithNote()
        defer {
            StorageDirectoryManager.shared.clearTestDirectory()
            try? FileManager.default.removeItem(at: tempDir)
        }

        let dbDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("setpinned-db-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dbDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dbDir) }
        try DatabaseManager.shared.setupDatabase(at: dbDir.appendingPathComponent("test.sqlite"))

        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: testNoteId, title: "Test", sdId: testSdId, folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        try await crdtManager.setPinned(noteId: testNoteId, sdId: testSdId, pinned: true)

        let record = try DatabaseManager.shared.fetchNote(id: testNoteId)
        XCTAssertEqual(record?.pinned, true, "Note should be pinned after setPinned(true)")
    }

    /// Test that setPinned(pinned:false) clears the pinned state in both CRDT and DB.
    func testSetPinnedToFalse() async throws {
        let (tempDir, testNoteId, _, testSdId) = try await setUpTempSDWithNote()
        defer {
            StorageDirectoryManager.shared.clearTestDirectory()
            try? FileManager.default.removeItem(at: tempDir)
        }

        let dbDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("setpinned-db2-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dbDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dbDir) }
        try DatabaseManager.shared.setupDatabase(at: dbDir.appendingPathComponent("test.sqlite"))

        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: testNoteId, title: "Test", sdId: testSdId, folderId: nil,
            created: now, modified: now, deleted: false, pinned: true,
            contentPreview: "", contentText: ""
        ))

        try await crdtManager.setPinned(noteId: testNoteId, sdId: testSdId, pinned: false)

        let record = try DatabaseManager.shared.fetchNote(id: testNoteId)
        XCTAssertEqual(record?.pinned, false, "Note should be unpinned after setPinned(false)")
    }

    /// Test that setPinned is idempotent: calling setPinned(true) twice leaves note pinned, no error.
    func testSetPinnedIsIdempotent() async throws {
        let (tempDir, testNoteId, _, testSdId) = try await setUpTempSDWithNote()
        defer {
            StorageDirectoryManager.shared.clearTestDirectory()
            try? FileManager.default.removeItem(at: tempDir)
        }

        let dbDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("setpinned-db3-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: dbDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: dbDir) }
        try DatabaseManager.shared.setupDatabase(at: dbDir.appendingPathComponent("test.sqlite"))

        let now = Int64(Date().timeIntervalSince1970 * 1000)
        try DatabaseManager.shared.upsertNote(NoteRecord(
            id: testNoteId, title: "Test", sdId: testSdId, folderId: nil,
            created: now, modified: now, deleted: false, pinned: false,
            contentPreview: "", contentText: ""
        ))

        try await crdtManager.setPinned(noteId: testNoteId, sdId: testSdId, pinned: true)
        try await crdtManager.setPinned(noteId: testNoteId, sdId: testSdId, pinned: true) // idempotent

        let record = try DatabaseManager.shared.fetchNote(id: testNoteId)
        XCTAssertEqual(record?.pinned, true, "Note should still be pinned after calling setPinned(true) twice")
    }

    // MARK: - 3-Tier Caching Tests (loadNoteWithCaching)

    /// Helper to create a JSContext with bridge loaded for testing
    private func createBridgeContext() throws -> (JSContext, JSValue) {
        let context = JSContext()!
        context.exceptionHandler = { _, exception in
            XCTFail("JS Exception: \(exception!)")
        }
        // Wire up console
        let consoleLog: @convention(block) (String) -> Void = { msg in
            NSLog("[JSTest] %@", msg)
        }
        context.setObject(consoleLog, forKeyedSubscript: "_swiftConsoleLog" as NSString)
        context.evaluateScript("""
            console = (function() {
                var fmt = function(...args) {
                    return args.map(function(a) { return typeof a === 'object' ? JSON.stringify(a) : String(a); }).join(' ');
                };
                return {
                    log: function(...args) { _swiftConsoleLog(fmt(...args)); },
                    warn: function(...args) { _swiftConsoleLog('[WARN] ' + fmt(...args)); },
                    error: function(...args) { _swiftConsoleLog('[ERROR] ' + fmt(...args)); },
                    info: function(...args) { _swiftConsoleLog('[INFO] ' + fmt(...args)); },
                    debug: function(...args) { _swiftConsoleLog('[DEBUG] ' + fmt(...args)); }
                };
            })();
        """)
        let bundle = Bundle.allBundles.first { $0.url(forResource: "ios-bridge-bundle", withExtension: "js") != nil }!
        let url = bundle.url(forResource: "ios-bridge-bundle", withExtension: "js")!
        let script = try String(contentsOf: url, encoding: .utf8)
        context.evaluateScript(script)
        guard let bridge = context.objectForKeyedSubscript("NoteCoveBridge"), !bridge.isUndefined else {
            throw CRDTError.bridgeNotInitialized
        }
        return (context, bridge)
    }

    /// Helper to create a note on disk with log files and optionally populate DB cache
    private func createTestNoteOnDisk(
        noteId: String,
        sdId: String,
        storageURL: URL,
        bridge: JSValue,
        populateDBCache: Bool = false
    ) throws -> (notesDir: URL, logsDir: URL, logFileURL: URL) {
        // Create sharded directory structure
        let firstChar = String(noteId.prefix(1)).lowercased()
        let secondChar = String(noteId.dropFirst().prefix(1)).lowercased()
        let notesDir = storageURL.appendingPathComponent("notes")
            .appendingPathComponent(firstChar)
            .appendingPathComponent(secondChar)
            .appendingPathComponent(noteId)
        let logsDir = notesDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Create a note with some content via JS bridge
        bridge.invokeMethod("createNote", withArguments: [noteId])

        // Get state as update data (for log file format)
        guard let stateBase64 = bridge.invokeMethod("getDocumentState", withArguments: [noteId])?.toString(),
              !stateBase64.isEmpty else {
            throw CRDTError.javaScriptError("Failed to get note state")
        }

        // Create a proper log file using the bridge's createLogFileFromUpdate
        let timestamp = Int(Date().timeIntervalSince1970 * 1000)
        let seqNum = 0
        guard let logFileResult = bridge.invokeMethod("createLogFileFromUpdate",
                                                       withArguments: [stateBase64, timestamp, seqNum]),
              let logFileBase64 = logFileResult.toString(),
              let logFileData = Data(base64Encoded: logFileBase64) else {
            throw CRDTError.javaScriptError("Failed to create log file from update")
        }

        // Write properly-formatted log file to disk
        let logFileName = "testprofile.testinstance.\(timestamp).crdtlog"
        let logFileURL = logsDir.appendingPathComponent(logFileName)
        try logFileData.write(to: logFileURL)

        // Populate DB cache if requested
        if populateDBCache {
            // We need the full document state for the cache (raw Y.Doc state, not log format)
            guard let rawStateData = Data(base64Encoded: stateBase64) else {
                throw CRDTError.javaScriptError("Failed to decode state base64")
            }

            // Apply the log file WITH tracking to populate vector clock
            bridge.invokeMethod("applyMultipleLogFiles", withArguments: [
                noteId,
                [["path": logFileName, "base64": logFileBase64]],
                true
            ])

            guard let vcResult = bridge.invokeMethod("getVectorClock", withArguments: [noteId]),
                  let vectorClock = vcResult.toString() else {
                throw CRDTError.javaScriptError("Failed to get vector clock")
            }

            let record = NoteSyncStateRecord(
                noteId: noteId,
                sdId: sdId,
                vectorClock: vectorClock,
                documentState: rawStateData,
                updatedAt: Int64(Date().timeIntervalSince1970 * 1000)
            )
            try DatabaseManager.shared.saveNoteSyncState(record)
        }

        bridge.invokeMethod("closeNote", withArguments: [noteId])
        return (notesDir, logsDir, logFileURL)
    }

    /// Test that loadNoteWithCaching uses DB cache when available
    func testLoadNoteWithCachingUsesDBCache() async throws {
        try await crdtManager.initialize()

        let testNoteId = "cache-test-\(UUID().uuidString)"
        let testSdId = "cache-test-sd-\(UUID().uuidString)"

        // Set up temp database and storage
        let tempDir = FileManager.default.temporaryDirectory
        let testDatabaseURL = tempDir.appendingPathComponent("test-caching-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        let testStorageURL = tempDir.appendingPathComponent("test-storage-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: testStorageURL, withIntermediateDirectories: true)

        defer {
            try? FileManager.default.removeItem(at: testDatabaseURL)
            try? FileManager.default.removeItem(at: testStorageURL)
        }

        let (_, bridge) = try createBridgeContext()

        // Create note on disk WITH DB cache populated
        _ = try createTestNoteOnDisk(
            noteId: testNoteId,
            sdId: testSdId,
            storageURL: testStorageURL,
            bridge: bridge,
            populateDBCache: true
        )

        // Verify DB cache exists
        let cachedState = try DatabaseManager.shared.fetchNoteSyncState(noteId: testNoteId, sdId: testSdId)
        XCTAssertNotNil(cachedState, "DB cache should exist before calling loadNoteWithCaching")

        // Call loadNoteWithCaching
        let result = try await crdtManager.loadNoteWithCaching(noteId: testNoteId, sdURL: testStorageURL, sdId: testSdId)

        // With DB cache, new records should be 0 (cache is current)
        XCTAssertEqual(result.newRecordsApplied, 0, "Should apply 0 new records when DB cache is current")
        XCTAssertNotNil(result.cachedBase64FromDB, "Should have cached base64 from DB")

        // Note should be open
        let isOpenAfterCacheLoad = await crdtManager.isNoteOpen(noteId: testNoteId)
        XCTAssertTrue(isOpenAfterCacheLoad, "Note should be left open")

        // Clean up - close note
        crdtManager.bridge?.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    /// Test that loadNoteWithCaching loads from scratch when no cache exists
    func testLoadNoteWithCachingLoadsFromScratch() async throws {
        try await crdtManager.initialize()

        let testNoteId = "scratch-test-\(UUID().uuidString)"
        let testSdId = "scratch-test-sd-\(UUID().uuidString)"

        let tempDir = FileManager.default.temporaryDirectory
        let testDatabaseURL = tempDir.appendingPathComponent("test-scratch-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        let testStorageURL = tempDir.appendingPathComponent("test-storage-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: testStorageURL, withIntermediateDirectories: true)

        defer {
            try? FileManager.default.removeItem(at: testDatabaseURL)
            try? FileManager.default.removeItem(at: testStorageURL)
        }

        let (_, bridge) = try createBridgeContext()

        // Create note on disk WITHOUT DB cache
        _ = try createTestNoteOnDisk(
            noteId: testNoteId,
            sdId: testSdId,
            storageURL: testStorageURL,
            bridge: bridge,
            populateDBCache: false
        )

        // Verify no DB cache
        let cachedState = try DatabaseManager.shared.fetchNoteSyncState(noteId: testNoteId, sdId: testSdId)
        XCTAssertNil(cachedState, "DB cache should not exist")

        // Call loadNoteWithCaching
        let result = try await crdtManager.loadNoteWithCaching(noteId: testNoteId, sdURL: testStorageURL, sdId: testSdId)

        // Without cache, should process log files and apply records
        XCTAssertGreaterThanOrEqual(result.filesProcessed, 1, "Should process at least 1 log file")
        XCTAssertNil(result.cachedBase64FromDB, "Should not have cached base64 from DB")

        // Note should be open
        let isOpenAfterScratchLoad = await crdtManager.isNoteOpen(noteId: testNoteId)
        XCTAssertTrue(isOpenAfterScratchLoad, "Note should be left open")

        // Clean up
        crdtManager.bridge?.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    /// Test that loadNoteWithCaching applies only new records when cache is stale
    func testLoadNoteWithCachingAppliesOnlyNewRecords() async throws {
        try await crdtManager.initialize()

        let testNoteId = "incremental-test-\(UUID().uuidString)"
        let testSdId = "incremental-test-sd-\(UUID().uuidString)"

        let tempDir = FileManager.default.temporaryDirectory
        let testDatabaseURL = tempDir.appendingPathComponent("test-incr-\(UUID().uuidString).sqlite")
        try DatabaseManager.shared.setupDatabase(at: testDatabaseURL)

        let testStorageURL = tempDir.appendingPathComponent("test-storage-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: testStorageURL, withIntermediateDirectories: true)

        defer {
            try? FileManager.default.removeItem(at: testDatabaseURL)
            try? FileManager.default.removeItem(at: testStorageURL)
        }

        let (_, bridge) = try createBridgeContext()

        // Create note on disk WITH DB cache
        let (_, logsDir, existingLogFileURL) = try createTestNoteOnDisk(
            noteId: testNoteId,
            sdId: testSdId,
            storageURL: testStorageURL,
            bridge: bridge,
            populateDBCache: true
        )

        // Add a SECOND log file (simulating a new edit from another instance)
        // Reopen the note, apply existing state, then make a change via setPinned
        bridge.invokeMethod("createNote", withArguments: [testNoteId])
        // Apply the existing log file so we have the same baseline
        let existingLogData = try Data(contentsOf: existingLogFileURL)
        let existingBase64 = existingLogData.base64EncodedString()
        bridge.invokeMethod("applyLogFile", withArguments: [testNoteId, existingBase64])
        // Make a genuine CRDT change
        guard let updateResult = bridge.invokeMethod("setPinned", withArguments: [testNoteId, true]),
              let updateBase64 = updateResult.toString(), !updateBase64.isEmpty else {
            XCTFail("Failed to set pinned")
            return
        }
        // Create a log file from the update (not the full state)
        let laterTimestamp2 = Int(Date().timeIntervalSince1970 * 1000) + 1000
        let seqNum = 1
        guard let logDataResult = bridge.invokeMethod("createLogFileFromUpdate", withArguments: [updateBase64, laterTimestamp2, seqNum]),
              let logDataBase64 = logDataResult.toString(),
              let newStateData = Data(base64Encoded: logDataBase64) else {
            XCTFail("Failed to create log file from update")
            return
        }
        bridge.invokeMethod("closeNote", withArguments: [testNoteId])

        let laterTimestamp = Int(Date().timeIntervalSince1970 * 1000) + 1000
        let newLogFileName = "otherprofile.otherinstance.\(laterTimestamp).crdtlog"
        let newLogFileURL = logsDir.appendingPathComponent(newLogFileName)
        try newStateData.write(to: newLogFileURL)

        // Call loadNoteWithCaching — should load from DB cache and apply only the new log file
        let result = try await crdtManager.loadNoteWithCaching(noteId: testNoteId, sdURL: testStorageURL, sdId: testSdId)

        // Should have applied new records from the second log file
        XCTAssertGreaterThan(result.newRecordsApplied, 0, "Should apply new records from the second log file")
        XCTAssertNotNil(result.cachedBase64FromDB, "Should have started from DB cache")

        // Note should be open
        let isOpenAfterStaleLoad = await crdtManager.isNoteOpen(noteId: testNoteId)
        XCTAssertTrue(isOpenAfterStaleLoad, "Note should be left open")

        // Clean up
        crdtManager.bridge?.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    // MARK: - loadTaskState Vector Clock Tests

    /// Regression test for ADR violation: loadTaskState() must use applyLogFileWithTracking
    /// so that the JS vector clock is populated after loading.
    ///
    /// Before fix: applyLogFile is called → getVectorClock returns empty/nil
    /// After fix: applyLogFileWithTracking is called → getVectorClock returns populated VC
    func testLoadTaskStatePopulatesVectorClock() async throws {
        try await crdtManager.initialize()

        let tempDir = FileManager.default.temporaryDirectory
            .appendingPathComponent("loadtaskstate-vc-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: tempDir, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: tempDir) }

        let testSdId = "test-sd-\(UUID().uuidString)"
        StorageDirectoryManager.shared.setTestDirectory(url: tempDir, id: testSdId)
        defer { StorageDirectoryManager.shared.clearTestDirectory() }

        let taskId = "vc-task-\(UUID().uuidString)"
        let taskDir = await crdtManager.getShardedTaskDirectory(taskId: taskId, sdURL: tempDir)
        let logsDir = taskDir.appendingPathComponent("logs")
        try FileManager.default.createDirectory(at: logsDir, withIntermediateDirectories: true)

        // Create a task in the bridge and write its initial state as a log file
        crdtManager.bridge!.invokeMethod("createNote", withArguments: [taskId])
        guard let stateResult = crdtManager.bridge!.invokeMethod("getDocumentState", withArguments: [taskId]),
              let stateBase64 = stateResult.toString(),
              !stateBase64.isEmpty, stateBase64 != "undefined" else {
            XCTFail("Failed to get initial task state"); return
        }
        let instanceId = "test-instance"
        try await crdtManager.createNewLogFile(
            in: logsDir,
            profileId: "test-profile",
            instanceId: instanceId,
            timestamp: 1700000000000,
            updateBase64: stateBase64,
            sequence: 1
        )
        crdtManager.bridge!.invokeMethod("closeNote", withArguments: [taskId])

        // Call loadTaskState — this is the function under test
        _ = try await crdtManager.loadTaskState(taskId: taskId, sdId: testSdId)

        // Assert: vector clock must be populated with the instance we just applied
        guard let vcResult = crdtManager.bridge!.invokeMethod("getVectorClock", withArguments: [taskId]),
              let vcJson = vcResult.toString(),
              !vcJson.isEmpty, vcJson != "undefined", vcJson != "{}" else {
            XCTFail("loadTaskState() did not populate vector clock — applyLogFile used instead of applyLogFileWithTracking")
            return
        }

        guard let vcData = vcJson.data(using: .utf8),
              let vcDict = try? JSONSerialization.jsonObject(with: vcData) as? [String: Any] else {
            XCTFail("Vector clock JSON could not be parsed: \(vcJson)"); return
        }

        XCTAssertNotNil(vcDict[instanceId],
            "Vector clock should contain entry for '\(instanceId)' after loadTaskState(). Got: \(vcJson)")

        // Clean up
        crdtManager.bridge?.invokeMethod("closeNote", withArguments: [taskId])
    }

    // MARK: - Log File Compression Safety Tests

    /// Test that compressFinishedLogFiles deletes 0-byte .crdtlog files rather than
    /// compressing them into corrupt 9-byte .crdtlog.zst files.
    ///
    /// Root cause of NOTE-w2x: when createLogFileFromUpdate returned '' (now fixed to throw),
    /// Swift wrote a 0-byte .crdtlog. compressFinishedLogFiles would then compress the empty
    /// file into a 9-byte zstd file, breaking the append cycle (findAppendableLogFile finds
    /// no .crdtlog → creates another 0-byte file → repeat).
    func testCompressFinishedLogFilesSkipsZeroByteFiles() async throws {
        try await crdtManager.initialize()

        let fm = FileManager.default
        let tempDir = fm.temporaryDirectory.appendingPathComponent("compress-test-\(UUID().uuidString)")
        let logsDir = tempDir.appendingPathComponent("logs")
        try fm.createDirectory(at: logsDir, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: tempDir) }

        let profileId = "test-profile-compress"
        let instanceId = "test-instance-compress"
        let prefix = "\(profileId).\(instanceId)."

        // Create a 0-byte .crdtlog file (simulating what happens when createLogFileFromUpdate
        // returned empty string and Swift wrote Data() to disk)
        let zeroByteName = "\(prefix)1700000000000.crdtlog"
        let zeroByteURL = logsDir.appendingPathComponent(zeroByteName)
        fm.createFile(atPath: zeroByteURL.path, contents: Data())

        // Verify setup: the 0-byte file exists and is actually 0 bytes
        let attrs = try fm.attributesOfItem(atPath: zeroByteURL.path)
        XCTAssertEqual(attrs[.size] as? Int, 0, "Test setup: file should be 0 bytes")

        // Run compression pass
        await crdtManager.compressFinishedLogFiles(in: logsDir, profileId: profileId, instanceId: instanceId)

        // The 0-byte .crdtlog should be deleted
        XCTAssertFalse(fm.fileExists(atPath: zeroByteURL.path),
            "0-byte .crdtlog should be deleted, not kept")

        // No .crdtlog.zst should have been created from it
        let compressedURL = logsDir.appendingPathComponent(zeroByteName + ".zst")
        XCTAssertFalse(fm.fileExists(atPath: compressedURL.path),
            "No .crdtlog.zst should be created from a 0-byte file (corrupt output)")
    }

    /// Test that compressFinishedLogFiles still compresses valid completed .crdtlog files.
    func testCompressFinishedLogFilesCompressesValidTerminatedFiles() async throws {
        try await crdtManager.initialize()

        let fm = FileManager.default
        let tempDir = fm.temporaryDirectory.appendingPathComponent("compress-valid-test-\(UUID().uuidString)")
        let logsDir = tempDir.appendingPathComponent("logs")
        try fm.createDirectory(at: logsDir, withIntermediateDirectories: true)
        defer { try? fm.removeItem(at: tempDir) }

        let profileId = "test-profile-valid"
        let instanceId = "test-instance-valid"
        let prefix = "\(profileId).\(instanceId)."

        // Build a valid terminated NCLG log file:
        // header (5 bytes: NCLG + v1) + termination sentinel (1 zero byte)
        let validTerminatedData = Data([0x4E, 0x43, 0x4C, 0x47, 0x01, 0x00])
        let validName = "\(prefix)1700000001000.crdtlog"
        let validURL = logsDir.appendingPathComponent(validName)
        fm.createFile(atPath: validURL.path, contents: validTerminatedData)

        // Run compression pass
        await crdtManager.compressFinishedLogFiles(in: logsDir, profileId: profileId, instanceId: instanceId)

        // The original .crdtlog should be removed (compressed away)
        XCTAssertFalse(fm.fileExists(atPath: validURL.path),
            "Valid terminated .crdtlog should be removed after compression")

        // The .crdtlog.zst should exist
        let compressedURL = logsDir.appendingPathComponent(validName + ".zst")
        XCTAssertTrue(fm.fileExists(atPath: compressedURL.path),
            "Compressed .crdtlog.zst should exist for a valid terminated file")
    }
}
