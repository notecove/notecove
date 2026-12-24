import SwiftUI

/// Renders a comment's ProseMirror JSON (`contentJson`) as a native AttributedString (GH #53).
///
/// Native rendering (rather than a web view per comment) keeps VoiceOver, Dynamic Type and
/// scrolling behaviour standard. Unknown nodes degrade to their text; only http(s), mailto and
/// notecove links are made tappable; raw HTML is just text. Legacy comments (no valid
/// contentJson) render their plain `content`.
enum RichCommentRenderer {
    private static let safeSchemes: Set<String> = ["http", "https", "mailto", "notecove"]

    static func render(contentJson: String?, fallback: String) -> AttributedString {
        guard let root = parse(contentJson) else { return AttributedString(fallback) }
        var blocks: [AttributedString] = []
        for child in root.children { appendBlock(child, prefix: "", into: &blocks) }
        var out = AttributedString()
        for (i, b) in blocks.enumerated() {
            if i > 0 { out.append(AttributedString("\n")) }
            out.append(b)
        }
        return out
    }

    /// Plain text of the rendered comment (accessibility labels, previews).
    static func plainText(contentJson: String?, fallback: String) -> String {
        String(render(contentJson: contentJson, fallback: fallback).characters)
    }

    // MARK: - Parsing

    private struct Node {
        let type: String
        let text: String?
        let attrs: [String: Any]
        let marks: [(type: String, attrs: [String: Any])]
        let children: [Node]

        init(_ raw: [String: Any]) {
            type = raw["type"] as? String ?? ""
            text = raw["text"] as? String
            attrs = raw["attrs"] as? [String: Any] ?? [:]
            marks = (raw["marks"] as? [[String: Any]] ?? []).map {
                ($0["type"] as? String ?? "", $0["attrs"] as? [String: Any] ?? [:])
            }
            children = (raw["content"] as? [[String: Any]] ?? []).map(Node.init)
        }
    }

    private static func parse(_ json: String?) -> Node? {
        guard let json, !json.isEmpty,
              let data = json.data(using: .utf8),
              let raw = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              raw["type"] as? String == "doc" else { return nil }
        return Node(raw)
    }

    // MARK: - Blocks

    private static func appendBlock(_ node: Node, prefix: String, into blocks: inout [AttributedString]) {
        switch node.type {
        case "paragraph", "heading":
            var line = AttributedString(prefix)
            line.append(inline(node))
            if node.type == "heading" { line.inlinePresentationIntent = .stronglyEmphasized }
            blocks.append(line)
        case "codeBlock":
            var line = AttributedString(prefix + node.children.compactMap(\.text).joined())
            line.inlinePresentationIntent = .code
            blocks.append(line)
        case "bulletList":
            for item in node.children { appendItem(item, marker: "• ", into: &blocks) }
        case "orderedList":
            for (i, item) in node.children.enumerated() { appendItem(item, marker: "\(i + 1). ", into: &blocks) }
        case "taskList":
            for item in node.children {
                let checked = item.attrs["checked"] as? Bool == true
                appendItem(item, marker: checked ? "☑ " : "☐ ", into: &blocks)
            }
        case "blockquote":
            for child in node.children { appendBlock(child, prefix: prefix + "> ", into: &blocks) }
        case "horizontalRule":
            blocks.append(AttributedString("———"))
        case "notecoveImage":
            let alt = node.attrs["alt"] as? String ?? ""
            blocks.append(AttributedString("[Image: \(alt)]"))
        case "table":
            for row in node.children {
                let cells = row.children.map { cell in
                    String(inlineText(cell).characters)
                }
                blocks.append(AttributedString(prefix + cells.joined(separator: " | ")))
            }
        default:
            // Unknown node: keep any text it contains
            if node.text != nil {
                blocks.append(inline(node))
            } else {
                for child in node.children { appendBlock(child, prefix: prefix, into: &blocks) }
            }
        }
    }

    private static func appendItem(_ item: Node, marker: String, into blocks: inout [AttributedString]) {
        var first = true
        for child in item.children {
            appendBlock(child, prefix: first ? marker : String(repeating: " ", count: marker.count), into: &blocks)
            first = false
        }
    }

    // MARK: - Inline

    private static func inlineText(_ node: Node) -> AttributedString {
        var out = AttributedString()
        for (i, child) in node.children.enumerated() {
            if i > 0 { out.append(AttributedString(" ")) }
            out.append(inline(child))
        }
        return out
    }

    private static func inline(_ node: Node) -> AttributedString {
        var out = AttributedString()
        for child in (node.text != nil ? [node] : node.children) {
            switch child.type {
            case "text":
                out.append(styled(child))
            case "hardBreak":
                out.append(AttributedString("\n"))
            case "inlineMath", "blockMath":
                out.append(AttributedString(child.attrs["latex"] as? String ?? ""))
            default:
                out.append(inline(child))
            }
        }
        return out
    }

    private static func styled(_ node: Node) -> AttributedString {
        var s = AttributedString(node.text ?? "")
        var intent: InlinePresentationIntent = []
        for mark in node.marks {
            switch mark.type {
            case "bold": intent.insert(.stronglyEmphasized)
            case "italic": intent.insert(.emphasized)
            case "strike": intent.insert(.strikethrough)
            case "code": intent.insert(.code)
            case "underline": s.underlineStyle = .single
            case "link":
                if let href = mark.attrs["href"] as? String, let url = URL(string: href),
                   let scheme = url.scheme?.lowercased(), safeSchemes.contains(scheme) {
                    s.link = url
                }
            default: break
            }
        }
        if !intent.isEmpty { s.inlinePresentationIntent = intent }
        return s
    }
}

/// Read-only view of a comment body: rich text when contentJson is present, else legacy content.
struct RichCommentText: View {
    let content: String
    let contentJson: String?

    var body: some View {
        Text(RichCommentRenderer.render(contentJson: contentJson, fallback: content))
            .font(.body)
            .accessibilityLabel(RichCommentRenderer.plainText(contentJson: contentJson, fallback: content))
    }
}
