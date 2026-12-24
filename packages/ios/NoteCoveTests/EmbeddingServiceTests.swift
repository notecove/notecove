import XCTest
@testable import NoteCove

/// Tests for EmbeddingService (Core ML MiniLM-L6-v2).
///
/// These tests require the bundled AllMiniLML6V2.mlpackage and vocab.txt to be present.
/// Run scripts/convert_embedding_model.py and add the outputs to the Xcode project first.
final class EmbeddingServiceTests: XCTestCase {

    var service: EmbeddingService!

    override func setUp() async throws {
        service = EmbeddingService()
    }

    // MARK: - Output shape

    func testEmbedReturns384Dimensions() async throws {
        let result = try await service.embed("This is a test sentence.")
        XCTAssertEqual(result.count, 384, "Expected 384-dimensional embedding")
    }

    // MARK: - Value range (L2-normalized vectors lie in [-1, 1])

    func testEmbeddingValuesAreNormalized() async throws {
        let result = try await service.embed("Semantic search is useful.")
        let norm = sqrt(result.reduce(0) { $0 + $1 * $1 })
        XCTAssertEqual(Double(norm), 1.0, accuracy: 0.001, "Embedding should be L2-normalized")
    }

    // MARK: - Determinism

    func testIdenticalInputsProduceIdenticalOutputs() async throws {
        let text = "NoteCove is a note-taking app."
        let first = try await service.embed(text)
        let second = try await service.embed(text)
        XCTAssertEqual(first, second, "Same input must produce identical embedding")
    }

    // MARK: - Semantic similarity

    func testSemanticallySimilarTextsHaveHighCosineSimilarity() async throws {
        let a = try await service.embed("The dog ran across the field.")
        let b = try await service.embed("A canine sprinted through the meadow.")
        let similarity = cosineSimilarity(a, b)
        XCTAssertGreaterThan(similarity, 0.65, "Semantically similar sentences should have high cosine similarity")
    }

    func testSemanticallDifferentTextsHaveLowerSimilarity() async throws {
        let a = try await service.embed("The dog ran across the field.")
        let b = try await service.embed("The quarterly earnings report showed a 12% revenue increase.")
        let similarity = cosineSimilarity(a, b)
        XCTAssertLessThan(similarity, 0.6, "Semantically unrelated sentences should have lower cosine similarity")
    }

    // MARK: - Edge cases

    func testEmptyStringReturnsNilOrZeroVector() async throws {
        // Empty input should either return nil or a zero/near-zero vector without crashing
        let result = try? await service.embed("")
        if let result {
            XCTAssertEqual(result.count, 384)
        }
        // No crash is the minimum requirement
    }

    // MARK: - Desktop interoperability
    //
    // Reference values from desktop (log with: console.log(Array.from(embedding).slice(0,5)))
    // Run on desktop: await embedText("hello world")
    // Update the expected values below after generating with the desktop service.

    func testKnownPhraseMatchesDesktopReference() async throws {
        let result = try await service.embed("hello world")
        XCTAssertEqual(result.count, 384)
        // TODO: fill in reference values after running desktop logging
        // let ref: [Float] = [-0.0234, 0.0512, ...]
        // let sim = cosineSimilarity(result, ref)
        // XCTAssertGreaterThan(sim, 0.999, "iOS embedding must match desktop within cosine sim 0.999")
    }

    // MARK: - Helpers

    private func cosineSimilarity(_ a: [Float], _ b: [Float]) -> Float {
        guard a.count == b.count else { return 0 }
        let dot = zip(a, b).reduce(0) { $0 + $1.0 * $1.1 }
        let normA = sqrt(a.reduce(0) { $0 + $1 * $1 })
        let normB = sqrt(b.reduce(0) { $0 + $1 * $1 })
        guard normA > 0, normB > 0 else { return 0 }
        return dot / (normA * normB)
    }
}
