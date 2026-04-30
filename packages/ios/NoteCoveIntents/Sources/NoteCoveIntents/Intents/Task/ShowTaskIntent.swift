import AppIntents
import UIKit

public struct ShowTaskIntent: AppIntent {
    public static let title: LocalizedStringResource = "Show Task"
    public static let description = IntentDescription("Open a task in NoteCove.")
    public static let openAppWhenRun: Bool = true

    @Parameter(title: "Task")
    public var task: TaskEntity

    public init() {}

    public func perform() async throws -> some IntentResult & ProvidesDialog {
        guard IntentDependencies.service != nil else {
            throw IntentError.serviceUnavailable
        }
        let taskId = task.id
        let taskTitle = task.title
        guard let url = URL(string: "notecove://task/\(taskId)") else {
            throw IntentError.operationFailed("Could not construct deep link for task.")
        }
        await MainActor.run {
            UIApplication.shared.open(url, options: [:], completionHandler: nil)
        }
        return .result(dialog: "Opening \"\(taskTitle)\".")
    }
}
