import SwiftUI

/// Displays task priority as 5 bars of increasing height, matching the desktop app style.
/// Bars filled up to the priority level use the priority color; remaining bars are muted.
struct PriorityIndicator: View {
    let priority: TaskPriority

    private var color: Color {
        switch priority {
        case .highest: return Color(red: 0.937, green: 0.267, blue: 0.267) // #EF4444
        case .high:    return Color(red: 0.976, green: 0.451, blue: 0.086) // #F97316
        case .medium:  return Color(red: 0.984, green: 0.749, blue: 0.141) // #FBBF24
        case .low:     return Color(red: 0.376, green: 0.647, blue: 0.980) // #60A5FA
        case .lowest:  return Color(red: 0.612, green: 0.639, blue: 0.686) // #9CA3AF
        }
    }

    /// Number of bars to fill: priority 1 → 5 filled, priority 5 → 1 filled
    private var filledCount: Int { 6 - priority.rawValue }

    var body: some View {
        HStack(alignment: .bottom, spacing: 1) {
            ForEach(1...5, id: \.self) { level in
                let height = CGFloat(level) / 5.0 * 10.0
                Rectangle()
                    .fill(level <= filledCount ? color : Color(.systemGray4))
                    .frame(width: 3, height: height)
                    .cornerRadius(0.5)
            }
        }
        .accessibilityLabel("Priority \(priority.rawValue) of 5")
    }
}
