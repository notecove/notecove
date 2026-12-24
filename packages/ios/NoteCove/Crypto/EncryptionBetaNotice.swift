import Foundation

/// Encryption is in beta (GH #49): every place that turns encryption on shows this warning and
/// requires an acknowledgement each time. Mirrors `packages/shared/src/crypto/encryption-beta-notice.ts`
/// (a unit test fails if the copy drifts). Set `enabled` to false to remove both.
enum EncryptionBetaNotice {
    static let enabled = true

    static let warning =
        "Encryption is in beta. It should work, but it has not been tested enough for us to trust it "
        + "with notes you cannot afford to lose. It may break, and you could lose notes. Keep a separate "
        + "backup of your notes before enabling it."

    static let acknowledgementLabel = "I understand encryption is in beta and I could lose data"
}
