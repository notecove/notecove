import Foundation

/// Whether to warn before discarding an unsaved comment reply draft when the
/// comment sheet is dismissed (GH #79). Defaults to true (warn) when unset.
enum CommentReplyDiscardPreference {
    /// UserDefaults key for this preference
    static let key = "warnOnDiscardingUnsavedCommentReply"

    /// Check if the warning is currently enabled
    static var isEnabled: Bool {
        UserDefaults.standard.object(forKey: key) as? Bool ?? true
    }
}
