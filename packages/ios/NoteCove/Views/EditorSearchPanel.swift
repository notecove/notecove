import SwiftUI
import WebKit

/// Inline search panel displayed at the top of the note/task editor.
///
/// Shows a search text field, match counter, navigation buttons, and
/// a case-sensitive toggle. Communicates with the TipTap editor via
/// TipTapWebView bridge commands.
struct EditorSearchPanel: View {
    @Binding var searchText: String
    let currentMatch: Int   // 1-based; 0 = no matches
    let totalMatches: Int
    @Binding var isCaseSensitive: Bool
    let webView: WKWebView?
    let onClose: () -> Void

    @FocusState private var isSearchFieldFocused: Bool

    @Environment(\.dynamicTypeSize) private var dynamicTypeSize

    var body: some View {
        // At accessibility text sizes the controls no longer fit beside the field: wrap them below it.
        let layout = dynamicTypeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
            : AnyLayout(HStackLayout(spacing: 8))
        layout {
            // Search text field
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(.ncSecondary)
                    .font(.subheadline)
                    .accessibilityHidden(true)

                TextField("Search in note", text: $searchText)
                    .textFieldStyle(.plain)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .font(.subheadline)
                    .accessibilityLabel("Search in note")
                    .focused($isSearchFieldFocused)
                    .onChange(of: searchText) { _, newValue in
                        TipTapWebView.setSearchTerm(newValue, in: webView)
                    }

                if !searchText.isEmpty {
                    Button {
                        searchText = ""
                        TipTapWebView.setSearchTerm("", in: webView)
                    } label: {
                        Image(systemName: "xmark.circle.fill")
                            .foregroundStyle(.ncSecondary)
                            .font(.subheadline)
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Clear search")
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 8))

            HStack(spacing: 8) {
            // Match counter
            Text(matchCounterText)
                .font(.footnote.weight(.medium))
                .foregroundStyle(totalMatches == 0 && !searchText.isEmpty ? .red : .secondary)
                .monospacedDigit()
                .frame(minWidth: 44)
                .accessibilityLabel("Match \(currentMatch) of \(totalMatches)")

            // Previous match
            Button {
                TipTapWebView.previousMatch(in: webView)
            } label: {
                Image(systemName: "chevron.up")
                    .font(.body.weight(.medium))
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(totalMatches == 0)
            .accessibilityLabel("Previous Match")

            // Next match
            Button {
                TipTapWebView.nextMatch(in: webView)
            } label: {
                Image(systemName: "chevron.down")
                    .font(.body.weight(.medium))
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .disabled(totalMatches == 0)
            .accessibilityLabel("Next Match")

            // Case sensitive toggle
            Button {
                isCaseSensitive.toggle()
                TipTapWebView.setCaseSensitive(isCaseSensitive, in: webView)
            } label: {
                Text("Aa")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(isCaseSensitive ? .white : .secondary)
                    .padding(.horizontal, 8)
                    .padding(.vertical, 5)
                    .background(
                        isCaseSensitive ? Color.accentColor : Color.clear,
                        in: RoundedRectangle(cornerRadius: 6)
                    )
                    .overlay(
                        RoundedRectangle(cornerRadius: 6)
                            .strokeBorder(isCaseSensitive ? Color.accentColor : Color.secondary.opacity(0.4), lineWidth: 1)
                    )
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Case Sensitive")
            .accessibilityAddTraits(isCaseSensitive ? .isSelected : [])

            // Close
            Button {
                onClose()
            } label: {
                Image(systemName: "xmark")
                    .font(.subheadline.weight(.medium))
                    .foregroundStyle(.ncSecondary)
                    .frame(minWidth: 44, minHeight: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Close Search")
            }
        }
        .padding(.horizontal, 12)
        .padding(.vertical, 8)
        .background(.bar)
        .accessibilityElement(children: .contain)
        .accessibilityIdentifier("Editor Search Panel")
        .onAppear {
            isSearchFieldFocused = true
        }
    }

    private var matchCounterText: String {
        guard !searchText.isEmpty else { return "" }
        if totalMatches == 0 { return "0 / 0" }
        return "\(currentMatch) / \(totalMatches)"
    }
}
