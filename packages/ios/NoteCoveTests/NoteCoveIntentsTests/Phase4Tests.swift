import XCTest
import NoteCoveIntents
import Foundation

// MARK: - Helpers (Phase 4)

private func p4Note(id: String, title: String, sdId: String = "sd1", folderId: String? = nil) -> NoteResult {
    NoteResult(id: id, title: title, folderId: folderId, storageDirectoryId: sdId,
               pinned: false, created: Date(), modified: Date())
}

private func p4Folder(id: String, name: String, sdId: String = "sd1") -> FolderResult {
    FolderResult(id: id, name: name, parentId: nil, storageDirectoryId: sdId)
}

// MARK: - 4.1 CreateNoteIntent

final class CreateNoteIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_createsNote_returnsEntity() async throws {
        var intent = CreateNoteIntent()
        intent.noteTitle = "My New Note"
        intent.content = "Hello world"
        intent.contentFormat = .plainText

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.title, "My New Note")
        XCTAssertFalse(mock.notes.isEmpty)
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = CreateNoteIntent()
        intent.noteTitle = "Note"

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_withFolder_passesFolder() async throws {
        mock.folders = [p4Folder(id: "f1", name: "Work", sdId: "sd1")]
        var intent = CreateNoteIntent()
        intent.noteTitle = "Work Note"
        intent.folder = FolderEntity(id: "f1", name: "Work", storageDirectoryId: "sd1")

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.title, "Work Note")
        XCTAssertEqual(mock.notes.first?.folderId, "f1")
    }

    func testPerform_withoutContent_createsNoteWithTitle() async throws {
        var intent = CreateNoteIntent()
        intent.noteTitle = "Title Only"
        intent.content = nil

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.title, "Title Only")
    }
}

// MARK: - 4.2 FindNotesIntent

