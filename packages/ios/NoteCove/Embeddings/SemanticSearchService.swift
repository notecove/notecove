import Foundation
import Accelerate

struct SemanticSearchResult {
    let noteId: String
    let similarity: Float
}

/// Brute-force cosine-similarity semantic search over all indexed note embeddings.
/// Embeddings are L2-normalised, so cosine similarity = dot product.
actor SemanticSearchService {

    static let shared = SemanticSearchService(embedder: EmbeddingService())

    private let embedder: EmbedderProtocol

    init(embedder: EmbedderProtocol) {
        self.embedder = embedder
    }

    /// Embed `query` and rank all indexed notes by cosine similarity.
    /// Returns results sorted descending by similarity, capped at `limit`.
    /// Returns empty array when semantic search is disabled.
    func search(
        query: String,
        folderId: String? = nil,
        sdId: String? = nil,
        limit: Int = 20
    ) async throws -> [SemanticSearchResult] {
        guard (try? await DatabaseManager.shared.isSemanticSearchEnabled()) ?? true else { return [] }

        let queryVector = try await embedder.embed(query)
        let rows = try await DatabaseManager.shared.fetchEmbeddingsForSearch(folderId: folderId, sdId: sdId)

        guard !rows.isEmpty else { return [] }

        let dim = EmbeddingService.embeddingDimensions

        // Score each row using Accelerate dot product (embeddings are already L2-normalised)
        var scored: [(noteId: String, similarity: Float)] = []
        scored.reserveCapacity(rows.count)

        for row in rows {
            let stored = row.floatVector()
            guard stored.count == dim else { continue }

            var dot: Float = 0
            vDSP_dotpr(queryVector, 1, stored, 1, &dot, vDSP_Length(dim))
            scored.append((noteId: row.noteId, similarity: dot))
        }

        // Deduplicate: keep the best section score per note
        var bestByNote: [String: Float] = [:]
        for item in scored {
            if (bestByNote[item.noteId] ?? -Float.infinity) < item.similarity {
                bestByNote[item.noteId] = item.similarity
            }
        }

        let results = bestByNote
            .map { SemanticSearchResult(noteId: $0.key, similarity: $0.value) }
            .sorted { $0.similarity > $1.similarity }
            .prefix(limit)

        return Array(results)
    }
}
