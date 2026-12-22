import SwiftUI
import WebKit

/// WKWebView wrapper for TipTap editor
struct TipTapWebView: UIViewRepresentable {
    let noteId: String
    let sdId: String  // Storage directory ID — ensures writes go to the correct SD
    let itemType: String  // "note" or "task" — determines save routing and attachment paths
    let yjsStateBase64: String?
    let htmlContent: String?
    let isNewNote: Bool  // Whether this is a newly created note (triggers H1 insertion)
    let bodyFontFamilyCss: String  // CSS font-family value for body text
    @Binding var webViewBinding: WKWebView?
    let onContentChanged: ((String, Any) -> Void)?
    let onReady: (() -> Void)?
    let onError: ((String) -> Void)?
    let onNoteLinkClicked: ((String, String?) -> Void)?  // Called when an inter-note link is clicked (noteId, headingId?)
    let onCommentClicked: ((String) -> Void)?  // Called when a comment highlight is clicked
    let onShowDatePicker: ((Date?, @escaping (Date) -> Void) -> Void)?  // Called when JS wants to show date picker
    let onShowMentionPopover: ((String, String, String) -> Void)?  // Called when a mention is clicked (profileId, handle, displayName)
    let onTaskLinkClicked: ((String) -> Void)?  // Called when a task link is clicked (taskId)
    let onFolderLinkClicked: ((String) -> Void)?  // Called when a folder link is clicked (folderId)
    let pendingHeadingId: String?  // Heading to scroll to after loading
    let initialScrollOffset: CGFloat  // Saved scroll position to restore after loading (0 = top)
    let onSearchMatchUpdate: ((Int, Int) -> Void)?  // Called when search matches change (current 1-based, total)
    let onOpenFile: ((URL) -> Void)?  // Called when a file/PDF attachment is tapped (resolved file URL)

    init(
        noteId: String,
        sdId: String,
        itemType: String = "note",
        yjsStateBase64: String? = nil,
        htmlContent: String? = nil,
        isNewNote: Bool = false,
        bodyFontFamilyCss: String = "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif",
        webViewBinding: Binding<WKWebView?> = .constant(nil),
        onContentChanged: ((String, Any) -> Void)? = nil,
        onReady: (() -> Void)? = nil,
        onError: ((String) -> Void)? = nil,
        onNoteLinkClicked: ((String, String?) -> Void)? = nil,
        onCommentClicked: ((String) -> Void)? = nil,
        onShowDatePicker: ((Date?, @escaping (Date) -> Void) -> Void)? = nil,
        onShowMentionPopover: ((String, String, String) -> Void)? = nil,
        onTaskLinkClicked: ((String) -> Void)? = nil,
        onFolderLinkClicked: ((String) -> Void)? = nil,
        pendingHeadingId: String? = nil,
        initialScrollOffset: CGFloat = 0,
        onSearchMatchUpdate: ((Int, Int) -> Void)? = nil,
        onOpenFile: ((URL) -> Void)? = nil
    ) {
        self.noteId = noteId
        self.sdId = sdId
        self.itemType = itemType
        self.yjsStateBase64 = yjsStateBase64
        self.htmlContent = htmlContent
        self.isNewNote = isNewNote
        self.bodyFontFamilyCss = bodyFontFamilyCss
        self._webViewBinding = webViewBinding
        self.onContentChanged = onContentChanged
        self.onReady = onReady
        self.onError = onError
        self.onNoteLinkClicked = onNoteLinkClicked
        self.onCommentClicked = onCommentClicked
        self.onShowDatePicker = onShowDatePicker
        self.onShowMentionPopover = onShowMentionPopover
        self.onTaskLinkClicked = onTaskLinkClicked
        self.onFolderLinkClicked = onFolderLinkClicked
        self.pendingHeadingId = pendingHeadingId
        self.initialScrollOffset = initialScrollOffset
        self.onSearchMatchUpdate = onSearchMatchUpdate
        self.onOpenFile = onOpenFile
    }

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()

        // Enable JavaScript
        configuration.defaultWebpagePreferences.allowsContentJavaScript = true

        // Set up message handlers for Swift ↔ JavaScript communication
        let contentController = WKUserContentController()
        contentController.add(context.coordinator, name: "noteCove")
        contentController.add(context.coordinator, name: "consoleLog")

        // Inject console capture script before page load
        let consoleCapture = """
        (function() {
            const originalLog = console.log;
            const originalError = console.error;
            console.log = function(...args) {
                originalLog.apply(console, args);
                window.webkit.messageHandlers.consoleLog.postMessage({level: 'log', message: args.map(a => String(a)).join(' ')});
            };
            console.error = function(...args) {
                originalError.apply(console, args);
                window.webkit.messageHandlers.consoleLog.postMessage({level: 'error', message: args.map(a => String(a)).join(' ')});
            };
        })();
        """
        let consoleScript = WKUserScript(source: consoleCapture, injectionTime: .atDocumentStart, forMainFrameOnly: false)
        contentController.addUserScript(consoleScript)

        configuration.userContentController = contentController

        // Register the image scheme handler for loading images from storage directory
        configuration.setURLSchemeHandler(ImageSchemeHandler.shared, forURLScheme: ImageSchemeHandler.scheme)

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground
        webView.scrollView.backgroundColor = .systemBackground

        // Store webView reference in coordinator
        context.coordinator.webView = webView

        // Expose webView to parent via binding
        DispatchQueue.main.async {
            self.webViewBinding = webView
        }

