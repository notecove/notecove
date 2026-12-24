import SwiftUI
import WebKit
import PhotosUI
import UniformTypeIdentifiers

/// Note viewer/editor using WKWebView with TipTap
struct NoteEditorView: View {
    let note: Note
    let startInEditMode: Bool
    let pendingHeadingId: String?  // Heading to scroll to after loading
    @Binding var isMaximized: Bool  // Editor maximize state
    let onNoteLinkClicked: ((String, String?) -> Void)?  // Called when an inter-note link is clicked (noteId, headingId?)
    let onTaskLinkClicked: ((String) -> Void)?  // Called when a task link is clicked (taskId)
    let onFolderLinkClicked: ((String) -> Void)?  // Called when a folder link is clicked (folderId)
    @State private var yjsStateBase64: String?
    @State private var isLoading = true
    @State private var isEditing = false
    @State private var isSaving = false
    @State private var errorMessage: String?
    @State private var editorWebView: WKWebView?
    @State private var showingImagePicker = false
    @State private var selectedPhoto: PhotosPickerItem?
    @State private var showingFilePicker = false
    @State private var isEditorReady = false
    @State private var displayTitle: String  // Reactive title that updates from database
    @State private var showCommentPanel = false
    @State private var selectedCommentThreadId: String?
    @State private var pendingAnchorThreadId: String?
    @State private var showCommentInput = false
    @State private var pendingCommentSelection: (from: Int, to: Int, text: String)?
    @StateObject private var commentComposer = CommentComposerModel()
    @State private var showingDeleteConfirmation = false
    @State private var breadcrumbPath: String = ""  // Breadcrumb path for navigation

    // Move to folder state
    @State private var currentFolderId: String?   // Tracks folderId post-move (note.folderId is immutable)
    @State private var showingMoveSheet = false
    @State private var availableFolders: [Folder] = []
    @State private var showingMoveSuccessToast = false
    @State private var moveSuccessDestination = ""

    @State private var displayIsPinned: Bool  // Reactive pin state for optimistic UI
    @State private var isNewNoteMode: Bool  // Tracks if this was a newly created note (persists across re-renders)
    @State private var showingDatePicker = false
    @State private var datePickerInitialDate: Date?
    @State private var datePickerCompletion: ((Date) -> Void)?
    @State private var showingMentionPopover = false
    @State private var mentionPopoverProfileId: String?
    @State private var mentionPopoverHandle: String?
    @State private var mentionPopoverDisplayName: String?
    @State private var showingEmojiPicker = false
    @State private var showingAllAttachments = false
    @State private var presentedFileURL: URL?  // File/PDF attachment to preview via QLPreviewController
    // Search state
    @State private var showSearchPanel = false
    @State private var searchText = ""
    @State private var searchMatchCurrent = 0
    @State private var searchMatchTotal = 0
    @State private var searchCaseSensitive = false
    @Environment(\.dismiss) private var dismiss

    @ObservedObject private var storageManager = StorageDirectoryManager.shared
    @AppStorage("bodyFontFamily") private var bodyFontFamily: BodyFontFamily = .system
    @AppStorage("showWordCount") private var showWordCount: Bool = false
    @AppStorage("spellcheckEnabled") private var spellcheckEnabled: Bool = true
    @State private var wordCount: Int? = nil
    @State private var isWaitingForCloudDownload = false
    @State private var cloudDownloadPendingCount = 0
    @State private var cloudDownloadTask: Task<Void, Never>?
    @StateObject private var scrollTracker = ScrollPositionTracker()
    @State private var initialScrollOffset: CGFloat = 0

    init(
        note: Note,
        startInEditMode: Bool = false,
        pendingHeadingId: String? = nil,
        isMaximized: Binding<Bool> = .constant(false),
        onNoteLinkClicked: ((String, String?) -> Void)? = nil,
        onTaskLinkClicked: ((String) -> Void)? = nil,
        onFolderLinkClicked: ((String) -> Void)? = nil
    ) {
        self.note = note
        self.startInEditMode = startInEditMode
        self.pendingHeadingId = pendingHeadingId
        self._isMaximized = isMaximized
        self.onNoteLinkClicked = onNoteLinkClicked
        self.onTaskLinkClicked = onTaskLinkClicked
        self.onFolderLinkClicked = onFolderLinkClicked
        self._displayTitle = State(initialValue: note.title)
        self._displayIsPinned = State(initialValue: note.isPinned)
        self._isNewNoteMode = State(initialValue: startInEditMode)
        self._currentFolderId = State(initialValue: note.folderId)
    }

