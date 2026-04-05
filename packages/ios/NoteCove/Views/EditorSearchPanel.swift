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

    var body: some View {
        HStack(spacing: 8) {
            // Search text field
            HStack(spacing: 6) {
                Image(systemName: "magnifyingglass")
                    .foregroundStyle(.secondary)
                    .font(.system(size: 14))

                TextField("Search in note", text: $searchText)
                    .textFieldStyle(.plain)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .font(.system(size: 15))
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
                            .foregroundStyle(.secondary)
                            .font(.system(size: 14))
                    }
                    .buttonStyle(.plain)
                }
            }
            .padding(.horizontal, 10)
            .padding(.vertical, 6)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 8))

            // Match counter
            Text(matchCounterText)
                .font(.system(size: 13, weight: .medium))
                .foregroundStyle(totalMatches == 0 && !searchText.isEmpty ? .red : .secondary)
                .monospacedDigit()
                .frame(minWidth: 44)
                .accessibilityLabel("Match \(currentMatch) of \(totalMatches)")

            // Previous match
            Button {
                TipTapWebView.previousMatch(in: webView)
            } label: {
                Image(systemName: "chevron.up")
                    .font(.system(size: 17, weight: .medium))
                    .frame(width: 44, height: 44)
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
                    .font(.system(size: 17, weight: .medium))
                    .frame(width: 44, height: 44)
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
                    .font(.system(size: 15, weight: .medium))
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

            // Close
            Button {
                onClose()
            } label: {
                Image(systemName: "xmark")
                    .font(.system(size: 15, weight: .medium))
                    .foregroundStyle(.secondary)
                    .frame(width: 44, height: 44)
                    .contentShape(Rectangle())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Close Search")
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
