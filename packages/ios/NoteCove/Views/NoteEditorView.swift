import SwiftUI
import WebKit
import PhotosUI

/// Note viewer/editor using WKWebView with TipTap
struct NoteEditorView: View {
    let note: Note
    let startInEditMode: Bool
    let pendingHeadingId: String?  // Heading to scroll to after loading
    @Binding var isMaximized: Bool  // Editor maximize state
    let onNoteLinkClicked: ((String, String?) -> Void)?  // Called when an inter-note link is clicked (noteId, headingId?)
    @State private var yjsStateBase64: String?
    @State private var isLoading = true
    @State private var isEditing = false
    @State private var isSaving = false
    @State private var errorMessage: String?
    @State private var editorWebView: WKWebView?
    @State private var showingImagePicker = false
    @State private var selectedPhoto: PhotosPickerItem?
    @State private var showSyncIndicator = false
    @State private var isEditorReady = false
    @State private var displayTitle: String  // Reactive title that updates from database
    @State private var showCommentPanel = false
    @State private var selectedCommentThreadId: String?
    @State private var showCommentInput = false
    @State private var pendingCommentSelection: (from: Int, to: Int, text: String)?
    @State private var commentInputText = ""
    @State private var showingDeleteConfirmation = false
    @State private var breadcrumbPath: String = ""  // Breadcrumb path for navigation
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
    @Environment(\.dismiss) private var dismiss

    @ObservedObject private var storageManager = StorageDirectoryManager.shared
    @AppStorage("bodyFontFamily") private var bodyFontFamily: BodyFontFamily = .system

    init(
        note: Note,
        startInEditMode: Bool = false,
        pendingHeadingId: String? = nil,
        isMaximized: Binding<Bool> = .constant(false),
        onNoteLinkClicked: ((String, String?) -> Void)? = nil
    ) {
        self.note = note
        self.startInEditMode = startInEditMode
        self.pendingHeadingId = pendingHeadingId
        self._isMaximized = isMaximized
        self.onNoteLinkClicked = onNoteLinkClicked
        self._displayTitle = State(initialValue: note.title)
        self._displayIsPinned = State(initialValue: note.isPinned)
        self._isNewNoteMode = State(initialValue: startInEditMode)
    }

