import UIKit
import XCTest
@testable import NoteCove

/// WCAG 2.2 AA (1.4.3): de-emphasised text colours must reach 4.5:1 on every background they sit on.
final class AccessibleColorsTests: XCTestCase {
    private func luminance(_ color: UIColor) -> Double {
        var r: CGFloat = 0, g: CGFloat = 0, b: CGFloat = 0, a: CGFloat = 0
        color.getRed(&r, green: &g, blue: &b, alpha: &a)
        func lin(_ c: CGFloat) -> Double {
            let v = Double(c)
            return v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4)
        }
        return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)
    }

    private func ratio(_ a: UIColor, _ b: UIColor) -> Double {
        let (l1, l2) = (luminance(a), luminance(b))
        return (max(l1, l2) + 0.05) / (min(l1, l2) + 0.05)
    }

    private func resolved(_ color: UIColor, dark: Bool, increased: Bool) -> UIColor {
        let traits = UITraitCollection(traitsFrom: [
            UITraitCollection(userInterfaceStyle: dark ? .dark : .light),
            UITraitCollection(accessibilityContrast: increased ? .high : .normal),
        ])
        return color.resolvedColor(with: traits)
    }

    func testTextColoursMeetAAOnAllBackgrounds() {
        let lightBackgrounds = [UIColor.white, UIColor(hex: 0xF2F2F7)]  // systemBackground, systemGroupedBackground
        let darkBackgrounds = [UIColor.black, UIColor(hex: 0x1C1C1E), UIColor(hex: 0x2C2C2E)]
        for (name, color) in [("secondary", AccessibleColors.secondaryUI), ("tertiary", AccessibleColors.tertiaryUI), ("brandTeal", AccessibleColors.brandTealUI)] {
            for increased in [false, true] {
                for bg in lightBackgrounds {
                    let r = ratio(resolved(color, dark: false, increased: increased), bg)
                    XCTAssertGreaterThanOrEqual(r, 4.5, "\(name) light increased=\(increased) on \(bg): \(r)")
                }
                for bg in darkBackgrounds {
                    let r = ratio(resolved(color, dark: true, increased: increased), bg)
                    XCTAssertGreaterThanOrEqual(r, 4.5, "\(name) dark increased=\(increased) on \(bg): \(r)")
                }
            }
        }
    }

    func testIncreasedContrastIsStrongerThanNormal() {
        let normal = ratio(resolved(AccessibleColors.secondaryUI, dark: false, increased: false), .white)
        let increased = ratio(resolved(AccessibleColors.secondaryUI, dark: false, increased: true), .white)
        XCTAssertGreaterThan(increased, normal)
    }
}

/// The app accent colour is used for link and button text, so it must reach 4.5:1 too.
extension AccessibleColorsTests {
    func testAccentColourMeetsAA() throws {
        let accent = try XCTUnwrap(UIColor(named: "AccentColor", in: EmojiRenderer.appBundle, compatibleWith: nil))
        for (dark, backgrounds) in [(false, [UIColor.white, UIColor(hex: 0xF2F2F7)]),
                                    (true, [UIColor.black, UIColor(hex: 0x1C1C1E), UIColor(hex: 0x2C2C2E)])] {
            for increased in [false, true] {
                for bg in backgrounds {
                    let r = ratio(resolved(accent, dark: dark, increased: increased), bg)
                    XCTAssertGreaterThanOrEqual(r, 4.5, "accent dark=\(dark) increased=\(increased) on \(bg): \(r)")
                }
            }
        }
    }
}
