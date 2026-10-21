import XCTest
@testable import NoteCove

/// Tests for `NCTask.descendantDepthFlags` — the "has-grandchildren" / "has-great-grandchildren"
/// Kanban depth filter criteria (code review finding #3).
final class NCTaskDepthFlagsTests: XCTestCase {

    func testLeafTaskHasNeitherFlag() {
        let flags = NCTask.descendantDepthFlags(of: "a", childrenByParent: [:])
        XCTAssertFalse(flags.hasGrandchildren)
        XCTAssertFalse(flags.hasGreatGrandchildren)
    }

    func testTaskWithOnlyChildrenHasNeitherFlag() {
        // a -> b (one level deep; no grandchildren)
        let childrenByParent = ["a": ["b"]]
        let flags = NCTask.descendantDepthFlags(of: "a", childrenByParent: childrenByParent)
        XCTAssertFalse(flags.hasGrandchildren)
        XCTAssertFalse(flags.hasGreatGrandchildren)
    }

    func testTaskWithGrandchildrenHasGrandchildrenFlagOnly() {
        // a -> b -> c (two levels deep; no great-grandchildren)
        let childrenByParent = ["a": ["b"], "b": ["c"]]
        let flags = NCTask.descendantDepthFlags(of: "a", childrenByParent: childrenByParent)
        XCTAssertTrue(flags.hasGrandchildren)
        XCTAssertFalse(flags.hasGreatGrandchildren)
    }

    func testTaskWithGreatGrandchildrenHasBothFlags() {
        // a -> b -> c -> d (three levels deep)
        let childrenByParent = ["a": ["b"], "b": ["c"], "c": ["d"]]
        let flags = NCTask.descendantDepthFlags(of: "a", childrenByParent: childrenByParent)
        XCTAssertTrue(flags.hasGrandchildren)
        XCTAssertTrue(flags.hasGreatGrandchildren)
    }

    func testTaskMissingFromMapHasNeitherFlag() {
        let flags = NCTask.descendantDepthFlags(of: "nonexistent", childrenByParent: ["a": ["b"]])
        XCTAssertFalse(flags.hasGrandchildren)
        XCTAssertFalse(flags.hasGreatGrandchildren)
    }

    func testOnlyOneOfMultipleChildrenNeedsGrandchildrenForFlagToBeTrue() {
        // a has two children, b (childless) and c (has a child d) — still counts as grandchildren.
        let childrenByParent = ["a": ["b", "c"], "c": ["d"]]
        let flags = NCTask.descendantDepthFlags(of: "a", childrenByParent: childrenByParent)
        XCTAssertTrue(flags.hasGrandchildren)
        XCTAssertFalse(flags.hasGreatGrandchildren)
    }
}
