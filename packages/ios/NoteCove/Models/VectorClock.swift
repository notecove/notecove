/// Vector clock entry (matches desktop format)
/// Corresponds to the VectorClock interface in packages/shared/src/storage/document-snapshot.ts
struct VectorClockEntry: Codable, Equatable {
    let sequence: Int
    let offset: Int
    let file: String
}
