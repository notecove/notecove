import Foundation

/// Represents an emoji for use in the emoji picker and editor
struct EmojiItem: Identifiable {
    let id: String
    let shortcode: String
    let unicode: String?
    let imageURL: String?
    let category: String
    let tags: [String]
    let packId: String?
    let name: String?
    let hexcode: String?
    let variants: [EmojiItem]?

    var hasVariants: Bool {
        variants != nil && !(variants?.isEmpty ?? true)
    }
}
