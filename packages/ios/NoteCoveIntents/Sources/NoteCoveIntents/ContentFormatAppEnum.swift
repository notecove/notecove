import AppIntents

public enum ContentFormatAppEnum: String, AppEnum {
    case markdown
    case plainText

    public static var typeDisplayRepresentation: TypeDisplayRepresentation = "Content Format"

    public static var caseDisplayRepresentations: [ContentFormatAppEnum: DisplayRepresentation] = [
        .markdown: "Markdown",
        .plainText: "Plain Text"
    ]

    public var contentFormat: ContentFormat {
        switch self {
        case .markdown: return .markdown
        case .plainText: return .plainText
        }
    }
}
