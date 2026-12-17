import SwiftUI
import SwiftData

/// Milestone 1: add a part by hand.
/// Milestone 3 replaces the text fields with a search of the Rebrickable catalog.
struct AddPartView: View {
    @Environment(\.modelContext) private var context
    @Environment(\.dismiss) private var dismiss
    @Query(sort: \StorageLocation.name) private var locations: [StorageLocation]

    @State private var partNumber = ""
    @State private var partName = ""
    @State private var colorName = ""
    @State private var quantity = 1
    @State private var isEstimate = false
    @State private var location: StorageLocation?

    private var canSave: Bool {
        !partNumber.trimmingCharacters(in: .whitespaces).isEmpty
            || !partName.trimmingCharacters(in: .whitespaces).isEmpty
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Part") {
                    TextField("Part number (for example 3001)", text: $partNumber)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                    TextField("Name (for example Brick 2 x 4)", text: $partName)
                    TextField("Color (for example Red)", text: $colorName)
                }
                Section("Count") {
                    Stepper("Quantity: \(quantity)", value: $quantity, in: 1...100_000)
                    Toggle("Rough estimate", isOn: $isEstimate)
                }
                Section("Stored in") {
                    Picker("Location", selection: $location) {
                        Text("None").tag(StorageLocation?.none)
                        ForEach(locations) { location in
                            Text(location.name).tag(Optional(location))
                        }
                    }
                }
            }
            .navigationTitle("Add part")
            .toolbar {
                ToolbarItem(placement: .cancellationAction) {
                    Button("Cancel") { dismiss() }
                }
                ToolbarItem(placement: .confirmationAction) {
                    Button("Save") { save() }
                        .disabled(!canSave)
                }
            }
        }
    }

    private func save() {
        let number = partNumber.trimmingCharacters(in: .whitespaces)
        let name = partName.trimmingCharacters(in: .whitespaces)
        let color = colorName.trimmingCharacters(in: .whitespaces)
        let holding = Holding(
            partNumber: number.isEmpty ? "?" : number,
            partName: name.isEmpty ? "Part \(number)" : name,
            colorName: color.isEmpty ? "Unknown" : color,
            quantity: quantity,
            isEstimate: isEstimate,
            location: location
        )
        context.insert(holding)
        dismiss()
    }
}
