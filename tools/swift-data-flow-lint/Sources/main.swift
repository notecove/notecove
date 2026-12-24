import Foundation

/// swift-data-flow-lint: Enforces ADR/architecture/data-flow.md
///
/// Usage: swift-data-flow-lint [--allowlist file1.swift,file2.swift] <paths...>
///
/// Scans Swift files for CRDTManager references in View files.
/// Exits with code 1 if violations are found.

func main() -> Int32 {
    var args = Array(CommandLine.arguments.dropFirst())
    var allowlist: [String] = []

    // Parse --allowlist flag
    if let idx = args.firstIndex(of: "--allowlist"), idx + 1 < args.count {
        allowlist = args[idx + 1].split(separator: ",").map(String.init)
        args.remove(at: idx + 1)
        args.remove(at: idx)
    }

    guard !args.isEmpty else {
        fputs("Usage: swift-data-flow-lint [--allowlist file1.swift,...] <paths...>\n", stderr)
        fputs("\nScans Swift View files for CRDTManager references.\n", stderr)
        fputs("See ADR/architecture/data-flow.md\n", stderr)
        return 1
    }

    let fm = FileManager.default
    var allViolations: [Violation] = []

    for path in args {
        var isDir: ObjCBool = false
        guard fm.fileExists(atPath: path, isDirectory: &isDir) else {
            fputs("Warning: path does not exist: \(path)\n", stderr)
            continue
        }

        if isDir.boolValue {
            // Recursively find .swift files
            guard let enumerator = fm.enumerator(atPath: path) else { continue }
            while let file = enumerator.nextObject() as? String {
                if file.hasSuffix(".swift") {
                    let fullPath = (path as NSString).appendingPathComponent(file)
                    let violations = DataFlowLinter.lintFile(at: fullPath, allowlist: allowlist)
                    allViolations.append(contentsOf: violations)
                }
            }
        } else if path.hasSuffix(".swift") {
            let violations = DataFlowLinter.lintFile(at: path, allowlist: allowlist)
            allViolations.append(contentsOf: violations)
        }
    }

    // Output violations
    for violation in allViolations {
        print(violation.description)
    }

    if !allViolations.isEmpty {
        fputs("\n\(allViolations.count) data flow violation(s) found.\n", stderr)
        fputs("Views must not access CRDTManager directly.\n", stderr)
        fputs("See ADR/architecture/data-flow.md\n", stderr)
    }

    return allViolations.isEmpty ? 0 : 1
}

exit(main())
