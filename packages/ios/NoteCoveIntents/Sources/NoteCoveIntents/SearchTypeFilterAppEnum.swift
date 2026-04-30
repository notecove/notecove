import AppIntents

public enum SearchTypeFilterAppEnum: String, AppEnum {
    case all
    case notes
    case tasks

    public static var typeDisplayRepresentation: TypeDisplayRepresentation = "Search Type"

    public static var caseDisplayRepresentations: [SearchTypeFilterAppEnum: DisplayRepresentation] = [
        .all: "All",
        .notes: "Notes",
        .tasks: "Tasks",
    ]

    public var searchTypeFilter: SearchTypeFilter {
        switch self {
        case .all: return .all
        case .notes: return .notes
        case .tasks: return .tasks
        }
    }
}
