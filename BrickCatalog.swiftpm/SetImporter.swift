import Foundation
import SwiftData

/// Saves a set and its inventory into the catalog.
enum SetImporter {
    /// Adds one copy of `set`. If the set is already in the catalog, this counts
    /// another copy and adds its parts to the ones already stored for that set.
    /// Returns the number of parts added.
    @discardableResult
    static func importSet(
        _ set: RBSet,
        lines: [InventoryLine],
        includeSpares: Bool,
        location: StorageLocation?,
        into context: ModelContext
    ) throws -> Int {
        let number = set.setNumber

        let setFetch = FetchDescriptor<LegoSet>(predicate: #Predicate { $0.setNumber == number })
        if let existing = try context.fetch(setFetch).first {
            existing.copies += 1
        } else {
            context.insert(LegoSet(
                setNumber: number,
                name: set.name,
                year: set.year,
                themeID: set.themeID,
                numParts: set.numParts,
                imageURL: set.imageURL ?? "",
                includesSpares: includeSpares
            ))
        }

        // Parts already stored for this set, keyed by part and color.
        let holdingFetch = FetchDescriptor<Holding>(predicate: #Predicate { $0.source == number })
        var existing: [String: Holding] = [:]
        for holding in try context.fetch(holdingFetch) {
            existing["\(holding.partNumber)|\(holding.colorID)"] = holding
        }

        var added = 0
        for line in lines {
            let key = "\(line.partNumber)|\(line.colorID)"
            if let holding = existing[key] {
                holding.quantity += line.quantity
            } else {
                let holding = Holding(
                    partNumber: line.partNumber,
                    partName: line.partName,
                    colorID: line.colorID,
                    colorName: line.colorName,
                    quantity: line.quantity,
                    source: number,
                    colorRGB: line.colorRGB,
                    imageURL: line.imageURL,
                    location: location
                )
                context.insert(holding)
                existing[key] = holding
            }
            added += line.quantity
        }
        try context.save()
        return added
    }

    /// Removes a set. With `removeParts`, its parts go too;
    /// otherwise they stay in the parts list as loose parts.
    static func delete(_ set: LegoSet, removeParts: Bool, from context: ModelContext) throws {
        let number = set.setNumber
        let holdingFetch = FetchDescriptor<Holding>(predicate: #Predicate { $0.source == number })
        for holding in try context.fetch(holdingFetch) {
            if removeParts {
                context.delete(holding)
            } else {
                holding.source = "loose"
                if holding.notes.isEmpty {
                    holding.notes = "From set \(number)"
                }
            }
        }
        context.delete(set)
        try context.save()
    }
}
