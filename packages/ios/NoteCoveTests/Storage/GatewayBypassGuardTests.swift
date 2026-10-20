import XCTest

/// Fails when app code reads or writes file *content* without going through `SDFileGateway`.
///
/// Files of an encrypted storage directory are ciphertext on disk, so any direct read returns
/// garbage and any direct write plants plaintext. File names are not encrypted, so purely
/// structural calls (fileExists, contentsOfDirectory, createDirectory, attributes) are not checked.
///
/// Every allowlist entry must say why the file's I/O is not storage-directory content.
final class GatewayBypassGuardTests: XCTestCase {
    private static let allowlist: [String: String] = [
        "Utilities/BundleText.swift": "reads text resources from the app bundle, not SD content",
        "Storage/SDFileGateway.swift": "the gateway itself",
        "Crypto/SDKeyMaterial.swift": "keys/ files are plaintext by design (key slots and KEYINFO)",
        "Constants/LegalConstants.swift": "reads a bundled resource",
        "Services/EntitlementService.swift": "reads a bundled resource",
        "Utilities/EmojiRenderer.swift": "reads a bundled resource",
        "Views/EmojiPickerSheet.swift": "reads bundled resources",
        "Views/EmojiTitleTextField.swift": "reads a bundled resource",
        "Views/NoteEditorView.swift": "bundled emoji data, and the user-picked source file of an attachment (outside any SD)",
        "ShareExtension/IncomingShareHandler.swift": "app-group share inbox, not a storage directory",
        "App/NoteCoveApp.swift": "app-container database migration, and UI-test cleanup of the simulator test SD (plaintext)",
        "App/TestDataSetup.swift": "simulator/UI-test seeding of plaintext test SDs",
        "Crypto/EncryptedSDSetup.swift": "writes only the plaintext bootstrap files (SD_ID, SD_VERSION) of a new SD and removes only directories it just created",
        "Views/ProjectListView.swift": "debug log in /tmp",
        "Views/CommentSuggestions.swift": "reads bundled emoji data, not SD content",
        "Views/CommentComposerView.swift": "reads the bundled comment-composer HTML/JS resources, not SD content",
    ]

    private static let forbidden: [(name: String, pattern: String)] = [
        ("Data(contentsOf:)", #"Data\(\s*contentsOf"#),
        ("String(contentsOf:)", #"String\(\s*contentsOf"#),
        ("FileHandle(for…)", #"FileHandle\(\s*for(Reading|Writing|Updating)"#),
        ("write(to:)", #"\.write\(\s*to:"#),
        ("createFile", #"\bcreateFile\("#),
        ("copyItem/moveItem/removeItem/replaceItem/trashItem", #"\b(copyItem|moveItem|removeItem|replaceItemAt|trashItem)\("#),
        ("NSFileCoordinator", #"\bNSFileCoordinator\b"#),
        ("InputStream/OutputStream(url:)", #"\b(InputStream|OutputStream)\(\s*(url|fileAtPath|toFileAtPath)"#),
        ("FileWrapper", #"\bFileWrapper\b"#),
        ("contents(atPath:)", #"\.contents\(\s*atPath"#),
    ]

    private func sourceRoot(file: StaticString = #filePath) -> URL {
        URL(fileURLWithPath: "\(file)")
            .deletingLastPathComponent() // Storage
            .deletingLastPathComponent() // NoteCoveTests
            .appendingPathComponent("../NoteCove").standardizedFileURL
    }

    private func swiftFiles(under root: URL) -> [URL] {
        let e = FileManager.default.enumerator(at: root, includingPropertiesForKeys: nil)
        return (e?.allObjects as? [URL] ?? []).filter { $0.pathExtension == "swift" }
    }

    func testNoDirectFileContentAccessOutsideTheGateway() throws {
        let root = sourceRoot()
        let files = swiftFiles(under: root)
        XCTAssertGreaterThan(files.count, 50, "source scan found too few files; is the path right? \(root.path)")

        var offenders: [String] = []
        for url in files {
            let relative = String(url.path.dropFirst(root.path.count + 1))
            if Self.allowlist[relative] != nil { continue }
            let text = try String(contentsOf: url, encoding: .utf8)
            for (index, line) in text.components(separatedBy: "\n").enumerated() {
                if line.trimmingCharacters(in: .whitespaces).hasPrefix("//") { continue }
                for rule in Self.forbidden where line.range(of: rule.pattern, options: .regularExpression) != nil {
                    offenders.append("\(relative):\(index + 1): \(rule.name)")
                }
            }
        }
        XCTAssertTrue(offenders.isEmpty, "Direct file content access outside SDFileGateway (\(offenders.count)):\n" + offenders.joined(separator: "\n"))
    }

    func testEveryAllowlistEntryExistsAndHasAReason() {
        let root = sourceRoot()
        for (relative, reason) in Self.allowlist {
            XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent(relative).path), "stale allowlist entry \(relative)")
            XCTAssertGreaterThan(reason.count, 10, relative)
        }
    }
}
