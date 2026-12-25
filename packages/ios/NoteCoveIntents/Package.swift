// swift-tools-version: 6.0
import PackageDescription

let package = Package(
    name: "NoteCoveIntents",
    platforms: [.iOS(.v18), .macOS(.v15)],
    products: [
        .library(name: "NoteCoveIntents", targets: ["NoteCoveIntents"])
    ],
    targets: [
        .target(
            name: "NoteCoveIntents",
            swiftSettings: [
                .swiftLanguageMode(.v5),
                .enableExperimentalFeature("StrictConcurrency")
            ]
        ),
        .testTarget(
            name: "NoteCoveIntentsTests",
            dependencies: ["NoteCoveIntents"],
            swiftSettings: [
                .swiftLanguageMode(.v5)
            ]
        )
    ]
)
