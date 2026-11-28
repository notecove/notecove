import XCTest
@testable import NoteCove

final class SwipeDismissInterceptorTests: XCTestCase {
    private func makePresentationController() -> UIPresentationController {
        UIPresentationController(presentedViewController: UIViewController(), presenting: nil)
    }

    func testCoordinatorInvokesDidAttemptToDismissClosure() {
        var attempted = false
        let coordinator = SwipeDismissInterceptor.Coordinator(didAttemptToDismiss: { attempted = true })

        coordinator.presentationControllerDidAttemptToDismiss(makePresentationController())

        XCTAssertTrue(attempted)
    }

    // Swipe-to-dismiss itself (the real interactive-dismiss gesture driving
    // `presentationControllerDidAttemptToDismiss`) is not exercised end-to-end by an
    // automated UI test — see the comment on CommentReplyDiscardConfirmationUITests
    // explaining why XCUITest can't drive UIKit's interactive-dismiss gesture state
    // machine. Covered manually instead.
    //
    // The multi-level `.parent`-walk inside `presentedAncestor(of:)` specifically (as
    // opposed to the single-level "is this controller itself presented?" check below)
    // also isn't unit-testable: confirmed experimentally that `UIViewController`'s own
    // `presentingViewController` getter already walks the `.parent` chain internally, so
    // any controller built with public `addChild(_:)` under a presented-and-stubbed
    // ancestor reports a non-nil `presentingViewController` on itself directly — there is
    // no way, via public API, to get `.parent` set without `presentingViewController`
    // also already resolving on the same object, which collapses the multi-level case
    // being tested for into the single-level one. `presentedAncestor(of:)`'s own walk only
    // matters for SwipeDismissInterceptor's embedded `UIViewControllerRepresentable`
    // wrapper specifically, whose containment is established by SwiftUI/UIKit bridging
    // machinery, not `addChild(_:)` — not reproducible from a unit test host.

    func testPresentedAncestorReturnsNilWhenNothingIsPresented() {
        let orphan = UIViewController()
        XCTAssertNil(SwipeDismissInterceptor.presentedAncestor(of: orphan))
    }

    /// Stands in for a real modally-presented view controller: `presentingViewController`
    /// is normally set by UIKit only via an actual `present(_:animated:)`, which doesn't
    /// reliably attach in this unit-test host (no real window scene). Overriding it here
    /// exercises the "controller itself is already presented" branch without one.
    private final class StubPresentedViewController: UIViewController {
        private let stubPresentingViewController: UIViewController?

        init(presentingViewController: UIViewController?) {
            self.stubPresentingViewController = presentingViewController
            super.init(nibName: nil, bundle: nil)
        }

        required init?(coder: NSCoder) {
            fatalError("not used")
        }

        override var presentingViewController: UIViewController? { stubPresentingViewController }
    }

    func testPresentedAncestorReturnsTheControllerItselfWhenAlreadyPresented() {
        let presenter = UIViewController()
        let presented = StubPresentedViewController(presentingViewController: presenter)

        XCTAssertTrue(SwipeDismissInterceptor.presentedAncestor(of: presented) === presented)
    }
}
