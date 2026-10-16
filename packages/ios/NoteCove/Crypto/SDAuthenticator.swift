import Foundation
import LocalAuthentication

enum SDAuthOutcome: Equatable {
    case success
    case cancelled
    case failed
    /// No biometry enrolled or available on this device
    case unavailable
}

/// The Face ID / Touch ID prompt, injectable so tests need no hardware.
protocol SDAuthenticator: Sendable {
    func authenticate(reason: String) async -> SDAuthOutcome
}

struct BiometricAuthenticator: SDAuthenticator {
    func authenticate(reason: String) async -> SDAuthOutcome {
        let context = LAContext()
        // The fallback is the SD passphrase, not the device passcode
        context.localizedFallbackTitle = ""
        var error: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, error: &error) else {
            return .unavailable
        }
        do {
            let ok = try await context.evaluatePolicy(.deviceOwnerAuthenticationWithBiometrics, localizedReason: reason)
            return ok ? .success : .failed
        } catch let e as LAError {
            switch e.code {
            case .userCancel, .appCancel, .systemCancel: return .cancelled
            case .biometryNotAvailable, .biometryNotEnrolled: return .unavailable
            default: return .failed
            }
        } catch {
            return .failed
        }
    }
}
