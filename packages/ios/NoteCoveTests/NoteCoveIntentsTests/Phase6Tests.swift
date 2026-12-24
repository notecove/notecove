import XCTest
import NoteCoveIntents
import AppIntents
import Foundation

// MARK: - 6.1 NoteCoveShortcuts AppShortcutsProvider

final class NoteCoveShortcutsTests: XCTestCase {

    func testAppShortcuts_exposesExpectedCount() {
        let shortcuts = NoteCoveShortcuts.appShortcuts
        XCTAssertEqual(shortcuts.count, 5, "Expected 5 shortcuts: Create Note, Search Notes, Create Task, Get Ready Tasks, Find Note by Title")
    }

    func testAppShortcuts_isNotEmpty() {
        XCTAssertFalse(NoteCoveShortcuts.appShortcuts.isEmpty)
    }

    func testAppShortcuts_canBeAccessedRepeatedly() {
        let first = NoteCoveShortcuts.appShortcuts
        let second = NoteCoveShortcuts.appShortcuts
        XCTAssertEqual(first.count, second.count)
    }
}
