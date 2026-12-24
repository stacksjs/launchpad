// swift-tools-version: 5.9
import PackageDescription

let package = Package(
  name: "ScoutCompanion",
  platforms: [
    .iOS(.v17),
    .macOS(.v14),
  ],
  products: [
    .library(name: "ScoutCompanion", targets: ["ScoutCompanion"]),
  ],
  targets: [
    .target(
      name: "ScoutCompanion",
      path: "Sources/ScoutCompanion"
    ),
  ]
)
