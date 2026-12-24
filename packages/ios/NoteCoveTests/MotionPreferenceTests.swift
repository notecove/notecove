import SwiftUI
import XCTest

@testable import NoteCove

/// WCAG 2.3.3 / Reduce Motion: animations must be dropped when the user asks for reduced motion.
final class MotionPreferenceTests: XCTestCase {
    func testAnimationIsKeptWhenReduceMotionIsOff() {
        XCTAssertNotNil(MotionPreference.animation(.spring(duration: 0.3), reduceMotion: false))
        XCTAssertNotNil(MotionPreference.animation(reduceMotion: false), "default animation is kept")
    }

    func testAnimationIsDroppedWhenReduceMotionIsOn() {
        XCTAssertNil(MotionPreference.animation(.spring(duration: 0.3), reduceMotion: true))
        XCTAssertNil(MotionPreference.animation(reduceMotion: true))
    }

    func testWithMotionAwareAnimationAlwaysRunsBody() {
        var ran = false
        withMotionAwareAnimation { ran = true }
        XCTAssertTrue(ran)
    }
}
