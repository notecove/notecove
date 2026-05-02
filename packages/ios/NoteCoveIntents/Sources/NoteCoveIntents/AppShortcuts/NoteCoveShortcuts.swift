import AppIntents

/// Phase 6 fully implements the App Shortcuts with proper phrases and localisation.
/// Phase 1 provides a compilable skeleton.
public struct NoteCoveShortcuts: AppShortcutsProvider {
    public static var appShortcuts: [AppShortcut] {
        AppShortcut(
            intent: CreateNoteIntent(),
            phrases: [
                "Create a note in \(.applicationName)",
                "Add a note to \(.applicationName)",
                "New note in \(.applicationName)"
            ],
            shortTitle: "Create Note",
            systemImageName: "note.text.badge.plus"
        )
        AppShortcut(
            intent: FindNotesIntent(),
            phrases: [
                "Search notes in \(.applicationName)",
                "Find notes in \(.applicationName)"
            ],
            shortTitle: "Search Notes",
            systemImageName: "magnifyingglass"
        )
        AppShortcut(
            intent: CreateTaskIntent(),
            phrases: [
                "Create a task in \(.applicationName)",
                "Add a task to \(.applicationName)",
                "New task in \(.applicationName)"
            ],
            shortTitle: "Create Task",
            systemImageName: "checklist.checked"
        )
        AppShortcut(
            intent: GetReadyTasksIntent(),
            phrases: [
                "What's ready in \(.applicationName)",
                "Show ready tasks in \(.applicationName)",
                "Get my next tasks in \(.applicationName)"
            ],
            shortTitle: "What's Ready",
            systemImageName: "checkmark.circle"
        )
        AppShortcut(
            intent: FindNoteByTitleIntent(),
            phrases: [
                "Find note by title in \(.applicationName)"
            ],
            shortTitle: "Find Note by Title",
            systemImageName: "doc.text.magnifyingglass"
        )
    }
}
