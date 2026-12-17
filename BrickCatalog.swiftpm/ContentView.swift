import SwiftUI
import SwiftData

enum SidebarItem: String, CaseIterable, Identifiable {
    case parts = "Parts"
    case locations = "Locations"
    case sets = "Sets"
    case settings = "Settings"

    var id: String { rawValue }

    var symbol: String {
        switch self {
        case .parts: "square.grid.3x3.fill"
        case .locations: "archivebox"
        case .sets: "shippingbox"
        case .settings: "gearshape"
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
                SetsView()
            case .settings:
                SettingsView()
            }
        }
    }
}