    var body: some View {
        VStack(spacing: 0) {
            if isLoading {
                ProgressView("Loading note...")
                    .frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if let error = errorMessage {
                VStack(spacing: 16) {
                    Image(systemName: "exclamationmark.triangle")
                        .font(.largeTitle)
                        .foregroundStyle(.secondary)
                    Text(error)
                        .foregroundStyle(.secondary)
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
                            }, onOpenEmojiPicker: {
                                showingEmojiPicker = true
                            }, onAddComment: {
                                handleAddComment()
                            })
                        }

                        makeTipTapWebView()
                    }

                    // Sync indicator
                    if showSyncIndicator {
                        HStack(spacing: 4) {
                            Image(systemName: "arrow.triangle.2.circlepath")
                                .font(.caption)
                            Text("Synced")
                                .font(.caption)
                        }
                        .padding(.horizontal, 8)
                        .padding(.vertical, 4)
                        .background(Color.green.opacity(0.8))
                        .foregroundColor(.white)
                        .cornerRadius(4)
                        .padding(8)
                        .transition(.opacity)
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
                                .foregroundStyle(.secondary)

                            Text(breadcrumbPath)
                                .font(.caption)
                                .foregroundStyle(.secondary)
                        }
                        .lineLimit(1)
                    }
                }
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

                Button(action: { togglePin() }) {
                    Label(displayIsPinned ? "Unpin" : "Pin", systemImage: displayIsPinned ? "pin.fill" : "pin")
                }

                Button(action: { showCommentPanel = true }) {
                    Label("Comments", systemImage: "bubble.left.and.text.bubble.right")
                }

                // Maximize/Restore button
                Button(action: { isMaximized.toggle() }) {
                    Label(
                        isMaximized ? "Restore" : "Maximize",
                        systemImage: isMaximized ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right"
                    )
                }

                Menu {
                    Button(action: {}) {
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
        }
        .onChange(of: note.id) { oldNoteId, _ in
            // Capture state before resetting. note.id is already the NEW note;
            // oldNoteId (from onChange parameter) is the note we're leaving.
            let needsFlush = isEditorReady && editorWebView != nil
            // Both notes are in the same SD (list view context), so note.sdId is correct
            // for the old note as well. But use activeDirectory for robustness.
            let oldSdId = storageManager.activeDirectory?.id ?? note.sdId
            // Don't close the old note here — loadNote handles save → close → load
            // AFTER the flush completes (flush triggers auto-save to the JSContext doc).
            NoteEditorBridge.shared.unregisterEditor()
            isEditorReady = false
            isEditing = false
            displayTitle = note.title  // Update display title for new note
            loadNote(flushFirst: needsFlush, previousNoteId: oldNoteId, previousSdId: oldSdId)
        }
        .onDisappear {
            // Flush pending changes and close note when view disappears
            if let webView = editorWebView {
                webView.evaluateJavaScript("NoteCoveEditor.flushPendingChanges()") { _, _ in }
            }

            // Save snapshot AND extract metadata while note is still open in JS
            // This avoids the expensive reload that syncChangedNotes would require
            CRDTManager.shared.saveSnapshotAndUpdateMetadata(noteId: note.id, sdId: note.sdId)

            CRDTManager.shared.closeNote(noteId: note.id)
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
        .sheet(isPresented: $showCommentPanel) {
            CommentPanelView(noteId: note.id, sdId: note.sdId)
        }
        .sheet(isPresented: $showCommentInput) {
            CommentInputSheet(
                selectedText: pendingCommentSelection?.text ?? "",
                commentText: $commentInputText,
                onSubmit: { submitComment() },
                onCancel: {
                    showCommentInput = false
                    pendingCommentSelection = nil
                    commentInputText = ""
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
            pendingHeadingId: pendingHeadingId
        )
    }

    private func handleContentChanged(_ noteId: String, _ json: Any) {
        if isEditing {
            print("[NoteEditorView] Content changed for \(noteId)")
        }
    }

    private func handleEditorReady() {
        print("[NoteEditorView] Editor ready (editable: \(isEditing))")
        isEditorReady = true
        editorWebView?.evaluateJavaScript("NoteCoveEditor.setEditable(\(isEditing))") { _, _ in }
        if let webView = editorWebView {
            NoteEditorBridge.shared.registerEditor(webView: webView, noteId: note.id)
        }

        // Load emoji data from bundled files and pass to JavaScript
        loadAndInjectEmojis()
    }

    private func handleEditorError(_ error: String) {
        print("[NoteEditorView] Editor error: \(error)")
        errorMessage = error
    }

    private func handleNoteLinkClickedLocal(_ linkedNoteId: String, _ headingId: String?) {
        print("[NoteEditorView] Inter-note link clicked: \(linkedNoteId), heading: \(headingId ?? "nil")")
        onNoteLinkClicked?(linkedNoteId, headingId)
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
        _Concurrency.Task { @MainActor in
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
            // Exiting edit mode - save and switch to read-only
            if let webView = editorWebView {
                // Flush any pending changes
                webView.evaluateJavaScript("NoteCoveEditor.flushPendingChanges()") { _, _ in
                    // Set to read-only
                    webView.evaluateJavaScript("NoteCoveEditor.setEditable(false)") { _, _ in }
                }
            }
            isEditing = false

            // Update metadata now that user finished editing (note is still in JS memory, so this is fast)
            CRDTManager.shared.saveSnapshotAndUpdateMetadata(noteId: note.id, sdId: note.sdId)
        } else {
            // Entering edit mode
            isEditing = true
            if let webView = editorWebView {
                webView.evaluateJavaScript("NoteCoveEditor.setEditable(true)") { _, _ in }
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
        _Concurrency.Task { @MainActor in
            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                // Soft delete the note
                try await crdtManager.deleteNote(noteId: note.id, sdId: note.sdId)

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

        _Concurrency.Task { @MainActor in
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
                CRDTManager.shared.saveSnapshotAndUpdateMetadata(noteId: prevId, sdId: prevSdId)
                CRDTManager.shared.closeNote(noteId: prevId)
            }

            do {
                let crdtManager = CRDTManager.shared

                if !crdtManager.isInitialized {
                    try crdtManager.initialize()
                }

                let state = try await crdtManager.loadNoteStateForEditor(noteId: note.id, sdId: note.sdId)
                yjsStateBase64 = state
                isLoading = false

                #if DEBUG
                let totalMs = (CFAbsoluteTimeGetCurrent() - tTotal) * 1000
                NSLog("[NoteLoad] note %@: loadTotal=%.1fms (see CRDTManager breakdown above)",
                      note.id, totalMs)
                #endif

                // Build breadcrumb path
                buildBreadcrumbPath()
            } catch {
                print("[NoteEditorView] Error loading note: \(error)")
                errorMessage = "Could not load note"
                isLoading = false
            }
        }
    }

    private func handleSyncNotification(_ notification: Notification) {
        guard let syncedNoteId = notification.userInfo?["noteId"] as? String,
              syncedNoteId == note.id else {
            return
        }

        // Show sync indicator briefly (update is pushed via NoteEditorBridge)
        withAnimation {
            showSyncIndicator = true
        }

        DispatchQueue.main.asyncAfter(deadline: .now() + 2) {
            withAnimation {
                showSyncIndicator = false
            }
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

        _Concurrency.Task {
            do {
                try await CRDTManager.shared.togglePinNote(noteId: note.id, sdId: note.sdId)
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

    /// Build breadcrumb path showing SD name and folder hierarchy
    private func buildBreadcrumbPath() {
        _Concurrency.Task { @MainActor in
            // Get SD name
            guard let sd = storageManager.getDirectory(id: note.sdId) else {
                breadcrumbPath = ""
                return
            }

            var components: [String] = []

            // Add SD name (icon will be added in UI)
            components.append(sd.name)

            // Add folder path if note is in a folder
            if let folderId = note.folderId {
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
            commentInputText = ""
            showCommentInput = true
        }
    }

    private func submitComment() {
        guard let selection = pendingCommentSelection,
              let webView = editorWebView else {
            return
        }

        let content = commentInputText.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !content.isEmpty else { return }

        let crdtManager = CRDTManager.shared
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
            content: content
        )

        do {
            let threadId = try crdtManager.addCommentThread(noteId: note.id, thread: threadInput)
            print("[NoteEditorView] submitComment: created thread \(threadId)")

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
            commentInputText = ""
            selectedCommentThreadId = threadId
            showCommentPanel = true
        } catch {
            print("[NoteEditorView] submitComment: failed to create thread: \(error)")
        }
    }
}

/// Placeholder view until TipTap WebView is implemented
struct PlaceholderEditorView: View {
    let note: Note

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(note.title)
                    .font(.largeTitle)
                    .fontWeight(.bold)

                Text(note.preview)
                    .font(.body)

                Divider()

                Text("Note content will be rendered here using TipTap WebView")
                    .font(.callout)
                    .foregroundStyle(.secondary)
                    .italic()

                Spacer()
            }
            .padding()
            .frame(maxWidth: .infinity, alignment: .leading)
        }
    }
}

/// Read-only WKWebView wrapper for displaying note HTML content
struct ReadOnlyNoteWebView: UIViewRepresentable {
    let htmlContent: String
    let noteTitle: String

    func makeUIView(context: Context) -> WKWebView {
        let configuration = WKWebViewConfiguration()

        // Disable JavaScript for read-only view (security)
        configuration.defaultWebpagePreferences.allowsContentJavaScript = false

        // Register the image scheme handler for loading images from storage directory
        configuration.setURLSchemeHandler(ImageSchemeHandler.shared, forURLScheme: ImageSchemeHandler.scheme)

        let webView = WKWebView(frame: .zero, configuration: configuration)
        webView.navigationDelegate = context.coordinator
        webView.isOpaque = false
        webView.backgroundColor = .systemBackground
        webView.scrollView.backgroundColor = .systemBackground

        return webView
    }

    func updateUIView(_ webView: WKWebView, context: Context) {
        let styledHTML = wrapWithStyles(htmlContent)
        webView.loadHTMLString(styledHTML, baseURL: nil)
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(self)
    }

    /// Wrap HTML content with CSS styles for proper rendering
    private func wrapWithStyles(_ content: String) -> String {
        """
        <!DOCTYPE html>
        <html>
        <head>
            <meta charset="UTF-8">
            <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
            <meta http-equiv="Content-Security-Policy" content="default-src 'self' 'unsafe-inline'; img-src 'self' notecove: data: blob:;">
            <style>
                :root {
                    color-scheme: light dark;
                }
                * {
                    box-sizing: border-box;
                }
                body {
                    font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
                    font-size: 16px;
                    line-height: 1.6;
                    color: var(--text-color, #1a1a1a);
                    background-color: var(--bg-color, #ffffff);
                    padding: 16px;
                    margin: 0;
                    -webkit-text-size-adjust: 100%;
                }
                @media (prefers-color-scheme: dark) {
                    body {
                        --text-color: #f0f0f0;
                        --bg-color: #1c1c1e;
                        --code-bg: #2c2c2e;
                        --blockquote-border: #48484a;
                        --link-color: #0a84ff;
                        --task-border: #48484a;
                    }
                }
                @media (prefers-color-scheme: light) {
                    body {
                        --text-color: #1a1a1a;
                        --bg-color: #ffffff;
                        --code-bg: #f5f5f5;
                        --blockquote-border: #e0e0e0;
                        --link-color: #007aff;
                        --task-border: #e0e0e0;
                    }
                }
                h1 { font-size: 2em; margin: 0.67em 0; font-weight: 700; }
                h2 { font-size: 1.5em; margin: 0.75em 0; font-weight: 600; }
                h3 { font-size: 1.17em; margin: 0.83em 0; font-weight: 600; }
                h4, h5, h6 { font-size: 1em; margin: 1em 0; font-weight: 600; }
                p { margin: 0 0 0.5em 0; }
                p:last-child { margin-bottom: 0; }
                a { color: var(--link-color); text-decoration: none; }
                strong { font-weight: 600; }
                em { font-style: italic; }
                code {
                    font-family: 'SF Mono', Menlo, Monaco, monospace;
                    font-size: 0.9em;
                    background-color: var(--code-bg);
                    padding: 0.2em 0.4em;
                    border-radius: 4px;
                }
                pre {
                    background-color: var(--code-bg);
                    padding: 12px 16px;
                    border-radius: 8px;
                    overflow-x: auto;
                    margin: 1em 0;
                }
                pre code {
                    background: none;
                    padding: 0;
                    font-size: 0.85em;
                }
                blockquote {
                    margin: 1em 0;
                    padding: 0.5em 0 0.5em 1em;
                    border-left: 4px solid var(--blockquote-border);
                    color: inherit;
                    opacity: 0.9;
                }
                ul, ol {
                    margin: 1em 0;
                    padding-left: 1.5em;
                }
                li { margin: 0.25em 0; }
                .task-list {
                    margin: 1em 0;
                }
                .task-item {
                    margin: 0.5em 0;
                    line-height: 1.6;
                }
                .task-checkbox {
                    display: inline-block;
                    width: 18px;
                    height: 18px;
                    border: 2px solid var(--task-border);
                    border-radius: 4px;
                    margin-right: 8px;
                    vertical-align: middle;
                    text-align: center;
                    font-size: 12px;
                    font-weight: bold;
                    color: white;
                    box-sizing: border-box;
                    line-height: 14px;
                }
                .task-content {
                    display: inline;
                    vertical-align: middle;
                }
                .task-content p {
                    display: inline;
                    margin: 0;
                }
                .task-checkbox-unchecked {
                    background-color: transparent;
                }
                .task-checkbox-checked {
                    background-color: #34c759;
                    border-color: #34c759;
                }
                .task-checkbox-checked::after {
                    content: '✓';
                }
                .task-checkbox-nope {
                    background-color: #ff3b30;
                    border-color: #ff3b30;
                }
                .task-checkbox-nope::after {
                    content: '✗';
                }
                .task-content.completed {
                    text-decoration: line-through;
                    opacity: 0.7;
                }
                hr {
                    border: none;
                    border-top: 1px solid var(--blockquote-border);
                    margin: 2em 0;
                }
                img {
                    max-width: 100%;
                    height: auto;
                    border-radius: 8px;
                }
                figure.notecove-image {
                    margin: 1em 0;
                    padding: 0;
                }
                figure.notecove-image img {
                    display: block;
                    max-width: 100%;
                    height: auto;
                    border-radius: 8px;
                }
                figure.notecove-image figcaption {
                    font-size: 0.85em;
                    color: inherit;
                    opacity: 0.7;
                    text-align: center;
                    margin-top: 0.5em;
                }
                table {
                    border-collapse: collapse;
                    width: 100%;
                    margin: 1em 0;
                }
                th, td {
                    border: 1px solid var(--blockquote-border);
                    padding: 8px 12px;
                    text-align: left;
                }
                th {
                    background-color: var(--code-bg);
                    font-weight: 600;
                }
                s, strike { text-decoration: line-through; }
                u { text-decoration: underline; }
                mark {
                    background-color: #fff3b0;
                    padding: 0.1em 0.2em;
                    border-radius: 2px;
                }
                @media (prefers-color-scheme: dark) {
                    mark { background-color: #665c00; color: #fff; }
                }
                sup { vertical-align: super; font-size: 0.8em; }
                sub { vertical-align: sub; font-size: 0.8em; }
            </style>
        </head>
        <body>
            \(content)
        </body>
        </html>
        """
    }

    class Coordinator: NSObject, WKNavigationDelegate {
        let parent: ReadOnlyNoteWebView

        init(_ parent: ReadOnlyNoteWebView) {
            self.parent = parent
        }

        @MainActor
        func webView(_ webView: WKWebView, decidePolicyFor navigationAction: WKNavigationAction, decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void) {
            // Allow initial load, but open external links in Safari
            if navigationAction.navigationType == .linkActivated, let url = navigationAction.request.url {
                UIApplication.shared.open(url)
                decisionHandler(.cancel)
                return
            }
            decisionHandler(.allow)
        }
    }
}

/// WKWebView wrapper for TipTap editor
struct TipTapWebView: UIViewRepresentable {
    let noteId: String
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
    let pendingHeadingId: String?  // Heading to scroll to after loading

    init(
        noteId: String,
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
        pendingHeadingId: String? = nil
    ) {
        self.noteId = noteId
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
        self.pendingHeadingId = pendingHeadingId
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
           var htmlContent = try? String(contentsOf: htmlURL, encoding: .utf8),
           let jsContent = try? String(contentsOf: jsURL, encoding: .utf8) {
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
                    // Scroll to top after content loads to prevent partial scroll
                    // Use a small delay to ensure any async rendering/scrolling has completed
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.1) { [weak self] in
                        self?.webView?.scrollView.setContentOffset(.zero, animated: false)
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

            case "requestNoteTitle":
                // Look up note title and send back to JS
                guard let noteId = body["noteId"] as? String else {
                    print("[TipTapWebView] requestNoteTitle: missing noteId")
                    return
                }
                handleNoteTitleRequest(noteId: noteId)

            case "searchNotesForLink":
                // JS wants to search notes for autocomplete
                let query = body["query"] as? String ?? ""
                print("[TipTapWebView] Searching notes for link: '\(query)'")
                handleSearchNotesForLink(query: query)

            case "searchHeadingsForLink":
                // JS wants to get headings from a specific note
                guard let noteId = body["noteId"] as? String else {
                    print("[TipTapWebView] searchHeadingsForLink: missing noteId")
                    return
                }
                let sameNote = body["sameNote"] as? Bool ?? false
                print("[TipTapWebView] Searching headings for note: '\(noteId)', sameNote: \(sameNote)")
                handleSearchHeadingsForLink(noteId: noteId, sameNote: sameNote)

            case "getHeadingsForLinkSelection":
                // JS selected a note and wants to check if it has headings for heading mode
                guard let noteId = body["noteId"] as? String else {
                    print("[TipTapWebView] getHeadingsForLinkSelection: missing noteId")
                    return
                }
                handleGetHeadingsForLinkSelection(noteId: noteId)

            case "searchNotesForAutocomplete":
                // Promise-based note search for autocomplete
                guard let requestId = body["requestId"] as? String else {
                    print("[TipTapWebView] searchNotesForAutocomplete: missing requestId")
                    return
                }
                let query = body["query"] as? String ?? ""
                handleSearchNotesForAutocomplete(query: query, requestId: requestId)

            case "getHeadingsForNote":
                // Promise-based heading fetch for autocomplete
                guard let noteId = body["noteId"] as? String,
                      let requestId = body["requestId"] as? String else {
                    print("[TipTapWebView] getHeadingsForNote: missing noteId or requestId")
                    return
                }
                handleGetHeadingsForNote(noteId: noteId, requestId: requestId)

            case "requestHeadingText":
                // JS wants to look up a heading's text for display in a link
                guard let noteId = body["noteId"] as? String,
                      let headingId = body["headingId"] as? String else {
                    print("[TipTapWebView] requestHeadingText: missing noteId or headingId")
                    return
                }
                handleHeadingTextRequest(noteId: noteId, headingId: headingId)

            case "fetchOEmbed":
                // JS wants to fetch oEmbed data for a URL
                guard let url = body["url"] as? String,
                      let requestId = body["requestId"] as? String else {
                    print("[TipTapWebView] fetchOEmbed: missing url or requestId")
                    return
                }
                handleFetchOEmbed(url: url, requestId: requestId)

            case "fetchChipMetadata":
                // JS wants to fetch title and favicon for a chip link
                guard let url = body["url"] as? String,
                      let requestId = body["requestId"] as? String else {
                    print("[TipTapWebView] fetchChipMetadata: missing url or requestId")
                    return
                }
                handleFetchChipMetadata(url: url, requestId: requestId)

            case "openUrl":
                // JS wants to open a URL in browser
                guard let urlString = body["url"] as? String,
                      let url = URL(string: urlString) else {
                    print("[TipTapWebView] openUrl: invalid URL")
                    return
                }
                UIApplication.shared.open(url)

            case "commentClicked":
                // JS reports a comment highlight was clicked
                guard let threadId = body["threadId"] as? String else {
                    print("[TipTapWebView] commentClicked: missing threadId")
                    return
                }
                print("[TipTapWebView] Comment clicked: \(threadId)")
                parent.onCommentClicked?(threadId)

            case "showDatePicker":
                // JS wants to show native date picker
                let dateString = body["date"] as? String
                let requestId = body["requestId"] as? String ?? ""
                print("[TipTapWebView] showDatePicker requested with date: \(dateString ?? "nil"), requestId: \(requestId)")
                handleShowDatePicker(dateString: dateString, requestId: requestId)

            case "getMentionUsers":
                // JS wants to get mention user suggestions
                let query = body["query"] as? String ?? ""
                let requestId = body["requestId"] as? String ?? ""
                print("[TipTapWebView] getMentionUsers requested with query: '\(query)', requestId: \(requestId)")
                handleGetMentionUsers(query: query, requestId: requestId)

            case "showMentionPopover":
                // JS wants to show mention popover
                let profileId = body["profileId"] as? String ?? ""
                let handle = body["handle"] as? String ?? ""
                let displayName = body["displayName"] as? String ?? ""
                print("[TipTapWebView] showMentionPopover requested for @\(handle) (\(displayName))")
                parent.onShowMentionPopover?(profileId, handle, displayName)

            default:
                print("[TipTapWebView] Unknown action: \(action)")
            }
        }

        private func loadContent() {
            guard !hasLoadedContent else { return }

            // Prefer Yjs state if available, otherwise use HTML
            if let yjsState = parent.yjsStateBase64, !yjsState.isEmpty {
                callJS("NoteCoveEditor.loadFromYjs('\(parent.noteId)', '\(yjsState)', \(parent.isNewNote))")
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
                callJS("NoteCoveEditor.newDocument('\(parent.noteId)')")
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

            do {
                // Save as co-located attachment with base32 ID
                let (attachmentId, sdId) = try MediaStorage.shared.saveMediaData(
                    imageData,
                    itemType: "note",
                    itemId: parent.noteId,
                    originalFilename: "pasted.\(ext)",
                    mimeType: mimeType
                )

                // Construct imageId in new format: notes_{noteId}_{attachmentId}
                let imageId = "notes_\(parent.noteId)_\(attachmentId)"
                print("[TipTapWebView] Pasted image saved: imageId=\(imageId), sdId=\(sdId)")

                // Insert the image into the editor
                let js = "NoteCoveEditor.insertNotecoveImage('\(imageId)', '\(sdId)')"
                callJS(js)
            } catch {
                print("[TipTapWebView] Failed to save pasted image: \(error)")
            }
        }

        private func handleDroppedImage(base64: String, mimeType: String, filename: String) {
            // Decode base64 to Data
            guard let imageData = Data(base64Encoded: base64) else {
                print("[TipTapWebView] Failed to decode base64 dropped image data")
                return
            }

            print("[TipTapWebView] Saving dropped image: \(imageData.count) bytes, mimeType=\(mimeType), filename=\(filename)")

            do {
                // Save as co-located attachment with base32 ID
                let (attachmentId, sdId) = try MediaStorage.shared.saveMediaData(
                    imageData,
                    itemType: "note",
                    itemId: parent.noteId,
                    originalFilename: filename,
                    mimeType: mimeType
                )

                // Construct imageId in new format: notes_{noteId}_{attachmentId}
                let imageId = "notes_\(parent.noteId)_\(attachmentId)"
                print("[TipTapWebView] Dropped image saved: imageId=\(imageId), sdId=\(sdId)")

                // Insert the image into the editor
                let js = "NoteCoveEditor.insertNotecoveImage('\(imageId)', '\(sdId)')"
                callJS(js)
            } catch {
                print("[TipTapWebView] Failed to save dropped image: \(error)")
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
            _Concurrency.Task {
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
                    let success = try await BackgroundSyncService.shared.syncNote(
                        noteId: noteId,
                        sdId: sd.id,
                        sdURL: sd.url
                    )

                    if success {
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

        /// Handle request for heading text (for displaying in links)
        private func handleHeadingTextRequest(noteId: String, headingId: String) {
            do {
                // Get headings from CRDT document
                let headings = try CRDTManager.shared.extractHeadings(noteId: noteId)

                // Find the specific heading
                if let heading = headings.first(where: { $0.id == headingId }) {
                    // Escape the text for JavaScript
                    let escapedText = heading.text
                        .replacingOccurrences(of: "\\", with: "\\\\")
                        .replacingOccurrences(of: "'", with: "\\'")
                        .replacingOccurrences(of: "\n", with: "\\n")
                    callJS("NoteCoveEditor.setHeadingText('\(noteId)', '\(headingId)', '\(escapedText)')")
                } else {
                    // Heading not found - send null
                    callJS("NoteCoveEditor.setHeadingText('\(noteId)', '\(headingId)', null)")
                }
            } catch {
                print("[TipTapWebView] Error looking up heading text: \(error)")
                // Send null on error
                callJS("NoteCoveEditor.setHeadingText('\(noteId)', '\(headingId)', null)")
            }
        }

        /// Handle request to get headings for link selection (to enter heading mode or insert directly)
        private func handleGetHeadingsForLinkSelection(noteId: String) {
            do {
                // Get headings from CRDT document
                let headings = try CRDTManager.shared.extractHeadings(noteId: noteId)

                // Convert to JS array format
                var headingsJSON: [[String: Any]] = []
                for heading in headings {
                    headingsJSON.append([
                        "id": heading.id,
                        "text": heading.text,
                        "level": heading.level
                    ])
                }

                // Serialize and send to JS
                if let jsonData = try? JSONSerialization.data(withJSONObject: headingsJSON),
                   let jsonString = String(data: jsonData, encoding: .utf8) {
                    callJS("NoteCoveEditor.setHeadingSuggestions(\(jsonString))")
                } else {
                    // On serialization error, send empty array (will insert note link directly)
                    callJS("NoteCoveEditor.setHeadingSuggestions([])")
                }
            } catch {
                print("[TipTapWebView] Error getting headings for link selection: \(error)")
                // On error, send empty array (will insert note link directly)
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

        /// Handle promise-based heading fetch for autocomplete
        private func handleGetHeadingsForNote(noteId: String, requestId: String) {
            do {
                // Get headings from CRDT document
                let headings = try CRDTManager.shared.extractHeadings(noteId: noteId)

                // Convert to JS array format
                var headingsJSON: [[String: Any]] = []
                for heading in headings {
                    headingsJSON.append([
                        "id": heading.id,
                        "text": heading.text,
                        "level": heading.level
                    ])
                }

                // Resolve the promise with results
                if let jsonData = try? JSONSerialization.data(withJSONObject: headingsJSON),
                   let jsonString = String(data: jsonData, encoding: .utf8) {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', \(jsonString))")
                } else {
                    callJS("NoteCoveEditor.resolveSwiftRequest('\(requestId)', [])")
                }
            } catch {
                print("[TipTapWebView] Error getting headings for note: \(error)")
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
            _Concurrency.Task {
                do {
                    try CRDTManager.shared.saveNoteUpdate(noteId: noteId, updateBase64: updateBase64)
                    print("[TipTapWebView] Auto-save CRDT completed for note \(noteId)")
                } catch {
                    print("[TipTapWebView] Auto-save CRDT failed for note \(noteId): \(error)")
                }

                // If title is provided and not "Untitled", update database directly
                // Skip "Untitled" to avoid overwriting real titles with the default placeholder
                if let title = title, title != "Untitled" {
                    let dbManager = DatabaseManager.shared
                    if dbManager.isInitialized {
                        do {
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
                        } catch {
                            print("[TipTapWebView] Error updating title: \(error)")
                        }
                    }
                } else if title == nil {
                    // Sync to database - this is for UI list update
                    // Use fromLocalAutoSave: true so we don't skip due to race condition protection
                    await BackgroundSyncService.shared.syncChangedNotes([noteId], fromLocalAutoSave: true)
                    print("[TipTapWebView] Auto-save DB sync completed for note \(noteId)")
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

        private func handleSearchHeadingsForLink(noteId: String, sameNote: Bool) {
            // Extract headings from the note's Yjs document
            // For now, we'll use a simple approach: parse the note's content for headings

            do {
                // Get headings from CRDT document
                let headings = try CRDTManager.shared.extractHeadings(noteId: noteId)

                // Get note title if needed
                var noteTitle = ""
                if !sameNote {
                    let dbManager = DatabaseManager.shared
                    if dbManager.isInitialized,
                       let noteRecord = try dbManager.fetchNote(id: noteId) {
                        noteTitle = noteRecord.title
                    }
                }

                // Convert to JS format
                var results: [[String: Any]] = []

                // If not same note, add "Entire Note" option first
                if !sameNote {
                    results.append([
                        "type": "entireNote",
                        "id": noteId,
                        "noteTitle": noteTitle
                    ])
                }

                // Add headings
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

                // Send results to JS
                if let jsonData = try? JSONSerialization.data(withJSONObject: results),
                   let jsonString = String(data: jsonData, encoding: .utf8) {
                    callJS("NoteCoveEditor.setHeadingSuggestions(\(jsonString))")
                } else {
                    callJS("NoteCoveEditor.setHeadingSuggestions([])")
                }
            } catch {
                print("[TipTapWebView] Error extracting headings: \(error)")
                // If we can't get headings, at least return the entire note option
                if !sameNote {
                    let dbManager = DatabaseManager.shared
                    var noteTitle = ""
                    if dbManager.isInitialized,
                       let noteRecord = try? dbManager.fetchNote(id: noteId) {
                        noteTitle = noteRecord.title
                    }
                    let result = [[
                        "type": "entireNote",
                        "id": noteId,
                        "noteTitle": noteTitle
                    ]]
                    if let jsonData = try? JSONSerialization.data(withJSONObject: result),
                       let jsonString = String(data: jsonData, encoding: .utf8) {
                        callJS("NoteCoveEditor.setHeadingSuggestions(\(jsonString))")
                    }
                } else {
                    callJS("NoteCoveEditor.setHeadingSuggestions([])")
                }
            }
        }

        private func handleFetchOEmbed(url: String, requestId: String) {
            _Concurrency.Task {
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
            _Concurrency.Task {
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
    }

    // MARK: - Editor Commands (for toolbar integration)

    static func toggleBold(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleBold()", completionHandler: nil)
    }

    static func toggleItalic(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleItalic()", completionHandler: nil)
    }

    static func toggleUnderline(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleUnderline()", completionHandler: nil)
    }

    static func toggleStrike(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleStrike()", completionHandler: nil)
    }

    static func toggleCode(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleCode()", completionHandler: nil)
    }

    static func toggleBulletList(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleBulletList()", completionHandler: nil)
    }

    static func toggleOrderedList(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleOrderedList()", completionHandler: nil)
    }

    static func toggleTaskList(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleTaskList()", completionHandler: nil)
    }

    static func toggleBlockquote(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleBlockquote()", completionHandler: nil)
    }

    static func toggleCodeBlock(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleCodeBlock()", completionHandler: nil)
    }

    static func setHeading(level: Int, in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.toggleHeading(\(level))", completionHandler: nil)
    }

    static func setParagraph(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.setParagraph()", completionHandler: nil)
    }

    static func undo(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.undo()", completionHandler: nil)
    }

    static func redo(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.redo()", completionHandler: nil)
    }

    // MARK: - Table Commands

    static func insertTable(in webView: WKWebView?, rows: Int = 3, cols: Int = 3) {
        webView?.evaluateJavaScript("NoteCoveEditor.insertTable(\(rows), \(cols))", completionHandler: nil)
    }

    static func addRowBefore(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.addRowBefore()", completionHandler: nil)
    }

    static func addRowAfter(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.addRowAfter()", completionHandler: nil)
    }

    static func addColumnBefore(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.addColumnBefore()", completionHandler: nil)
    }

    static func addColumnAfter(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.addColumnAfter()", completionHandler: nil)
    }

    static func deleteRow(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.deleteRow()", completionHandler: nil)
    }

    static func deleteColumn(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.deleteColumn()", completionHandler: nil)
    }

    static func deleteTable(in webView: WKWebView?) {
        webView?.evaluateJavaScript("NoteCoveEditor.deleteTable()", completionHandler: nil)
    }
}

/// Formatting toolbar for the TipTap editor
struct EditorFormattingToolbar: View {
    let webView: WKWebView?
    var onInsertImage: (() -> Void)?
    var onOpenEmojiPicker: (() -> Void)?
    var onAddComment: (() -> Void)?
    @State private var showingHeadingPicker = false
    @State private var showingListPicker = false

    var body: some View {
        ScrollView(.horizontal, showsIndicators: false) {
            HStack(spacing: 4) {
                // Undo/Redo
                Group {
                    toolbarButton(icon: "arrow.uturn.backward", action: { TipTapWebView.undo(in: webView) })
                    toolbarButton(icon: "arrow.uturn.forward", action: { TipTapWebView.redo(in: webView) })
                }

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Text formatting
                Group {
                    toolbarButton(icon: "bold", action: { TipTapWebView.toggleBold(in: webView) })
                    toolbarButton(icon: "italic", action: { TipTapWebView.toggleItalic(in: webView) })
                    toolbarButton(icon: "underline", action: { TipTapWebView.toggleUnderline(in: webView) })
                    toolbarButton(icon: "strikethrough", action: { TipTapWebView.toggleStrike(in: webView) })
                }

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Headings
                Menu {
                    Button("Paragraph") { TipTapWebView.setParagraph(in: webView) }
                    Button("Heading 1") { TipTapWebView.setHeading(level: 1, in: webView) }
                    Button("Heading 2") { TipTapWebView.setHeading(level: 2, in: webView) }
                    Button("Heading 3") { TipTapWebView.setHeading(level: 3, in: webView) }
                } label: {
                    Image(systemName: "textformat.size")
                        .frame(width: 32, height: 32)
                }

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Lists
                Group {
                    toolbarButton(icon: "list.bullet", action: { TipTapWebView.toggleBulletList(in: webView) })
                    toolbarButton(icon: "list.number", action: { TipTapWebView.toggleOrderedList(in: webView) })
                    toolbarButton(icon: "checklist", action: { TipTapWebView.toggleTaskList(in: webView) })
                }

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Block formatting
                Group {
                    toolbarButton(icon: "text.quote", action: { TipTapWebView.toggleBlockquote(in: webView) })
                    toolbarButton(icon: "chevron.left.forwardslash.chevron.right", action: { TipTapWebView.toggleCodeBlock(in: webView) })
                }

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Table
                Menu {
                    Button("Insert Table") { TipTapWebView.insertTable(in: webView) }
                    Divider()
                    Button("Add Row Above") { TipTapWebView.addRowBefore(in: webView) }
                    Button("Add Row Below") { TipTapWebView.addRowAfter(in: webView) }
                    Button("Add Column Before") { TipTapWebView.addColumnBefore(in: webView) }
                    Button("Add Column After") { TipTapWebView.addColumnAfter(in: webView) }
                    Divider()
                    Button("Delete Row", role: .destructive) { TipTapWebView.deleteRow(in: webView) }
                    Button("Delete Column", role: .destructive) { TipTapWebView.deleteColumn(in: webView) }
                    Button("Delete Table", role: .destructive) { TipTapWebView.deleteTable(in: webView) }
                } label: {
                    Image(systemName: "tablecells")
                        .frame(width: 32, height: 32)
                }

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Image
                toolbarButton(icon: "photo", action: { onInsertImage?() })

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Emoji
                toolbarButton(icon: "face.smiling", action: { onOpenEmojiPicker?() })

                Divider()
                    .frame(height: 24)
                    .padding(.horizontal, 4)

                // Comment
                toolbarButton(icon: "bubble.left", action: { onAddComment?() })
            }
            .padding(.horizontal, 8)
            .padding(.vertical, 6)
        }
        .background(Color(.systemBackground))
        .overlay(
            Rectangle()
                .frame(height: 1)
                .foregroundColor(Color(.separator)),
            alignment: .bottom
        )
    }

    private func toolbarButton(icon: String, action: @escaping () -> Void) -> some View {
        Button(action: action) {
            Image(systemName: icon)
                .font(.system(size: 16, weight: .regular))
                .frame(width: 32, height: 32)
        }
        .buttonStyle(.plain)
        .foregroundStyle(.primary)
    }
}

/// Sheet for entering comment text
struct CommentInputSheet: View {
    let selectedText: String
    @Binding var commentText: String
    let onSubmit: () -> Void
    let onCancel: () -> Void

    @FocusState private var isTextFieldFocused: Bool

    var body: some View {
        NavigationStack {
            VStack(alignment: .leading, spacing: 16) {
                // Selected text quote
                if !selectedText.isEmpty {
                    HStack(spacing: 8) {
                        Rectangle()
                            .fill(Color.accentColor)
                            .frame(width: 3)

                        Text(selectedText)
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                            .lineLimit(3)
                    }
                    .padding(.vertical, 8)
                }

                // Comment input
                TextField("Add your comment...", text: $commentText, axis: .vertical)
                    .textFieldStyle(.roundedBorder)
                    .lineLimit(3...8)
                    .focused($isTextFieldFocused)

                Spacer()
            }
            .padding()
            .navigationTitle("Add Comment")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") {
                        onCancel()
                    }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Add") {
                        onSubmit()
                    }
                    .disabled(commentText.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
                }
            }
            .onAppear {
                isTextFieldFocused = true
            }
        }
        .presentationDetents([.medium])
    }
}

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
