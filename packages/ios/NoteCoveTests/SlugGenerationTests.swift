import XCTest
@testable import NoteCove

/// Tests slug generation parity between iOS and desktop
final class SlugGenerationTests: XCTestCase {

    // MARK: - Single Word

    func testSingleWordTakesFourLetters() {
        XCTAssertEqual(generateSlugPrefixFromName("Website"), "WEBS")
    }

    func testSingleShortWord() {
        XCTAssertEqual(generateSlugPrefixFromName("a"), "A")
    }

    func testSingleWordExactlyFourLetters() {
        XCTAssertEqual(generateSlugPrefixFromName("Task"), "TASK")
    }

    func testSingleWordThreeLetters() {
        XCTAssertEqual(generateSlugPrefixFromName("Bug"), "BUG")
    }

    // MARK: - Multiple Words

    func testTwoWords() {
        XCTAssertEqual(generateSlugPrefixFromName("My Project"), "MP")
    }

    func testThreeWords() {
        XCTAssertEqual(generateSlugPrefixFromName("Web Site Redesign"), "WSR")
    }

    func testFourWords() {
        XCTAssertEqual(generateSlugPrefixFromName("Very Long Project Name"), "VLPN")
    }

    func testFiveWordsTruncatesToFour() {
        XCTAssertEqual(generateSlugPrefixFromName("Very Long Project Name Here"), "VLPN")
    }

    // MARK: - Edge Cases

    func testEmptyString() {
        XCTAssertEqual(generateSlugPrefixFromName(""), "")
    }

    func testSpacesOnly() {
        XCTAssertEqual(generateSlugPrefixFromName("   "), "")
    }

    func testLeadingTrailingSpaces() {
        XCTAssertEqual(generateSlugPrefixFromName("  Website  "), "WEBS")
    }

    func testMultipleSpacesBetweenWords() {
        // split(separator: " ") handles multiple spaces (empty splits are dropped)
        XCTAssertEqual(generateSlugPrefixFromName("My   Project"), "MP")
    }

    // MARK: - Case Handling

    func testLowercaseInput() {
        XCTAssertEqual(generateSlugPrefixFromName("website"), "WEBS")
    }

    func testMixedCaseInput() {
        XCTAssertEqual(generateSlugPrefixFromName("mY pRoJeCt"), "MP")
    }
}
