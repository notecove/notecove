import PhotosUI
import SwiftUI
import WebKit

/// Where images attached to a comment are stored: the parent note/task attachment store.
struct CommentImageContext {
    let itemType: String  // "note" or "task"
    let itemId: String
    let sdId: String
}

// MARK: - Model

/// Drives the rich-text comment composer web view (GH #53) and mirrors its toolbar state.
/// The composer is a standalone TipTap editor (ios-comment-composer.html); Swift sends toolbar
/// commands and reads the result back as sanitized ProseMirror JSON (`contentJson`).
@MainActor
final class CommentComposerModel: ObservableObject {
    @Published private(set) var isEmpty = true
    @Published private(set) var active: Set<String> = []
    @Published private(set) var canUndo = false
    @Published private(set) var canRedo = false
    @Published private(set) var isReady = false

    @Published private(set) var trigger: Trigger?

    /// An in-progress @mention, :emoji: or [[link]] the user is typing
    struct Trigger: Equatable {
        enum Kind: String { case mention, emoji, note, task }
        let kind: Kind
        let query: String

        init(kind: Kind, query: String) { self.kind = kind; self.query = query }

        init?(body: [String: Any]) {
            guard let raw = body["kind"] as? String, let kind = Kind(rawValue: raw) else { return nil }
            self.init(kind: kind, query: body["query"] as? String ?? "")
        }
    }

    weak var webView: WKWebView?

    // MARK: Messages from JS

    func handleMessage(_ body: [String: Any]) {
        switch body["action"] as? String {
        case "commentComposerReady":
            isReady = true
        case "commentComposerState":
            isEmpty = body["isEmpty"] as? Bool ?? true
            active = Set(body["active"] as? [String] ?? [])
            canUndo = body["canUndo"] as? Bool ?? false
            canRedo = body["canRedo"] as? Bool ?? false
            trigger = (body["trigger"] as? [String: Any]).flatMap(Trigger.init(body:))
        default:
            break
        }
    }

    // MARK: Commands to JS

    /// Run a toolbar command (bold, italic, bulletList, link, ...). `arg` is the href for `link`.
    func run(_ command: String, arg: String? = nil) {
        webView?.evaluateJavaScript(Self.runScript(command, arg: arg), completionHandler: nil)
    }

    /// Sanitized ProseMirror JSON of the composer, or nil when empty.
    func contentJson() async -> String? {
        guard let webView, !isEmpty else { return nil }
        let result = try? await webView.evaluateJavaScript("NoteCoveCommentComposer.getContentJson()")
        guard let json = result as? String, !json.isEmpty else { return nil }
        return json
    }

    /// Replace the typed trigger text with the chosen suggestion.
    func apply(_ suggestion: CommentSuggestion) {
        webView?.evaluateJavaScript(
            "NoteCoveCommentComposer.replaceTrigger(\(Self.jsLiteral(suggestion.insertText)))", completionHandler: nil)
    }

    func insertImage(imageId: String, sdId: String) {
        webView?.evaluateJavaScript(Self.insertImageScript(imageId: imageId, sdId: sdId), completionHandler: nil)
    }

    func clear() {
        webView?.evaluateJavaScript("NoteCoveCommentComposer.clear()", completionHandler: nil)
    }

    func focus() {
        webView?.evaluateJavaScript("NoteCoveCommentComposer.focus()", completionHandler: nil)
    }

    // MARK: Script builders (pure, unit tested)

    /// JSON-encode a string as a JS literal. `/` is escaped so `</script>` can never close the page.
    nonisolated static func jsLiteral(_ value: String) -> String {
        guard let data = try? JSONEncoder().encode(value),
              let literal = String(data: data, encoding: .utf8) else { return "\"\"" }
        return literal
    }

    nonisolated static func runScript(_ command: String, arg: String?) -> String {
        if let arg {
            return "NoteCoveCommentComposer.run(\(jsLiteral(command)), \(jsLiteral(arg)))"
        }
        return "NoteCoveCommentComposer.run(\(jsLiteral(command)))"
    }

    /// The composer page with its JS bundle inlined (WKWebView can't load sibling files from a string).
    nonisolated static func composerHTML(bundle: Bundle = EmojiRenderer.appBundle) -> String? {
        guard let htmlURL = bundle.url(forResource: "ios-comment-composer", withExtension: "html"),
              let jsURL = bundle.url(forResource: "ios-comment-composer-bundle", withExtension: "js"),
              let html = try? String(contentsOf: htmlURL, encoding: .utf8),
              let js = try? String(contentsOf: jsURL, encoding: .utf8) else { return nil }
        return html.replacingOccurrences(
            of: "<script src=\"ios-comment-composer-bundle.js\"></script>",
            with: "<script>\(js)</script>")
    }

    nonisolated static func insertImageScript(imageId: String, sdId: String) -> String {
        let attrs = (try? JSONSerialization.data(withJSONObject: ["imageId": imageId, "sdId": sdId], options: [.sortedKeys]))
            .flatMap { String(data: $0, encoding: .utf8) } ?? "{}"
        return runScript("insertImage", arg: attrs)
    }

