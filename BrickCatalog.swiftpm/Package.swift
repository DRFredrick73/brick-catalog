// swift-tools-version: 5.9

// WARNING:
// This file is maintained by Swift Playgrounds. Edit it with care.

import PackageDescription
import AppleProductTypes

let package = Package(
    name: "Brick Catalog",
    platforms: [
        .iOS("17.0")
    ],
    products: [
        .iOSApplication(
            name: "Brick Catalog",
            targets: ["AppModule"],
            bundleIdentifier: "com.dan.brickcatalog",
            displayVersion: "0.1",
            bundleVersion: "1",
            accentColor: .presetColor(.orange),
            supportedDeviceFamilies: [
                .pad,
                .phone
            ],
            supportedInterfaceOrientations: [
                .portrait,
                .landscapeRight,
                .landscapeLeft,
                .portraitUpsideDown(.when(deviceFamilies: [.pad]))
            ]
        )
    ],
    targets: [
        .executableTarget(
            name: "AppModule",
            path: "."
        )
    ]
)
