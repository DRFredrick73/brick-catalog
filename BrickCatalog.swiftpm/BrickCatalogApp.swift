import SwiftUI
import SwiftData

@main
struct BrickCatalogApp: App {
    var body: some Scene {
        WindowGroup {
            ContentView()
        }
        .modelContainer(for: [Holding.self, StorageLocation.self, LegoSet.self])
    }
}
