import Foundation
import CryptoKit

/// Protocol so EmbeddingIndexer can be tested with a mock.
protocol EmbedderProtocol: Sendable {
    func embed(_ text: String) async throws -> [Float]
}

extension EmbeddingService: EmbedderProtocol {}

// MARK: -

/// Indexes note content into note_section_embeddings, mirroring the desktop logic.
/// Sections are split on heading boundaries (#, ##, etc.). Sections whose content
/// hash hasn't changed are skipped (idempotent).
actor EmbeddingIndexer {

    static let shared = EmbeddingIndexer(embedder: EmbeddingService())

    private let embedder: EmbedderProtocol

    init(embedder: EmbedderProtocol) {
        self.embedder = embedder
    }

    // MARK: - Public API

    /// Index a single note, skipping sections whose content hash is unchanged.
    /// No-op if semantic search is disabled.
    func indexNote(id noteId: String, sdId: String, content: String) async throws {
        guard (try? await DatabaseManager.shared.isSemanticSearchEnabled()) ?? true else { return }
        guard !content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else { return }

        let sections = chunkIntoSections(content)
        for section in sections {
            try await indexSection(section, noteId: noteId, sdId: sdId)
        }
    }

    /// Index all notes that have no rows in note_section_embeddings.
    /// Called at app open as a background sweep.
    func indexMissingNotes() async throws {
        guard (try? await DatabaseManager.shared.isSemanticSearchEnabled()) ?? true else { return }

        let unindexed = try await DatabaseManager.shared.fetchNotesWithoutEmbeddings()
        for note in unindexed {
            let content = note.contentText
            guard !content.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty else {
                continue
            }
            do {
                try await indexNote(id: note.id, sdId: note.sdId, content: content)
            } catch {
                // Log and continue — don't abort the whole sweep on one failure
                print("[EmbeddingIndexer] Failed to index \(note.id): \(error)")
            }
        }
    }

    // MARK: - Private

    private func indexSection(_ section: NoteSection, noteId: String, sdId: String) async throws {
        let hash = computeContentHash(section.content)
        let embeddingId = "\(noteId)-\(section.sectionIndex)"

        // Skip if same hash already stored
        if let existing = try await DatabaseManager.shared.fetchEmbedding(id: embeddingId),
           existing.contentHash == hash {
            return
        }

        let vector = try await embedder.embed(section.content)
        let record = NoteEmbeddingRecord(
            id: embeddingId,
            noteId: noteId,
            sdId: sdId,
            heading: section.heading,
            headingId: section.headingId,
            sectionIndex: section.sectionIndex,
            contentHash: hash,
            modelVersion: EmbeddingService.modelVersion,
            embedding: NoteEmbeddingRecord.data(from: vector),
            embeddedAt: Int64(Date().timeIntervalSince1970 * 1000)
        )
        try await DatabaseManager.shared.upsertEmbedding(record)
    }

    // MARK: - Section chunking (mirrors desktop chunkIntoSections)

    private struct NoteSection {
        let heading: String?
        let headingId: String?
        let sectionIndex: Int
        let content: String
    }

    private func chunkIntoSections(_ content: String) -> [NoteSection] {
        let trimmed = content.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return [] }

        // Split on lines that start with 1-6 # followed by a space
        let headingPattern = try? NSRegularExpression(pattern: "\\n(?=#{1,6} )")
        let nsContent = trimmed as NSString
        var splitRanges: [NSRange] = []
        headingPattern?.enumerateMatches(in: trimmed, range: NSRange(location: 0, length: nsContent.length)) { match, _, _ in
            if let range = match?.range { splitRanges.append(range) }
        }

        var parts: [String] = []
        var lastStart = 0
        for range in splitRanges {
            let partRange = NSRange(location: lastStart, length: range.location - lastStart)
            parts.append(nsContent.substring(with: partRange))
            lastStart = range.location + 1  // skip the \n
        }
        parts.append(nsContent.substring(from: lastStart))

        var sections: [NoteSection] = []
        for (index, part) in parts.enumerated() {
            let p = part.trimmingCharacters(in: .whitespacesAndNewlines)
            guard !p.isEmpty else { continue }

            let headingRegex = try? NSRegularExpression(pattern: "^#{1,6} (.+)")
            let range = NSRange(p.startIndex..., in: p)
            if let match = headingRegex?.firstMatch(in: p, range: range),
               let headingRange = Range(match.range(at: 1), in: p) {
                let headingText = String(p[headingRange]).trimmingCharacters(in: .whitespaces)
                let headingId = makeHeadingId(headingText)
                sections.append(NoteSection(heading: headingText, headingId: headingId,
                                            sectionIndex: index, content: p))
            } else {
                sections.append(NoteSection(heading: nil, headingId: nil,
                                            sectionIndex: index, content: p))
            }
        }
        return sections
    }

    private func makeHeadingId(_ heading: String) -> String {
        let lowercased = heading.lowercased()
        let allowedChars = CharacterSet.alphanumerics.union(.init(charactersIn: " -"))
        let filtered = lowercased.unicodeScalars.filter { allowedChars.contains($0) }
        let str = String(String.UnicodeScalarView(filtered))
        var result = str.replacingOccurrences(of: "\\s+", with: "-", options: .regularExpression)
        result = result.replacingOccurrences(of: "-+", with: "-", options: .regularExpression)
        result = result.trimmingCharacters(in: CharacterSet(charactersIn: "-"))
        return result
    }

    private func computeContentHash(_ content: String) -> String {
        let data = Data(content.utf8)
        let digest = SHA256.hash(data: data)
        return digest.map { String(format: "%02x", $0) }.joined()
    }
}