final class FindNotesIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.notes = [
            p4Note(id: "n1", title: "Shopping List"),
            p4Note(id: "n2", title: "Meeting Notes"),
            p4Note(id: "n3", title: "Ideas", folderId: "f1"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_noQuery_returnsAll() async throws {
        let intent = FindNotesIntent()

        let result = try await intent.perform()
        let notes = try XCTUnwrap(result.value)
        XCTAssertEqual(notes.count, 3)
    }

    func testPerform_withQuery_filtersResults() async throws {
        var intent = FindNotesIntent()
        intent.searchQuery = "shopping"

        let result = try await intent.perform()
        let notes = try XCTUnwrap(result.value)
        XCTAssertEqual(notes.count, 1)
        XCTAssertEqual(notes.first?.id, "n1")
    }

    func testPerform_withFolder_filtersToFolder() async throws {
        var intent = FindNotesIntent()
        intent.folder = FolderEntity(id: "f1", name: "Work", storageDirectoryId: "sd1")

        let result = try await intent.perform()
        let notes = try XCTUnwrap(result.value)
        XCTAssertEqual(notes.count, 1)
        XCTAssertEqual(notes.first?.id, "n3")
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        let intent = FindNotesIntent()

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_noMatch_returnsEmpty() async throws {
        var intent = FindNotesIntent()
        intent.searchQuery = "xyz-no-match"

        let result = try await intent.perform()
        let notes = try XCTUnwrap(result.value)
        XCTAssertTrue(notes.isEmpty)
    }
}

// MARK: - 4.3 ShowNoteIntent

final class ShowNoteIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.notes = [p4Note(id: "n1", title: "My Note")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = ShowNoteIntent()
        intent.note = NoteEntity(id: "n1", title: "My Note", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_withService_doesNotThrow() async throws {
        var intent = ShowNoteIntent()
        intent.note = NoteEntity(id: "n1", title: "My Note", storageDirectoryId: "sd1")
        // UIApplication.shared.open fires but is a no-op in test host
        _ = try await intent.perform()
    }
}

// MARK: - 4.4 GetNoteContentIntent

final class GetNoteContentIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.notes = [p4Note(id: "n1", title: "Content Note")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_returnsContent() async throws {
        var intent = GetNoteContentIntent()
        intent.note = NoteEntity(id: "n1", title: "Content Note", storageDirectoryId: "sd1")

        let result = try await intent.perform()
        XCTAssertNotNil(result.value)
    }

    func testPerform_defaultsToMarkdown() async throws {
        var intent = GetNoteContentIntent()
        intent.note = NoteEntity(id: "n1", title: "Content Note", storageDirectoryId: "sd1")
        intent.format = nil

        let result = try await intent.perform()
        XCTAssertNotNil(result.value)
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = GetNoteContentIntent()
        intent.note = NoteEntity(id: "n1", title: "Content Note", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_noteNotFound_throws() async throws {
        var intent = GetNoteContentIntent()
        intent.note = NoteEntity(id: "does-not-exist", title: "Gone", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }
}

// MARK: - 4.5 AppendToNoteIntent

final class AppendToNoteIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.notes = [p4Note(id: "n1", title: "Running Note")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_appendsText_returnsEntity() async throws {
        var intent = AppendToNoteIntent()
        intent.note = NoteEntity(id: "n1", title: "Running Note", storageDirectoryId: "sd1")
        intent.text = "New line appended"

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.id, "n1")
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = AppendToNoteIntent()
        intent.note = NoteEntity(id: "n1", title: "Running Note", storageDirectoryId: "sd1")
        intent.text = "Text"

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_noteNotFound_throws() async throws {
        var intent = AppendToNoteIntent()
        intent.note = NoteEntity(id: "does-not-exist", title: "Gone", storageDirectoryId: "sd1")
        intent.text = "Text"

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_defaultsToPlainText() async throws {
        var intent = AppendToNoteIntent()
        intent.note = NoteEntity(id: "n1", title: "Running Note", storageDirectoryId: "sd1")
        intent.text = "appended"
        intent.format = nil

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.id, "n1")
    }
}

// MARK: - 4.6 EditNoteIntent

final class EditNoteIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.notes = [p4Note(id: "n1", title: "Editable Note")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_replacesContent_returnsEntity() async throws {
        var intent = EditNoteIntent()
        intent.note = NoteEntity(id: "n1", title: "Editable Note", storageDirectoryId: "sd1")
        intent.content = "Completely new content"

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.id, "n1")
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = EditNoteIntent()
        intent.note = NoteEntity(id: "n1", title: "Editable Note", storageDirectoryId: "sd1")
        intent.content = "Content"

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_noteNotFound_throws() async throws {
        var intent = EditNoteIntent()
        intent.note = NoteEntity(id: "does-not-exist", title: "Gone", storageDirectoryId: "sd1")
        intent.content = "Content"

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }
}

// MARK: - 4.7 DeleteNoteIntent

final class DeleteNoteIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.notes = [p4Note(id: "n1", title: "To Delete", sdId: "sd1")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_deletesNote_succeeds() async throws {
        var intent = DeleteNoteIntent()
        intent.note = NoteEntity(id: "n1", title: "To Delete", storageDirectoryId: "sd1")

        _ = try await intent.perform()
        XCTAssertTrue(mock.notes.isEmpty)
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = DeleteNoteIntent()
        intent.note = NoteEntity(id: "n1", title: "To Delete", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }
}

// MARK: - 4.8 MoveNoteToFolderIntent

final class MoveNoteToFolderIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.notes = [p4Note(id: "n1", title: "Move Me", sdId: "sd1", folderId: "f1")]
        mock.folders = [
            p4Folder(id: "f1", name: "Source", sdId: "sd1"),
            p4Folder(id: "f2", name: "Destination", sdId: "sd1"),
        ]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_movesNote_returnsEntity() async throws {
        var intent = MoveNoteToFolderIntent()
        intent.note = NoteEntity(id: "n1", title: "Move Me", storageDirectoryId: "sd1")
        intent.folder = FolderEntity(id: "f2", name: "Destination", storageDirectoryId: "sd1")

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.id, "n1")
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = MoveNoteToFolderIntent()
        intent.note = NoteEntity(id: "n1", title: "Move Me", storageDirectoryId: "sd1")
        intent.folder = FolderEntity(id: "f2", name: "Destination", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_noteNotFound_throws() async throws {
        var intent = MoveNoteToFolderIntent()
        intent.note = NoteEntity(id: "does-not-exist", title: "Gone", storageDirectoryId: "sd1")
        intent.folder = FolderEntity(id: "f2", name: "Destination", storageDirectoryId: "sd1")

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }
}

// MARK: - 4.9 PinNoteIntent

final class PinNoteIntentTests: XCTestCase {
    private let mock = MockIntentService()

    override func setUp() {
        super.setUp()
        mock.notes = [p4Note(id: "n1", title: "Pinnable Note")]
        IntentDependencies.service = mock
    }

    override func tearDown() {
        IntentDependencies.service = nil
        super.tearDown()
    }

    func testPerform_pinNote_returnsEntity() async throws {
        var intent = PinNoteIntent()
        intent.note = NoteEntity(id: "n1", title: "Pinnable Note", storageDirectoryId: "sd1")
        intent.pinned = true

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.id, "n1")
    }

    func testPerform_unpinNote_returnsEntity() async throws {
        var intent = PinNoteIntent()
        intent.note = NoteEntity(id: "n1", title: "Pinnable Note", storageDirectoryId: "sd1")
        intent.pinned = false

        let result = try await intent.perform()
        let entity = try XCTUnwrap(result.value)
        XCTAssertEqual(entity.id, "n1")
    }

    func testPerform_noService_throws() async throws {
        IntentDependencies.service = nil
        var intent = PinNoteIntent()
        intent.note = NoteEntity(id: "n1", title: "Pinnable Note", storageDirectoryId: "sd1")
        intent.pinned = true

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }

    func testPerform_noteNotFound_throws() async throws {
        var intent = PinNoteIntent()
        intent.note = NoteEntity(id: "does-not-exist", title: "Gone", storageDirectoryId: "sd1")
        intent.pinned = true

        do {
            _ = try await intent.perform()
            XCTFail("Expected throw")
        } catch {
            XCTAssertTrue(error is IntentError)
        }
    }
}
