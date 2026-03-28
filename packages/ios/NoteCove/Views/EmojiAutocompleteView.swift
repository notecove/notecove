import SwiftUI

/// A compact emoji grid shown as an autocomplete suggestion popup.
/// Displays up to 20 matching emojis in a 5-column grid.
struct EmojiAutocompleteView: View {
    let items: [EmojiSuggestion]
    let onSelect: (String) -> Void
    let onDismiss: () -> Void

    @Environment(\.colorSchemeContrast) private var contrast

    private let columns = Array(repeating: GridItem(.fixed(44), spacing: 4), count: 5)

    var body: some View {
        VStack(spacing: 0) {
            LazyVGrid(columns: columns, spacing: 4) {
                ForEach(items.prefix(20)) { item in
                    Button {
                        onSelect(item.shortcode)
                    } label: {
                        Text(item.unicode)
                            .font(.system(size: 24))
                            .frame(width: 40, height: 40)
                    }
                    .accessibilityLabel(item.shortcode)
                    .accessibilityHint("Double tap to insert \(item.shortcode) emoji")
                }
            }
            .padding(8)

            Divider()

            Button {
                onDismiss()
            } label: {
                Text("Dismiss")
                    .font(.caption)
                    .foregroundStyle(contrast == .increased ? .primary : .secondary)
                    .frame(maxWidth: .infinity)
                    .padding(.vertical, 6)
            }
            .accessibilityLabel("Dismiss emoji suggestions")
        }
        .background(
            contrast == .increased
                ? AnyShapeStyle(Color(uiColor: .systemBackground))
                : AnyShapeStyle(.regularMaterial),
            in: RoundedRectangle(cornerRadius: 10)
        )
        .overlay(
            RoundedRectangle(cornerRadius: 10)
                .stroke(Color(uiColor: .separator), lineWidth: contrast == .increased ? 1.0 : 0.5)
        )
        .shadow(color: .black.opacity(0.15), radius: 8, y: 2)
    }
}

/// A single emoji suggestion result
struct EmojiSuggestion: Identifiable {
    let id: String  // shortcode
    let shortcode: String
    let unicode: String
}
