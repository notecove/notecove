import Foundation

/// Encapsulates the three-column navigation state for ContentView.
///
/// Extracted into a value type so the state transitions can be unit tested
/// without a running SwiftUI environment.
struct ContentNavigationState {
    var isShowingProjects: Bool = false
    var selectedProjectSdId: String? = nil
    var selectedProject: Project? = nil
    var selectedFolder: Folder? = nil
    var selectedSdId: String? = nil
    var selectedNote: Note? = nil

    /// Switch to projects mode for the given SD. Clears note selection.
    mutating func enterProjects(sdId: String?) {
        isShowingProjects = true
        selectedProjectSdId = sdId
        selectedNote = nil
        selectedFolder = nil
    }

    /// Switch to notes mode (any folder/SD/AllNotes selection). Clears project selection.
    mutating func exitProjects() {
        isShowingProjects = false
        selectedProjectSdId = nil
        selectedProject = nil
    }

    /// Called by the deep-link handler before navigating to a note, smart-folder, or folder.
    /// Ensures the detail column switches from TaskListView back to NoteEditorView.
    mutating func exitProjectsForNavigation() {
        exitProjects()
    }
}
