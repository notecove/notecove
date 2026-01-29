import SwiftUI

/// Emoji picker sheet for browsing and selecting emojis
/// Supports both Unicode emojis and custom blob emoji packs
struct EmojiPickerSheet: View {
    @Environment(\.dismiss) private var dismiss
    let onSelect: (EmojiItem) -> Void

    @State private var searchQuery = ""
    @State private var selectedCategory: String = "all"
    @State private var emojis: [EmojiItem] = []
    @State private var categories: [String] = []
    @State private var isLoading = true

    // Grid layout
    private let columns = Array(repeating: GridItem(.flexible(), spacing: 8), count: 6)

    var body: some View {
        NavigationStack {
            VStack(spacing: 0) {
                // Search bar
                HStack {
                    Image(systemName: "magnifyingglass")
                        .foregroundStyle(.secondary)
                    TextField("Search emojis...", text: $searchQuery)
                        .textFieldStyle(.plain)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled(true)
                }
                .padding(8)
                .background(Color(uiColor: .systemGray6))
                .cornerRadius(8)
                .padding(.horizontal)
                .padding(.top, 8)

                // Category tabs
                if !categories.isEmpty {
                    ScrollView(.horizontal, showsIndicators: false) {
                        HStack(spacing: 12) {
                            CategoryTab(title: "All", isSelected: selectedCategory == "all") {
                                selectedCategory = "all"
                            }

                            ForEach(categories, id: \.self) { category in
                                CategoryTab(
                                    title: categoryLabel(for: category),
                                    isSelected: selectedCategory == category
                                ) {
                                    selectedCategory = category
                                }
                            }

                            CategoryTab(title: "🟦 Blob", isSelected: selectedCategory == "blob") {
                                selectedCategory = "blob"
                            }
                        }
                        .padding(.horizontal)
                    }
                    .padding(.vertical, 8)
                }

                Divider()

                // Emoji grid
                if isLoading {
                    ProgressView("Loading emojis...")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if filteredEmojis.isEmpty {
                    VStack(spacing: 8) {
                        Image(systemName: "face.smiling")
                            .font(.largeTitle)
                            .foregroundStyle(.secondary)
                        Text(searchQuery.isEmpty ? "No emojis in this category" : "No emojis found")
                            .foregroundStyle(.secondary)
                    }
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    ScrollView {
                        LazyVGrid(columns: columns, spacing: 12) {
                            ForEach(filteredEmojis, id: \.id) { emoji in
                                EmojiCell(emoji: emoji) {
                                    onSelect(emoji)
                                    dismiss()
                                }
                            }
                        }
                        .padding()
                    }
                }
            }
            .navigationTitle("Select Emoji")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        dismiss()
                    }
                }
            }
            .onAppear {
                loadEmojis()
            }
        }
    }

    private var filteredEmojis: [EmojiItem] {
        var result = emojis

        // Filter by search query
        if !searchQuery.isEmpty {
            let query = searchQuery.lowercased()
            result = result.filter { emoji in
                emoji.shortcode.lowercased().contains(query) ||
                (emoji.name?.lowercased().contains(query) ?? false) ||
                emoji.tags.contains { $0.lowercased().contains(query) }
            }
        }

        // Filter by category
        if selectedCategory != "all" {
            if selectedCategory == "blob" {
                result = result.filter { $0.packId == "blob-emoji" }
            } else {
                result = result.filter { $0.category == selectedCategory }
            }
        }

        // Limit results for performance
        return Array(result.prefix(200))
    }

    private func categoryLabel(for category: String) -> String {
        switch category {
        case "smileys": return "😊 Smileys"
        case "people": return "👋 People"
        case "animals": return "🐶 Animals"
        case "food": return "🍕 Food"
        case "travel": return "✈️ Travel"
        case "activities": return "⚽ Activities"
        case "objects": return "💡 Objects"
        case "symbols": return "❤️ Symbols"
        case "flags": return "🏳️ Flags"
        default: return category
        }
    }

    private func loadEmojis() {
        DispatchQueue.global(qos: .userInitiated).async {
            // Load manifest.json from bundle
            guard let manifestURL = Bundle.main.url(forResource: "manifest", withExtension: "json", subdirectory: "emojis/blob-emoji"),
                  let manifestData = try? Data(contentsOf: manifestURL),
                  let manifest = try? JSONDecoder().decode(EmojiManifest.self, from: manifestData) else {
                print("[EmojiPickerSheet] Failed to load blob emoji manifest")
                DispatchQueue.main.async {
                    self.isLoading = false
                }
                return
            }

            // Convert manifest emojis to EmojiItem array
            var items: [EmojiItem] = []
            var categorySet: Set<String> = []

            for emojiDef in manifest.emojis {
                // Extract hexcode from filename for matching
                let hexcode = Self.extractHexcode(from: emojiDef.filename)

                // Try to match to Unicode emoji for better shortcode
                let shortcode = emojiDef.shortcode
                let name = emojiDef.shortcode.replacingOccurrences(of: "^blob", with: "", options: .regularExpression)
                let tags = emojiDef.tags

                // Build image URL for blob emoji
                let imageURL: String? = "blob-emoji/\(emojiDef.filename)"

                let item = EmojiItem(
                    id: UUID().uuidString,
                    shortcode: shortcode,
                    unicode: nil,
                    imageURL: imageURL,
                    category: emojiDef.category,
                    tags: tags,
                    packId: "blob-emoji",
                    name: name,
                    hexcode: hexcode
                )
                items.append(item)
                categorySet.insert(emojiDef.category)
            }

            DispatchQueue.main.async {
                self.emojis = items
                self.categories = Array(categorySet).sorted()
                self.isLoading = false
            }
        }
    }

    private static func extractHexcode(from filename: String) -> String? {
        // Extract Unicode codepoint from filename like "emoji_u1f600.svg"
        guard let match = filename.range(of: "emoji_u([0-9a-f_]+)\\.svg", options: .regularExpression) else {
            return nil
        }
        let matchStr = String(filename[match])
        let hexStr = matchStr.replacingOccurrences(of: "emoji_u", with: "").replacingOccurrences(of: ".svg", with: "")
        return hexStr
    }
}

