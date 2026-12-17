import SwiftUI
import SwiftData

enum SidebarItem: String, CaseIterable, Identifiable {
    case parts = "Parts"
    case locations = "Locations"
    case sets = "Sets"

    var id: String { rawValue }

    var symbol: String {
        switch self {
        case .parts: "square.grid.3x3.fill"
        case .locations: "archivebox"
        case .sets: "shippingbox"
        }
    }
}

struct ContentView: View {
    @State private var selection: SidebarItem? = .parts

    var body: some View {
        NavigationSplitView {
            List(SidebarItem.allCases, selection: $selection) { item in
                Label(item.rawValue, systemImage: item.symbol)
                    .tag(item)
            }
            .navigationTitle("Brick Catalog")
        } detail: {
            switch selection {
            case .parts, .none:
                PartsListView()
            case .locations:
                LocationsView()
            case .sets:
                ContentUnavailableView(
                    "Sets come in milestone 2",
                    systemImage: "shippingbox",
                    description: Text("You'll add a whole set by its number and get every part at once.")
                )
            }
        }
    }
}
