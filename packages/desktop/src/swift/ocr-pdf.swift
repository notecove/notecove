#!/usr/bin/env swift
//
// ocr-pdf.swift — macOS Vision OCR for PDF files
//
// Usage: ocr-pdf <pdf-path>
//
// Renders each page using CoreGraphics (no NSApplication / AppKit required) and
// runs Apple Vision text recognition on the resulting bitmap.  Extracted text is
// printed to stdout, pages separated by a blank line.  Exits 0 on success, 1 on error.
//
// Requires macOS 10.15+ (VNRecognizeTextRequest)
// Frameworks: CoreGraphics, Vision (no AppKit dependency)
//

import CoreGraphics
import Foundation
import Vision

guard CommandLine.arguments.count == 2 else {
    fputs("Usage: ocr-pdf <pdf-path>\n", stderr)
    exit(1)
}

let pdfPath = CommandLine.arguments[1]

// Build a file:// URL, percent-encoding the path so spaces etc. are handled.
let encoded = pdfPath.addingPercentEncoding(withAllowedCharacters: .urlPathAllowed) ?? pdfPath
guard let url = URL(string: "file://\(encoded)"),
      let pdf = CGPDFDocument(url as CFURL) else {
    fputs("Error: cannot open PDF at \(pdfPath)\n", stderr)
    exit(1)
}

let pageCount = pdf.numberOfPages
var pageTexts: [String] = []

for pageIndex in 1...max(pageCount, 1) {
    guard pageIndex <= pageCount, let page = pdf.page(at: pageIndex) else {
        pageTexts.append("")
        continue
    }

    // Render at 150 DPI. PDF units are 72-pt, so scale = 150/72 ≈ 2.083.
    let scale: CGFloat = 150.0 / 72.0
    let mediaBox = page.getBoxRect(.mediaBox)
    let width = Int(ceil(mediaBox.width * scale))
    let height = Int(ceil(mediaBox.height * scale))

    guard width > 0, height > 0 else {
        pageTexts.append("")
        continue
    }

    let colorSpace = CGColorSpaceCreateDeviceRGB()
    guard let ctx = CGContext(
        data: nil,
        width: width,
        height: height,
        bitsPerComponent: 8,
        bytesPerRow: 0,
        space: colorSpace,
        bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue
    ) else {
        pageTexts.append("")
        continue
    }

    // White background
    ctx.setFillColor(CGColor(red: 1, green: 1, blue: 1, alpha: 1))
    ctx.fill(CGRect(x: 0, y: 0, width: width, height: height))

    // CGBitmapContext origin is bottom-left, matching PDF's coordinate system —
    // no y-axis flip needed.  Scale and offset for non-zero mediaBox origins.
    ctx.scaleBy(x: scale, y: scale)
    ctx.translateBy(x: -mediaBox.origin.x, y: -mediaBox.origin.y)
    ctx.drawPDFPage(page)

    guard let cgImage = ctx.makeImage() else {
        pageTexts.append("")
        continue
    }

    // VNImageRequestHandler.perform(_:) is synchronous — no semaphore needed.
    var pageText = ""
    let request = VNRecognizeTextRequest { req, error in
        if let error = error {
            fputs("Vision error on page \(pageIndex): \(error)\n", stderr)
            return
        }
        guard let observations = req.results as? [VNRecognizedTextObservation] else { return }
        pageText = observations.compactMap { $0.topCandidates(1).first?.string }.joined(separator: " ")
    }
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true

    let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
    try? handler.perform([request])
    pageTexts.append(pageText)
}

print(pageTexts.joined(separator: "\n\n"))
