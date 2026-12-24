import Foundation
import CoreML
import Accelerate

/// Produces 384-dimensional L2-normalised float embeddings using the bundled
/// Core ML model (sentence-transformers/all-MiniLM-L6-v2).
///
/// The model takes input_ids and attention_mask (both Int32, shape [1, maxLen])
/// and outputs token_embeddings (Float32, shape [1, maxLen, 384]).
/// Mean pooling over the attended tokens and L2 normalisation are applied here.
///
/// Vector space matches the desktop Xenova/all-MiniLM-L6-v2 output so that
/// embeddings generated on either platform can be compared directly.
///
/// Implemented as a class with @unchecked Sendable + serial queue instead of
/// an actor, because MLModel is not Sendable in Swift 6 and the async
/// prediction(from:) API requires a Sendable reference across actor boundaries.
final class EmbeddingService: @unchecked Sendable {

    static let modelVersion = "Xenova/all-MiniLM-L6-v2"
    static let embeddingDimensions = 384
    static let maxSequenceLength = 128

    private let queue = DispatchQueue(label: "io.notecove.embedding-service")
    private var tokenizer: BertTokenizer?
    private var model: MLModel?

    // MARK: - Public API

    /// Embed a text string and return a 384-dim L2-normalised vector.
    /// All model I/O runs synchronously on a private serial queue.
    func embed(_ text: String) async throws -> [Float] {
        try await withCheckedThrowingContinuation { continuation in
            queue.async {
                do {
                    let result = try self.embedSync(text)
                    continuation.resume(returning: result)
                } catch {
                    continuation.resume(throwing: error)
                }
            }
        }
    }

    // MARK: - Synchronous inference (runs on private serial queue)

    private func embedSync(_ text: String) throws -> [Float] {
        let tok = try loadTokenizer()
        let mdl = try loadModel()

        let (inputIds, attentionMask) = tok.tokenize(text: text,
                                                      maxLength: Self.maxSequenceLength)

        let seqLen = Self.maxSequenceLength
        let inputIdsArray = try MLMultiArray(shape: [1, NSNumber(value: seqLen)], dataType: .int32)
        let attentionMaskArray = try MLMultiArray(shape: [1, NSNumber(value: seqLen)], dataType: .int32)

        for i in 0..<seqLen {
            inputIdsArray[i] = NSNumber(value: inputIds[i])
            attentionMaskArray[i] = NSNumber(value: attentionMask[i])
        }

        let inputProvider = try MLDictionaryFeatureProvider(dictionary: [
            "input_ids": MLFeatureValue(multiArray: inputIdsArray),
            "attention_mask": MLFeatureValue(multiArray: attentionMaskArray),
        ])

        let options = MLPredictionOptions()
        let output = try mdl.prediction(from: inputProvider, options: options)

        guard let tokenEmbeddings = output.featureValue(for: "token_embeddings")?.multiArrayValue else {
            throw EmbeddingError.invalidModelOutput
        }

        return meanPoolThenNormalize(tokenEmbeddings: tokenEmbeddings,
                                     attentionMask: attentionMask,
                                     seqLen: seqLen)
    }

    // MARK: - Pooling & normalisation

    private func meanPoolThenNormalize(tokenEmbeddings: MLMultiArray,
                                       attentionMask: [Int32],
                                       seqLen: Int) -> [Float] {
        let dim = Self.embeddingDimensions
        var pooled = [Float](repeating: 0, count: dim)
        var maskSum: Float = 0

        for t in 0..<seqLen {
            let weight = Float(attentionMask[t])
            guard weight > 0 else { continue }
            maskSum += weight
            for d in 0..<dim {
                let idx = t * dim + d
                pooled[d] += Float(truncating: tokenEmbeddings[idx]) * weight
            }
        }

        if maskSum > 0 {
            vDSP_vsdiv(pooled, 1, &maskSum, &pooled, 1, vDSP_Length(dim))
        }

        // L2 normalise using Accelerate
        var norm: Float = 0
        vDSP_svesq(pooled, 1, &norm, vDSP_Length(dim))
        norm = sqrt(norm)
        if norm > 0 {
            vDSP_vsdiv(pooled, 1, &norm, &pooled, 1, vDSP_Length(dim))
        }

        return pooled
    }

    // MARK: - Lazy loading (called on serial queue only)

    private func loadTokenizer() throws -> BertTokenizer {
        if let tok = tokenizer { return tok }
        guard let vocabURL = Bundle.main.url(forResource: "vocab", withExtension: "txt",
                                              subdirectory: nil) else {
            throw EmbeddingError.vocabNotFound
        }
        let tok = try BertTokenizer(vocabURL: vocabURL)
        tokenizer = tok
        return tok
    }

    private func loadModel() throws -> MLModel {
        if let mdl = model { return mdl }
        guard let modelURL = Bundle.main.url(forResource: "AllMiniLML6V2",
                                              withExtension: "mlmodelc") else {
            throw EmbeddingError.modelNotFound
        }
        let config = MLModelConfiguration()
        config.computeUnits = .cpuAndNeuralEngine
        let mdl = try MLModel(contentsOf: modelURL, configuration: config)
        model = mdl
        return mdl
    }
}

// MARK: - Errors

enum EmbeddingError: LocalizedError {
    case modelNotFound
    case vocabNotFound
    case invalidModelOutput

    var errorDescription: String? {
        switch self {
        case .modelNotFound:    return "AllMiniLML6V2.mlmodelc not found in app bundle"
        case .vocabNotFound:    return "vocab.txt not found in app bundle"
        case .invalidModelOutput: return "Model output did not contain 'token_embeddings'"
        }
    }
}
