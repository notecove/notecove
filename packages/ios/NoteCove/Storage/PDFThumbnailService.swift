import Foundation
import PDFKit
import UIKit

/// Generates JPEG thumbnail images from the first page of a PDF attachment.
///
/// Used by TipTapWebView to satisfy `requestPDFThumbnail` messages from the
/// NotecovePDF iOS TipTap node. Rendering is performed on a background thread.
final class PDFThumbnailService: @unchecked Sendable {

    static let shared = PDFThumbnailService(gateway: .shared)

    private let gateway: SDFileGateway

    init(gateway: SDFileGateway) {
        self.gateway = gateway
    }

    /// Thumbnail size in points. Matches the card width in the editor.
    private let thumbnailSize = CGSize(width: 240, height: 180)

    /// JPEG compression quality for thumbnail output.
    private let compressionQuality: CGFloat = 0.8

    /// Generate a JPEG thumbnail for a PDF file and return it as a base64 data URL.
    ///
    /// - Parameters:
    ///   - fileURL: URL of the PDF file on disk.
    ///   - completion: Called on the main thread with a `data:image/jpeg;base64,...` string,
    ///                 or `nil` if the PDF cannot be rendered (corrupt, missing, etc.).
    func generateThumbnail(for fileURL: URL, completion: @escaping @Sendable (String?) -> Void) {
        DispatchQueue.global(qos: .userInitiated).async { [weak self] in
            guard let self else {
                DispatchQueue.main.async { completion(nil) }
                return
            }

            let result = self.renderThumbnail(fileURL: fileURL)

            DispatchQueue.main.async {
                completion(result)
            }
        }
    }

    // MARK: - Private

    private func renderThumbnail(fileURL: URL) -> String? {
        // Read through the gateway: in an encrypted SD the file on disk is ciphertext
        guard let data = try? gateway.readFile(fileURL),
              let document = PDFDocument(data: data),
              let firstPage = document.page(at: 0) else {
            NSLog("[PDFThumbnailService] Failed to open PDF or get first page: \(fileURL.lastPathComponent)")
            return nil
        }

        // Scale the PDF page to fit within thumbnailSize while preserving aspect ratio
        let pageBounds = firstPage.bounds(for: .mediaBox)
        guard pageBounds.width > 0, pageBounds.height > 0 else { return nil }

        let scale = min(thumbnailSize.width / pageBounds.width,
                        thumbnailSize.height / pageBounds.height)
        let renderSize = CGSize(width: pageBounds.width * scale,
                                height: pageBounds.height * scale)

        let renderer = UIGraphicsImageRenderer(size: renderSize)
        let image = renderer.image { context in
            // White background
            UIColor.white.setFill()
            UIRectFill(CGRect(origin: .zero, size: renderSize))

            // Flip coordinate system: PDF origin is bottom-left, UIKit is top-left
            let cgContext = context.cgContext
            cgContext.translateBy(x: 0, y: renderSize.height)
            cgContext.scaleBy(x: scale, y: -scale)

            firstPage.draw(with: .mediaBox, to: cgContext)
        }

        guard let jpegData = image.jpegData(compressionQuality: compressionQuality) else {
            NSLog("[PDFThumbnailService] Failed to encode thumbnail as JPEG")
            return nil
        }

        let base64 = jpegData.base64EncodedString()
        return "data:image/jpeg;base64,\(base64)"
    }
}
