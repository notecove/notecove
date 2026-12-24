import XCTest

/// Shared support for the WCAG 2.2 AA accessibility audit (GitHub issue #29, NOTE-3x5).
///
/// Runs `XCUIApplication.performAccessibilityAudit` on a screen and fails the test on any issue
/// that is not in `knownIssues` (strict mode, the default). Set `A11Y_STRICT=0` to only record.
///
/// Variants are chosen through environment variables so one set of tests covers the whole matrix.
/// `xcodebuild` forwards variables prefixed with `TEST_RUNNER_`:
///   - `TEST_RUNNER_A11Y_APPEARANCE=dark`   launch in dark mode (default: light)
///   - `TEST_RUNNER_A11Y_TEXT_SIZE=AX5`     largest accessibility Dynamic Type size
///                                          (any `UICTContentSizeCategory…` suffix, e.g. `L`, `XXXL`, `AXXXL`)
///   - `TEST_RUNNER_A11Y_CONTRAST=1`        label only: set by the script while Increase Contrast is on
///   - `TEST_RUNNER_A11Y_STRICT=0`          only record issues instead of failing (default: fail)
///   - `TEST_RUNNER_A11Y_FINDINGS_FILE=...` where to append findings (default `/tmp/nc-ios-a11y-findings.txt`)
/// Increase Contrast cannot be set by launch argument; run `xcrun simctl ui booted increase_contrast enabled`
/// before the run (see `packages/ios/scripts/a11y-audit.sh`).
enum AccessibilityAuditSupport {
    private static let env = ProcessInfo.processInfo.environment

    static var appearance: String { env["A11Y_APPEARANCE"] ?? "light" }
    static var textSize: String { env["A11Y_TEXT_SIZE"] ?? "default" }
    static var isStrict: Bool { env["A11Y_STRICT"] != "0" }
    static var findingsPath: String { env["A11Y_FINDINGS_FILE"] ?? "/tmp/nc-ios-a11y-findings.txt" }

    /// Variant label written next to every finding, e.g. `dark/AX5`.
    static var variant: String { "\(appearance)/\(textSize)" + (env["A11Y_CONTRAST"] == "1" ? "/increased-contrast" : "") }

    /// Launch arguments that apply the requested appearance and Dynamic Type size.
    static func variantLaunchArguments() -> [String] {
        var args: [String] = []
        if appearance == "dark" {
            args += ["-AppleInterfaceStyle", "Dark"]
        }
        if textSize != "default" {
            let category: String
            switch textSize {
            case "AX1": category = "UICTContentSizeCategoryAccessibilityM"
            case "AX3": category = "UICTContentSizeCategoryAccessibilityXL"
            case "AX5": category = "UICTContentSizeCategoryAccessibilityXXXL"
            default: category = "UICTContentSizeCategory\(textSize)"
            }
            args += ["-UIPreferredContentSizeCategoryName", category]
        }
        return args
    }

