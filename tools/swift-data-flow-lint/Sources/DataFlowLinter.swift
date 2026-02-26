import SwiftSyntax
import SwiftParser
import Foundation

/// A violation found by the data flow linter
public struct Violation: Sendable {
    public let filePath: String
    public let line: Int
    public let column: Int
    public let message: String

    public var description: String {
        "\(filePath):\(line):\(column): error: \(message)"
    }
}

/// Linter that enforces ADR/architecture/data-flow.md rules.
///
/// Primary rule: View files must not reference CRDTManager.
/// Views should read from DatabaseManager and write through bridge services.
public enum DataFlowLinter {

    /// Directories where CRDTManager access is forbidden
    private static let forbiddenDirs = ["Views/", "Views\\"]

    /// Directories where CRDTManager access is allowed (middle layer, storage, etc.)
    private static let allowedDirs = [
        "CRDT/", "Database/", "Storage/", "Utilities/", "Services/",
        "Bridges/", "App/", "Sync/",
    ]

    /// Check if a file path is in the Views directory (where CRDTManager is forbidden)
    static func isViewFile(_ filePath: String) -> Bool {
        let normalized = filePath.replacingOccurrences(of: "\\", with: "/")
        return normalized.contains("/Views/") || normalized.hasPrefix("Views/")
    }

    /// Lint a source string for data flow violations
    /// - Parameters:
    ///   - source: Swift source code
    ///   - filePath: Path to the file (used to determine if it's a View)
    ///   - allowlist: File names that are exempt from the rule
    /// - Returns: Array of violations found
    public static func lint(
        source: String,
        filePath: String,
        allowlist: [String] = []
    ) -> [Violation] {
        // Only lint View files
        guard isViewFile(filePath) else { return [] }

        // Check allowlist
        let fileName = (filePath as NSString).lastPathComponent
        if allowlist.contains(fileName) { return [] }

        let sourceFile = Parser.parse(source: source)
        let visitor = CRDTManagerVisitor(filePath: filePath)
        visitor.walk(sourceFile)
        return visitor.violations
    }

    /// Lint a file on disk
    public static func lintFile(
        at path: String,
        allowlist: [String] = []
    ) -> [Violation] {
        guard let source = try? String(contentsOfFile: path, encoding: .utf8) else {
            return []
        }
        return lint(source: source, filePath: path, allowlist: allowlist)
    }
}

/// AST visitor that finds CRDTManager references outside of comments and strings
private class CRDTManagerVisitor: SyntaxVisitor {
    let filePath: String
    var violations: [Violation] = []

    init(filePath: String) {
        self.filePath = filePath
        super.init(viewMode: .sourceAccurate)
    }

    /// Visit member access expressions like `CRDTManager.shared.someMethod()`
    /// Only reports when the direct base is `CRDTManager` (not chained accesses)
    override func visit(_ node: MemberAccessExprSyntax) -> SyntaxVisitorContinueKind {
        // Only flag when the direct base is `CRDTManager` identifier
        // This avoids double-reporting for `CRDTManager.shared.saveNote()`
        if let base = node.base?.as(DeclReferenceExprSyntax.self),
           base.baseName.text == "CRDTManager" {
            let location = node.positionAfterSkippingLeadingTrivia
            let converter = SourceLocationConverter(fileName: filePath, tree: node.root)
            let sourceLoc = converter.location(for: location)
            violations.append(Violation(
                filePath: filePath,
                line: sourceLoc.line,
                column: sourceLoc.column,
                message: "Views must not access CRDTManager directly. Use a DataBridge instead. See ADR/architecture/data-flow.md"
            ))
        }
        return .visitChildren
    }

    /// Visit identifier expressions like `CRDTManager` used standalone (e.g., as a type reference or in `let x = CRDTManager.shared`)
    override func visit(_ node: DeclReferenceExprSyntax) -> SyntaxVisitorContinueKind {
        if node.baseName.text == "CRDTManager" {
            // Check if this is part of a member access we already handle
            // If the parent is MemberAccessExprSyntax and this is the base, skip (handled above)
            if let parent = node.parent?.as(MemberAccessExprSyntax.self),
               parent.base?.id == node.id {
                // Already handled by MemberAccessExprSyntax visitor
                return .visitChildren
            }

            // Standalone CRDTManager reference (e.g., type annotation, static call)
            let location = node.positionAfterSkippingLeadingTrivia
            let converter = SourceLocationConverter(fileName: filePath, tree: node.root)
            let sourceLoc = converter.location(for: location)
            violations.append(Violation(
                filePath: filePath,
                line: sourceLoc.line,
                column: sourceLoc.column,
                message: "Views must not reference CRDTManager. Use a DataBridge instead. See ADR/architecture/data-flow.md"
            ))
        }
        return .visitChildren
    }

    /// Check if an expression refers to CRDTManager
    private func isCRDTManagerReference(_ expr: ExprSyntax) -> Bool {
        // Direct: CRDTManager.shared
        if let declRef = expr.as(DeclReferenceExprSyntax.self) {
            return declRef.baseName.text == "CRDTManager"
        }
        // Chained: CRDTManager.shared.something
        if let memberAccess = expr.as(MemberAccessExprSyntax.self) {
            if let base = memberAccess.base {
                return isCRDTManagerReference(base)
            }
        }
        return false
    }
}