    var body: some View {
        VStack(spacing: 0) {
            if isLoading {
                if isWaitingForCloudDownload {
                    CloudDownloadProgressView(pendingCount: cloudDownloadPendingCount)
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else {
                    ProgressView("Loading note...")
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                }
            } else if let error = errorMessage {
                VStack(spacing: 16) {
                    Image(systemName: "exclamationmark.triangle")
                        .font(.largeTitle)
                        .foregroundStyle(.ncSecondary)
                    Text(error)
                        .foregroundStyle(.ncSecondary)
                }
                .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if yjsStateBase64 != nil || storageManager.activeDirectory != nil {
                // Use TipTapWebView for both viewing and editing
                ZStack(alignment: .topTrailing) {
                    VStack(spacing: 0) {
                        // Formatting toolbar - only show when editing
                        if isEditing {
                            EditorFormattingToolbar(webView: editorWebView, onInsertImage: {
                                showingImagePicker = true
                            }, onInsertFile: {
                                showingFilePicker = true
                            }, onOpenEmojiPicker: {
                                showingEmojiPicker = true
                            }, onAddComment: {
                                handleAddComment()
                            }, onOpenSearch: {
                                showSearchPanel = true
                            })
                        }

                        // Search panel
                        if showSearchPanel {
                            EditorSearchPanel(
                                searchText: $searchText,
                                currentMatch: searchMatchCurrent,
                                totalMatches: searchMatchTotal,
                                isCaseSensitive: $searchCaseSensitive,
                                webView: editorWebView,
                                onClose: {
                                    showSearchPanel = false
                                    searchText = ""
                                    TipTapWebView.clearSearch(in: editorWebView)
                                }
                            )
                        }

                        makeTipTapWebView()

                        // Word count status bar
                        if showWordCount, let count = wordCount {
                            HStack {
                                Spacer()
                                Text("\(count) words")
                                    .font(.caption2)
                                    .foregroundStyle(.ncSecondary)
                                    .padding(.horizontal, 8)
                                    .padding(.vertical, 2)
                            }
                            .background(Color(uiColor: .systemBackground))
                            .accessibilityIdentifier("word-count-status-bar")
                        }
                    }

                }
            } else {
                PlaceholderEditorView(note: note)
            }
        }
        .navigationTitle(displayTitle)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            // Custom title with breadcrumb subtitle
            ToolbarItem(placement: .principal) {
                VStack(spacing: 2) {
                    Text(EmojiRenderer.render(displayTitle))
                        .font(.headline)
                        .lineLimit(1)

                    if !breadcrumbPath.isEmpty {
                        HStack(spacing: 4) {
                            Image(systemName: "house.fill")
                                .font(.caption2)
                                .foregroundStyle(.ncSecondary)

                            Text(breadcrumbPath)
                                .font(.caption)
                                .foregroundStyle(.ncSecondary)
                        }
                        .lineLimit(1)
                    }
                }
            }

            // Hidden Cmd+F shortcut for hardware keyboard users
            ToolbarItem(placement: .keyboard) {
                Button(action: { showSearchPanel = true }) {
                    EmptyView()
                }
                .keyboardShortcut("f", modifiers: .command)
            }

            ToolbarItemGroup(placement: .primaryAction) {
                // Edit/Done toggle
                if storageManager.activeDirectory != nil && yjsStateBase64 != nil {
                    Button(action: toggleEditMode) {
                        Label(
                            isEditing ? "Done" : "Edit",
                            systemImage: isEditing ? "checkmark" : "pencil"
                        )
                    }
                }

                Menu {
                    Button(action: { showSearchPanel = true }) {
                        Label("Find in Note", systemImage: "magnifyingglass")
                    }
                    Button(action: { showingAllAttachments = true }) {
                        Label("All Attachments", systemImage: "paperclip")
                    }
                    Button(action: { showCommentPanel = true }) {
                        Label("Comments", systemImage: "bubble.left.and.text.bubble.right")
                    }
                    Button(action: { togglePin() }) {
                        Label(displayIsPinned ? "Unpin" : "Pin", systemImage: displayIsPinned ? "pin.fill" : "pin")
                    }
                    Button(action: { isMaximized.toggle() }) {
                        Label(
                            isMaximized ? "Restore" : "Maximize",
                            systemImage: isMaximized ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right"
                        )
                    }
                    Divider()
                    Button(action: {
                        availableFolders = FolderStore.shared.foldersForSD(note.sdId)
                        showingMoveSheet = true
                    }) {
                        Label("Move to Folder", systemImage: "folder")
                    }
                    Button(action: {}) {
                        Label("Share", systemImage: "square.and.arrow.up")
                    }
                    Button(action: printNote) {
                        Label("Print", systemImage: "printer")
                    }
                    Divider()
                    Button(role: .destructive, action: {
                        showingDeleteConfirmation = true
                    }) {
                        Label("Delete", systemImage: "trash")
                    }
                } label: {
                    Label("More", systemImage: "ellipsis.circle")
                }
            }
        }
        .onAppear {
            isEditing = startInEditMode
            loadNote()
            // Re-register if editor was already ready before navigating away (e.g. returning
            // from TaskDetailView via chip tap). Restores the bridge webView reference so that
            // task link chip updates and Yjs remote sync reach the note again. Also clears the
            // stale JS task cache so chips re-fetch fresh state from the database.
            if isEditorReady, let webView = editorWebView {
                NoteEditorBridge.shared.reRegisterEditor(webView: webView, noteId: note.id, sdId: note.sdId)
            }
        }
        .onChange(of: note.id) { oldNoteId, _ in
            // Clear search state when navigating to a different note
            showSearchPanel = false
            searchText = ""
            searchMatchCurrent = 0
            searchMatchTotal = 0

            // Capture state before resetting. note.id is already the NEW note;
            // oldNoteId (from onChange parameter) is the note we're leaving.
            let needsFlush = isEditorReady && editorWebView != nil

            // Save scroll position for the note we're leaving.
            if let webView = editorWebView {
                let scrollTop = webView.scrollView.contentOffset.y
                NoteScrollPositionManager.shared.record(noteId: oldNoteId, scrollTop: max(0, scrollTop))
            }
            // Capture cursor if in edit mode.
            if isEditing, let webView = editorWebView {
                webView.evaluateJavaScript("NoteCoveEditor.getCursorPosition()") { result, _ in
                    if let offset = result as? Int {
                        Task { @MainActor in
                            NoteScrollPositionManager.shared.recordCursor(noteId: oldNoteId, cursorOffset: offset)
                            _ = try? NoteScrollPositionManager.shared.saveNow()
                        }
                    }
                }
            } else {
                _ = try? NoteScrollPositionManager.shared.saveNow()
            }
            // Tear down observers for the old note — scrollTracker.setup will re-establish for the new note.
            scrollTracker.tearDown()

            // Use the note's own sdId — never activeDirectory (fixes wrong-SD write bug)
            let oldSdId = note.sdId
            // Don't close the old note here — loadNote handles save → close → load
            // AFTER the flush completes (flush triggers auto-save to the JSContext doc).
            NoteEditorBridge.shared.unregisterEditor()
            isEditorReady = false
            isEditing = false
            initialScrollOffset = 0  // Reset until loadNote populates it for the new note
            displayTitle = note.title  // Update display title for new note
            currentFolderId = note.folderId  // Reset move-tracking state for new note
            loadNote(flushFirst: needsFlush, previousNoteId: oldNoteId, previousSdId: oldSdId)
        }
        .onChange(of: storageManager.activeDirectory?.id) { _, newId in
            // Retry loadNote() if storage became available after the initial attempt failed.
            // On cold launch, restoreAccess() is async — loadNote() may run before activeDirectory
            // is set and return early at its guard. When activeDirectory transitions nil → non-nil
            // this fires and retries, so the note loads without user intervention.
            // Conditions: no content yet, not already loading, no CRDT error (which won't clear
            // just because storage is ready).
            guard newId != nil else { return }
            if yjsStateBase64 == nil && !isLoading && errorMessage == nil {
                loadNote()
            }
        }
        .onDisappear {
            // Cancel any in-progress cloud download wait so it doesn't mutate state after
            // the view is gone.
            cloudDownloadTask?.cancel()
            cloudDownloadTask = nil

            // Save scroll position synchronously before the view is gone.
            if let webView = editorWebView {
                let scrollTop = webView.scrollView.contentOffset.y
                NoteScrollPositionManager.shared.record(noteId: note.id, scrollTop: max(0, scrollTop))
                _ = try? NoteScrollPositionManager.shared.saveNow()
            }
            scrollTracker.tearDown()

            // Trigger flush (fire-and-forget). The JS auto-save handler will
            // write a log file if there are pending changes. We can't await here
            // because the Coordinator (message handler) is about to be deallocated.
            if let webView = editorWebView {
                webView.evaluateJavaScript("NoteCoveEditor.flushPendingChanges()") { _, _ in }
                // Capture cursor position on disappear (fire-and-forget).
                webView.evaluateJavaScript("NoteCoveEditor.getCursorPosition()") { result, _ in
                    if let offset = result as? Int {
                        Task { @MainActor in
                            NoteScrollPositionManager.shared.recordCursor(noteId: note.id, cursorOffset: offset)
                            _ = try? NoteScrollPositionManager.shared.saveNow()
                        }
                    }
                }
            }

            // Save snapshot from current JSContext state (may be slightly stale
            // if the flush above hasn't completed, but auto-save log files written
            // during editing fill the gap on next load).
            Task { await NoteDataBridge.shared.saveSnapshotAndUpdateMetadata(noteId: note.id, sdId: note.sdId) }

            Task { await NoteDataBridge.shared.closeNote(noteId: note.id) }
            NoteEditorBridge.shared.unregisterEditor()
        }
        .onReceive(NotificationCenter.default.publisher(for: .noteDidSyncFromOtherInstance)) { notification in
            handleSyncNotification(notification)
        }
        .onReceive(NotificationCenter.default.publisher(for: .notesDidChange)) { _ in
            refreshDisplayTitle()
            refreshDisplayIsPinned()
        }
        .photosPicker(isPresented: $showingImagePicker, selection: $selectedPhoto, matching: .images)
        .onChange(of: selectedPhoto) { _, newValue in
            if let photo = newValue {
                handleSelectedPhoto(photo)
            }
        }
        .fileImporter(
            isPresented: $showingFilePicker,
            allowedContentTypes: [.item],
            allowsMultipleSelection: false
        ) { result in
            switch result {
            case .success(let urls):
                if let url = urls.first {
                    handleSelectedFile(url)
                }
            case .failure(let error):
                print("[NoteEditorView] File picker error: \(error)")
            }
        }
        .onChange(of: spellcheckEnabled) { _, enabled in
            if let webView = editorWebView {
                webView.evaluateJavaScript("NoteCoveEditor.setSpellcheck(\(enabled ? "true" : "false"))") { _, _ in }
            }
        }
        .sheet(isPresented: $showCommentPanel, onDismiss: {
            // Clear filter state so next open (without anchor tap) shows all comments
            selectedCommentThreadId = nil
            // If "Go to anchor" was tapped, scroll the editor to the comment mark
            if let threadId = pendingAnchorThreadId, let webView = editorWebView {
                let js = "NoteCoveEditor.scrollToCommentAnchor('\(threadId)')"
                webView.evaluateJavaScript(js) { _, _ in }
                pendingAnchorThreadId = nil
            }
        }) {
            CommentPanelView(
                noteId: note.id,
                sdId: note.sdId,
                itemType: "note",
                filteredThreadId: selectedCommentThreadId,
                onGoToAnchor: { threadId in
                    pendingAnchorThreadId = threadId
                    showCommentPanel = false
                }
            )
        }
        .sheet(isPresented: $showCommentInput) {
            CommentInputSheet(
                selectedText: pendingCommentSelection?.text ?? "",
                composer: commentComposer,
                imageContext: CommentImageContext(itemType: "note", itemId: note.id, sdId: note.sdId),
                onSubmit: { Task { await submitComment() } },
                onCancel: {
                    showCommentInput = false
                    pendingCommentSelection = nil
                    commentComposer.clear()
                }
            )
        }
        .sheet(isPresented: $showingDatePicker) {
            DatePickerSheet(initialDate: datePickerInitialDate) { selectedDate in
                datePickerCompletion?(selectedDate)
                datePickerCompletion = nil
                datePickerInitialDate = nil
            }
        }
        .sheet(isPresented: $showingMentionPopover) {
            if let profileId = mentionPopoverProfileId,
               let handle = mentionPopoverHandle,
               let displayName = mentionPopoverDisplayName {
                MentionPopoverView(
                    profileId: profileId,
                    handle: handle,
                    displayName: displayName
                ) {
                    // Search for notes mentioning this user
                    handleSearchMentions(handle: handle)
                }
            }
        }
        .sheet(isPresented: $showingEmojiPicker) {
            EmojiPickerSheet { emoji in
                insertEmoji(emoji)
            }
        }
        .sheet(isPresented: $showingMoveSheet) {
            NavigationStack {
                FolderPickerView(
                    folders: availableFolders,
                    currentFolderId: currentFolderId,
                    onSelect: { targetFolderId in
                        moveNote(toFolder: targetFolderId)
                        showingMoveSheet = false
                    }
                )
                .navigationTitle("Move to Folder")
                .navigationBarTitleDisplayMode(.inline)
                .toolbar {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel") {
                            showingMoveSheet = false
                        }
                    }
                }
            }
            .presentationDetents([.medium, .large])
        }
        .sheet(isPresented: $showingAllAttachments) {
            NoteAttachmentsView(noteId: note.id, sdId: note.sdId)
        }
        .overlay(alignment: .bottom) {
            if showingMoveSuccessToast {
                HStack {
                    Image(systemName: "checkmark.circle.fill")
                        .foregroundStyle(.green)
                    Text("Moved to \(moveSuccessDestination)")
                        .foregroundStyle(.primary)
                    Spacer()
                }
                .padding()
                .background(.thinMaterial)
                .cornerRadius(10)
                .shadow(radius: 10)
                .padding()
                .transition(.move(edge: .bottom).combined(with: .opacity))
                .zIndex(1)
            }
        }
        .confirmationDialog(
            "Move note to Recently Deleted?",
            isPresented: $showingDeleteConfirmation,
            titleVisibility: .visible
        ) {
            Button("Delete", role: .destructive) {
                deleteNote()
            }
            Button("Cancel", role: .cancel) {}
        }
    }

    @ViewBuilder
    private func makeTipTapWebView() -> some View {
        TipTapWebView(
            noteId: note.id,
            sdId: note.sdId,
            itemType: "note",
            yjsStateBase64: yjsStateBase64,
            htmlContent: nil,
            isNewNote: isNewNoteMode,
            bodyFontFamilyCss: bodyFontFamily.cssValue,
            webViewBinding: $editorWebView,
            onContentChanged: handleContentChanged,
            onReady: handleEditorReady,
            onError: handleEditorError,
            onNoteLinkClicked: handleNoteLinkClickedLocal,
            onCommentClicked: handleCommentClickedLocal,
            onShowDatePicker: handleShowDatePickerLocal,
            onShowMentionPopover: handleShowMentionPopoverLocal,
            onTaskLinkClicked: handleTaskLinkClickedLocal,
            onFolderLinkClicked: handleFolderLinkClickedLocal,
            pendingHeadingId: pendingHeadingId,
            initialScrollOffset: initialScrollOffset,
            onSearchMatchUpdate: { current, total in
                searchMatchCurrent = current
                searchMatchTotal = total
            },
            onOpenFile: { url in
                presentedFileURL = url
            }
        )
        .sheet(isPresented: Binding(
            get: { presentedFileURL != nil },
            set: { if !$0 { presentedFileURL = nil } }
        )) {
            if let url = presentedFileURL {
                PDFViewerView(url: url)
            }
        }
    }

    private func handleContentChanged(_ noteId: String, _ json: Any) {
        if isEditing {
            print("[NoteEditorView] Content changed for \(noteId)")
        }

        if showWordCount {
            let text = extractTextFromTipTapJSON(json)
            wordCount = text.split { $0.isWhitespace || $0.isNewline }.filter { !$0.isEmpty }.count
        }
    }

    /// Recursively extract plain text from a TipTap document JSON object.
    private func extractTextFromTipTapJSON(_ json: Any) -> String {
        guard let dict = json as? [String: Any] else { return "" }

        // If this node has a "text" leaf, return it
        if let text = dict["text"] as? String {
            return text
        }

        // Otherwise recurse into "content" children
        guard let children = dict["content"] as? [Any] else { return "" }
        return children.map { extractTextFromTipTapJSON($0) }.joined(separator: " ")
    }

    private func handleEditorReady() {
        print("[NoteEditorView] Editor ready (editable: \(isEditing))")
        isEditorReady = true
        editorWebView?.evaluateJavaScript("NoteCoveEditor.setEditable(\(isEditing))") { _, _ in }
        if let webView = editorWebView {
            NoteEditorBridge.shared.registerEditor(webView: webView, noteId: note.id, sdId: note.sdId)
        }

        // Start observing scroll changes for continuous capture.
        if let webView = editorWebView {
            scrollTracker.setup(webView: webView, noteId: note.id)
        }

        // Load emoji data from bundled files and pass to JavaScript
        loadAndInjectEmojis()

        // Load initial word count from database if setting is enabled
        if showWordCount {
            loadInitialWordCount()
        }
    }

    private func loadInitialWordCount() {
        let noteId = note.id
        Task {
            guard let record = try? DatabaseManager.shared.fetchNote(id: noteId) else { return }
            let count = record.contentText
                .split { $0.isWhitespace || $0.isNewline }
                .filter { !$0.isEmpty }
                .count
            await MainActor.run {
                self.wordCount = count
            }
        }
    }

    private func handleEditorError(_ error: String) {
        print("[NoteEditorView] Editor error: \(error)")
        errorMessage = error
    }

    private func handleNoteLinkClickedLocal(_ linkedNoteId: String, _ headingId: String?) {
        print("[NoteEditorView] Inter-note link clicked: \(linkedNoteId), heading: \(headingId ?? "nil")")
        onNoteLinkClicked?(linkedNoteId, headingId)
    }

    private func handleTaskLinkClickedLocal(_ taskId: String) {
        print("[NoteEditorView] Task link clicked: \(taskId)")
        onTaskLinkClicked?(taskId)
    }

    private func handleFolderLinkClickedLocal(_ folderId: String) {
        print("[NoteEditorView] Folder link clicked: \(folderId)")
        onFolderLinkClicked?(folderId)
    }

    private func handleCommentClickedLocal(_ threadId: String) {
        print("[NoteEditorView] Comment clicked: \(threadId)")
        selectedCommentThreadId = threadId
        showCommentPanel = true
    }

    private func handleShowDatePickerLocal(_ initialDate: Date?, _ completion: @escaping (Date) -> Void) {
        print("[NoteEditorView] Showing date picker with initial date: \(String(describing: initialDate))")
        datePickerInitialDate = initialDate
        datePickerCompletion = completion
        showingDatePicker = true
    }

    private func handleShowMentionPopoverLocal(profileId: String, handle: String, displayName: String) {
        print("[NoteEditorView] Showing mention popover for @\(handle) (\(displayName))")
        mentionPopoverProfileId = profileId
        mentionPopoverHandle = handle
        mentionPopoverDisplayName = displayName
        showingMentionPopover = true
    }

    private func handleSearchMentions(handle: String) {
        print("[NoteEditorView] Searching for mentions of @\(handle)")
        // Close the editor and trigger search
        dismiss()
        // Post notification to trigger search in main search view
        NotificationCenter.default.post(
            name: NSNotification.Name("TriggerSearch"),
            object: nil,
            userInfo: ["query": "@\(handle)"]
        )
    }

    /// Insert emoji into the editor
    private func insertEmoji(_ emoji: EmojiItem) {
        guard let webView = editorWebView else {
            print("[NoteEditorView] insertEmoji: no webView")
            return
        }

        // Insert the emoji shortcode with a trailing space
        let shortcode = emoji.shortcode
        let js = "NoteCoveEditor.insertContent(':\(shortcode): ')"
        webView.evaluateJavaScript(js) { _, error in
            if let error = error {
                print("[NoteEditorView] insertEmoji: failed to insert: \(error)")
            } else {
                print("[NoteEditorView] insertEmoji: inserted :\(shortcode):")
            }
        }
    }

    /// Load emoji data from bundle and inject into JavaScript
    private func loadAndInjectEmojis() {
        guard let webView = editorWebView else {
            print("[NoteEditorView] loadAndInjectEmojis: no webView")
            return
        }

        // Load Unicode emojis JSON
        var unicodeJSON = ""
        if let unicodeURL = Bundle.main.url(forResource: "emojis/unicode/emojis", withExtension: "json"),
           let unicodeData = try? Data(contentsOf: unicodeURL),
           let unicodeString = String(data: unicodeData, encoding: .utf8) {
            unicodeJSON = unicodeString
            print("[NoteEditorView] Loaded Unicode emoji JSON (\(unicodeData.count) bytes)")
        } else {
            print("[NoteEditorView] Warning: Could not load Unicode emoji JSON")
        }

        // Load Blob emoji manifest JSON
        var blobJSON = ""
        if let blobURL = Bundle.main.url(forResource: "emojis/blob-emoji/manifest", withExtension: "json"),
           let blobData = try? Data(contentsOf: blobURL),
           let blobString = String(data: blobData, encoding: .utf8) {
            blobJSON = blobString
            print("[NoteEditorView] Loaded Blob emoji JSON (\(blobData.count) bytes)")
        } else {
            print("[NoteEditorView] Warning: Could not load Blob emoji JSON")
        }

        // Escape the JSON strings for JavaScript
        let escapedUnicodeJSON = unicodeJSON
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "`", with: "\\`")
            .replacingOccurrences(of: "$", with: "\\$")
        let escapedBlobJSON = blobJSON
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "`", with: "\\`")
            .replacingOccurrences(of: "$", with: "\\$")

        // Inject emoji data into JavaScript
        let js = """
        (function() {
            try {
                const unicodeData = `\(escapedUnicodeJSON)`;
                const blobData = `\(escapedBlobJSON)`;
                NoteCoveEditor.loadEmojisFromJSON(unicodeData, blobData);
            } catch (error) {
                console.error('[NoteEditorView] Failed to inject emoji data:', error);
            }
        })();
        """

        webView.evaluateJavaScript(js) { result, error in
            if let error = error {
                print("[NoteEditorView] Failed to inject emoji data: \(error)")
            } else {
                print("[NoteEditorView] Emoji data injected successfully")
            }
        }
    }

    private func handleSelectedPhoto(_ photo: PhotosPickerItem) {
        Task { @MainActor in
            do {
                // Load the image data
                guard let imageData = try await photo.loadTransferable(type: Data.self) else {
                    print("[NoteEditorView] Failed to load image data")
                    selectedPhoto = nil
                    return
                }

                // Create UIImage to save
                guard let uiImage = UIImage(data: imageData) else {
                    print("[NoteEditorView] Failed to create UIImage from data")
                    selectedPhoto = nil
                    return
                }

                // Determine MIME type (prefer JPEG for smaller file size)
                let mimeType = "image/jpeg"

                // Save as co-located attachment with base32 ID
                let (attachmentId, sdId) = try MediaStorage.shared.saveMedia(
                    uiImage,
                    itemType: "note",
                    itemId: note.id,
                    sdId: note.sdId,
                    originalFilename: "photo.jpg",
                    mimeType: mimeType
                )

                // Construct imageId in new format: notes_{noteId}_{attachmentId}
                let imageId = "notes_\(note.id)_\(attachmentId)"
                print("[NoteEditorView] Image saved: imageId=\(imageId), sdId=\(sdId)")

                // Insert the image into the editor
                insertNotecoveImage(imageId: imageId, sdId: sdId)
                selectedPhoto = nil
            } catch {
                print("[NoteEditorView] Failed to save image: \(error)")
                selectedPhoto = nil
            }
        }
    }

    private func handleSelectedFile(_ url: URL) {
        Task { @MainActor in
            let accessing = url.startAccessingSecurityScopedResource()
            defer { if accessing { url.stopAccessingSecurityScopedResource() } }

            do {
                let fileData = try Data(contentsOf: url)
                let filename = url.lastPathComponent
                let mimeType = url.mimeType
                let size = fileData.count

                let (attachmentId, sdId) = try await MediaStorage.shared.saveMediaData(
                    fileData,
                    itemType: "note",
                    itemId: note.id,
                    sdId: note.sdId,
                    originalFilename: filename,
                    mimeType: mimeType
                )

                print("[NoteEditorView] File saved: attachmentId=\(attachmentId), filename=\(filename)")
                insertNotecoveFile(attachmentId: attachmentId, sdId: sdId, filename: filename, mimeType: mimeType, size: size)
            } catch {
                print("[NoteEditorView] Failed to save file: \(error)")
            }
        }
    }

    private func insertNotecoveFile(attachmentId: String, sdId: String, filename: String, mimeType: String, size: Int) {
        guard let webView = editorWebView else { return }
        let escapedFilename = filename
            .replacingOccurrences(of: "\\", with: "\\\\")
            .replacingOccurrences(of: "'", with: "\\'")
        let escapedMimeType = mimeType.replacingOccurrences(of: "'", with: "\\'")
        let js = "NoteCoveEditor.insertNotecoveFile('\(attachmentId)', '\(sdId)', '\(escapedFilename)', '\(escapedMimeType)', \(size))"
        webView.evaluateJavaScript(js) { _, error in
            if let error = error {
                print("[NoteEditorView] Failed to insert file: \(error)")
            }
        }
    }

    private func insertNotecoveImage(imageId: String, sdId: String) {
        guard let webView = editorWebView else {
            print("[NoteEditorView] No editor webview to insert image")
            return
        }

        let js = "NoteCoveEditor.insertNotecoveImage('\(imageId)', '\(sdId)')"
        webView.evaluateJavaScript(js) { _, error in
            if let error = error {
                print("[NoteEditorView] Failed to insert image: \(error)")
            } else {
                print("[NoteEditorView] Image inserted successfully")
            }
        }
    }

    private func toggleEditMode() {
        if isEditing {
            // Exiting edit mode — capture cursor position, then save and switch to read-only.
            if let webView = editorWebView {
                webView.evaluateJavaScript("NoteCoveEditor.getCursorPosition()") { [noteId = note.id] result, _ in
                    if let offset = result as? Int {
                        Task { @MainActor in
                            NoteScrollPositionManager.shared.recordCursor(noteId: noteId, cursorOffset: offset)
                        }
                    }
                }
                webView.evaluateJavaScript("NoteCoveEditor.flushPendingChanges()") { _, _ in
                    webView.evaluateJavaScript("NoteCoveEditor.setEditable(false)") { _, _ in }
                }
            }
            isEditing = false

            // Update metadata now that user finished editing (note is still in JS memory, so this is fast)
            Task { await NoteDataBridge.shared.saveSnapshotAndUpdateMetadata(noteId: note.id, sdId: note.sdId) }
        } else {
            // Entering edit mode — restore cursor to saved position so it appears near the visible area.
            isEditing = true
            if let webView = editorWebView {
                webView.evaluateJavaScript("NoteCoveEditor.setEditable(true)") { _, _ in }
                if let savedCursor = NoteScrollPositionManager.shared.getState(noteId: note.id)?.cursorOffset,
                   savedCursor > 0 {
                    let js = "NoteCoveEditor.setCursorPosition(\(savedCursor))"
                    webView.evaluateJavaScript(js) { _, _ in }
                }
            }
        }
    }

    /// Print the current note
    private func printNote() {
        guard let webView = editorWebView else {
            print("[NoteEditorView] No webview to print")
            return
        }

        let printInfo = UIPrintInfo.printInfo()
        printInfo.jobName = displayTitle
        printInfo.outputType = .general

        let printController = UIPrintInteractionController.shared
        printController.printInfo = printInfo
        printController.printFormatter = webView.viewPrintFormatter()

        printController.present(animated: true) { _, completed, error in
            if let error = error {
                print("[NoteEditorView] Print error: \(error)")
            } else if completed {
                print("[NoteEditorView] Print completed")
            }
        }
    }

    private func deleteNote() {
        Task { @MainActor in
            do {
                let noteBridge = NoteDataBridge.shared

                if !noteBridge.isInitialized {
                    try await noteBridge.initialize()
                }

                // Soft delete the note
                try await noteBridge.deleteNote(noteId: note.id, sdId: note.sdId)

                print("[NoteEditorView] Deleted note \(note.id)")

                // Notify that notes have changed
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                // Dismiss the editor and navigate away
                dismiss()
            } catch {
                print("[NoteEditorView] Error deleting note: \(error)")
                errorMessage = "Could not delete note"
            }
        }
    }

    /// Load the note (Yjs state) for viewing or editing
    /// - Parameter flushFirst: If true, flush pending auto-saves from the previous note
    ///   and wait for JS to confirm completion before loading. False on first load (onAppear).
    /// Load a note into the editor.
    /// - Parameters:
    ///   - flushFirst: Whether to flush pending auto-saves before loading (true on note switch)
    ///   - previousNoteId: The ID of the note being switched away from (nil on first load)
    ///   - previousSdId: The SD ID of the previous note (nil on first load)
    private func loadNote(flushFirst: Bool = false, previousNoteId: String? = nil, previousSdId: String? = nil) {
        guard storageManager.activeDirectory != nil else {
            isLoading = false
            yjsStateBase64 = nil
            return
        }

        isLoading = true
        errorMessage = nil

        Task { @MainActor in
            #if DEBUG
            let tTotal = CFAbsoluteTimeGetCurrent()
            #endif

            // Flush pending auto-saves from previous note if needed.
            // Waits for JS flushComplete signal rather than a fixed 50ms sleep.
            // On first load (onAppear), flushFirst is false so this is skipped.
            if flushFirst, let webView = editorWebView {
                #if DEBUG
                let tFlush = CFAbsoluteTimeGetCurrent()
                #endif
                await NoteEditorBridge.shared.flushPendingChanges(webView: webView)
                #if DEBUG
                let flushMs = (CFAbsoluteTimeGetCurrent() - tFlush) * 1000
                NSLog("[NoteLoad] flush=%.1fms", flushMs)
                #endif
            }

            // Save DB snapshot and close the previous note AFTER flush completes.
            // The flush may trigger auto-save which updates the JSContext doc.
            // We save the snapshot while the Y.Doc is still open, then close it.
            if let prevId = previousNoteId, let prevSdId = previousSdId {
                Task { await NoteDataBridge.shared.saveSnapshotAndUpdateMetadata(noteId: prevId, sdId: prevSdId) }
                Task { await NoteDataBridge.shared.closeNote(noteId: prevId) }
            }

            do {
                let noteBridge = NoteDataBridge.shared

                if !noteBridge.isInitialized {
                    try await noteBridge.initialize()
                }

                let state = try await noteBridge.loadNoteStateForEditor(noteId: note.id, sdId: note.sdId)

                // Load saved scroll position before showing TipTapWebView so it's ready for the loaded handler.
                NoteScrollPositionManager.shared.loadIfNeeded()
                initialScrollOffset = NoteScrollPositionManager.shared.getState(noteId: note.id)?.scrollTop ?? 0

                yjsStateBase64 = state
                isLoading = false

                #if DEBUG
                let totalMs = (CFAbsoluteTimeGetCurrent() - tTotal) * 1000
                NSLog("[NoteLoad] note %@: loadTotal=%.1fms (see CRDTManager breakdown above)",
                      note.id, totalMs)
                #endif

                // Build breadcrumb path
                buildBreadcrumbPath()
            } catch CRDTError.filesDownloading {
                // Files are still being downloaded from iCloud. Wait (showing progress after 1s),
                // then retry loading automatically once downloads complete.
                cloudDownloadTask = Task { @MainActor in
                    await handleCloudDownload()
                }
            } catch {
                print("[NoteEditorView] Error loading note: \(error)")
                errorMessage = "Could not load note"
                isLoading = false
            }
        }
    }

    /// Handles the case where iCloud files are still downloading when a note is opened.
    /// Waits 1 second silently, then shows a progress UI if still waiting.
    /// Retries loading the note automatically once all files are available.
    @MainActor
    private func handleCloudDownload() async {
        // Wait 1 second before showing any iCloud-specific UI
        try? await Task.sleep(nanoseconds: 1_000_000_000)

        guard !Task.isCancelled else { return }

        guard let sdURL = storageManager.getDirectory(id: note.sdId)?.url else {
            print("[NoteEditorView] handleCloudDownload: SD not found for \(note.sdId)")
            errorMessage = "Could not load note"
            isLoading = false
            return
        }

        // Compute logs dir using the same sharded path structure as CRDTManager.getNoteDirectory
        let noteId = note.id
        let firstChar = String(noteId.prefix(1)).lowercased()
        let secondChar = String(noteId.dropFirst().prefix(1)).lowercased()
        let noteDir = sdURL
            .appendingPathComponent("notes")
            .appendingPathComponent(firstChar)
            .appendingPathComponent(secondChar)
            .appendingPathComponent(noteId)
        let logsDir = noteDir.appendingPathComponent("logs")

        // Fast path: files finished within the 1s window — just retry immediately
        let pendingNow = iCloudFileHelper.pendingDownloadCount(in: logsDir)
        if pendingNow == 0 {
            await retryLoadNote()
            return
        }

        // Show iCloud progress UI
        isWaitingForCloudDownload = true
        cloudDownloadPendingCount = pendingNow

        let waiter = CloudDownloadWaiter()
        let completed = await waiter.wait(directory: logsDir) { count in
            guard !Task.isCancelled else { return }
            cloudDownloadPendingCount = count
        }

        guard !Task.isCancelled else { return }

        isWaitingForCloudDownload = false

        if !completed {
            print("[NoteEditorView] handleCloudDownload: timed out waiting for iCloud downloads")
            errorMessage = "Could not load note"
            isLoading = false
            return
        }

        await retryLoadNote()
    }

    /// Retry loading the note after iCloud files have become available.
    @MainActor
    private func retryLoadNote() async {
        do {
            let state = try await NoteDataBridge.shared.loadNoteStateForEditor(noteId: note.id, sdId: note.sdId)
            NoteScrollPositionManager.shared.loadIfNeeded()
            initialScrollOffset = NoteScrollPositionManager.shared.getState(noteId: note.id)?.scrollTop ?? 0
            yjsStateBase64 = state
            isLoading = false
            buildBreadcrumbPath()
        } catch {
            print("[NoteEditorView] Error loading note after iCloud wait: \(error)")
            errorMessage = "Could not load note"
            isLoading = false
        }
    }

    private func handleSyncNotification(_ notification: Notification) {
        guard let syncedNoteId = notification.userInfo?["noteId"] as? String,
              syncedNoteId == note.id else {
            return
        }

    }

    /// Refresh the display title from the database
    /// Called when .notesDidChange notification is received
    private func refreshDisplayTitle() {
        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else { return }

        do {
            if let updatedRecord = try dbManager.fetchNote(id: note.id) {
                if updatedRecord.title != displayTitle {
                    print("[NoteEditorView] Updating displayTitle: '\(displayTitle)' -> '\(updatedRecord.title)'")
                    displayTitle = updatedRecord.title
                }
            }
        } catch {
            print("[NoteEditorView] Error refreshing display title: \(error)")
        }
    }

    /// Refresh the display pinned state from the database
    /// Called when .notesDidChange notification is received
    private func refreshDisplayIsPinned() {
        let dbManager = DatabaseManager.shared
        guard dbManager.isInitialized else { return }

        do {
            if let updatedRecord = try dbManager.fetchNote(id: note.id) {
                if updatedRecord.pinned != displayIsPinned {
                    print("[NoteEditorView] Updating displayIsPinned: \(displayIsPinned) -> \(updatedRecord.pinned)")
                    displayIsPinned = updatedRecord.pinned
                }
            }
        } catch {
            print("[NoteEditorView] Error refreshing display pinned state: \(error)")
        }
    }

    /// Toggle the pinned state of the current note
    private func togglePin() {
        // Optimistic UI update
        displayIsPinned.toggle()

        Task {
            do {
                try await NoteDataBridge.shared.togglePinNote(noteId: note.id, sdId: note.sdId)
                print("[NoteEditorView] Pin toggled for note \(note.id)")
            } catch {
                // Revert optimistic update on failure
                await MainActor.run {
                    displayIsPinned.toggle()
                }
                print("[NoteEditorView] Error toggling pin: \(error)")
            }
        }
    }

    // MARK: - Move to Folder

    private func moveNote(toFolder targetFolderId: String?) {
        Task { @MainActor in
            do {
                if !NoteDataBridge.shared.isInitialized {
                    try await NoteDataBridge.shared.initialize()
                }

                try await NoteDataBridge.shared.moveNoteToFolder(
                    noteId: note.id,
                    sdId: note.sdId,
                    folderId: targetFolderId
                )

                // Update local folder tracking so breadcrumb rebuilds correctly
                currentFolderId = targetFolderId

                // Determine destination name for toast
                let destinationName: String
                if let folderId = targetFolderId,
                   let folder = availableFolders.first(where: { $0.id == folderId }) {
                    destinationName = folder.name
                } else {
                    destinationName = "All Notes and Tasks"
                }

                // Rebuild breadcrumb with new folder
                buildBreadcrumbPath()

                // Notify other views
                NotificationCenter.default.post(name: .notesDidChange, object: nil)

                // Show success toast
                moveSuccessDestination = destinationName
                withAnimation {
                    showingMoveSuccessToast = true
                }
                Task {
                    try? await Task.sleep(nanoseconds: 2_500_000_000)
                    withAnimation {
                        showingMoveSuccessToast = false
                    }
                }

                print("[NoteEditorView] Moved note \(note.id) to folder: \(targetFolderId ?? "All Notes")")
            } catch {
                print("[NoteEditorView] Error moving note: \(error)")
                errorMessage = "Could not move note"
            }
        }
    }

    /// Build breadcrumb path showing SD name and folder hierarchy
    private func buildBreadcrumbPath() {
        Task { @MainActor in
            // Get SD name
            guard let sd = storageManager.getDirectory(id: note.sdId) else {
                breadcrumbPath = ""
                return
            }

            var components: [String] = []

            // Add SD name (icon will be added in UI)
            components.append(sd.name)

            // Add folder path if note is in a folder.
            // Use currentFolderId (updated after moves) rather than note.folderId
            // (which is immutable on the let note: Note).
            if let folderId = currentFolderId {
                let dbManager = DatabaseManager.shared
                guard dbManager.isInitialized else {
                    breadcrumbPath = components.joined(separator: " › ")
                    return
                }

                // Walk up the folder tree to build the path
                var path: [String] = []
                var currentId: String? = folderId

                while let id = currentId {
                    guard let folder = try? dbManager.fetchFolder(id: id) else { break }
                    path.insert(folder.name, at: 0)
                    currentId = folder.parentId
                }

                if !path.isEmpty {
                    components.append(path.joined(separator: " › "))
                }
            }

            breadcrumbPath = components.joined(separator: " › ")
        }
    }

    /// Handle adding a comment on the current selection
    private func handleAddComment() {
        guard let webView = editorWebView else {
            print("[NoteEditorView] handleAddComment: no webView")
            return
        }

        // Ask the editor for the current selection
        let js = "NoteCoveEditor.getSelectionForComment()"
        webView.evaluateJavaScript(js) { result, error in
            if let error = error {
                print("[NoteEditorView] handleAddComment: JS error: \(error)")
                return
            }

            guard let dict = result as? [String: Any],
                  let from = dict["from"] as? Int,
                  let to = dict["to"] as? Int,
                  let text = dict["text"] as? String else {
                print("[NoteEditorView] handleAddComment: invalid selection result: \(String(describing: result))")
                return
            }

            // Check if there's a selection
            if from == to {
                print("[NoteEditorView] handleAddComment: no selection")
                return
            }

            print("[NoteEditorView] handleAddComment: selection from \(from) to \(to), text: \(text)")

            // Store the selection and show input sheet
            pendingCommentSelection = (from: from, to: to, text: text)
            commentComposer.clear()
            showCommentInput = true
        }
    }

    private func submitComment() async {
        guard let selection = pendingCommentSelection else {
            NSLog("[NoteEditorView] submitComment: pendingCommentSelection is nil — aborting")
            return
        }
        guard let webView = editorWebView else {
            NSLog("[NoteEditorView] submitComment: editorWebView is nil — aborting")
            return
        }

        guard let contentJson = await commentComposer.contentJson() else {
            NSLog("[NoteEditorView] submitComment: composer is empty — aborting")
            return
        }

        let noteBridge = NoteDataBridge.shared
        let profileId = ProfileID.shared.id

        // Encode positions as simple byte arrays (matching desktop)
        var fromBytes = UInt32(selection.from)
        let anchorStartData = Data(bytes: &fromBytes, count: MemoryLayout<UInt32>.size)
        var toBytes = UInt32(selection.to)
        let anchorEndData = Data(bytes: &toBytes, count: MemoryLayout<UInt32>.size)

        let threadInput = CommentThreadInput(
            noteId: note.id,
            anchorStartBase64: anchorStartData.base64EncodedString(),
            anchorEndBase64: anchorEndData.base64EncodedString(),
            originalText: selection.text,
            authorId: profileId,
            authorName: "You",
            authorHandle: "@me",
            content: "",
            contentJson: contentJson
        )

        do {
            let threadId = try await noteBridge.addCommentThread(noteId: note.id, thread: threadInput, sdId: note.sdId)
            print("[NoteEditorView] submitComment: created thread \(threadId)")

            // Write-through: insert into DB cache
            let now = Date()
            let record = CommentThreadRecord(
                id: threadId,
                noteId: note.id,
                anchorStart: anchorStartData,
                anchorEnd: anchorEndData,
                originalText: selection.text,
                authorId: profileId,
                authorName: "You",
                authorHandle: "@me",
                content: "",
                contentJson: contentJson,
                created: Int64(now.timeIntervalSince1970 * 1000),
                modified: Int64(now.timeIntervalSince1970 * 1000),
                resolved: false,
                resolvedBy: nil,
                resolvedAt: nil
            )
            try? DatabaseManager.shared.upsertCommentThread(record)

            // Apply the comment mark to the selection
            let applyJs = "NoteCoveEditor.applyCommentMark('\(threadId)', \(selection.from), \(selection.to))"
            webView.evaluateJavaScript(applyJs) { _, error in
                if let error = error {
                    print("[NoteEditorView] submitComment: failed to apply mark: \(error)")
                } else {
                    print("[NoteEditorView] submitComment: applied comment mark")
                }
            }

            // Clean up and show comment panel
            showCommentInput = false
            pendingCommentSelection = nil
            commentComposer.clear()
            selectedCommentThreadId = threadId
            showCommentPanel = true
        } catch {
            print("[NoteEditorView] submitComment: failed to create thread: \(error)")
        }
    }
}

// MARK: - Helper Views
// PlaceholderEditorView, EditorFormattingToolbar, and CommentInputSheet
// are in NoteEditorHelperViews.swift
// TipTapWebView is in TipTapWebView.swift
// ReadOnlyNoteWebView is in ReadOnlyNoteWebView.swift

#Preview {
    NavigationStack {
        NoteEditorView(note: Note(
            id: "preview",
            sdId: "preview-sd",
            title: "Sample Note",
            preview: "This is a sample note for preview purposes.",
            folderId: nil,
            createdAt: Date(),
            modifiedAt: Date(),
            isPinned: false
        ))
    }
}

private extension URL {
    /// Returns the preferred MIME type for the URL's file extension, or `application/octet-stream`.
    var mimeType: String {
        if let typeIdentifier = try? resourceValues(forKeys: [.typeIdentifierKey]).typeIdentifier,
           let utType = UTType(typeIdentifier),
           let mimeType = utType.preferredMIMEType {
            return mimeType
        }
        // Fallback: use the path extension
        if let utType = UTType(filenameExtension: pathExtension), let mimeType = utType.preferredMIMEType {
            return mimeType
        }
        return "application/octet-stream"
    }
}
