// swift-tools-version: 5.9
import PackageDescription

let package = Package(
    name: "MeetleKit",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "MeetleKit", targets: ["MeetleKit"]),
    ],
    targets: [
        .target(
            name: "MeetleKit",
            path: "Sources",
            exclude: [
                "Info.plist",
                "Resources",
            ]
        ),
    ]
)
