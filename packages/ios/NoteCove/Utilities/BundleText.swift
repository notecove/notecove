import Foundation

/// Reads text resources shipped inside the app bundle (editor HTML/JS, tokenizer vocabulary).
/// These are never storage-directory content, so they do not go through `SDFileGateway`.
enum BundleText {
    static func read(_ url: URL) throws -> String {
        try String(contentsOf: url, encoding: .utf8)
    }
}
