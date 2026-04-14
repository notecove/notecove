#!/usr/bin/env swift
//
// ocr-pdf.swift — macOS Vision OCR for PDF files
//
// Usage: ocr-pdf <pdf-path>
//
// Renders each page of the PDF to a bitmap and runs Apple Vision text
// recognition on it.  Extracted text is printed to stdout, one page
// separated by a blank line.  Exits 0 on success, 1 on error.
//
// Requires macOS 11.0+ (VNRecognizeTextRequest.revision2 for higher accuracy)
// Frameworks: PDFKit, Vision (both available since macOS 10.15 / 11.0)
//

import Cocoa
import PDFKit
import Vision

guard CommandLine.arguments.count == 2 else {
    fputs("Usage: ocr-pdf <pdf-path>\n", stderr)
    exit(1)
}

let pdfPath = CommandLine.arguments[1]
guard let pdfURL = URL(string: pdfPath.hasPrefix("/") ? "file://\(pdfPath)" : pdfPath),
      let pdf = PDFDocument(url: pdfURL) else {
    fputs("Error: cannot open PDF at \(pdfPath)\n", stderr)
    exit(1)
}

let pageCount = pdf.pageCount
var pageTexts: [String] = []

for pageIndex in 0..<pageCount {
    guard let page = pdf.page(at: pageIndex) else {
        pageTexts.append("")
        continue
    }

    // Render page to a bitmap at 150 DPI for a good OCR/speed balance.
    // PDFKit uses 72-pt units; 150 DPI = ~2.08x scale.
    let scale: CGFloat = 150.0 / 72.0
    let bounds = page.bounds(for: .mediaBox)
    let size = CGSize(width: bounds.width * scale, height: bounds.height * scale)

    let bitmapRep = NSBitmapImageRep(
        bitmapDataPlanes: nil,
        pixelsWide: Int(size.width),
        pixelsHigh: Int(size.height),
        bitsPerSample: 8,
        samplesPerPixel: 4,
        hasAlpha: true,
        isPlanar: false,
        colorSpaceName: .deviceRGB,
        bytesPerRow: 0,
        bitsPerPixel: 0
    )
    guard let rep = bitmapRep,
          let ctx = NSGraphicsContext(bitmapImageRep: rep) else {
        pageTexts.append("")
        continue
    }

    NSGraphicsContext.saveGraphicsState()
    NSGraphicsContext.current = ctx
    ctx.cgContext.scaleBy(x: scale, y: scale)
    // White background
    NSColor.white.setFill()
    NSBezierPath.fill(NSRect(origin: .zero, size: bounds.size))
    page.draw(with: .mediaBox, to: ctx.cgContext)
    NSGraphicsContext.restoreGraphicsState()

    guard let cgImage = rep.cgImage else {
        pageTexts.append("")
        continue
    }

    // Run Vision text recognition
    var pageText = ""
    let semaphore = DispatchSemaphore(value: 0)
    let request = VNRecognizeTextRequest { request, error in
        defer { semaphore.signal() }
        if let error = error {
            fputs("Vision error on page \(pageIndex + 1): \(error)\n", stderr)
            return
        }
        guard let observations = request.results as? [VNRecognizedTextObservation] else { return }
        let lines = observations.compactMap { $0.topCandidates(1).first?.string }
        pageText = lines.joined(separator: " ")
    }
    request.recognitionLevel = .accurate
    request.usesLanguageCorrection = true

    let handler = VNImageRequestHandler(cgImage: cgImage, options: [:])
    try? handler.perform([request])
    semaphore.wait()
    pageTexts.append(pageText)
}

print(pageTexts.joined(separator: "\n\n"))
