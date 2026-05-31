import Foundation
import AppKit
import UniformTypeIdentifiers

struct SharedContent {
    let title: String
    let text: String?
    let url: URL?
}

enum ShareContentParser {

    static func parse(extensionItems: [NSExtensionItem]) async -> SharedContent {
        var url: URL?
        var text: String?
        var pageTitle: String?

        for item in extensionItems {
            if let t = item.attributedTitle?.string, !t.isEmpty {
                pageTitle = t
            }
            for attachment in item.attachments ?? [] {
                if attachment.hasItemConformingToTypeIdentifier(UTType.url.identifier) {
                    if let loaded = try? await attachment.loadItem(forTypeIdentifier: UTType.url.identifier),
                       let loadedURL = loaded as? URL {
                        url = loadedURL
                    }
                }
                if attachment.hasItemConformingToTypeIdentifier(UTType.plainText.identifier) {
                    if let loaded = try? await attachment.loadItem(forTypeIdentifier: UTType.plainText.identifier),
                       let loadedText = loaded as? String {
                        text = loadedText
                    }
                }
            }
        }

        let title = deriveTitle(pageTitle: pageTitle, url: url, text: text)
        return SharedContent(title: title, text: text, url: url)
    }

    private static func deriveTitle(pageTitle: String?, url: URL?, text: String?) -> String {
        if let t = pageTitle, !t.isEmpty { return t }
        if let u = url { return u.host ?? u.absoluteString }
        if let t = text {
            let firstLine = t.components(separatedBy: .newlines).first ?? ""
            return String(firstLine.prefix(100))
        }
        return ""
    }
}
