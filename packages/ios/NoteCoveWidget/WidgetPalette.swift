import SwiftUI

/// Brand palette and text opacities shared by the home-screen widgets.
///
/// Text on the navy gradient must reach WCAG 2.2 AA (4.5:1); `WidgetPaletteTests` enforces this
/// for every opacity below against both gradient stops.
enum WidgetPalette {
    static let navyRGB = (r: 0.10, g: 0.16, b: 0.28)
    static let navy2RGB = (r: 0.13, g: 0.20, b: 0.34)
    static let tealRGB = (r: 0.18, g: 0.73, b: 0.57)

    /// White-text opacities on the navy background.
    static let primaryTextOpacity = 1.0
    static let secondaryTextOpacity = 0.9
    /// Lowest opacity allowed for any text (placeholders, previews).
    static let subduedTextOpacity = 0.7

    static let navy = Color(red: navyRGB.r, green: navyRGB.g, blue: navyRGB.b)
    static let navy2 = Color(red: navy2RGB.r, green: navy2RGB.g, blue: navy2RGB.b)
    static let teal = Color(red: tealRGB.r, green: tealRGB.g, blue: tealRGB.b)

    static var background: some ShapeStyle {
        LinearGradient(colors: [navy, navy2], startPoint: .topLeading, endPoint: .bottomTrailing)
    }
}
