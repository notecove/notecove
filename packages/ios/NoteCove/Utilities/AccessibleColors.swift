import SwiftUI
import UIKit

/// Text colours that meet WCAG 2.2 AA (4.5:1) on the app's light and dark backgrounds.
///
/// The system `.secondary` / `.tertiary` label colours fall below 4.5:1 for small text, so any
/// de-emphasised TEXT should use these instead. Each colour resolves per appearance and per
/// "Increase Contrast" setting.
enum AccessibleColors {
    /// De-emphasised text (captions, subtitles, placeholders).
    static let secondaryUI = dynamic(
        light: 0x5F5F63, dark: 0xAEAEB2, lightIncreased: 0x48484A, darkIncreased: 0xD1D1D6)

    /// Even quieter text (timestamps, hints). Still >= 4.5:1.
    static let tertiaryUI = dynamic(
        light: 0x6A6A6E, dark: 0xA0A0A5, lightIncreased: 0x545456, darkIncreased: 0xC7C7CC)

    /// Brand teal for tinted text/controls (e.g. the Share extension's Save button). The raw brand
    /// teal (#2EBB91) is only ~2.4:1 on white, so light mode uses a darker shade.
    static let brandTealUI = dynamic(
        light: 0x006B54, dark: 0x4DD1AD, lightIncreased: 0x00523F, darkIncreased: 0x7FE0C3)

    private static func dynamic(light: UInt32, dark: UInt32, lightIncreased: UInt32, darkIncreased: UInt32) -> UIColor {
        UIColor { traits in
            let increased = traits.accessibilityContrast == .high
            switch (traits.userInterfaceStyle == .dark, increased) {
            case (false, false): return UIColor(hex: light)
            case (false, true): return UIColor(hex: lightIncreased)
            case (true, false): return UIColor(hex: dark)
            case (true, true): return UIColor(hex: darkIncreased)
            }
        }
    }
}

extension UIColor {
    convenience init(hex: UInt32) {
        self.init(
            red: CGFloat((hex >> 16) & 0xFF) / 255,
            green: CGFloat((hex >> 8) & 0xFF) / 255,
            blue: CGFloat(hex & 0xFF) / 255,
            alpha: 1)
    }
}

extension Color {
    static let ncSecondary = Color(uiColor: AccessibleColors.secondaryUI)
    static let ncTertiary = Color(uiColor: AccessibleColors.tertiaryUI)
    static let ncBrandTeal = Color(uiColor: AccessibleColors.brandTealUI)
}

extension ShapeStyle where Self == Color {
    static var ncSecondary: Color { Color.ncSecondary }
    static var ncTertiary: Color { Color.ncTertiary }
}
