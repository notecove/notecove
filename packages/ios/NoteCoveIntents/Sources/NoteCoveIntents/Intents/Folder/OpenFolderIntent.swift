import AppIntents
import UIKit

public struct OpenFolderIntent: AppIntent {
    public static let title: LocalizedStringResource = "Open Folder"
    public static let description = IntentDescription("Open a folder in NoteCove.")
    public static let openAppWhenRun: Bool = true

    @Parameter(title: "Folder")
    public var folder: FolderEntity

    public init() {}

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        guard IntentDependencies.service != nil else {
            throw IntentError.serviceUnavailable
        }
        let sdId = folder.storageDirectoryId
        let folderId = folder.id
        let folderName = folder.name
        guard let url = URL(string: "notecove://folder/\(sdId)/\(folderId)") else {
            throw IntentError.operationFailed("Could not construct deep link for folder.")
        }
        await MainActor.run {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
        }
        return .result(dialog: "Opening \"\(folderName)\".")
    }
}
