import SwiftUI
import SwiftData

struct PartsListView: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \Holding.addedAt, order: .reverse) private var holdings: [Holding]
    @State private var showingAdd = false
    @State private var searchText = ""

    private var filtered: [Holding] {
        guard !searchText.isEmpty else { return holdings }
        return holdings.filter {
            $0.partName.localizedCaseInsensitiveContains(searchText)
                || $0.partNumber.localizedCaseInsensitiveContains(searchText)
                || $0.colorName.localizedCaseInsensitiveContains(searchText)
        }
    }

    private var totalParts: Int {
        holdings.reduce(0) { $0 + $1.quantity }
    }

    var body: some View {
        NavigationStack {
            List {
                if holdings.isEmpty {
                    ContentUnavailableView(
                        "No parts yet",
                        systemImage: "square.grid.3x3",
                        description: Text("Tap + to add your first part.")
                    )
                }
                ForEach(filtered) { holding in
                    NavigationLink {
                        HoldingDetailView(holding: holding)
                    } label: {
                        HoldingRow(holding: holding)
                    }
                }
                .onDelete { offsets in
                    for index in offsets {
                        context.delete(filtered[index])
                    }
                }
            }
            .searchable(text: $searchText, prompt: "Name, number, or color")
            .navigationTitle("Parts (\(totalParts))")
            .toolbar {
                Button {
                    showingAdd = true
                } label: {
                    Label("Add part", systemImage: "plus")
                }
            }
            .sheet(isPresented: $showingAdd) {
                AddPartView()
            }
        }
    }
}

struct HoldingRow: View {
    let holding: Holding

    var body: some View {
        HStack(spacing: 12) {
            if !holding.imageURL.isEmpty {
                RemoteImage(url: holding.imageURL)
                    .frame(width: 44, height: 44)
            }
            VStack(alignment: .leading, spacing: 2) {
                Text(holding.partName).font(.headline)
                HStack(spacing: 6) {
                    if !holding.colorRGB.isEmpty {
                        ColorSwatch(rgb: holding.colorRGB)
                    }
                    Text("\(holding.partNumber) · \(holding.colorName)")
                        .font(.subheadline)
                        .foregroundStyle(.secondary)
                }
                HStack(spacing: 12) {
                    if let location = holding.location {
                        Label(location.name, systemImage: "archivebox")
                    }
                    if holding.source != "loose" {
                        Label(holding.source, systemImage: "shippingbox")
                    }
                }
                .font(.caption)
                .foregroundStyle(.secondary)
            }
            Spacer()
            Text(holding.isEstimate ? "~\(holding.quantity)" : "\(holding.quantity)")
                .font(.title3.monospacedDigit())
        }
    }
}

struct HoldingDetailView: View {
    @Bindable var holding: Holding
    @Query(sort: \StorageLocation.name) private var locations: [StorageLocation]

    var body: some View {
        Form {
            Section("Part") {
                TextField("Part number", text: $holding.partNumber)
                TextField("Name", text: $holding.partName)
                TextField("Color", text: $holding.colorName)
            }
            Section("Count") {
                Stepper("Quantity: \(holding.quantity)", value: $holding.quantity, in: 0...100_000)
                Toggle("Rough estimate", isOn: $holding.isEstimate)
            }
            Section("Stored in") {
                Picker("Location", selection: $holding.location) {
                    Text("None").tag(StorageLocation?.none)
                    ForEach(locations) { location in
                        Text(location.name).tag(Optional(location))
                    }
                }
            }
            Section("Notes") {
                TextField("Notes", text: $holding.notes, axis: .vertical)
            }
        }
        .navigationTitle(holding.partName)
    }
}
