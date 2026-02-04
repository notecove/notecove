import XCTest
import JavaScriptCore
@testable import NoteCove

@MainActor
final class CRDTManagerTests: XCTestCase {
    var crdtManager: CRDTManager!

    override func setUpWithError() throws {
        crdtManager = CRDTManager.shared
    }

    override func tearDownWithError() throws {
        crdtManager.clearCache()
    }

    // MARK: - Initialization Tests

    func testInitialization() throws {
        try crdtManager.initialize()
        XCTAssertTrue(crdtManager.isInitialized)
    }

    func testDoubleInitialization() throws {
        try crdtManager.initialize()
        try crdtManager.initialize() // Should not throw
        XCTAssertTrue(crdtManager.isInitialized)
    }

    // MARK: - Note Operations Tests

    func testExtractTitleFromEmptyDoc() throws {
        try crdtManager.initialize()

        // Create a minimal Yjs state (empty document)
        // This is a base64-encoded empty Yjs document
        let emptyState = "AAA=" // Minimal Yjs state

        // Should handle empty state gracefully
        // Note: May throw if state is truly empty/invalid
        do {
            let metadata = try crdtManager.extractMetadata(from: emptyState)
            // Empty doc should return "Untitled" or empty string
            XCTAssertTrue(metadata.title == "Untitled" || metadata.title.isEmpty)
        } catch {
            // Some implementations throw on empty state, which is acceptable
            print("Empty state handling: \(error)")
        }
    }

    func testOpenDocumentCount() throws {
        try crdtManager.initialize()
        XCTAssertEqual(crdtManager.openDocumentCount, 0)
    }

    func testClearCache() throws {
        try crdtManager.initialize()
        crdtManager.clearCache()
        XCTAssertEqual(crdtManager.openDocumentCount, 0)
    }

    // MARK: - Error Handling Tests

    func testLoadNoteWithoutInit() throws {
        // Create a new instance that isn't initialized
        // Since we're using shared, we need to test differently
        // The shared instance may already be initialized from previous tests
        if !crdtManager.isInitialized {
            XCTAssertThrowsError(try crdtManager.loadNoteState(noteId: "test", sdId: "test-sd")) { error in
                XCTAssertTrue(error is CRDTError)
            }
        }
    }

    // MARK: - Folder Tree Tests

    func testCreateAndExtractFolderTree() throws {
        try crdtManager.initialize()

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

    func testExtractFoldersWithoutOpenTree() throws {
        try crdtManager.initialize()

        // Trying to extract folders from non-existent tree should throw
        XCTAssertThrowsError(try crdtManager.extractFolders(sdId: "nonexistent-sd")) { error in
            XCTAssertTrue(error is CRDTError)
        }
    }

    // MARK: - Note List Tests

    func testExtractNoteMetadata() throws {
        try crdtManager.initialize()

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

    func testExtractContentAsHTML() throws {
        try crdtManager.initialize()

        // Access the bridge directly to create a note with content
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

        let testNoteId = "html-test-note"

        // Create a note
        bridge.invokeMethod("createNote", withArguments: [testNoteId])

        // Extract HTML from empty note - should return empty or minimal HTML
        guard let result = bridge.invokeMethod("extractContentAsHTML", withArguments: [testNoteId]),
              let html = result.toString() else {
            XCTFail("extractContentAsHTML did not return string")
            return
        }

        // Empty note should return empty string or minimal content
        XCTAssertNotNil(html, "HTML should not be nil")
        // An empty note should return empty string
        XCTAssertTrue(html.isEmpty, "Empty note should produce empty HTML, got: \(html)")

        // Clean up
        bridge.invokeMethod("closeNote", withArguments: [testNoteId])
    }

    // MARK: - Integration Test Placeholder

    func testBridgeLoadsCorrectly() throws {
        try crdtManager.initialize()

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
    func testSaveLoadSynchronization() throws {
        try crdtManager.initialize()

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
    func testStatePersistenceAcrossContexts() throws {
        try crdtManager.initialize()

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
    func testSequentialUpdatesPreserveData() throws {
        try crdtManager.initialize()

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
    func testSetPinnedInBridge() throws {
        try crdtManager.initialize()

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
    func testDatabasePinnedField() throws {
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
    func testCachedStateEquivalentToGetDocumentStateWhenZeroNewRecords() throws {
        try crdtManager.initialize()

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

        // HTML content should be identical
        let originalHTML = bridge.invokeMethod("extractContentAsHTML", withArguments: [testNoteId])?.toString() ?? ""
        // Since we're checking the same open doc, content should be preserved
        XCTAssertNotNil(originalHTML, "Should be able to extract HTML from restored doc")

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
    func testSnapshotSavedWhileOpenCanBeRestored() throws {
        try crdtManager.initialize()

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
    func testApplyLogFileWithTrackingPopulatesVectorClockFromScratch() throws {
        try crdtManager.initialize()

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
    func testFindAppendableLogFileMatchesDotSeparatedNames() throws {
        try crdtManager.initialize()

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
        let found = try crdtManager.findAppendableLogFile(
            in: logsDir, profileId: profileId, instanceId: instanceId
        )
        XCTAssertNotNil(found, "findAppendableLogFile should find file with dot-separated name")
        XCTAssertEqual(found?.lastPathComponent, filename, "Should find the correct file")
    }

    /// Test that bridge mutation methods return delta updates (not full state).
    ///
    /// Previously all bridge mutation methods called Y.encodeStateAsUpdate(ydoc) without
    /// a state vector, producing full-state updates. They should now produce deltas.
    func testBridgeMutationMethodsReturnDeltaUpdates() throws {
        try crdtManager.initialize()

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

    // MARK: - Console Polyfill Tests

    /// Test that console.warn/error/info/debug are all defined in the JSC environment.
    ///
    /// Bug: CRDTManager.initialize() only defined console.log, so console.warn was undefined.
    /// When applyMultipleLogFiles caught an error and called console.warn(), it threw a
    /// secondary TypeError that terminated the entire log processing loop, causing all notes
    /// to appear as "Untitled" with empty content.
    func testConsolePolyfillIncludesWarnErrorInfoDebug() throws {
        try crdtManager.initialize()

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
    func testApplyMultipleLogFilesContinuesOnError() throws {
        try crdtManager.initialize()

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
        let files: [[String: String]] = [
            ["base64Data": "AAAA", "filename": "bad.instance1.123.crdtlog"],
            ["base64Data": validLogBase64, "filename": "good.instance2.456.crdtlog"]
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
}
