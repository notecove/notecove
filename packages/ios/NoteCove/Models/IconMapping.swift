import Foundation

/// Maps canonical icon IDs (shared across desktop and iOS) to SF Symbol names.
///
/// Icon IDs are stored in the CRDT and must be consistent across platforms.
/// Desktop maps these to Material UI icons; iOS maps them to SF Symbols.
func iconIdToSFSymbol(_ iconId: String?) -> String {
    guard let iconId = iconId else { return "tag" }

    let mapping: [String: String] = [
        "bug": "ladybug",
        "feature": "sparkles",
        "chore": "wrench.and.screwdriver",
        "task": "checklist",
        "question": "questionmark.circle",
        "docs": "book",
        "security": "lock.shield",
        "performance": "gauge.with.needle",
        "config": "gearshape",
    ]

    return mapping[iconId] ?? "tag"
}