        // Load the editor HTML from bundle
        // Using loadHTMLString instead of loadFileURL for better custom scheme support
        if let htmlURL = Bundle.main.url(forResource: "ios-editor", withExtension: "html"),
           let jsURL = Bundle.main.url(forResource: "ios-editor-bundle", withExtension: "js"),
           var htmlContent = try? BundleText.read(htmlURL),
           let jsContent = try? BundleText.read(jsURL) {
            // Replace the script src with inline script
            htmlContent = htmlContent.replacingOccurrences(
                of: "<script src=\"ios-editor-bundle.js\"></script>",
                with: "<script>\(jsContent)</script>"
            )
            // Replace the default font-family with the user's preference
            htmlContent = htmlContent.replacingOccurrences(
                of: "font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;",
                with: "font-family: \(bodyFontFamilyCss);"
            )
            // Use loadHTMLString which has better support for custom URL schemes
            webView.loadHTMLString(htmlContent, baseURL: nil)
        } else {
            print("[TipTapWebView] Error: Could not find ios-editor.html or ios-editor-bundle.js in bundle")
            onError?("Editor resources not found")
        }

        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        // Update coordinator's parent reference to get latest closure/state values
        context.coordinator.parent = self
        // Content is loaded when editor signals ready
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    class Coordinator: NSObject, WKNavigationDelegate, WKScriptMessageHandler {
        var parent: TipTapWebView
        weak var webView: WKWebView?
        private var hasLoadedContent = false

        init(_ parent: TipTapWebView) {
            self.parent = parent
        }

        @MainActor
        func userContentController(_ userContentController: WKUserContentController, didReceive message: WKScriptMessage) {
            // Handle console log messages
            if message.name == "consoleLog" {
                guard let body = message.body as? [String: Any],
                      let level = body["level"] as? String,
                      let msg = body["message"] as? String else { return }
                NSLog("[WKWebView Console.%@] %@", level, msg)
                return
            }

            guard let body = message.body as? [String: Any],
                  let action = body["action"] as? String else { return }

            switch action {
            case "ready":
                print("[TipTapWebView] Editor ready")
                parent.onReady?()

                // Set link display preference from UserDefaults
                let linkDisplayMode = UserDefaults.standard.string(forKey: "linkDisplayMode") ?? "Unfurl"
                let editorPref: String
                switch linkDisplayMode {
                case "Chip": editorPref = "chip"
                case "Plain Link": editorPref = "link"
                default: editorPref = "unfurl"
                }
                callJS("NoteCoveEditor.setLinkDisplayPreference('\(editorPref)')")

                // Apply spellcheck setting from UserDefaults
                let spellcheckEnabled = UserDefaults.standard.object(forKey: "spellcheckEnabled") as? Bool ?? true
                callJS("NoteCoveEditor.setSpellcheck(\(spellcheckEnabled ? "true" : "false"))")

                loadContent()

            case "loaded":
                print("[TipTapWebView] Note loaded: \(body["noteId"] ?? "unknown")")
                hasLoadedContent = true

                // For new notes, enable editing and focus the editor to show keyboard
                if parent.isNewNote {
                    // Enable editing mode immediately
                    self.callJS("NoteCoveEditor.setEditable(true)")

                    // Focus with a delay to ensure view hierarchy is ready
                    // The first note creation needs more time for the view to be fully laid out
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { [weak self] in
                        self?.webView?.becomeFirstResponder()
                        self?.callJS("NoteCoveEditor.focus()")
                    }
                }

                // Check if we need to scroll to a specific heading
                if let headingId = parent.pendingHeadingId {
                    // Use a small delay to ensure any async rendering has completed
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.2) { [weak self] in
                        self?.scrollToHeading(headingId: headingId)
                    }
                } else {
                    // Restore saved scroll position (or scroll to top if none saved).
                    // Small delay to ensure async rendering has completed.
                    let targetOffset = parent.initialScrollOffset
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
                        self?.webView?.scrollView.setContentOffset(
                            CGPoint(x: 0, y: targetOffset), animated: false
                        )
                    }
                }

            case "contentChanged":
                guard let noteId = body["noteId"] as? String,
                      let json = body["json"] else { return }
                parent.onContentChanged?(noteId, json)

            case "selectionChanged":
                // Could expose formatting state to toolbar in future
                break

            case "focused":
                print("[TipTapWebView] Editor focused")

            case "blurred":
                print("[TipTapWebView] Editor blurred")

            case "error":
                let errorMessage = body["message"] as? String ?? "Unknown error"
                print("[TipTapWebView] Error: \(errorMessage)")
                parent.onError?(errorMessage)

            case "debug":
                // Debug messages from JS - useful for diagnosing Scribble input issues
                let message = body["message"] as? String ?? "unknown"
                print("[TipTapWebView] DEBUG: \(message)")
                // Print all other fields for debugging
                for (key, value) in body where key != "action" && key != "message" {
                    print("  \(key): \(value)")
                }

            case "imagePasted":
                guard let base64 = body["base64"] as? String,
                      let mimeType = body["mimeType"] as? String else {
                    print("[TipTapWebView] imagePasted: missing base64 or mimeType")
                    return
                }
                handlePastedImage(base64: base64, mimeType: mimeType)

            case "imageDropped":
                guard let base64 = body["base64"] as? String,
                      let mimeType = body["mimeType"] as? String else {
                    print("[TipTapWebView] imageDropped: missing base64 or mimeType")
                    return
                }
                let filename = body["filename"] as? String ?? "dropped.jpg"
                handleDroppedImage(base64: base64, mimeType: mimeType, filename: filename)

            case "imageInserted":
                // Image was inserted into editor, nothing to do
                print("[TipTapWebView] Image inserted: \(body["imageId"] ?? "unknown")")

            case "searchMatchUpdate":
                let current = body["current"] as? Int ?? 0
                let total = body["total"] as? Int ?? 0
                parent.onSearchMatchUpdate?(current, total)

            case "autoSave":
                // Handle auto-save from JS debounce
                guard let noteId = body["noteId"] as? String,
                      let updateBase64 = body["updateBase64"] as? String,
                      !updateBase64.isEmpty else {
                    print("[TipTapWebView] autoSave: missing noteId or updateBase64")
                    return
                }
                // Title is optional - may be provided for live title updates
                let title = body["title"] as? String
                handleAutoSave(noteId: noteId, updateBase64: updateBase64, title: title)

            case "flushComplete":
                // JS has finished flushing pending changes — resume any waiting continuation
                NoteEditorBridge.shared.didReceiveFlushComplete()

            case "noteLink":
                // Handle inter-note link click
                // noteId may be nil for same-note heading links
                let noteId = body["noteId"] as? String
                let headingId = body["headingId"] as? String

                // Must have at least noteId or headingId
                guard noteId != nil || headingId != nil else {
                    print("[TipTapWebView] noteLink: missing both noteId and headingId")
                    return
                }

                print("[TipTapWebView] Inter-note link clicked: noteId=\(noteId ?? "nil"), headingId=\(headingId ?? "nil")")

                // Check if this is a link to the current note
                let isCurrentNote = noteId == parent.noteId

                if let noteId = noteId, !isCurrentNote {
                    // Cross-note link to a different note (may also have heading)
                    parent.onNoteLinkClicked?(noteId, headingId)
                } else if let headingId = headingId {
                    // Same-note heading link - scroll to heading in current editor
                    // This handles both [[#heading]] and [[currentNoteId#heading]]
                    print("[TipTapWebView] Same-note heading link, scrolling to: \(headingId)")
                    scrollToHeading(headingId: headingId)
                } else if let noteId = noteId, isCurrentNote {
                    // Link to current note without heading - do nothing (already here)
                    print("[TipTapWebView] Link to current note without heading - already here")
                }

            default:
                handleExtensionAction(action: action, body: body)
            }
        }

        // swiftlint:disable:next cyclomatic_complexity
        private func handleExtensionAction(action: String, body: [String: Any]) {
            switch action {
            case "requestNoteTitle":
                guard let noteId = body["noteId"] as? String else {
                    print("[TipTapWebView] requestNoteTitle: missing noteId")
                    return
                }
                handleNoteTitleRequest(noteId: noteId)

            case "searchNotesForLink":
                let query = body["query"] as? String ?? ""
                handleSearchNotesForLink(query: query)

            case "searchHeadingsForLink":
                guard let noteId = body["noteId"] as? String else {
                    print("[TipTapWebView] searchHeadingsForLink: missing noteId")
                    return
                }
                let sameNote = body["sameNote"] as? Bool ?? false
                handleSearchHeadingsForLink(noteId: noteId, sameNote: sameNote)

            case "getHeadingsForLinkSelection":
                guard let noteId = body["noteId"] as? String else {
                    print("[TipTapWebView] getHeadingsForLinkSelection: missing noteId")
                    return
                }
                handleGetHeadingsForLinkSelection(noteId: noteId)

            case "searchNotesForAutocomplete":
                guard let requestId = body["requestId"] as? String else {
                    print("[TipTapWebView] searchNotesForAutocomplete: missing requestId")
                    return
                }
                let query = body["query"] as? String ?? ""
                handleSearchNotesForAutocomplete(query: query, requestId: requestId)

            case "searchTasksForAutocomplete":
                guard let requestId = body["requestId"] as? String else {
                    print("[TipTapWebView] searchTasksForAutocomplete: missing requestId")
                    return
                }
                let query = body["query"] as? String ?? ""
                handleSearchTasksForAutocomplete(query: query, requestId: requestId)

            case "resolveSlugPrefix":
                guard let requestId = body["requestId"] as? String else {
                    print("[TipTapWebView] resolveSlugPrefix: missing requestId")
                    return
                }
                guard let projectSlugPrefix = body["projectSlugPrefix"] as? String,
                      let partialId = body["partialId"] as? String else {
                    print("[TipTapWebView] resolveSlugPrefix: missing projectSlugPrefix or partialId")
                    return
                }
                handleResolveSlugPrefix(projectSlugPrefix: projectSlugPrefix, partialId: partialId, requestId: requestId)

            case "getKnownProjectSlugPrefixes":
                guard let requestId = body["requestId"] as? String else {
                    print("[TipTapWebView] getKnownProjectSlugPrefixes: missing requestId")
                    return
                }
                handleGetKnownProjectSlugPrefixes(requestId: requestId)

            case "getHeadingsForNote":
                guard let noteId = body["noteId"] as? String,
                      let requestId = body["requestId"] as? String else {
                    print("[TipTapWebView] getHeadingsForNote: missing noteId or requestId")
                    return
                }
                handleGetHeadingsForNote(noteId: noteId, requestId: requestId)

            case "requestHeadingText":
                guard let noteId = body["noteId"] as? String,
                      let headingId = body["headingId"] as? String else {
                    print("[TipTapWebView] requestHeadingText: missing noteId or headingId")
                    return
                }
                handleHeadingTextRequest(noteId: noteId, headingId: headingId)

            case "fetchOEmbed":
                guard let url = body["url"] as? String,
                      let requestId = body["requestId"] as? String else {
                    print("[TipTapWebView] fetchOEmbed: missing url or requestId")
                    return
                }
                handleFetchOEmbed(url: url, requestId: requestId)

            case "fetchChipMetadata":
                guard let url = body["url"] as? String,
                      let requestId = body["requestId"] as? String else {
                    print("[TipTapWebView] fetchChipMetadata: missing url or requestId")
                    return
                }
                handleFetchChipMetadata(url: url, requestId: requestId)

            case "openUrl":
                guard let urlString = body["url"] as? String,
                      let url = URL(string: urlString) else {
                    print("[TipTapWebView] openUrl: invalid URL")
                    return
                }
                UIApplication.shared.open(url)

            case "commentClicked":
                guard let threadId = body["threadId"] as? String else {
                    print("[TipTapWebView] commentClicked: missing threadId")
                    return
                }
                parent.onCommentClicked?(threadId)

            case "showDatePicker":
                let dateString = body["date"] as? String
                let requestId = body["requestId"] as? String ?? ""
                handleShowDatePicker(dateString: dateString, requestId: requestId)

            case "getMentionUsers":
                let query = body["query"] as? String ?? ""
                let requestId = body["requestId"] as? String ?? ""
                handleGetMentionUsers(query: query, requestId: requestId)

            case "showMentionPopover":
                let profileId = body["profileId"] as? String ?? ""
                let handle = body["handle"] as? String ?? ""
                let displayName = body["displayName"] as? String ?? ""
                parent.onShowMentionPopover?(profileId, handle, displayName)

            case "getTaskLinkData":
                guard let taskId = body["taskId"] as? String,
                      let requestId = body["requestId"] as? String else {
                    print("[TipTapWebView] getTaskLinkData: missing taskId or requestId")
                    return
                }
                handleGetTaskLinkData(taskId: taskId, requestId: requestId)

            case "taskLink":
                guard let taskId = body["taskId"] as? String else {
                    print("[TipTapWebView] taskLink: missing taskId")
                    return
                }
                parent.onTaskLinkClicked?(taskId)

            case "refreshTaskLinkDecorations":
                callJS("NoteCoveEditor.refreshTaskLinkDecorations()")

            case "folderLink":
                guard let folderId = body["folderId"] as? String else {
                    print("[TipTapWebView] folderLink: missing folderId")
                    return
                }
                parent.onFolderLinkClicked?(folderId)

            case "refreshFolderLinkDecorations":
                callJS("NoteCoveEditor.refreshFolderLinkDecorations()")

            case "searchFoldersForAutocomplete":
                guard let requestId = body["requestId"] as? String else {
                    print("[TipTapWebView] searchFoldersForAutocomplete: missing requestId")
                    return
                }
                let query = body["query"] as? String ?? ""
                handleSearchFoldersForAutocomplete(query: query, requestId: requestId)

            case "getFolderLinkData":
                guard let folderId = body["folderId"] as? String,
                      let requestId = body["requestId"] as? String else {
                    print("[TipTapWebView] getFolderLinkData: missing folderId or requestId")
                    return
                }
                handleGetFolderLinkData(folderId: folderId, requestId: requestId)

            case "openFile", "openPDF":
                guard let attachmentId = body["attachmentId"] as? String,
                      let sdId = body["sdId"] as? String else {
                    print("[TipTapWebView] \(action): missing attachmentId or sdId")
                    return
                }
                let itemType = body["itemType"] as? String ?? "note"
                let itemId = body["itemId"] as? String ?? ""
                let filename = body["filename"] as? String
                handleOpenAttachmentFile(
                    attachmentId: attachmentId,
                    sdId: sdId,
                    itemType: itemType,
                    itemId: itemId,
                    filename: filename
                )

            default:
                print("[TipTapWebView] Unknown action: \(action)")
            }
        }

        /// Resolve and open a file or PDF attachment via QLPreviewController.
        /// Copies the file to a temp path using the original filename so that
        /// QLPreviewController displays the right name.
        private func handleOpenAttachmentFile(
            attachmentId: String,
            sdId: String,
            itemType: String,
            itemId: String,
            filename: String?
        ) {
            guard let fileURL = MediaStorage.shared.getMediaURL(
                itemType: itemType,
                itemId: itemId,
                sdId: sdId,
                attachmentId: attachmentId
            ) else {
                print("[TipTapWebView] openFile: file not found for attachmentId=\(attachmentId)")
                return
            }

            // Decrypted copy (for encrypted SDs) with the original filename so QLPreviewController
            // shows the right display name instead of the base32 attachment ID.
            do {
                let tempFileURL = try DecryptedTempService.shared.copyForViewer(of: fileURL, named: filename)
                DispatchQueue.main.async { [weak self] in
                    self?.parent.onOpenFile?(tempFileURL)
                }
            } catch {
                // No fallback to the raw storage URL: for an encrypted or locked SD it is ciphertext
                print("[TipTapWebView] openFile: could not prepare file for preview: \(error)")
            }
        }

        private func loadContent() {
            guard !hasLoadedContent else { return }

            // Prefer Yjs state if available, otherwise use HTML
            if let yjsState = parent.yjsStateBase64, !yjsState.isEmpty {
                callJS("NoteCoveEditor.loadFromYjs('\(parent.noteId)', '\(yjsState)', \(parent.isNewNote), '\(parent.itemType)')")
            } else if let html = parent.htmlContent {
                // Escape the HTML for JavaScript
                let escapedHTML = html
                    .replacingOccurrences(of: "\\", with: "\\\\")
                    .replacingOccurrences(of: "'", with: "\\'")
                    .replacingOccurrences(of: "\n", with: "\\n")
                    .replacingOccurrences(of: "\r", with: "\\r")
                callJS("NoteCoveEditor.loadFromHTML('\(parent.noteId)', '\(escapedHTML)')")
            } else {
                // New document
                callJS("NoteCoveEditor.newDocument('\(parent.noteId)', '\(parent.itemType)')")
            }
        }

        private func callJS(_ script: String) {
            webView?.evaluateJavaScript(script) { result, error in
                if let error = error {
                    print("[TipTapWebView] JS error: \(error.localizedDescription)")
                }
            }
        }

        private func handlePastedImage(base64: String, mimeType: String) {
            // Decode base64 to Data
            guard let imageData = Data(base64Encoded: base64) else {
                print("[TipTapWebView] Failed to decode base64 image data")
                return
            }

            print("[TipTapWebView] Saving pasted image: \(imageData.count) bytes, mimeType=\(mimeType)")

            // Determine file extension from MIME type for filename
            let ext: String
            switch mimeType {
            case "image/png": ext = "png"
            case "image/gif": ext = "gif"
            case "image/webp": ext = "webp"
            default: ext = "jpg"
            }

            let itemType = parent.itemType
            let itemTypePrefix = itemType == "task" ? "tasks" : "notes"
            let noteId = parent.noteId

            Task { @MainActor in
                do {
                    // Save as co-located attachment with base32 ID
                    let (attachmentId, sdId) = try await MediaStorage.shared.saveMediaData(
                        imageData,
                        itemType: itemType,
                        itemId: noteId,
                        sdId: parent.sdId,
                        originalFilename: "pasted.\(ext)",
                        mimeType: mimeType
                    )

                    // Construct imageId: {itemType}s_{itemId}_{attachmentId}
                    let imageId = "\(itemTypePrefix)_\(noteId)_\(attachmentId)"
                    print("[TipTapWebView] Pasted image saved: imageId=\(imageId), sdId=\(sdId)")

                    // Insert the image into the editor
                    let js = "NoteCoveEditor.insertNotecoveImage('\(imageId)', '\(sdId)')"
                    self.callJS(js)
                } catch {
                    print("[TipTapWebView] Failed to save pasted image: \(error)")
                }
            }
        }

        private func handleDroppedImage(base64: String, mimeType: String, filename: String) {
            // Decode base64 to Data
            guard let imageData = Data(base64Encoded: base64) else {
                print("[TipTapWebView] Failed to decode base64 dropped image data")
                return
            }

            print("[TipTapWebView] Saving dropped image: \(imageData.count) bytes, mimeType=\(mimeType), filename=\(filename)")

            let itemType = parent.itemType
            let itemTypePrefix = itemType == "task" ? "tasks" : "notes"
            let noteId = parent.noteId

            Task { @MainActor in
                do {
                    // Save as co-located attachment with base32 ID
                    let (attachmentId, sdId) = try await MediaStorage.shared.saveMediaData(
                        imageData,
                        itemType: itemType,
                        itemId: noteId,
                        sdId: parent.sdId,
                        originalFilename: filename,
                        mimeType: mimeType
                    )

                    // Construct imageId: {itemType}s_{itemId}_{attachmentId}
                    let imageId = "\(itemTypePrefix)_\(noteId)_\(attachmentId)"
                    print("[TipTapWebView] Dropped image saved: imageId=\(imageId), sdId=\(sdId)")

                    // Insert the image into the editor
                    let js = "NoteCoveEditor.insertNotecoveImage('\(imageId)', '\(sdId)')"
                    self.callJS(js)
                } catch {
                    print("[TipTapWebView] Failed to save dropped image: \(error)")
                }
            }
        }

        private func handleNoteTitleRequest(noteId: String) {
            // Look up note title from database
            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else {
                // Database not ready, send placeholder
                print("[TipTapWebView] handleNoteTitleRequest: database not initialized for noteId='\(noteId)'")
                callJS("NoteCoveEditor.setNoteTitle('\(noteId)', 'Loading...', false)")
                return
            }

            print("[TipTapWebView] handleNoteTitleRequest: looking up noteId='\(noteId)' (length=\(noteId.count))")

            do {
                if let noteRecord = try dbManager.fetchNote(id: noteId) {
                    // Note found in database - send title
                    print("[TipTapWebView] handleNoteTitleRequest: FOUND note '\(noteRecord.title)' for noteId='\(noteId)'")
                    let escapedTitle = noteRecord.title
                        .replacingOccurrences(of: "\\", with: "\\\\")
                        .replacingOccurrences(of: "'", with: "\\'")
                    callJS("NoteCoveEditor.setNoteTitle('\(noteId)', '\(escapedTitle)', false)")
                } else {
                    // Note not in database - log available IDs for debugging
                    let allNotes = try dbManager.fetchNotes(includeDeleted: true)
                    let availableIds = allNotes.prefix(10).map { $0.id }
                    print("[TipTapWebView] handleNoteTitleRequest: NOT FOUND noteId='\(noteId)'")
                    print("[TipTapWebView] handleNoteTitleRequest: Available IDs (first 10): \(availableIds)")

                    // Try to sync it on-demand
                    // This handles the case where a link exists before the linked note has synced
                    print("[TipTapWebView] Note \(noteId) not in database, attempting on-demand sync")
                    callJS("NoteCoveEditor.setNoteTitle('\(noteId)', 'Loading...', false)")
                    syncNoteOnDemand(noteId: noteId)
                }
            } catch {
                print("[TipTapWebView] Error looking up note title: \(error)")
                callJS("NoteCoveEditor.setNoteTitle('\(noteId)', '[Error]', true)")
            }
        }

        /// Sync a linked note on-demand when it's not in the database yet
        /// This handles the case where a link replicates before the linked note's CRDT
        private func syncNoteOnDemand(noteId: String) {
            Task {
                let storageManager = StorageDirectoryManager.shared
                let dbManager = DatabaseManager.shared

                // Check if note exists on disk in any registered SD
                var foundInSD: (id: String, url: URL)?
                for sdInfo in storageManager.registeredDirectories {
                    guard let sdURL = sdInfo.url else { continue }
                    let noteDir = sdURL.appendingPathComponent("notes").appendingPathComponent(noteId)
                    if FileManager.default.fileExists(atPath: noteDir.path) {
                        foundInSD = (sdInfo.id, sdURL)
                        break
                    }
                }

                guard let sd = foundInSD else {
                    // Note doesn't exist on disk - it's a broken link
                    print("[TipTapWebView] Note \(noteId) not found on disk in any SD")
                    await MainActor.run {
                        callJS("NoteCoveEditor.setNoteTitle('\(noteId)', '[Note not found]', true)")
                    }
                    return
                }

                print("[TipTapWebView] Found note \(noteId) on disk in SD \(sd.id), syncing...")

                // Try to sync the note
                do {
                    let syncResult = try await BackgroundSyncService.shared.syncNote(
                        noteId: noteId,
                        sdId: sd.id,
                        sdURL: sd.url
                    )

                    if syncResult.synced {
                        // Now fetch from database
                        if let noteRecord = try dbManager.fetchNote(id: noteId) {
                            let escapedTitle = noteRecord.title
                                .replacingOccurrences(of: "\\", with: "\\\\")
                                .replacingOccurrences(of: "'", with: "\\'")
                            await MainActor.run {
                                callJS("NoteCoveEditor.setNoteTitle('\(noteId)', '\(escapedTitle)', false)")
                            }
                            print("[TipTapWebView] On-demand sync succeeded for note \(noteId): '\(noteRecord.title)'")
                        } else {
                            await MainActor.run {
                                callJS("NoteCoveEditor.setNoteTitle('\(noteId)', '[Note not found]', true)")
                            }
                        }
                    } else {
                        // Sync returned false (files still downloading from iCloud)
                        print("[TipTapWebView] Note \(noteId) still downloading from iCloud")
                        await MainActor.run {
                            callJS("NoteCoveEditor.setNoteTitle('\(noteId)', 'Downloading...', false)")
                        }
                    }
                } catch {
                    print("[TipTapWebView] On-demand sync failed for note \(noteId): \(error)")
                    await MainActor.run {
                        callJS("NoteCoveEditor.setNoteTitle('\(noteId)', '[Note not found]', true)")
                    }
                }
            }
        }

        /// Handle getTaskLinkData request — fetch task + state info for rendering task link chips
        private func handleGetTaskLinkData(taskId: String, requestId: String) {
            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else {
                // Database not ready, resolve with null
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', null)")
                return
            }

            do {
                guard let task = try dbManager.getTask(id: taskId) else {
                    // Task not found — resolve with null (will show as broken)
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', null)")
                    return
                }

                // Look up state info for color and name
                var stateName = "Unknown"
                var stateColor = "#888888"
                var isTerminal = false

                let states = try dbManager.getProjectStates(projectId: task.projectId)
                if let state = states.first(where: { $0.id == task.stateId }) {
                    stateName = state.name
                    stateColor = state.color
                    isTerminal = state.isTerminal
                }

                // Build result dictionary
                let result: [String: Any] = [
                    "id": task.id,
                    "title": task.title,
                    "slug": task.slugShort,
                    "stateColor": stateColor,
                    "stateName": stateName,
                    "isTerminal": isTerminal
                ]

                if let jsonData = try? JSONSerialization.data(withJSONObject: result),
                   let jsonString = String(data: jsonData, encoding: .utf8) {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', \(jsonString))")
                } else {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', null)")
                }
            } catch {
                print("[TipTapWebView] Error fetching task link data: \(error)")
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', null)")
            }
        }

        /// Get headings for a note from the DB cache.
        /// Per ADR/architecture/data-flow.md: UI always reads from DB, never CRDT.
        /// Headings are populated during the sync/save paths (CRDTManager+Snapshots).
        /// Notes not yet synced since migration v13 will return empty until their next sync.
        private func getHeadingsFromDB(noteId: String) -> [HeadingInfo] {
            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else { return [] }
            return (try? dbManager.getHeadingsForNote(id: noteId)) ?? []
        }

        /// Handle request for heading text (for displaying in links)
        /// Reads from DB cache (ADR/architecture/data-flow.md)
        private func handleHeadingTextRequest(noteId: String, headingId: String) {
            let headings = getHeadingsFromDB(noteId: noteId)
            if let heading = headings.first(where: { $0.id == headingId }) {
                let escapedText = heading.text
                    .replacingOccurrences(of: "\\", with: "\\\\")
                    .replacingOccurrences(of: "'", with: "\\'")
                    .replacingOccurrences(of: "\n", with: "\\n")
                callJS("NoteCoveEditor.setHeadingText('\(noteId)', '\(headingId)', '\(escapedText)')")
            } else {
                callJS("NoteCoveEditor.setHeadingText('\(noteId)', '\(headingId)', null)")
            }
        }

        /// Handle request to get headings for link selection (to enter heading mode or insert directly)
        /// Reads from DB cache (ADR/architecture/data-flow.md)
        private func handleGetHeadingsForLinkSelection(noteId: String) {
            let headings = getHeadingsFromDB(noteId: noteId)
            let headingsJSON: [[String: Any]] = headings.map { heading in
                ["id": heading.id, "text": heading.text, "level": heading.level]
            }

            if let jsonData = try? JSONSerialization.data(withJSONObject: headingsJSON),
               let jsonString = String(data: jsonData, encoding: .utf8) {
                callJS("NoteCoveEditor.setHeadingSuggestions(\(jsonString))")
            } else {
                callJS("NoteCoveEditor.setHeadingSuggestions([])")
            }
        }

        /// Handle promise-based note search for autocomplete
        private func handleSearchNotesForAutocomplete(query: String, requestId: String) {
            print("[TipTapWebView] handleSearchNotesForAutocomplete: query='\(query)', requestId=\(requestId)")
            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else {
                // Database not ready, resolve with empty results
                print("[TipTapWebView] Database not initialized, returning empty results")
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', [])")
                return
            }

            do {
                // Fetch notes, including current note (for same-note heading links)
                let allNotes = try dbManager.fetchNotes()
                let currentNoteId = parent.noteId
                print("[TipTapWebView] Fetched \(allNotes.count) notes, current note: \(currentNoteId)")

                // Filter by query (case insensitive)
                let filtered: [NoteRecord]
                if query.isEmpty {
                    // Show recent notes, including current note
                    filtered = allNotes
                } else {
                    let lowerQuery = query.lowercased()
                    filtered = allNotes.filter { note in
                        note.title.lowercased().contains(lowerQuery) ||
                        note.contentPreview.lowercased().contains(lowerQuery)
                    }
                }

                // Take top 10 results and convert to JSON
                let results = filtered.prefix(10).map { note -> [String: Any] in
                    [
                        "type": "note",
                        "id": note.id,
                        "title": note.title,
                        "preview": note.contentPreview
                    ]
                }

                print("[TipTapWebView] Filtered to \(filtered.count) notes, returning \(results.count) results")
                if results.count > 0 {
                    print("[TipTapWebView] First result: '\(results[0]["title"] ?? "nil")'")
                    if results.count > 1 {
                        print("[TipTapWebView] Second result: '\(results[1]["title"] ?? "nil")'")
                    }
                }

                // Resolve the promise with results
                if let jsonData = try? JSONSerialization.data(withJSONObject: results),
                   let jsonString = String(data: jsonData, encoding: .utf8) {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', \(jsonString))")
                } else {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', [])")
                }
            } catch {
                print("[TipTapWebView] Error searching notes for autocomplete: \(error)")
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', [])")
            }
        }

        /// Handle task search for autocomplete ([[T: trigger)
        private func handleSearchTasksForAutocomplete(query: String, requestId: String) {
            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else {
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', [])")
                return
            }

            do {
                let allTasks = try dbManager.getAllTasks()
                let lowerQuery = query.lowercased()

                let filtered: [TaskRecord]
                if query.isEmpty {
                    filtered = Array(allTasks.prefix(10))
                } else {
                    filtered = allTasks.filter { task in
                        task.title.lowercased().contains(lowerQuery) ||
                        task.slugShort.lowercased().contains(lowerQuery)
                    }
                }

                // Look up project names for display
                let projectNames: [String: String] = {
                    var names: [String: String] = [:]
                    let projectIds = Set(filtered.map { $0.projectId })
                    for pid in projectIds {
                        if let proj = try? dbManager.getProject(id: pid) {
                            names[pid] = proj.name
                        }
                    }
                    return names
                }()

                let results = filtered.prefix(10).map { task -> [String: Any] in
                    var result: [String: Any] = [
                        "type": "task",
                        "id": task.id,
                        "title": task.title,
                        "slug": task.slugShort
                    ]
                    if let name = projectNames[task.projectId] {
                        result["projectName"] = name
                    }
                    return result
                }

                if let jsonData = try? JSONSerialization.data(withJSONObject: results),
                   let jsonString = String(data: jsonData, encoding: .utf8) {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', \(jsonString))")
                } else {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', [])")
                }
            } catch {
                print("[TipTapWebView] Error searching tasks: \(error)")
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', [])")
            }
        }

        /// Resolves a project slug prefix + partial task ID (e.g. "TST-abc") against the local
        /// task cache, for ticket autolink (gh#130). Response shape mirrors desktop's
        /// "task:resolveSlugPrefix" IPC handler / SlugResolutionResult
        /// (packages/shared/src/utils/task-slug.ts) so the shared TS matching logic can call
        /// either backend uniformly.
        private func handleResolveSlugPrefix(projectSlugPrefix: String, partialId: String, requestId: String) {
            let notFoundResponse = "{\"type\":\"not_found\",\"matches\":[]}"
            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else {
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', \(notFoundResponse))")
                return
            }

            do {
                let result = try dbManager.resolveTaskSlugPrefix(
                    projectSlugPrefix: projectSlugPrefix,
                    partialId: partialId
                )

                let matches = result.matches.map { match -> [String: Any] in
                    [
                        "taskId": match.taskId,
                        "title": match.title,
                        "slug": [
                            "full": match.slugFull,
                            "short": match.slugShort,
                            "uniquePrefix": match.uniquePrefix,
                            "rest": match.rest
                        ]
                    ]
                }
                let response: [String: Any] = [
                    "type": result.type.rawValue,
                    "matches": matches
                ]

                if let jsonData = try? JSONSerialization.data(withJSONObject: response),
                   let jsonString = String(data: jsonData, encoding: .utf8) {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', \(jsonString))")
                } else {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', \(notFoundResponse))")
                }
            } catch {
                print("[TipTapWebView] Error resolving slug prefix: \(error)")
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', \(notFoundResponse))")
            }
        }

        /// Returns the slug prefixes of all active projects, for ticket autolink (gh#130) to
        /// decide which bare "PROJECT-partialId" occurrences are worth resolving. Mirrors
        /// desktop's getKnownProjectSlugPrefixes (TicketAutolink.ts), which calls
        /// window.electronAPI.project.list().
        private func handleGetKnownProjectSlugPrefixes(requestId: String) {
            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else {
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', [])")
                return
            }

            do {
                let prefixes = try dbManager.getKnownProjectSlugPrefixes()
                if let jsonData = try? JSONSerialization.data(withJSONObject: prefixes),
                   let jsonString = String(data: jsonData, encoding: .utf8) {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', \(jsonString))")
                } else {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', [])")
                }
            } catch {
                print("[TipTapWebView] Error getting known project slug prefixes: \(error)")
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', [])")
            }
        }

        /// Build a folder path string "SD / Parent / Folder" for a given folder.
        /// Walks up the parent chain to construct the full path.
        private func buildFolderPathString(folder: FolderRecord, allFolders: [FolderRecord]) -> String {
            var components: [String] = [folder.name]
            var currentParentId = folder.parentId
            let folderById = Dictionary(uniqueKeysWithValues: allFolders.map { ($0.id, $0) })

            var guardCount = 0
            while let parentId = currentParentId, guardCount < 20 {
                guard let parent = folderById[parentId] else { break }
                components.insert(parent.name, at: 0)
                currentParentId = parent.parentId
                guardCount += 1
            }

            return components.joined(separator: " / ")
        }

        /// Handle searchFoldersForAutocomplete request — search folders for [[F: autocomplete
        private func handleSearchFoldersForAutocomplete(query: String, requestId: String) {
            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else {
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', [])")
                return
            }

            do {
                let sds = try dbManager.fetchStorageDirs()
                let lowerQuery = query.lowercased()
                var results: [[String: Any]] = []

                for sd in sds {
                    let allFolders = try dbManager.fetchFolders(sdId: sd.id)
                    let matching = lowerQuery.isEmpty
                        ? allFolders
                        : allFolders.filter { $0.name.lowercased().contains(lowerQuery) }

                    for folder in matching {
                        let folderPath = buildFolderPathString(folder: folder, allFolders: allFolders)
                        results.append([
                            "type": "folder",
                            "id": folder.id,
                            "name": folder.name,
                            "path": "\(sd.name) / \(folderPath)",
                            "sdId": sd.id,
                            "sdName": sd.name
                        ])
                    }
                }

                let limited = Array(results.prefix(50))
                if let jsonData = try? JSONSerialization.data(withJSONObject: limited),
                   let jsonString = String(data: jsonData, encoding: .utf8) {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', \(jsonString))")
                } else {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', [])")
                }
            } catch {
                print("[TipTapWebView] Error searching folders: \(error)")
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', [])")
            }
        }

        /// Handle getFolderLinkData request — fetch folder info for rendering folder link chips
        private func handleGetFolderLinkData(folderId: String, requestId: String) {
            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else {
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', null)")
                return
            }

            do {
                guard let folder = try dbManager.fetchFolder(id: folderId) else {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', null)")
                    return
                }

                let sds = try dbManager.fetchStorageDirs()
                let sd = sds.first { $0.id == folder.sdId }
                let allFolders = try dbManager.fetchFolders(sdId: folder.sdId)
                let folderPath = buildFolderPathString(folder: folder, allFolders: allFolders)
                let fullPath = sd.map { "\($0.name) / \(folderPath)" } ?? folderPath

                let result: [String: Any] = [
                    "id": folder.id,
                    "name": folder.name,
                    "path": fullPath,
                    "sdId": folder.sdId,
                    "sdName": sd?.name ?? ""
                ]

                if let jsonData = try? JSONSerialization.data(withJSONObject: result),
                   let jsonString = String(data: jsonData, encoding: .utf8) {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', \(jsonString))")
                } else {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', null)")
                }
            } catch {
                print("[TipTapWebView] Error fetching folder link data: \(error)")
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', null)")
            }
        }

        /// Handle promise-based heading fetch for autocomplete
        /// Reads from DB cache (ADR/architecture/data-flow.md)
        private func handleGetHeadingsForNote(noteId: String, requestId: String) {
            let headings = getHeadingsFromDB(noteId: noteId)
            let headingsJSON: [[String: Any]] = headings.map { heading in
                ["id": heading.id, "text": heading.text, "level": heading.level]
            }

            if let jsonData = try? JSONSerialization.data(withJSONObject: headingsJSON),
               let jsonString = String(data: jsonData, encoding: .utf8) {
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', \(jsonString))")
            } else {
                callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', [])")
            }
        }

        /// Scroll to a heading in the current editor
        private func scrollToHeading(headingId: String) {
            print("[TipTapWebView] scrollToHeading called with headingId: \(headingId)")

            // Use JavaScript to find the heading element and scroll to it
            // IMPORTANT: Use h1, h2, h3 selector to only match actual heading elements,
            // not link widgets that also have data-heading-id attributes
            let js = """
            (function() {
                console.log('[Swift->JS] Looking for heading with id: \(headingId)');

                // Query for actual heading elements only (h1, h2, h3)
                const heading = document.querySelector('h1[data-heading-id="\(headingId)"], h2[data-heading-id="\(headingId)"], h3[data-heading-id="\(headingId)"]');
                console.log('[Swift->JS] Query result:', heading ? heading.tagName + ' "' + heading.textContent.substring(0, 30) + '"' : 'null');

                if (heading) {
                    heading.scrollIntoView({ behavior: 'smooth', block: 'start' });
                    // Add a brief highlight effect
                    heading.style.transition = 'background-color 0.3s ease';
                    heading.style.backgroundColor = 'rgba(255, 200, 0, 0.3)';
                    setTimeout(() => {
                        heading.style.backgroundColor = '';
                    }, 1500);
                    return true;
                }
                console.log('[Swift->JS] ERROR: Heading not found!');
                return false;
            })()
            """

            callJS(js)
        }

        private func handleAutoSave(noteId: String, updateBase64: String, title: String? = nil) {
            // Save CRDT to disk asynchronously to avoid blocking the main thread
            // during Scribble input. The debounced auto-save doesn't need to be synchronous.
            // Note: When navigating away, NoteEditorView.saveCurrentNote() does a synchronous
            // save via syncAndGetUpdate to ensure content is persisted before navigation.
            let itemType = parent.itemType
            let sdId = parent.sdId
            Task {
                do {
                    if itemType == "task" {
                        try await TaskDataBridge.shared.saveTaskUpdate(taskId: noteId, updateBase64: updateBase64, sdId: sdId)
                        print("[TipTapWebView] Auto-save CRDT completed for task \(noteId)")
                    } else {
                        try await NoteDataBridge.shared.saveNoteUpdate(noteId: noteId, updateBase64: updateBase64, sdId: sdId)
                        // Keep JSContext bridge ydoc in sync so saveSnapshotAndUpdateMetadata
                        // reads correct title/content when the user navigates away.
                        await NoteDataBridge.shared.applyNoteUpdateToBridge(noteId: noteId, updateBase64: updateBase64)
                        print("[TipTapWebView] Auto-save CRDT completed for note \(noteId)")
                    }
                } catch {
                    print("[TipTapWebView] Auto-save CRDT failed for \(itemType) \(noteId): \(error)")
                }

                // If title is provided and not "Untitled", update database directly
                // Skip "Untitled" to avoid overwriting real titles with the default placeholder
                if let title = title, title != "Untitled" {
                    let dbManager = DatabaseManager.shared
                    if dbManager.isInitialized {
                        do {
                            if itemType == "task" {
                                // updateTaskTitle updates both tasks and notes tables
                                try dbManager.updateTaskTitle(id: noteId, title: title)
                                print("[TipTapWebView] Updated title for task \(noteId): '\(title)'")
                                NotificationCenter.default.post(name: .notesDidChange, object: nil)
                            } else {
                                if var record = try dbManager.fetchNote(id: noteId) {
                                    // Only update if title actually changed
                                    if record.title != title {
                                        record.title = title
                                        record.modified = Int64(Date().timeIntervalSince1970 * 1000)
                                        try dbManager.upsertNote(record)
                                        print("[TipTapWebView] Updated title for note \(noteId): '\(title)'")
                                        // Notify UI to update
                                        NotificationCenter.default.post(name: .notesDidChange, object: nil)
                                    }
                                }
                            }
                        } catch {
                            print("[TipTapWebView] Error updating title: \(error)")
                        }
                    }
                } else if title == nil {
                    if itemType == "task" {
                        // For tasks, just update the modified timestamp (full metadata extracted on close)
                        let dbManager = DatabaseManager.shared
                        if dbManager.isInitialized {
                            try? dbManager.updateNoteModifiedTimestamp(id: noteId)
                        }
                        print("[TipTapWebView] Auto-save DB timestamp updated for task \(noteId)")
                    } else {
                        // Sync to database - this is for UI list update
                        // Use fromLocalAutoSave: true so we don't skip due to race condition protection
                        await BackgroundSyncService.shared.syncChangedNotes([noteId], sdId: sdId, fromLocalAutoSave: true)
                        print("[TipTapWebView] Auto-save DB sync completed for note \(noteId)")
                    }
                }
            }
        }

        private func handleSearchNotesForLink(query: String) {
            let dbManager = DatabaseManager.shared
            guard dbManager.isInitialized else {
                // Database not ready, send empty results
                callJS("NoteCoveEditor.setLinkSuggestions([])")
                return
            }

            do {
                // Fetch notes, including current note (for same-note heading links)
                let allNotes = try dbManager.fetchNotes()
                let currentNoteId = parent.noteId

                // Filter by query (case insensitive)
                let filtered: [NoteRecord]
                if query.isEmpty {
                    // Show recent notes, including current note
                    filtered = allNotes
                } else {
                    let lowerQuery = query.lowercased()
                    filtered = allNotes.filter { note in
                        note.title.lowercased().contains(lowerQuery) ||
                        note.contentPreview.lowercased().contains(lowerQuery)
                    }
                }

                // Take top 10 results and convert to JSON
                let results = filtered.prefix(10).map { note -> [String: Any] in
                    [
                        "type": "note",
                        "id": note.id,
                        "title": note.title,
                        "preview": note.contentPreview
                    ]
                }

                // Send results to JS
                if let jsonData = try? JSONSerialization.data(withJSONObject: results),
                   let jsonString = String(data: jsonData, encoding: .utf8) {
                    callJS("NoteCoveEditor.setLinkSuggestions(\(jsonString))")
                } else {
                    callJS("NoteCoveEditor.setLinkSuggestions([])")
                }
            } catch {
                print("[TipTapWebView] Error searching notes for link: \(error)")
                callJS("NoteCoveEditor.setLinkSuggestions([])")
            }
        }

        /// Reads from DB cache (ADR/architecture/data-flow.md)
        private func handleSearchHeadingsForLink(noteId: String, sameNote: Bool) {
            let headings = getHeadingsFromDB(noteId: noteId)

            var noteTitle = ""
            if !sameNote {
                let dbManager = DatabaseManager.shared
                if let noteRecord = try? dbManager.fetchNote(id: noteId) {
                    noteTitle = noteRecord.title
                }
            }

            var results: [[String: Any]] = []

            if !sameNote {
                results.append([
                    "type": "entireNote",
                    "id": noteId,
                    "noteTitle": noteTitle
                ])
            }

            for heading in headings {
                results.append([
                    "type": "heading",
                    "id": heading.id,
                    "text": heading.text,
                    "level": heading.level,
                    "noteId": noteId,
                    "noteTitle": noteTitle
                ])
            }

            if let jsonData = try? JSONSerialization.data(withJSONObject: results),
               let jsonString = String(data: jsonData, encoding: .utf8) {
                callJS("NoteCoveEditor.setHeadingSuggestions(\(jsonString))")
            } else {
                callJS("NoteCoveEditor.setHeadingSuggestions([])")
            }
        }

        private func handleFetchOEmbed(url: String, requestId: String) {
            Task {
                let result = await OEmbedService.shared.unfurl(url: url)
                let resultDict = result.toDictionary()

                // Convert to JSON and send back to JS
                if let jsonData = try? JSONSerialization.data(withJSONObject: resultDict),
                   let jsonString = String(data: jsonData, encoding: .utf8) {
                    await MainActor.run {
                        callJS("NoteCoveEditor.setOEmbedResult('\(requestId)', \(jsonString))")
                    }
                } else {
                    await MainActor.run {
                        callJS("NoteCoveEditor.setOEmbedResult('\(requestId)', {\"success\":false,\"error\":\"Failed to serialize result\",\"errorType\":\"INTERNAL_ERROR\"})")
                    }
                }
            }
        }

        private func handleFetchChipMetadata(url: String, requestId: String) {
            Task {
                let metadata = await OEmbedService.shared.fetchChipMetadata(url: url)

                // Build response JSON - filter out nil values
                var resultDict: [String: Any] = [:]
                if let title = metadata.title {
                    resultDict["title"] = title
                }
                if let favicon = metadata.favicon {
                    resultDict["favicon"] = favicon
                }

                // Convert to JSON and send back to JS
                if let jsonData = try? JSONSerialization.data(withJSONObject: resultDict),
                   let jsonString = String(data: jsonData, encoding: .utf8) {
                    await MainActor.run {
                        callJS("NoteCoveEditor.setChipMetadata('\(requestId)', \(jsonString))")
                    }
                } else {
                    await MainActor.run {
                        callJS("NoteCoveEditor.setChipMetadata('\(requestId)', null)")
                    }
                }
            }
        }

        private func handleShowDatePicker(dateString: String?, requestId: String) {
            // Parse initial date if provided
            let initialDate: Date?
            if let dateString = dateString, !dateString.isEmpty {
                let dateFormatter = ISO8601DateFormatter()
                dateFormatter.formatOptions = [.withFullDate, .withDashSeparatorInDate]
                initialDate = dateFormatter.date(from: dateString)
            } else {
                initialDate = nil
            }

            // Show date picker sheet
            parent.onShowDatePicker?(initialDate) { selectedDate in
                // Format date as YYYY-MM-DD
                let dateFormatter = DateFormatter()
                dateFormatter.dateFormat = "yyyy-MM-dd"
                let formattedDate = dateFormatter.string(from: selectedDate)

                // Send selected date back to JavaScript
                self.callJS("NoteCoveEditor.handleDatePickerResult('\(requestId)', '\(formattedDate)')")
                print("[TipTapWebView] Date picked: \(formattedDate) for requestId: \(requestId)")
            }
        }

        private func handleGetMentionUsers(query: String, requestId: String) {
            do {
                var users: [[String: Any]] = []

                // Get current user from app_state
                let currentUsername = try? DatabaseManager.shared.getAppState(key: .username)
                let currentUserHandle = try? DatabaseManager.shared.getAppState(key: .userHandle)

                // Add current user if they have a handle set
                if let handle = currentUserHandle, !handle.isEmpty {
                    let displayName = currentUsername ?? "You"
                    let matchesQuery = query.isEmpty ||
                        handle.localizedCaseInsensitiveContains(query) ||
                        displayName.localizedCaseInsensitiveContains(query)

                    if matchesQuery {
                        users.append([
                            "profileId": ProfileID.shared.id,
                            "handle": handle,
                            "displayName": displayName,
                            "isSelf": true
                        ])
                    }
                }

                // Get other users from profile_presence_cache
                let cachedPresences = try DatabaseManager.shared.getAllProfilePresences()

                // Filter by query and build user objects
                for presence in cachedPresences {
                    // Skip if we already have 5 users
                    if users.count >= 5 {
                        break
                    }

                    // Skip users without handles
                    guard let handle = presence.username, !handle.isEmpty else {
                        continue
                    }

                    // Get display name (prefer username over profileName)
                    let displayName = presence.username ?? presence.profileName ?? "Unknown User"

                    // Filter by query (case-insensitive)
                    let matchesQuery = query.isEmpty ||
                        handle.localizedCaseInsensitiveContains(query) ||
                        displayName.localizedCaseInsensitiveContains(query)

                    guard matchesQuery else {
                        continue
                    }

                    users.append([
                        "profileId": presence.profileId,
                        "handle": handle,
                        "displayName": displayName,
                        "isSelf": false
                    ])
                }

                // Convert to JSON
                let jsonData = try JSONSerialization.data(withJSONObject: users, options: [])
                if let jsonString = String(data: jsonData, encoding: .utf8) {
                    // Escape quotes and send back to JavaScript
                    let escapedJSON = jsonString.replacingOccurrences(of: "'", with: "\\'")
                    self.callJS("NoteCoveEditor.handleMentionUsersResult('\(requestId)', '\(escapedJSON)')")
                    print("[TipTapWebView] Returned \(users.count) mention users for query '\(query)'")
                }
            } catch {
                print("[TipTapWebView] Error getting mention users: \(error)")
                // Return empty array on error
                self.callJS("NoteCoveEditor.handleMentionUsersResult('\(requestId)', '[]')")
            }
        }

        // MARK: - WKNavigationDelegate

        @MainActor
        func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
            print("[TipTapWebView] Page loaded")
        }

        @MainActor
        func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: Error) {
            print("[TipTapWebView] Navigation failed: \(error.localizedDescription)")
            parent.onError?("Failed to load editor")
        }

        @MainActor
        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
            if navigationAction.navigationType == .linkActivated, let url = navigationAction.request.url {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }
    }

    // Editor and Table commands are in TipTapWebView+EditorCommands.swift
}