    /// Issues the audit reports that are known and justified, as `(audit type fragment, exact element
    /// label, reason)`. An empty label matches only elements with no label. Every entry was checked
    /// against AX5 screenshots or against computed contrast (`AccessibleColorsTests`,
    /// `WidgetPaletteTests`); the audit measures rendered pixels, which for system glass bars, large
    /// titles and anti-aliased small text is unreliable. Keep this list short and specific.
    static let knownIssues: [(type: String, label: String, reason: String)] = {
        let glass = "system Liquid Glass toolbar/nav item; text colour is system-rendered and not app-controlled"
        let clip = "system-sized title/row text; wraps or scrolls correctly in AX5 screenshots, auditor flags the frame"
        let dyn = "scales with Dynamic Type (verified in AX5 screenshots); auditor cannot see the font through SwiftUI"
        var list: [(type: String, label: String, reason: String)] = []
        for l in ["New Task", "New Note", "Done"] {
            list.append(("contrast", l, glass))
            list.append(("dynamicType", l, glass))
        }
        for l in ["New Task", "New Note"] { list.append(("textClipped", l, glass)) }
        list.append(("contrast", "Tags", "section header, ncSecondary computed >= 4.5:1; auditor reports 'nearly passed' on blurred grouped background"))
        list.append(("contrast", "Terms of Service", "accent link computed >= 4.5:1 (AccessibleColorsTests); anti-aliased small text 'nearly passed'"))
        list.append(("contrast", "Privacy Policy", "accent link computed >= 4.5:1 (AccessibleColorsTests); anti-aliased small text 'nearly passed'"))
        list.append(("contrast", "Recently Deleted", "AX5 footer row on glass bottom bar; computed >= 4.5:1, auditor samples the blurred material"))
        for l in ["Editor Font", "No tags", "NoteCove", "Show Word Count", "Spellcheck", "Tags", "Untitled"] {
            list.append(("dynamicType", l, dyn))
        }
        for l in ["All Notes and Tasks", "In the cloud", "NoteCove", "On this device only", "Privacy Policy",
                  "Private to this iPhone", "Projects", "Recently Deleted", "Show Word Count", "Spellcheck",
                  "Syncs across all your devices", "System Default"] {
            list.append(("textClipped", l, clip))
        }
        return list
    }()

    /// Run the audit on the current screen.
    ///
    /// - Parameters:
    ///   - screen: Human-readable screen name used in the findings file.
    ///   - suppressions: Issues that are known and justified, as `(auditType description fragment,
    ///     element label fragment, reason)`. Each suppression MUST carry a reason; a suppressed
    ///     issue is still written to the findings file marked `SUPPRESSED`.
    static func audit(
        _ app: XCUIApplication,
        screen: String,
        suppressions: [(type: String, label: String, reason: String)] = [],
        file: StaticString = #filePath,
        line: UInt = #line
    ) throws {
        var unsuppressed = 0
        try app.performAccessibilityAudit(for: .all) { issue in
            let elementLabel = issue.element?.label ?? ""
            let elementType = issue.element.map { "\($0.elementType.rawValue)" } ?? "none"
            let typeName = auditTypeName(issue.auditType)
            let suppression = (suppressions + knownIssues).first {
                typeName.contains($0.type)
                    && ($0.label.isEmpty ? elementLabel.isEmpty : elementLabel.contains($0.label))
            }
            let status = suppression.map { "SUPPRESSED (\($0.reason))" } ?? "ISSUE"
            record(
                "[\(variant)] \(screen) | \(status) | \(typeName) | \(issue.compactDescription) | " +
                    "element: \"\(elementLabel)\" (type \(elementType)) | \(issue.detailedDescription)"
            )
            if suppression == nil { unsuppressed += 1 }
            // Returning true marks the issue as handled so it does not fail the test.
            return suppression != nil || !isStrict
        }
        record("[\(variant)] \(screen) | DONE | \(unsuppressed) unsuppressed issue(s)")
    }

    /// Readable name for an audit type (the default description is just a raw value).
    private static func auditTypeName(_ type: XCUIAccessibilityAuditType) -> String {
        let known: [(XCUIAccessibilityAuditType, String)] = [
            (.contrast, "contrast"),
            (.elementDetection, "elementDetection"),
            (.hitRegion, "hitRegion"),
            (.sufficientElementDescription, "sufficientElementDescription"),
            (.dynamicType, "dynamicType"),
            (.textClipped, "textClipped"),
            (.trait, "trait"),
        ]
        let names = known.filter { type.contains($0.0) }.map { $0.1 }
        return names.isEmpty ? "raw(\(type.rawValue))" : names.joined(separator: "+")
    }

    /// Append one line to the findings file (shared with the host: the simulator can write to /tmp).
    static func record(_ line: String) {
        let text = line.replacingOccurrences(of: "\n", with: " ") + "\n"
        guard let data = text.data(using: .utf8) else { return }
        let url = URL(fileURLWithPath: findingsPath)
        if let handle = try? FileHandle(forWritingTo: url) {
            handle.seekToEndOfFile()
            handle.write(data)
            try? handle.close()
        } else {
            try? data.write(to: url)
        }
    }
}
