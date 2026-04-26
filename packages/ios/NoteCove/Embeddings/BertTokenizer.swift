import Foundation

/// BERT WordPiece tokenizer (uncased) matching the vocabulary used by
/// sentence-transformers/all-MiniLM-L6-v2.
///
/// Implements: lowercase → basic tokenization (whitespace + punctuation split)
/// → WordPiece → [CLS] prefix + [SEP] suffix → pad/truncate.
struct BertTokenizer {

    let vocab: [String: Int32]
    let clsTokenId: Int32 = 101
    let sepTokenId: Int32 = 102
    let unkTokenId: Int32 = 100
    let padTokenId: Int32 = 0

    init(vocabURL: URL) throws {
        let contents = try String(contentsOf: vocabURL, encoding: .utf8)
        var map: [String: Int32] = [:]
        for (index, token) in contents.components(separatedBy: "\n").enumerated() {
            let t = token.trimmingCharacters(in: .whitespaces)
            if !t.isEmpty {
                map[t] = Int32(index)
            }
        }
        self.vocab = map
    }

    /// Tokenize text and return (inputIds, attentionMask) padded to maxLength.
    func tokenize(text: String, maxLength: Int = 128) -> (inputIds: [Int32], attentionMask: [Int32]) {
        let words = basicTokenize(text)
        var tokenIds: [Int32] = [clsTokenId]

        for word in words {
            let pieces = wordpieceTokenize(word)
            tokenIds.append(contentsOf: pieces)
            if tokenIds.count >= maxLength - 1 { break }
        }
        tokenIds.append(sepTokenId)

        // Truncate to maxLength (preserve final [SEP])
        if tokenIds.count > maxLength {
            tokenIds = Array(tokenIds.prefix(maxLength - 1)) + [sepTokenId]
        }

        let seqLen = tokenIds.count
        let attentionMask = [Int32](repeating: 1, count: seqLen)

        // Pad to maxLength
        let padding = maxLength - seqLen
        let paddedIds = tokenIds + [Int32](repeating: padTokenId, count: padding)
        let paddedMask = attentionMask + [Int32](repeating: 0, count: padding)

        return (paddedIds, paddedMask)
    }

    // MARK: - Private

    private func basicTokenize(_ text: String) -> [String] {
        let lowercased = text.lowercased()
        var result: [String] = []
        var current = ""
        for char in lowercased {
            if char.isWhitespace {
                if !current.isEmpty { result.append(current); current = "" }
            } else if char.isPunctuation || char.isSymbol {
                if !current.isEmpty { result.append(current); current = "" }
                result.append(String(char))
            } else {
                current.append(char)
            }
        }
        if !current.isEmpty { result.append(current) }
        return result.filter { !$0.isEmpty }
    }

    private func wordpieceTokenize(_ word: String) -> [Int32] {
        guard !word.isEmpty else { return [] }

        if let id = vocab[word] {
            return [id]
        }

        var subTokens: [Int32] = []
        var remaining = Substring(word)
        var isFirst = true

        while !remaining.isEmpty {
            var end = remaining.endIndex
            var found = false

            while end > remaining.startIndex {
                let prefix = String(remaining[..<end])
                let candidate = isFirst ? prefix : "##" + prefix
                if let id = vocab[candidate] {
                    subTokens.append(id)
                    remaining = remaining[end...]
                    isFirst = false
                    found = true
                    break
                }
                end = remaining.index(before: end)
            }

            if !found {
                return [unkTokenId]
            }
        }

        return subTokens
    }
}
