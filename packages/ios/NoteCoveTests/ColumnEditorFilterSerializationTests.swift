import XCTest
@testable import NoteCove

/// Tests for ColumnEditorView's filter JSON round-trip helpers (code review findings #2, #3).
final class ColumnEditorFilterSerializationTests: XCTestCase {

    // MARK: - Unknown filter key preservation (finding #2)

    /// A key this build doesn't know how to edit (e.g. one a newer desktop build added) must
    /// survive an edit-and-save round trip instead of being silently dropped.
    func testUnknownKeyIsPreservedAcrossSave() {
        let original: [String: Any] = ["stateIds": ["todo"], "futureDesktopOnlyKey": "someValue"]
        let updatedKnownFields: [String: Any] = ["stateIds": ["done"]]

        let merged = ColumnEditorView.mergedFilterDict(original: original, updatedKnownFields: updatedKnownFields)

        XCTAssertEqual(merged["futureDesktopOnlyKey"] as? String, "someValue")
        XCTAssertEqual(merged["stateIds"] as? [String], ["done"])
    }

    func testUnknownKeyIsPreservedEvenWhenAllKnownFieldsAreCleared() {
        // The user cleared every filter field this editor understands, but an unknown key must
        // still round-trip rather than being dropped because `updatedKnownFields` is empty.
        let original: [String: Any] = ["subtreeTaskId": "task-1", "futureDesktopOnlyKey": "someValue"]
        let updatedKnownFields: [String: Any] = [:]

        let merged = ColumnEditorView.mergedFilterDict(original: original, updatedKnownFields: updatedKnownFields)

        XCTAssertEqual(merged["futureDesktopOnlyKey"] as? String, "someValue")
        XCTAssertNil(merged["subtreeTaskId"], "A known field the user cleared must not be resurrected")
    }

    func testLegacyHasBlockersKeyIsDroppedOnceMigratedToBlockerFilter() {
        // "hasBlockers" is a known (legacy) key, migrated to "blockerFilter" on load. It must not
        // linger alongside the new key after save, which would leave the JSON self-contradictory.
        let original: [String: Any] = ["hasBlockers": true]
        let updatedKnownFields: [String: Any] = ["blockerFilter": ["has-uncompleted"]]

        let merged = ColumnEditorView.mergedFilterDict(original: original, updatedKnownFields: updatedKnownFields)

        XCTAssertNil(merged["hasBlockers"])
        XCTAssertEqual(merged["blockerFilter"] as? [String], ["has-uncompleted"])
    }

    func testKnownKeyIsOverwrittenNotDuplicated() {
        let original: [String: Any] = ["depths": ["root"]]
        let updatedKnownFields: [String: Any] = ["depths": ["leaf", "parent"]]

        let merged = ColumnEditorView.mergedFilterDict(original: original, updatedKnownFields: updatedKnownFields)

        XCTAssertEqual(Set(merged["depths"] as? [String] ?? []), Set(["leaf", "parent"]))
    }

    // MARK: - Date boundary math (finding #3)

    /// `storedMs`/`displayDate` must round-trip: a date picked by the user, stored as a boundary,
    /// then read back, must land on the same calendar day it started on.
    func testStoredMsAndDisplayDateRoundTripForExclusiveLowerBound() {
        let pickedDay = Calendar.current.startOfDay(for: Date(timeIntervalSince1970: 1_700_000_000))
        let stored = ColumnEditorView.storedMs(pickedDay, inclusiveEnd: false)
        let recovered = ColumnEditorView.displayDate(storedMs: stored, inclusiveEnd: false)
        XCTAssertEqual(Calendar.current.startOfDay(for: recovered), pickedDay)
    }

    func testStoredMsAndDisplayDateRoundTripForInclusiveUpperBound() {
        let pickedDay = Calendar.current.startOfDay(for: Date(timeIntervalSince1970: 1_700_000_000))
        let stored = ColumnEditorView.storedMs(pickedDay, inclusiveEnd: true)
        let recovered = ColumnEditorView.displayDate(storedMs: stored, inclusiveEnd: true)
        XCTAssertEqual(Calendar.current.startOfDay(for: recovered), pickedDay)
    }

    func testInclusiveEndStoresStartOfNextDay() {
        // The "to" bound is exclusive in storage: picking a day stores midnight of the *next* day,
        // so a task modified any time during the picked day is still included.
        let pickedDay = Calendar.current.startOfDay(for: Date(timeIntervalSince1970: 1_700_000_000))
        let nextDay = Calendar.current.date(byAdding: .day, value: 1, to: pickedDay)!
        let stored = ColumnEditorView.storedMs(pickedDay, inclusiveEnd: true)
        XCTAssertEqual(stored, Int64(nextDay.timeIntervalSince1970 * 1000))
    }

    func testExclusiveStartStoresStartOfSameDay() {
        let pickedDay = Calendar.current.startOfDay(for: Date(timeIntervalSince1970: 1_700_000_000))
        let stored = ColumnEditorView.storedMs(pickedDay, inclusiveEnd: false)
        XCTAssertEqual(stored, Int64(pickedDay.timeIntervalSince1970 * 1000))
    }

    // MARK: - Relative date criteria known-key handling (GH #133)

    /// `createdWithinDays`/`modifiedWithinDays` must be known keys this editor manages, so a
    /// cleared value is dropped rather than preserved as an opaque unknown key (which would
    /// resurrect a stale value this editor's own UI has no way to clear).
    func testCreatedWithinDaysKeyIsDroppedWhenClearedNotPreservedAsUnknown() {
        let original: [String: Any] = ["createdWithinDays": 7]
        let updatedKnownFields: [String: Any] = [:]

        let merged = ColumnEditorView.mergedFilterDict(original: original, updatedKnownFields: updatedKnownFields)

        XCTAssertNil(merged["createdWithinDays"], "createdWithinDays must be a known key dropped when cleared, not preserved as unknown")
    }

    func testModifiedWithinDaysKeyIsDroppedWhenClearedNotPreservedAsUnknown() {
        let original: [String: Any] = ["modifiedWithinDays": 30]
        let updatedKnownFields: [String: Any] = [:]

        let merged = ColumnEditorView.mergedFilterDict(original: original, updatedKnownFields: updatedKnownFields)

        XCTAssertNil(merged["modifiedWithinDays"], "modifiedWithinDays must be a known key dropped when cleared, not preserved as unknown")
    }
}
