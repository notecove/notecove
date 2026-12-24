import XCTest
import Foundation
@testable import NoteCove

/// XCTest assertion helpers for verifying activity log contents.
///
/// Reads and parses activity log files in the standard pipe-delimited format:
/// `{itemType}|{itemId}|{sequence}\n`
///
/// Usage:
///   ActivityLogAssertions.assertContains(
///       dir: testSD.activityDir,
///       itemType: .note,
///       itemId: noteId
///   )
@MainActor
enum ActivityLogAssertions {

    /// A parsed activity log entry.
    /// For regular entries, thirdField is a sequence number string.
    /// For media entries, thirdField is an attachment ID string.
    struct Entry: CustomStringConvertible {
        let itemType: String
        let itemId: String
        let thirdField: String  // sequence number (int) or attachment ID (string)
        let sourceFile: String

        /// Sequence number if the third field is numeric, otherwise 0
        var sequence: Int { Int(thirdField) ?? 0 }

        var description: String {
            "\(itemType)|\(itemId)|\(thirdField) (from \(sourceFile))"
        }
    }

    // MARK: - Reading

    /// Read all activity log entries from a directory.
    /// Returns entries sorted by file timestamp then line order.
    static func readAllEntries(dir: URL) throws -> [Entry] {
        let fm = FileManager.default
        guard fm.fileExists(atPath: dir.path) else { return [] }

        let files = try fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
            .filter { $0.pathExtension == "log" }
            .sorted { $0.lastPathComponent < $1.lastPathComponent }

        var entries: [Entry] = []
        for file in files {
            let content = try String(contentsOf: file, encoding: .utf8)
            let lines = content.components(separatedBy: "\n").filter { !$0.isEmpty }
            for line in lines {
                let parts = line.split(separator: "|", omittingEmptySubsequences: false)
                guard parts.count == 3 else {
                    continue // Skip malformed lines
                }
                entries.append(Entry(
                    itemType: String(parts[0]),
                    itemId: String(parts[1]),
                    thirdField: String(parts[2]),
                    sourceFile: file.lastPathComponent
                ))
            }
        }
        return entries
    }

    // MARK: - Assertions

    /// Assert that the activity directory contains at least one entry for the given item type and ID.
    static func assertContains(
        dir: URL,
        itemType: ActivityItemType,
        itemId: String,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        do {
            let entries = try readAllEntries(dir: dir)
            let matching = entries.filter { $0.itemType == itemType.rawValue && $0.itemId == itemId }
            XCTAssertFalse(
                matching.isEmpty,
                "Expected activity entry for \(itemType.rawValue)|\(itemId) but found none. "
                + "All entries: \(entries.map(\.description).joined(separator: ", "))",
                file: file,
                line: line
            )
        } catch {
            XCTFail("Failed to read activity log: \(error)", file: file, line: line)
        }
    }

    /// Assert that the activity directory contains at least one entry for the given item type
    /// (any item ID).
    static func assertContainsType(
        dir: URL,
        itemType: ActivityItemType,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        do {
            let entries = try readAllEntries(dir: dir)
            let matching = entries.filter { $0.itemType == itemType.rawValue }
            XCTAssertFalse(
                matching.isEmpty,
                "Expected activity entry of type \(itemType.rawValue) but found none. "
                + "All types present: \(Set(entries.map(\.itemType)).sorted())",
                file: file,
                line: line
            )
        } catch {
            XCTFail("Failed to read activity log: \(error)", file: file, line: line)
        }
    }

    /// Assert that sequences for a given item type and ID are monotonically increasing.
    static func assertSequenceMonotonic(
        dir: URL,
        itemType: ActivityItemType,
        itemId: String,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        do {
            let entries = try readAllEntries(dir: dir)
            let matching = entries.filter { $0.itemType == itemType.rawValue && $0.itemId == itemId }

            guard matching.count >= 2 else { return } // Nothing to check with 0 or 1 entries

            for i in 1..<matching.count {
                XCTAssertGreaterThan(
                    matching[i].sequence,
                    matching[i-1].sequence,
                    "Sequence numbers not monotonically increasing for \(itemType.rawValue)|\(itemId): "
                    + "entry \(i-1) has seq=\(matching[i-1].sequence), entry \(i) has seq=\(matching[i].sequence)",
                    file: file,
                    line: line
                )
            }
        } catch {
            XCTFail("Failed to read activity log: \(error)", file: file, line: line)
        }
    }

    /// Assert that all expected entity types have at least one entry.
    /// The standard set is: note, task, folder, project, virtual-folder.
    /// Media types (media-note, media-task) are excluded by default.
    static func assertAllEntityTypesPresent(
        dir: URL,
        expectedTypes: [ActivityItemType] = [.note, .task, .folder, .project, .virtualFolder],
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        do {
            let entries = try readAllEntries(dir: dir)
            let presentTypes = Set(entries.map(\.itemType))

            for expected in expectedTypes {
                XCTAssertTrue(
                    presentTypes.contains(expected.rawValue),
                    "Missing activity entries for type '\(expected.rawValue)'. "
                    + "Present types: \(presentTypes.sorted())",
                    file: file,
                    line: line
                )
            }
        } catch {
            XCTFail("Failed to read activity log: \(error)", file: file, line: line)
        }
    }

    /// Assert that NO entries exist for a given type.
    static func assertNoEntriesForType(
        dir: URL,
        itemType: ActivityItemType,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        do {
            let entries = try readAllEntries(dir: dir)
            let matching = entries.filter { $0.itemType == itemType.rawValue }
            XCTAssertTrue(
                matching.isEmpty,
                "Expected NO activity entries for type '\(itemType.rawValue)' but found \(matching.count): "
                + "\(matching.map(\.description).joined(separator: ", "))",
                file: file,
                line: line
            )
        } catch {
            XCTFail("Failed to read activity log: \(error)", file: file, line: line)
        }
    }

    /// Assert the total number of activity log files in the directory.
    static func assertLogFileCount(
        dir: URL,
        expected: Int,
        message: String = "",
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        do {
            let fm = FileManager.default
            guard fm.fileExists(atPath: dir.path) else {
                XCTAssertEqual(0, expected, "Activity dir doesn't exist. \(message)", file: file, line: line)
                return
            }
            let files = try fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
                .filter { $0.pathExtension == "log" }
            XCTAssertEqual(
                files.count,
                expected,
                "Expected \(expected) log file(s) but found \(files.count). \(message) "
                + "Files: \(files.map(\.lastPathComponent))",
                file: file,
                line: line
            )
        } catch {
            XCTFail("Failed to count log files: \(error)", file: file, line: line)
        }
    }

    /// Assert the highest sequence number for a given item type and ID.
    static func assertHighestSequence(
        dir: URL,
        itemType: ActivityItemType,
        itemId: String,
        expected: Int,
        file: StaticString = #filePath,
        line: UInt = #line
    ) {
        do {
            let entries = try readAllEntries(dir: dir)
            let matching = entries.filter { $0.itemType == itemType.rawValue && $0.itemId == itemId }
            let maxSeq = matching.map(\.sequence).max() ?? 0
            XCTAssertEqual(
                maxSeq,
                expected,
                "Expected highest sequence \(expected) for \(itemType.rawValue)|\(itemId) "
                + "but found \(maxSeq)",
                file: file,
                line: line
            )
        } catch {
            XCTFail("Failed to read activity log: \(error)", file: file, line: line)
        }
    }
}
