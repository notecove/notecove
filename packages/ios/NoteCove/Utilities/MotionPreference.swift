import SwiftUI
import UIKit

/// Reduce Motion support for animations triggered from code (WCAG 2.3.3, NOTE-3x5).
///
/// Views that animate through `.animation(_:value:)` read `@Environment(\.accessibilityReduceMotion)`.
/// Animations started from model/helper code with `withAnimation` use `withMotionAwareAnimation`,
/// which drops the animation when the user has Reduce Motion enabled.
enum MotionPreference {
    /// The animation to use, or `nil` (no animation) when Reduce Motion is on.
    static func animation(_ animation: Animation? = .default, reduceMotion: Bool) -> Animation? {
        reduceMotion ? nil : animation
    }
}

/// `withAnimation` that honours the system Reduce Motion setting.
@discardableResult
func withMotionAwareAnimation<Result>(
    _ animation: Animation? = .default,
    _ body: () throws -> Result
) rethrows -> Result {
    try withAnimation(
        MotionPreference.animation(animation, reduceMotion: UIAccessibility.isReduceMotionEnabled), body)
}
