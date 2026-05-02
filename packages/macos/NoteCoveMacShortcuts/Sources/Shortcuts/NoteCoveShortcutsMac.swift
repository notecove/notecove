import AppIntents
import NoteCoveIntents

/// Registers the 5 primary Siri / Shortcuts phrases for the macOS companion app.
/// All 24 intents from NoteCoveIntents are available in the Shortcuts app;
/// these 5 are the ones pre-configured with Siri phrases.
public struct NoteCoveShortcutsMac: AppShortcutsProvider {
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
                "Show ready tasks in \(.applicationName)"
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
