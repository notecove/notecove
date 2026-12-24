// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "NoteCoveIntents",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "NoteCoveIntents", targets: ["NoteCoveIntents"])
    ],
    targets: [
        .target(
            name: "NoteCoveIntents",
            swiftSettings: [
                .enableExperimentalFeature("StrictConcurrency")
            ]
        ),
        .testTarget(
            name: "NoteCoveIntentsTests",
            dependencies: ["NoteCoveIntents"]
        )
    ]
)
