import SwiftUI
import SwiftData

/// Milestone 2: add a set by its number and import its inventory from Rebrickable.
struct AddSetView: View {
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    @AppStorage(AppSettings.apiKeyKey) private var apiKey = ""
    @Query(sort: \StorageLocation.name) private var locations: [StorageLocation]
    @Query private var ownedSets: [LegoSet]

    @State private var numberText = ""
    @State private var phase = Phase.idle
    @State private var includeSpares = false
    @State private var location: StorageLocation?
    @State private var saveError: String?

    enum Phase {
        case idle
        case loading
        case found(RBSet, [RBSetPart])
        case failed(String)
    }

    private var hasKey: Bool {
        !apiKey.trimmingCharacters(in: .whitespaces).isEmpty
    }

    var body: some View {
        NavigationStack {
            Form {
                if !hasKey {
                    APIKeySection()
                }
                Section {
                    HStack {
                        TextField("Set number, for example 6080", text: $numberText)
                            .keyboardType(.numbersAndPunctuation)
                            .textInputAutocapitalization(.never)
                            .autocorrectionDisabled()
                            .onSubmit { Task { await lookUp() } }
                        Button("Look up") { Task { await lookUp() } }
                            .disabled(!canLookUp)
                    }
                } footer: {
                    Text("The number is on the box and the instructions. \"-1\" is added for you if you leave it off.")
                }

                switch phase {
                case .idle:
                    EmptyView()
                case .loading:
                    Section {
                        HStack {
                            ProgressView()
                            Text("Asking Rebrickable…").padding(.leading, 8)
                        }
                    }
                case .failed(let message):
                    Section {
                        Label(message, systemImage: "exclamationmark.triangle")
                            .foregroundStyle(.red)
                    }
                case .found(let set, let rows):
                    foundSections(set: set, rows: rows)
                }
            }
            .navigationTitle("Add set")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
            }
            .alert("Couldn't save", isPresented: Binding(
                get: { saveError != nil },
                set: { if !$0 { saveError = nil } }
            )) {
                Button("OK") { saveError = nil }
            } message: {
                Text(saveError ?? "")
            }
        }
    }

    @ViewBuilder
    private func foundSections(set: RBSet, rows: [RBSetPart]) -> some View {
        let lines = Inventory.consolidate(rows, includeSpares: includeSpares)
        let pieceCount = lines.reduce(0) { $0 + $1.quantity }
        let owned = ownedSets.first { $0.setNumber == set.setNumber }

        Section {
            HStack(alignment: .top, spacing: 16) {
                RemoteImage(url: set.imageURL)
                    .frame(width: 120, height: 90)
                VStack(alignment: .leading, spacing: 4) {
                    Text(set.name).font(.headline)
                    Text("\(set.setNumber) · \(String(set.year))")
                        .foregroundStyle(.secondary)
                    Text("\(pieceCount) pieces in \(lines.count) kinds")
                        .foregroundStyle(.secondary)
                }
            }
            if let owned {
                Label(
                    "You already have \(owned.copies == 1 ? "this set" : "\(owned.copies) copies"). Adding it again counts another copy and adds its parts.",
                    systemImage: "info.circle"
                )
                .font(.footnote)
            }
        }

        Section {
            Toggle("Include spare parts", isOn: $includeSpares)
            Picker("Put the parts in", selection: $location) {
                Text("No location").tag(StorageLocation?.none)
                ForEach(locations) { location in
                    Text(location.name).tag(Optional(location))
                }
            }
        } footer: {
            Text("Spares are the extra small pieces LEGO puts in the bag. Leave this off unless you kept them.")
        }

        if !lines.isEmpty {
            Section {
                Button {
                    save(set: set, lines: lines)
                } label: {
                    Text(owned == nil ? "Add set and \(pieceCount) parts" : "Add another copy (\(pieceCount) parts)")
                        .frame(maxWidth: .infinity)
                        .bold()
                }
            }

            Section("Inventory") {
                ForEach(Array(lines.enumerated()), id: \.offset) { _, line in
                    InventoryLineRow(line: line)
                }
            }
        } else {
            Section {
                Text("Rebrickable lists no parts for this set.")
                    .foregroundStyle(.secondary)
            }
        }
    }

    private var canLookUp: Bool {
        if case .loading = phase { return false }
        return hasKey && RebrickableClient.normalizeSetNumber(numberText) != nil
    }

    private func lookUp() async {
        guard canLookUp, let number = RebrickableClient.normalizeSetNumber(numberText) else { return }
        numberText = number
        phase = .loading
        let client = RebrickableClient(apiKey: apiKey)
        do {
            let set = try await client.set(number)
            let rows = try await client.setParts(set.setNumber)
            phase = .found(set, rows)
        } catch {
            phase = .failed(error.localizedDescription)
        }
    }

    private func save(set: RBSet, lines: [InventoryLine]) {
        do {
            try SetImporter.importSet(
                set,
                lines: lines,
                includeSpares: includeSpares,
                location: location,
                into: context
            )
            dismiss()
        } catch {
            saveError = error.localizedDescription
        }
    }
}

struct InventoryLineRow: View {
    let line: InventoryLine

    var body: some View {
        HStack(spacing: 12) {
            RemoteImage(url: line.imageURL)
                .frame(width: 40, height: 40)
            VStack(alignment: .leading, spacing: 2) {
                Text(line.partName).lineLimit(2)
                HStack(spacing: 6) {
                    ColorSwatch(rgb: line.colorRGB)
                    Text("\(line.partNumber) · \(line.colorName)")
                        .font(.caption)
                        .foregroundStyle(.secondary)
                }
            }
            Spacer()
            Text("×\(line.quantity)")
                .monospacedDigit()
        }
    }
}