    nonisolated static func initScript(contentJson: String?, placeholder: String, ariaLabel: String,
                                       emojis: [String: String] = [:]) -> String {
        var options = "{placeholder: \(jsLiteral(placeholder)), ariaLabel: \(jsLiteral(ariaLabel))"
        if !emojis.isEmpty, let data = try? JSONSerialization.data(withJSONObject: emojis, options: [.sortedKeys]),
           let json = String(data: data, encoding: .utf8) {
            options += ", emojis: \(json)"
        }
        if let contentJson { options += ", contentJson: \(jsLiteral(contentJson))" }
        options += "}"
        return "NoteCoveCommentComposer.init(\"composer\", \(options))"
    }
}

// MARK: - Web view

/// WKScriptMessageHandler that doesn't retain the model (WKUserContentController retains handlers).
private final class ComposerMessageHandler: NSObject, WKScriptMessageHandler {
    weak var model: CommentComposerModel?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any] else { return }
        Task { @MainActor in self.model?.handleMessage(body) }
    }
}

private struct CommentComposerWebView: UIViewRepresentable {
    @ObservedObject var model: CommentComposerModel
    let initialContentJson: String?
    let placeholder: String
    let ariaLabel: String

    func makeCoordinator() -> Coordinator { Coordinator() }

    final class Coordinator: NSObject, WKNavigationDelegate {
        var initScript = ""
        let handler = ComposerMessageHandler()

        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            webView.evaluateJavaScript(initScript, completionHandler: nil)
        }
    }

    func makeUIView(context: Context) -> WKWebView {
        let config = WKWebViewConfiguration()
        context.coordinator.handler.model = model
        config.userContentController.add(context.coordinator.handler, name: "noteCove")
        config.setURLSchemeHandler(ImageSchemeHandler.shared, forURLScheme: ImageSchemeHandler.scheme)
        let webView = WKWebView(frame: .zero, configuration: config)
        webView.isOpaque = false
        webView.backgroundColor = .clear
        webView.scrollView.backgroundColor = .clear
        webView.navigationDelegate = context.coordinator
        context.coordinator.initScript = CommentComposerModel.initScript(
            contentJson: initialContentJson, placeholder: placeholder, ariaLabel: ariaLabel,
            emojis: Dictionary(CommentSuggestionProvider.emojiPairs(), uniquingKeysWith: { first, _ in first }))
        model.webView = webView

        if let html = CommentComposerModel.composerHTML() {
            webView.loadHTMLString(html, baseURL: nil)
        } else {
            print("[CommentComposerView] Error: composer resources not found in bundle")
        }
        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {}

    static func dismantleUIView(_ webView: WKWebView, coordinator: Coordinator) {
        webView.configuration.userContentController.removeScriptMessageHandler(forName: "noteCove")
    }
}

// MARK: - View

/// Rich-text comment composer: formatting toolbar plus the TipTap web view.
struct CommentComposerView: View {
    @ObservedObject var model: CommentComposerModel
    var initialContentJson: String?
    var placeholder: String = "Add a comment…"
    var ariaLabel: String = "Comment"
    /// When set, the toolbar offers an image button that saves into this item's attachments
    var imageContext: CommentImageContext?
    var minHeight: CGFloat = 88
    var maxHeight: CGFloat = 200

    // Heights follow Dynamic Type so large text isn't squeezed into a fixed box
    @ScaledMetric(relativeTo: .body) private var heightScale: CGFloat = 1

    @State private var showLinkPrompt = false
    @State private var linkURL = ""
    @State private var suggestions: [CommentSuggestion] = []
    @State private var selectedPhoto: PhotosPickerItem?
    @State private var imageError: String?

    private struct ToolbarItemSpec: Identifiable {
        let id: String        // JS command / active-state name
        let label: String
        let symbol: String
    }

    private let items: [ToolbarItemSpec] = [
        .init(id: "bold", label: "Bold", symbol: "bold"),
        .init(id: "italic", label: "Italic", symbol: "italic"),
        .init(id: "strike", label: "Strikethrough", symbol: "strikethrough"),
        .init(id: "code", label: "Inline code", symbol: "chevron.left.forwardslash.chevron.right"),
        .init(id: "bulletList", label: "Bulleted list", symbol: "list.bullet"),
        .init(id: "orderedList", label: "Numbered list", symbol: "list.number"),
        .init(id: "taskList", label: "Checklist", symbol: "checklist"),
        .init(id: "blockquote", label: "Quote", symbol: "text.quote"),
        .init(id: "codeBlock", label: "Code block", symbol: "curlybraces"),
    ]

