import Cocoa
import SwiftUI

/// Principal class for the NoteCove macOS Share Extension.
/// Hosts the SwiftUI ShareView inside an NSViewController.
@objc(ShareViewController)
class ShareViewController: NSViewController {

    private var hostingView: NSView?

    override func loadView() {
        view = NSView(frame: NSRect(x: 0, y: 0, width: 400, height: 360))
    }

    override func viewDidLoad() {
        super.viewDidLoad()

        let items = extensionContext?.inputItems ?? []
        Task { @MainActor [weak self] in
            guard let self else { return }
            struct SendableItems: @unchecked Sendable { let value: [NSExtensionItem] }
            let wrapped = SendableItems(value: (items as? [NSExtensionItem]) ?? [])
            let content = await ShareContentParser.parse(extensionItems: wrapped.value)
            self.presentShareView(content: content)
        }
    }

    @MainActor
    private func presentShareView(content: SharedContent) {
        let shareView = ShareView(
            content: content,
            onSave: { [weak self] pendingShare in
                self?.save(pendingShare: pendingShare)
            },
            onCancel: { [weak self] in
                self?.cancel()
            }
        )
        let hosting = NSHostingController(rootView: shareView)
        addChild(hosting)
        hosting.view.frame = view.bounds
        hosting.view.autoresizingMask = [.width, .height]
        view.addSubview(hosting.view)
        hostingView = hosting.view
    }

    private func save(pendingShare: PendingShare) {
        do {
            try MacPendingShareWriter.write(pendingShare: pendingShare)
            // Open main app via URL scheme
            if let url = URL(string: "notecove://incoming-share") {
                NSWorkspace.shared.open(url)
            }
            // Brief delay so user sees the confirmation, then complete
            DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) { [weak self] in
                self?.extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
            }
        } catch {
            NSLog("[MacShareExtension] Failed to write pending share: %@", error.localizedDescription)
            extensionContext?.completeRequest(returningItems: nil, completionHandler: nil)
        }
    }

    private func cancel() {
        let error = NSError(domain: "io.notecove", code: NSUserCancelledError, userInfo: nil)
        extensionContext?.cancelRequest(withError: error)
    }
}