/// Individual emoji cell in the grid
struct EmojiCell: View {
    let emoji: EmojiItem
    let onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            Group {
                if let unicode = emoji.unicode {
                    // Unicode emoji - render as text
                    Text(unicode)
                        .font(.system(size: 32))
                } else if let imageURL = emoji.imageURL {
                    // Custom emoji - load from bundle
                    if let image = loadBundleImage(path: imageURL) {
                        Image(uiImage: image)
                            .resizable()
                            .scaledToFit()
                            .frame(width: 32, height: 32)
                    } else {
                        // Fallback if image fails to load
                        Text(":\(emoji.shortcode):")
                            .font(.caption2)
                            .lineLimit(2)
                    }
                } else {
                    // Fallback
                    Text(":\(emoji.shortcode):")
                        .font(.caption2)
                        .lineLimit(2)
                }
            }
            .frame(width: 48, height: 48)
        }
        .buttonStyle(.plain)
    }

    private func loadBundleImage(path: String) -> UIImage? {
        guard let resourceURL = Bundle.main.url(forResource: path, withExtension: nil, subdirectory: "emojis") else {
            return nil
        }
        guard let data = try? Data(contentsOf: resourceURL) else {
            return nil
        }
        return UIImage(data: data)
    }
}

/// Category tab button
struct CategoryTab: View {
    let title: String
    let isSelected: Bool
    let onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            Text(title)
                .font(.subheadline)
                .padding(.horizontal, 12)
                .padding(.vertical, 6)
                .background(isSelected ? Color.accentColor : Color(uiColor: .systemGray6))
                .foregroundStyle(isSelected ? .white : .primary)
                .cornerRadius(16)
        }
        .buttonStyle(.plain)
    }
}

// MARK: - Data Models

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
}

struct EmojiManifest: Codable {
    let id: String
    let name: String
    let version: String
    let author: String
    let license: String
    let source: String?
    let format: String
    let emojis: [EmojiDefinition]
}

struct EmojiDefinition: Codable {
    let shortcode: String
    let filename: String
    let category: String
    let tags: [String]
    let animated: Bool
}
