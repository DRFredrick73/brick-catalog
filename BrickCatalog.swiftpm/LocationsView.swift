import SwiftUI
import SwiftData

struct LocationsView: View {
    @Environment(\.modelContext) private var context
    @Query(sort: \StorageLocation.name) private var locations: [StorageLocation]
    @State private var newName = ""

    var body: some View {
        NavigationStack {
            List {
                Section {
                    HStack {
                        TextField("New location, like \"Bin 3, garage shelf\"", text: $newName)
                            .onSubmit(add)
                        Button("Add", action: add)
                            .disabled(newName.trimmingCharacters(in: .whitespaces).isEmpty)
                    }
                }
                ForEach(locations) { location in
                    HStack {
                        Label(location.name, systemImage: "archivebox")
                        Spacer()
                        Text("\(location.totalParts) parts")
                            .foregroundStyle(.secondary)
                    }
                }
                .onDelete { offsets in
                    for index in offsets {
                        context.delete(locations[index])
                    }
                }
            }
            .navigationTitle("Locations")
        }
    }

    private func add() {
        let name = newName.trimmingCharacters(in: .whitespaces)
        guard !name.isEmpty else { return }
        context.insert(StorageLocation(name: name))
        newName = ""
    }
}
