import XCTest
@testable import NoteCoveWidget

/// WCAG 2.2 AA: widget text on the navy gradient needs 4.5:1 (1.4.3); the teal accent glyphs need 3:1 (1.4.11).
final class WidgetPaletteTests: XCTestCase {
    private typealias RGB = (r: Double, g: Double, b: Double)

    private func luminance(_ c: RGB) -> Double {
        func lin(_ v: Double) -> Double { v <= 0.03928 ? v / 12.92 : pow((v + 0.055) / 1.055, 2.4) }
        return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b)
    }

    private func ratio(_ a: RGB, _ b: RGB) -> Double {
        let (l1, l2) = (luminance(a), luminance(b))
        return (max(l1, l2) + 0.05) / (min(l1, l2) + 0.05)
    }

    private func blend(_ fg: RGB, alpha: Double, over bg: RGB) -> RGB {
        (fg.r * alpha + bg.r * (1 - alpha), fg.g * alpha + bg.g * (1 - alpha), fg.b * alpha + bg.b * (1 - alpha))
    }

    private let white: RGB = (1, 1, 1)

    /// Both gradient stops, plus the lighter "row" fill (white @ 10%) smart-folder rows draw over them.
    private var backgrounds: [(String, RGB)] {
        let stops: [(String, RGB)] = [("navy", WidgetPalette.navyRGB), ("navy2", WidgetPalette.navy2RGB)]
        return stops + stops.map { ("\($0.0)+row", blend(white, alpha: 0.10, over: $0.1)) }
    }

    func testTextOpacitiesMeetAAOnWidgetBackground() {
        let opacities = [
            ("primary", WidgetPalette.primaryTextOpacity),
            ("secondary", WidgetPalette.secondaryTextOpacity),
            ("subdued", WidgetPalette.subduedTextOpacity),
        ]
        for (name, opacity) in opacities {
            for (bgName, bg) in backgrounds {
                let text = blend(white, alpha: opacity, over: bg)
                let r = ratio(text, bg)
                XCTAssertGreaterThanOrEqual(r, 4.5, "\(name) text on \(bgName): \(r)")
            }
        }
    }

    func testSubduedIsTheLowestTextOpacity() {
        XCTAssertLessThanOrEqual(WidgetPalette.subduedTextOpacity, WidgetPalette.secondaryTextOpacity)
        XCTAssertLessThanOrEqual(WidgetPalette.secondaryTextOpacity, WidgetPalette.primaryTextOpacity)
    }

    func testTealAccentMeetsNonTextContrast() {
        for (bgName, bg) in backgrounds {
            let r = ratio(WidgetPalette.tealRGB, bg)
            XCTAssertGreaterThanOrEqual(r, 3.0, "teal on \(bgName): \(r)")
        }
    }
}
