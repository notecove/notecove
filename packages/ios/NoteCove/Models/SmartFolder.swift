import Foundation

/// Smart folder icon options (matches desktop SmartFolderIcon type)
enum SmartFolderIcon: String, CaseIterable {
    case folder
    case star
    case flag
    case clock
    case archive
    case inbox
    case tag
    case bookmark
    case lightning
    case filter

    /// Map to SF Symbol name
    var systemImage: String {
        switch self {
        case .folder: return "folder"
        case .star: return "star"
        case .flag: return "flag"
        case .clock: return "clock"
        case .archive: return "archivebox"
        case .inbox: return "tray"
        case .tag: return "tag"
        case .bookmark: return "bookmark"
        case .lightning: return "bolt"
        case .filter: return "line.3.horizontal.decrease"
        }
    }
}

/// Smart folder model for UI use
struct SmartFolder: Identifiable, Hashable {
    let id: String
    var sdId: String
    var name: String
    var icon: SmartFolderIcon
    var filterJson: String
    var sortJson: String
    var createdAt: Date
    var modifiedAt: Date
    /// Display order in the sidebar (lower = higher in list)
    var order: Int

    /// Initialize from a database record
    init(from record: SmartFolderRecord) {
        self.id = record.id
        self.sdId = record.sdId
        self.name = record.name
        self.icon = SmartFolderIcon(rawValue: record.icon) ?? .folder
        self.filterJson = record.filterJson
        self.sortJson = record.sortJson
        self.createdAt = Date(timeIntervalSince1970: TimeInterval(record.created) / 1000.0)
        self.modifiedAt = Date(timeIntervalSince1970: TimeInterval(record.modified) / 1000.0)
        self.order = record.sortOrder
    }
}
