import Foundation
import SwiftData

/// One kind of part, in one color, in one place.
/// Every way of adding parts (by hand, by set, by photo) ends up as Holdings,
/// so "what can I build?" later is a single comparison.
@Model
final class Holding {
    /// Rebrickable part number, for example "3001" for a 2x4 brick.
    var partNumber: String
    /// Readable name, for example "Brick 2 x 4".
    var partName: String
    /// Rebrickable color id. -1 means "not chosen yet".
    var colorID: Int
    var colorName: String
    var quantity: Int
    /// true when the quantity is a rough guess ("about 400").
    var isEstimate: Bool
    /// Where it came from: "loose" or a set number like "6080-1".
    var source: String
    var notes: String
    var addedAt: Date

    var location: StorageLocation?

    init(
        partNumber: String,
        partName: String,
        colorID: Int = -1,
        colorName: String = "Unknown",
        quantity: Int = 1,
        isEstimate: Bool = false,
        source: String = "loose",
        notes: String = "",
        location: StorageLocation? = nil
    ) {
        self.partNumber = partNumber
        self.partName = partName
        self.colorID = colorID
        self.colorName = colorName
        self.quantity = quantity
        self.isEstimate = isEstimate
        self.source = source
        self.notes = notes
        self.addedAt = .now
        self.location = location
    }
}

/// A bin, drawer, box, or shelf.
@Model
final class StorageLocation {
    var name: String
    var details: String

    @Relationship(deleteRule: .nullify, inverse: \Holding.location)
    var holdings: [Holding] = []

    init(name: String, details: String = "") {
        self.name = name
        self.details = details
    }

    var totalParts: Int {
        holdings.reduce(0) { $0 + $1.quantity }
    }
}
