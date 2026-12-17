import SwiftUI
import SwiftData

struct SetsView: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \LegoSet.addedAt, order: .reverse) private var sets: [LegoSet]
    @State private var showingAdd = false
    @State private var setToDelete: LegoSet?

    var body: some View {
        NavigationStack {
            List {
                if sets.isEmpty {
                    ContentUnavailableView(
                        "No sets yet",
                        systemImage: "shippingbox",
                        description: Text("Tap + and type the number from the box. Every part in the set is added for you.")
                    )
                }
                ForEach(sets) { set in
                    NavigationLink {
                        SetDetailView(set: set)
                    } label: {
                        SetRow(set: set)
                    }
                    .swipeActions {
                        Button("Delete", role: .destructive) { setToDelete = set }
                    }
                }
            }
            .navigationTitle("Sets (\(sets.reduce(0) { $0 + $1.copies }))")
            .toolbar {
                Button {
                    showingAdd = true
                } label: {
                    Label("Add set", systemImage: "plus")
                }
            }
            .sheet(isPresented: $showingAdd) {
                AddSetView()
            }
            .confirmationDialog(
                "Delete \(setToDelete?.name ?? "set")?",
                isPresented: Binding(
                    get: { setToDelete != nil },
                    set: { if !$0 { setToDelete = nil } }
                ),
                titleVisibility: .visible,
                presenting: setToDelete
            ) { set in
                Button("Delete set and its parts", role: .destructive) {
                    try? SetImporter.delete(set, removeParts: true, from: context)
                }
                Button("Delete set, keep parts as loose") {
                    try? SetImporter.delete(set, removeParts: false, from: context)
                }
            } message: { _ in
                Text("Keep the parts if the set was taken apart and mixed into your bins.")
            }
        }
    }
}

struct SetRow: View {
    let set: LegoSet

    var body: some View {
        HStack(spacing: 12) {
            RemoteImage(url: set.imageURL)
                .frame(width: 64, height: 48)
            VStack(alignment: .leading, spacing: 2) {
                Text(set.name).font(.headline)
                Text("\(set.setNumber) · \(String(set.year)) · \(set.numParts) pieces")
                    .font(.subheadline)
                    .foregroundStyle(.secondary)
            }
            Spacer()
            if set.copies > 1 {
                Text("×\(set.copies)")
                    .font(.title3.monospacedDigit())
            }
        }
    }
}

struct SetDetailView: View {
    @Bindable var set: LegoSet
    @Query private var holdings: [Holding]

    init(set: LegoSet) {
        _set = Bindable(set)
        let number = set.setNumber
        _holdings = Query(
            filter: #Predicate<Holding> { $0.source == number },
            sort: [SortDescriptor(\Holding.colorName), SortDescriptor(\Holding.partName)]
        )
    }

    var body: some View {
        List {
            Section {
                RemoteImage(url: set.imageURL)
                    .frame(maxWidth: .infinity)
                    .frame(height: 220)
                LabeledContent("Number", value: set.setNumber)
                LabeledContent("Year", value: String(set.year))
                LabeledContent("Pieces per copy", value: "\(set.numParts)")
                Stepper("Copies: \(set.copies)", value: $set.copies, in: 1...99)
                LabeledContent("Spares included", value: set.includesSpares ? "Yes" : "No")
                if let url = URL(string: "https://rebrickable.com/sets/\(set.setNumber)/") {
                    Link("View on Rebrickable", destination: url)
                }
            } footer: {
                Text("Changing copies here doesn't change part counts. To add the parts of another copy, add the set again.")
            }
            Section("Parts from this set (\(holdings.reduce(0) { $0 + $1.quantity }))") {
                ForEach(holdings) { holding in
                    NavigationLink {
                        HoldingDetailView(holding: holding)
                    } label: {
                        HoldingRow(holding: holding)
                    }
                }
            }
        }
        .navigationTitle(set.name)
    }
}

// MARK: - Small shared views

/// A picture loaded from the web, with a placeholder while loading or when missing.
struct RemoteImage: View {
    let url: String?

    var body: some View {
        if let url, !url.isEmpty, let imageURL = URL(string: url) {
            AsyncImage(url: imageURL) { phase in
                switch phase {
                case .success(let image):
                    image.resizable().scaledToFit()
                case .failure:
                    placeholder
                default:
                    ProgressView()
                }
            }
        } else {
            placeholder
        }
    }

    private var placeholder: some View {
        Image(systemName: "photo")
            .foregroundStyle(.tertiary)
            .frame(maxWidth: .infinity, maxHeight: .infinity)
    }
}

/// A small circle in a Rebrickable color.
struct ColorSwatch: View {
    let rgb: String

    var body: some View {
        Circle()
            .fill(Color(hex: rgb) ?? .clear)
            .overlay(Circle().strokeBorder(.secondary, lineWidth: 0.5))
            .frame(width: 12, height: 12)
    }
}

extension Color {
    /// Makes a color from hex like "C91A09". Returns nil if it isn't six hex digits.
    init?(hex: String) {
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard digits.count == 6, let value = UInt32(digits, radix: 16) else { return nil }
        self.init(
            red: Double((value >> 16) & 0xFF) / 255,
            green: Double((value >> 8) & 0xFF) / 255,
            blue: Double(value & 0xFF) / 255
        )
    }
}
