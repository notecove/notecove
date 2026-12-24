import SwiftUI
import UIKit

/// Bridges `UIAdaptivePresentationControllerDelegate` into SwiftUI so a modally
/// presented sheet can intercept a swipe-to-dismiss attempt and run custom logic
/// (e.g. show a confirmation dialog) instead of either dismissing immediately or
/// being silently blocked, which is all `.interactiveDismissDisabled(_:)` can do
/// on its own (GH #79).
struct SwipeDismissInterceptor: UIViewControllerRepresentable {
    var didAttemptToDismiss: () -> Void

    func makeUIViewController(context: Context) -> UIViewController {
        let controller = UIViewController()
        controller.view.backgroundColor = .clear
        // This view is a layout-only bridge with nothing for a screen reader to
        // land on; without this it would otherwise show up as an unlabeled stop.
        controller.view.isAccessibilityElement = false
        return controller
    }

    func updateUIViewController(_ uiViewController: UIViewController, context: Context) {
        context.coordinator.didAttemptToDismiss = didAttemptToDismiss
        // Deferred to the next run loop turn: at the moment SwiftUI calls this,
        // `uiViewController` hasn't necessarily finished being inserted into the
        // presented view controller's hierarchy yet, so `presentedAncestor(of:)`
        // can't find it. By the next turn the hierarchy has settled. Captured
        // weakly since this view controller can be torn down before the
        // dispatched block runs (e.g. the sheet is dismissed by another path).
        DispatchQueue.main.async { [weak uiViewController] in
            guard let uiViewController, let ancestor = Self.presentedAncestor(of: uiViewController) else { return }
            ancestor.isModalInPresentation = true
            // Re-assigning the same delegate on every update is harmless, but
            // guarding it documents that this coordinator is meant to be wired
            // exactly once per presentation, not re-wired on each SwiftUI update.
            if ancestor.presentationController?.delegate !== context.coordinator {
                ancestor.presentationController?.delegate = context.coordinator
            }
        }
    }

    func makeCoordinator() -> Coordinator {
        Coordinator(didAttemptToDismiss: didAttemptToDismiss)
    }

    /// Walks the parent chain to find the view controller that was actually
    /// presented modally (i.e. has a non-nil `presentingViewController`), since
    /// that is the one whose `presentationController` governs swipe-to-dismiss —
    /// not this helper's own tiny, invisible, embedded view controller.
    static func presentedAncestor(of controller: UIViewController) -> UIViewController? {
        var current: UIViewController? = controller
        while let candidate = current {
            if candidate.presentingViewController != nil {
                return candidate
            }
            current = candidate.parent
        }
        return nil
    }

    final class Coordinator: NSObject, UIAdaptivePresentationControllerDelegate {
        var didAttemptToDismiss: () -> Void

        init(didAttemptToDismiss: @escaping () -> Void) {
            self.didAttemptToDismiss = didAttemptToDismiss
        }

        // Only called when `isModalInPresentation` is true (always, here); with
        // it false, `presentationControllerShouldDismiss` would also need
        // implementing, but we never set it false, so that hook is unreachable
        // and intentionally omitted.
        func presentationControllerDidAttemptToDismiss(_ presentationController: UIPresentationController) {
            didAttemptToDismiss()
        }
    }
}
