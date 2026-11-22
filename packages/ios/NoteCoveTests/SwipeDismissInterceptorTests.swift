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

    // `presentedAncestor`'s walk through a real modal presentation chain, and
    // swipe-to-dismiss itself, are not exercised end-to-end by an automated UI
    // test — see the comment on CommentReplyDiscardConfirmationUITests
    // explaining why XCUITest can't drive UIKit's interactive-dismiss gesture
    // state machine. Covered manually instead. A bare UIWindow() has no real
    // window scene in this unit-test host, and present(animated:) doesn't
    // reliably attach presentingViewController, so that path isn't unit-tested
    // either.

    func testPresentedAncestorReturnsNilWhenNothingIsPresented() {
        let orphan = UIViewController()
        XCTAssertNil(SwipeDismissInterceptor.presentedAncestor(of: orphan))
    }
}
