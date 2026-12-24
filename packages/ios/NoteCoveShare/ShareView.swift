import SwiftUI
import GRDB

// MARK: - Brand palette (mirrors widget colors)

private let ncNavy = Color(red: 0.10, green: 0.16, blue: 0.28)
private let ncTeal = Color(red: 0.18, green: 0.73, blue: 0.57)

// MARK: - View model

@MainActor
final class ShareViewModel: ObservableObject {
    @Published var title: String
    @Published var selectedSdId: String = ""
    @Published var selectedFolderId: String? = nil
    @Published var storageDirs: [StorageDirRecord] = []
    @Published var folders: [FolderRecord] = []
    @Published var isLoading: Bool = true
    @Published var errorMessage: String? = nil
    @Published var isSaved: Bool = false

    let content: SharedContent

    init(content: SharedContent) {
        self.content = content
        self.title = content.title
        loadData()
    }

    func loadData() {
        do {
            let reader = try ShareDatabaseReader()
            storageDirs = try reader.fetchStorageDirectories()
            if let first = storageDirs.first {
                selectedSdId = first.id
                folders = try reader.fetchFolders(sdId: first.id)
            }
            if storageDirs.isEmpty {
                errorMessage = "Open NoteCove first to set up your storage."
            }
        } catch {
            errorMessage = "Could not load NoteCove data. Open the app first."
        }
        isLoading = false
    }

    func onSdChanged() {
        do {
            let reader = try ShareDatabaseReader()
            folders = (try? reader.fetchFolders(sdId: selectedSdId)) ?? []
            selectedFolderId = nil
        } catch {}
    }
}

// MARK: - ShareView

struct ShareView: View {
    @StateObject private var viewModel: ShareViewModel
    let onSave: (PendingShare, [UIImage]) -> Void
    let onCancel: () -> Void

    init(content: SharedContent, onSave: @escaping (PendingShare, [UIImage]) -> Void, onCancel: @escaping () -> Void) {
        _viewModel = StateObject(wrappedValue: ShareViewModel(content: content))
        self.onSave = onSave
        self.onCancel = onCancel
    }

    var body: some View {
        NavigationStack {
            Group {
                if viewModel.isSaved {
                    savedView
                } else if viewModel.isLoading {
                    ProgressView()
                        .frame(maxWidth: .infinity, maxHeight: .infinity)
                } else if let error = viewModel.errorMessage {
                    errorView(message: error)
                } else {
                    formView
                }
            }
            .navigationTitle(viewModel.isSaved ? "" : "Save to NoteCove")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                if !viewModel.isSaved {
                    ToolbarItem(placement: .cancellationAction) {
                        Button("Cancel", action: onCancel)
                    }
                    ToolbarItem(placement: .confirmationAction) {
                        Button("Save") { performSave() }
                            .disabled(viewModel.selectedSdId.isEmpty || viewModel.isLoading)
                            .tint(.ncBrandTeal)
                    }
                }
            }
        }
    }

    // MARK: - Sub-views

    @ViewBuilder
    private var formView: some View {
        Form {
            Section("Title") {
                TextField("Note title", text: $viewModel.title)
            }

            if viewModel.storageDirs.count > 1 {
                Section("Storage Directory") {
                    Picker("Storage", selection: $viewModel.selectedSdId) {
                        ForEach(viewModel.storageDirs, id: \.id) { sd in
                            Text(sd.name).tag(sd.id)
                        }
                    }
                    .onChange(of: viewModel.selectedSdId) { _, _ in viewModel.onSdChanged() }
                }
            }

            Section("Folder") {
                Picker("Folder", selection: $viewModel.selectedFolderId) {
                    Text("None").tag(String?.none)
                    ForEach(viewModel.folders, id: \.id) { folder in
                        Text(folder.name).tag(Optional(folder.id))
                    }
                }
            }

            if let url = viewModel.content.url {
                Section("URL") {
                    Text(url.absoluteString)
                        .font(.caption)
                        .foregroundStyle(.ncSecondary)
                        .lineLimit(2)
                }
            }

            if let text = viewModel.content.text, !text.isEmpty {
                Section("Content") {
                    Text(text)
                        .font(.caption)
                        .foregroundStyle(.ncSecondary)
                        .lineLimit(3)
                }
            }

            if !viewModel.content.images.isEmpty {
                Section("Images (\(viewModel.content.images.count))") {
                    ScrollView(.horizontal) {
                        HStack(spacing: 8) {
                            ForEach(0..<viewModel.content.images.count, id: \.self) { idx in
                                Image(uiImage: viewModel.content.images[idx])
                                    .resizable()
                                    .scaledToFill()
                                    .frame(width: 60, height: 60)
                                    .clipShape(RoundedRectangle(cornerRadius: 8))
                                    .accessibilityLabel("Image \(idx + 1) of \(viewModel.content.images.count)")
                            }
                        }
                    }
                }
            }
        }
    }

    private var savedView: some View {
        VStack(spacing: 16) {
            Image(systemName: "checkmark.circle.fill")
                .font(.largeTitle)
                .foregroundStyle(Color.ncBrandTeal)
                .accessibilityHidden(true)
            Text("Saved to NoteCove")
                .font(.headline)
                .accessibilityAddTraits(.isHeader)
            Text("Open NoteCove to view your note.")
                .font(.subheadline)
                .foregroundStyle(.ncSecondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .accessibilityElement(children: .combine)
        .onAppear {
            // The sheet is about to dismiss; make sure VoiceOver users hear that the save worked.
            AccessibilityNotification.Announcement("Saved to NoteCove").post()
        }
    }

    private func errorView(message: String) -> some View {
        VStack(spacing: 16) {
            Image(systemName: "exclamationmark.triangle")
                .font(.largeTitle)
                .foregroundStyle(.orange)
                .accessibilityHidden(true)
            Text(message)
                .multilineTextAlignment(.center)
                .foregroundStyle(.ncSecondary)
            Button("Open NoteCove") {
                onCancel()
            }
            .buttonStyle(.bordered)
        }
        .padding()
        .onAppear { AccessibilityNotification.Announcement(message).post() }
    }

    // MARK: - Save

    private func performSave() {
        let pendingShare = PendingShare(
            id: UUID().uuidString,
            title: viewModel.title.isEmpty ? "Untitled" : viewModel.title,
            text: viewModel.content.text,
            urlString: viewModel.content.url?.absoluteString,
            folderId: viewModel.selectedFolderId,
            sdId: viewModel.selectedSdId,
            stagedImageIds: []
        )
        viewModel.isSaved = true
        onSave(pendingShare, viewModel.content.images)
    }
}
