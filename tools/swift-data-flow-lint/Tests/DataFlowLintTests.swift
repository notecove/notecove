import Testing
@testable import swift_data_flow_lint

@Suite("Data Flow Lint Tests")
struct DataFlowLintTests {

    // MARK: - Detection Tests

    @Test("Detects CRDTManager.shared member access in View file")
    func detectsCRDTManagerSharedAccess() throws {
        let source = """
        import SwiftUI

        struct MyView: View {
            var body: some View {
                Button("Save") {
                    CRDTManager.shared.saveNote(noteId: "123")
                }
            }
        }
        """
        let violations = DataFlowLinter.lint(source: source, filePath: "Views/MyView.swift")
        #expect(violations.count >= 1)
        #expect(violations[0].message.contains("CRDTManager"))
    }

    @Test("Detects CRDTManager.shared in let binding")
    func detectsLetBinding() throws {
        let source = """
        struct NoteListView: View {
            func doSomething() {
                let headings = CRDTManager.shared.extractHeadings(noteId: id)
            }
        }
        """
        let violations = DataFlowLinter.lint(source: source, filePath: "Views/NoteListView.swift")
        #expect(violations.count >= 1)
    }

    @Test("Detects try CRDTManager.shared calls")
    func detectsTryCalls() throws {
        let source = """
        struct TaskView: View {
            func save() {
                try? CRDTManager.shared.saveTaskUpdate(taskId: id, updateBase64: data)
            }
        }
        """
        let violations = DataFlowLinter.lint(source: source, filePath: "Views/TaskView.swift")
        #expect(violations.count >= 1)
    }

    @Test("Detects CRDTManager used as a stored variable")
    func detectsStoredVariable() throws {
        let source = """
        struct EditorView: View {
            let manager = CRDTManager.shared
            func save() {
                manager.closeNote(noteId: id)
            }
        }
        """
        let violations = DataFlowLinter.lint(source: source, filePath: "Views/EditorView.swift")
        #expect(violations.count >= 1)
    }

    // MARK: - Non-Violation Tests

    @Test("Allows CRDTManager in CRDT directory")
    func allowsCRDTDirectory() throws {
        let source = """
        class CRDTManager {
            static let shared = CRDTManager()
            func saveNote(noteId: String) {}
        }
        """
        let violations = DataFlowLinter.lint(source: source, filePath: "CRDT/CRDTManager.swift")
        #expect(violations.isEmpty)
    }

    @Test("Allows CRDTManager in Bridge files")
    func allowsBridgeFiles() throws {
        let source = """
        class NoteDataBridge {
            func save(noteId: String) {
                CRDTManager.shared.saveNote(noteId: noteId)
            }
        }
        """
        let violations = DataFlowLinter.lint(source: source, filePath: "Storage/NoteDataBridge.swift")
        #expect(violations.isEmpty)
    }

    @Test("Allows CRDTManager in Database directory")
    func allowsDatabaseDirectory() throws {
        let source = """
        func migrate() {
            CRDTManager.shared.loadNote(noteId: id)
        }
        """
        let violations = DataFlowLinter.lint(source: source, filePath: "Database/Migration.swift")
        #expect(violations.isEmpty)
    }

    @Test("Allows CRDTManager in Service files")
    func allowsServiceFiles() throws {
        let source = """
        class BackgroundSyncService {
            func sync() {
                CRDTManager.shared.loadNote(noteId: id)
            }
        }
        """
        let violations = DataFlowLinter.lint(source: source, filePath: "Storage/BackgroundSyncService.swift")
        #expect(violations.isEmpty)
    }

    @Test("Allows DatabaseManager in View files")
    func allowsDatabaseManagerInViews() throws {
        let source = """
        struct NoteListView: View {
            func loadNotes() {
                let notes = DatabaseManager.shared.fetchNotes()
            }
        }
        """
        let violations = DataFlowLinter.lint(source: source, filePath: "Views/NoteListView.swift")
        #expect(violations.isEmpty)
    }

    @Test("Allows CRDTManager reference in comments")
    func allowsComments() throws {
        let source = """
        struct MyView: View {
            // CRDTManager.shared should not be called here
            /// See CRDTManager.shared.saveNote for details
            func doSomething() {
                DatabaseManager.shared.fetchNotes()
            }
        }
        """
        let violations = DataFlowLinter.lint(source: source, filePath: "Views/MyView.swift")
        #expect(violations.isEmpty)
    }

    @Test("Allows CRDTManager reference in string literals")
    func allowsStringLiterals() throws {
        let source = """
        struct MyView: View {
            func log() {
                print("CRDTManager.shared.saveNote was called")
                NSLog("[CRDTManager] something happened")
            }
        }
        """
        let violations = DataFlowLinter.lint(source: source, filePath: "Views/MyView.swift")
        #expect(violations.isEmpty)
    }

    // MARK: - Allowlist Tests

    @Test("Allows CRDTManager in allowlisted file")
    func allowsAllowlistedFile() throws {
        let source = """
        struct DebugUtilitiesView: View {
            func inspect() {
                CRDTManager.shared.loadNote(noteId: id)
            }
        }
        """
        let violations = DataFlowLinter.lint(
            source: source,
            filePath: "Views/DebugUtilitiesView.swift",
            allowlist: ["DebugUtilitiesView.swift"]
        )
        #expect(violations.isEmpty)
    }

    @Test("Violations include file path and line number")
    func violationsIncludeLocation() throws {
        let source = """
        struct MyView: View {
            func save() {
                CRDTManager.shared.saveNote(noteId: "123")
            }
        }
        """
        let violations = DataFlowLinter.lint(source: source, filePath: "Views/MyView.swift")
        #expect(violations.count == 1)
        #expect(violations[0].filePath == "Views/MyView.swift")
        #expect(violations[0].line > 0)
    }
}
