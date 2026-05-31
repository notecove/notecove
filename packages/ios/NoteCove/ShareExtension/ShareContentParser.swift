import Foundation
import UIKit
import UniformTypeIdentifiers

/// Parsed content from a share extension invocation.
struct SharedContent {
    let title: String
    let text: String?
    let url: URL?
    let images: [UIImage]
}

/// Parses NSExtensionItem arrays (from `extensionContext.inputItems`) into typed content.
/// Compiled into both the main app (for testing) and the share extension.
enum ShareContentParser {

    static func parse(extensionItems: [Any]) async -> SharedContent {
        var url: URL?
        var text: String?
        var images: [UIImage] = []
        var pageTitle: String?

        for case let item as NSExtensionItem in extensionItems {
            // Title comes from the item's attributedTitle (set by the host app)
            if let t = item.attributedTitle?.string, !t.isEmpty {
                pageTitle = t
            }

            for attachment in item.attachments ?? [] {
                // URL
                if attachment.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
                    if let loaded = try? await attachment.loadItem(forTypeIdentifier: UTType.url.identifier),
                       let loadedURL = loaded as? URL {
                        url = loadedURL
                    }
                }
                // Plain text
                if attachment.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
                    if let loaded = try? await attachment.loadItem(forTypeIdentifier: UTType.plainText.identifier),
                       let loadedText = loaded as? String {
                        text = loadedText
                    }
                }
                // Image
                if attachment.hasItemConformingToTypeIdentifier(UTType.image.identifier) {
                    if let loaded = try? await attachment.loadItem(forTypeIdentifier: UTType.image.identifier),
                       let image = loaded as? UIImage {
                        images.append(image)
                    }
                }
            }
        }

        let title = deriveTitle(pageTitle: pageTitle, url: url, text: text)
        return SharedContent(title: title, text: text, url: url, images: images)
    }

    // MARK: - Private

    private static func deriveTitle(pageTitle: String?, url: URL?, text: String?) -> String {
        // Prefer the page title provided by the host app
        if let t = pageTitle, !t.isEmpty { return t }
        // For URL shares with no title, use the host name
        if let u = url { return u.host ?? u.absoluteString }
        // For text shares, use the first line (truncated to 100 chars)
        if let t = text {
            let firstLine = t.components(separatedBy: .newlines).first ?? ""
            return String(firstLine.prefix(100))
        }
        return ""
    }
}
