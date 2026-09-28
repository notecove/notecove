// swift-tools-version: 6.0

import PackageDescription

let package = Package(
    name: "swift-data-flow-lint",
    platforms: [.macOS(.v13)],
    dependencies: [
        // SwiftSyntax 604.x tracks Swift 6.4.x
        .package(url: "https://github.com/swiftlang/swift-syntax.git", from: "604.0.0"),
    ],
    targets: [
        .executableTarget(
            name: "swift-data-flow-lint",
            dependencies: [
                .product(name: "SwiftSyntax", package: "swift-syntax"),
                .product(name: "SwiftParser", package: "swift-syntax"),
            ],
            path: "Sources"
        ),
        .testTarget(
            name: "swift-data-flow-lint-tests",
            dependencies: ["swift-data-flow-lint"],
            path: "Tests"
        ),
    ]
)
