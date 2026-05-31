import SwiftUI

private let ncTeal = Color(red: 0.18, green: 0.73, blue: 0.57)

@MainActor
final class ShareViewModel: ObservableObject {
    @Published var title: String
    @Published var selectedSdId: String = ""
    @Published var selectedFolderId: String? = nil
    @Published var storageDirs: [MacShareDatabaseReader.StorageDirRow] = []
    @Published var folders: [MacShareDatabaseReader.FolderRow] = []
    @Published var isLoading = true
    @Published var errorMessage: String? = nil
    @Published var isSaved = false

    let content: SharedContent

    init(content: SharedContent) {
        self.content = content
        self.title = content.title
        loadData()
    }

    func loadData() {
        do {
            let reader = try MacShareDatabaseReader()
            storageDirs = try reader.fetchStorageDirs()
            if let first = storageDirs.first {
                selectedSdId = first.id
                folders = try reader.fetchFolders().filter { $0.sdId == first.id }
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
        guard let reader = try? MacShareDatabaseReader(),
              let all = try? reader.fetchFolders()
        else { return }
        folders = all.filter { $0.sdId == selectedSdId }
        selectedFolderId = nil
    }
}

struct ShareView: View {
    @StateObject private var viewModel: ShareViewModel
    let onSave: (PendingShare) -> Void
    let onCancel: () -> Void

    init(content: SharedContent, onSave: @escaping (PendingShare) -> Void, onCancel: @escaping () -> Void) {
        _viewModel = StateObject(wrappedValue: ShareViewModel(content: content))
        self.onSave = onSave
        self.onCancel = onCancel
    }

    var body: some View {
        VStack(spacing: 0) {
            if viewModel.isSaved {
                savedView
            } else if viewModel.isLoading {
                ProgressView().frame(maxWidth: .infinity, maxHeight: .infinity)
            } else if let error = viewModel.errorMessage {
                errorView(message: error)
            } else {
                formView
            }
        }
        .frame(width: 400, height: 360)
    }

    private var formView: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Save to NoteCove")
                .font(.headline)
                .padding(.top, 16)
                .padding(.horizontal)

            Form {
                TextField("Title", text: $viewModel.title)

                if viewModel.storageDirs.count > 1 {
                    Picker("Storage", selection: $viewModel.selectedSdId) {
                        ForEach(viewModel.storageDirs) { sd in
                            Text(sd.name).tag(sd.id)
                        }
                    }
                    .onChange(of: viewModel.selectedSdId) { _, _ in viewModel.onSdChanged() }
                }

                Picker("Folder", selection: $viewModel.selectedFolderId) {
                    Text("None").tag(String?.none)
                    ForEach(viewModel.folders) { folder in
                        Text(folder.name).tag(Optional(folder.id))
                    }
                }

                if let url = viewModel.content.url {
                    LabeledContent("URL") {
                        Text(url.absoluteString)
                            .foregroundStyle(.secondary)
                            .lineLimit(1)
                    }
                }
                if let text = viewModel.content.text, !text.isEmpty {
                    LabeledContent("Content") {
                        Text(text)
                            .foregroundStyle(.secondary)
                            .lineLimit(2)
                    }
                }
            }
            .formStyle(.grouped)

            HStack {
                Button("Cancel", action: onCancel).keyboardShortcut(.escape)
                Spacer()
                Button("Save") { performSave() }
                    .keyboardShortcut(.return)
                    .disabled(viewModel.selectedSdId.isEmpty)
                    .buttonStyle(.borderedProminent)
                    .tint(ncTeal)
            }
            .padding(.horizontal)
            .padding(.bottom, 16)
        }
    }

    private var savedView: some View {
        VStack(spacing: 16) {
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 48))
                .foregroundStyle(ncTeal)
            Text("Saved to NoteCove")
                .font(.headline)
            Text("Open NoteCove to view your note.")
                .foregroundStyle(.secondary)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func errorView(message: String) -> some View {
        VStack(spacing: 12) {
            Image(systemName: "exclamationmark.triangle")
                .font(.largeTitle)
                .foregroundStyle(.orange)
            Text(message)
                .multilineTextAlignment(.center)
                .foregroundStyle(.secondary)
            Button("Cancel", action: onCancel)
        }
        .padding()
        .frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func performSave() {
        let share = PendingShare(
            id: UUID().uuidString,
            title: viewModel.title.isEmpty ? "Untitled" : viewModel.title,
            text: viewModel.content.text,
            urlString: viewModel.content.url?.absoluteString,
            folderId: viewModel.selectedFolderId,
            sdId: viewModel.selectedSdId,
            stagedImageIds: []
        )
        viewModel.isSaved = true
        onSave(share)
    }
}
