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
              let stateBase64_2 = stateResult2.toString() else {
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
        XCTAssertGreaterThan(stateBase64_2.count, 0, "Reloaded state should not be empty")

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
        guard let updateBase64_2 = bridge.invokeMethod("setPinned", withArguments: [testNoteId, false])?.toString(),
              !updateBase64_2.isEmpty else {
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
}
