import UIKit
import SwiftUI

/// Entry point for the NoteCove Share Extension.
/// Hosts the SwiftUI ShareView via UIHostingController.
@MainActor
@objc(ShareViewController)
class ShareViewController: UIViewController {

    private var hostingController: UIViewController?

    override func viewDidLoad() {
        super.viewDidLoad()

        // Wrap in @unchecked Sendable so the items can cross the Task boundary.
        // These items are only read during parsing and never mutated concurrently.
        struct SendableItems: @unchecked Sendable { let value: [NSExtensionItem] }
        let items = SendableItems(value: (extensionContext?.inputItems as? [NSExtensionItem]) ?? [])
        Task { [weak self, items] in
            let content = await ShareContentParser.parse(extensionItems: items.value)
            await MainActor.run { self?.presentShareView(content: content) }
        }
    }

    // MARK: - Private

    @MainActor
    private func presentShareView(content: SharedContent) {
        let shareView = ShareView(
            content: content,
            onSave: { [weak self] pendingShare, images in
                self?.save(pendingShare: pendingShare, images: images)
            },
            onCancel: { [weak self] in
                self?.cancel()
            }
        )
        let hosting = UIHostingController(rootView: shareView)
        addChild(hosting)
        view.addSubview(hosting.view)
        hosting.view.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            hosting.view.topAnchor.constraint(equalTo: view.topAnchor),
            hosting.view.leadingAnchor.constraint(equalTo: view.leadingAnchor),
            hosting.view.trailingAnchor.constraint(equalTo: view.trailingAnchor),
            hosting.view.bottomAnchor.constraint(equalTo: view.bottomAnchor),
        ])
        hosting.didMove(toParent: self)
        hostingController = hosting
    }

    private func save(pendingShare: PendingShare, images: [UIImage]) {
        do {
            try PendingShareWriter.write(pendingShare: pendingShare, images: images)
            // Show the checkmark for 1.5s, then dismiss.
            // The main app processes the pending share via scenePhase .active or next launch.
            // Do NOT call extensionContext?.open(url) here — it causes the extension to bounce
            // back to the source app with no feedback, and is unreliable when the app isn't running.
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
                self?.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
            }
        } catch {
            NSLog("[ShareExtension] Failed to write pending share: %@", error.localizedDescription)
            extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
        }
    }

    private func cancel() {
        let error = NSError(domain: "io.notecove.share", code: NSUserCancelledError, userInfo: nil)
        extensionContext?.cancelRequest(withError: error)
    }
}