    var body: some View {
        VStack(spacing: 0) {
            if !suggestions.isEmpty { suggestionBar; Divider() }
            toolbar
            Divider()
            CommentComposerWebView(model: model, initialContentJson: initialContentJson,
                                   placeholder: placeholder, ariaLabel: ariaLabel)
                .frame(minHeight: minHeight * heightScale, maxHeight: maxHeight * heightScale)
                .padding(.horizontal, 4)
        }
        // systemGray keeps the field boundary at 3:1 against the background (WCAG 1.4.11)
        .overlay(RoundedRectangle(cornerRadius: 8).stroke(Color(uiColor: .systemGray)))
        // task(id:) cancels the previous run on every keystroke, so the DB-backed lookups
        // ([[ and [[T:) only run once typing pauses.
        .task(id: model.trigger) {
            guard let trigger = model.trigger else {
                suggestions = []
                return
            }
            if trigger.kind == .note || trigger.kind == .task {
                try? await Task.sleep(nanoseconds: 150_000_000)
                if Task.isCancelled { return }
            }
            suggestions = CommentSuggestionProvider.suggestions(for: trigger)
            if !suggestions.isEmpty {
                AccessibilityNotification.Announcement(
                    "\(suggestions.count) suggestion\(suggestions.count == 1 ? "" : "s") available").post()
            }
        }
        .onChange(of: selectedPhoto) { _, photo in
            if let photo { insertPhoto(photo) }
        }
        .alert("Couldn't add image", isPresented: Binding(get: { imageError != nil }, set: { if !$0 { imageError = nil } })) {
            Button("OK", role: .cancel) {}
        } message: {
            Text(imageError ?? "")
        }
        .alert("Link", isPresented: $showLinkPrompt) {
            TextField("https://", text: $linkURL)
                .textInputAutocapitalization(.never)
                .keyboardType(.URL)
                .autocorrectionDisabled()
            Button("Apply") { model.run("link", arg: linkURL.trimmingCharacters(in: .whitespacesAndNewlines)) }
            Button("Remove Link", role: .destructive) { model.run("link", arg: "") }
            Button("Cancel", role: .cancel) {}
        } message: {
            Text("Only http, https and mailto links are kept.")
        }
    }

    private var toolbar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 2) {
                ForEach(items) { item in
                    toolbarButton(label: item.label, symbol: item.symbol, selected: model.active.contains(item.id)) {
                        model.run(item.id)
                    }
                }
                toolbarButton(label: "Link", symbol: "link", selected: model.active.contains("link")) {
                    linkURL = ""
                    showLinkPrompt = true
                }
                if imageContext != nil {
                    PhotosPicker(selection: $selectedPhoto, matching: .images) {
                        Image(systemName: "photo")
                            .frame(minWidth: 44, minHeight: 44)
                            .contentShape(Rectangle())
                    }
                    .accessibilityLabel("Add image")
                }
                toolbarButton(label: "Undo", symbol: "arrow.uturn.backward", selected: false, enabled: model.canUndo) {
                    model.run("undo")
                }
                toolbarButton(label: "Redo", symbol: "arrow.uturn.forward", selected: false, enabled: model.canRedo) {
                    model.run("redo")
                }
            }
            .padding(.horizontal, 4)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Comment formatting")
    }

    private var suggestionBar: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 6) {
                ForEach(suggestions) { suggestion in
                    Button {
                        model.apply(suggestion)
                    } label: {
                        HStack(spacing: 4) {
                            Text(suggestion.label).lineLimit(1)
                            if let detail = suggestion.detail {
                                Text(detail).foregroundStyle(.ncSecondary).lineLimit(1)
                            }
                        }
                        .font(.subheadline)
                        .padding(.horizontal, 10)
                        .frame(minHeight: 44)
                        .background(Color.accentColor.opacity(0.12))
                        .clipShape(Capsule())
                        .contentShape(Capsule())
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel(suggestion.label)
                    .accessibilityHint("Double tap to insert")
                }
            }
            .padding(.horizontal, 4)
        }
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Suggestions")
    }

    private func insertPhoto(_ photo: PhotosPickerItem) {
        guard let context = imageContext else { return }
        Task { @MainActor in
            defer { selectedPhoto = nil }
            do {
                guard let data = try await photo.loadTransferable(type: Data.self),
                      let image = UIImage(data: data) else {
                    imageError = "That image couldn't be read."
                    return
                }
                let (attachmentId, resolvedSdId) = try MediaStorage.shared.saveMedia(
                    image, itemType: context.itemType, itemId: context.itemId, sdId: context.sdId,
                    originalFilename: "photo.jpg", mimeType: "image/jpeg")
                model.insertImage(imageId: "\(context.itemType)s_\(context.itemId)_\(attachmentId)", sdId: resolvedSdId)
            } catch {
                imageError = "The image couldn't be saved."
            }
        }
    }

    private func toolbarButton(label: String, symbol: String, selected: Bool, enabled: Bool = true,
                               action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: symbol)
                .frame(minWidth: 44, minHeight: 44)
                .background(selected ? Color.accentColor.opacity(0.2) : Color.clear)
                .clipShape(RoundedRectangle(cornerRadius: 6))
                // Outline, not just a tint, so the on state doesn't rely on colour alone
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(selected ? Color.accentColor : Color.clear, lineWidth: 1.5))
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .disabled(!enabled)
        .accessibilityLabel(label)
        .accessibilityAddTraits(selected ? .isSelected : [])
    }
}
