import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif

/// A small client for the Rebrickable API v3 (https://rebrickable.com/api/v3/docs/).
/// It only knows what the app needs: look up a set, and list a set's parts.
/// This file uses Foundation only, no SwiftUI or SwiftData.
struct RebrickableClient {
    /// Sends one request. Swapped out in tests; the app uses URLSession.
    typealias Transport = (URLRequest) async throws -> (Data, URLResponse)

    var apiKey: String
    var transport: Transport = { request in
        try await URLSession.shared.data(for: request)
    }

    static let baseURL = URL(string: "https://rebrickable.com/api/v3/lego/")!

    /// GET /lego/sets/{set_num}/
    func set(_ setNumber: String) async throws -> RBSet {
        let url = Self.baseURL.appendingPathComponent("sets/\(setNumber)/")
        return try await get(url, as: RBSet.self, setNumber: setNumber)
    }

    /// GET /lego/sets/{set_num}/parts/, following every page.
    /// Minifigure parts are included, so a set's figures count as parts you own.
    func setParts(_ setNumber: String) async throws -> [RBSetPart] {
        var components = URLComponents(
            url: Self.baseURL.appendingPathComponent("sets/\(setNumber)/parts/"),
            resolvingAgainstBaseURL: false
        )!
        components.queryItems = [
            URLQueryItem(name: "page_size", value: "1000"),
            URLQueryItem(name: "inc_minifig_parts", value: "1"),
        ]
        var next: URL? = components.url
        var all: [RBSetPart] = []
        var pages = 0
        while let url = next {
            let page = try await get(url, as: RBPage<RBSetPart>.self, setNumber: setNumber)
            all += page.results
            next = page.next.flatMap(URL.init(string:))
            pages += 1
            if pages >= 50 { break } // 50,000 rows: no real set is this big
        }
        return all
    }

    private func get<T: Decodable>(_ url: URL, as type: T.Type, setNumber: String) async throws -> T {
        guard !apiKey.trimmingCharacters(in: .whitespaces).isEmpty else {
            throw RebrickableError.missingKey
        }
        var request = URLRequest(url: url)
        request.setValue("key \(apiKey.trimmingCharacters(in: .whitespaces))", forHTTPHeaderField: "Authorization")
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        request.timeoutInterval = 30

        // Rebrickable allows about one request a second. If we are told to slow down,
        // wait and try again a couple of times before giving up.
        var attempt = 0
        while true {
            let data: Data
            let response: URLResponse
            do {
                (data, response) = try await transport(request)
            } catch {
                throw RebrickableError.network(error.localizedDescription)
            }
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            switch status {
            case 200..<300:
                do {
                    return try JSONDecoder().decode(T.self, from: data)
                } catch {
                    throw RebrickableError.unreadable(String(describing: error))
                }
            case 401, 403:
                throw RebrickableError.badKey
            case 404:
                throw RebrickableError.setNotFound(setNumber)
            case 429 where attempt < 2:
                attempt += 1
                try await Task.sleep(nanoseconds: UInt64(attempt) * 2_000_000_000)
            case 429:
                throw RebrickableError.throttled
            default:
                throw RebrickableError.server(status)
            }
        }
    }

    /// Turns what someone types into a Rebrickable set number.
    /// "6080" becomes "6080-1", " 10497-1 " becomes "10497-1". Returns nil for empty input.
    static func normalizeSetNumber(_ input: String) -> String? {
        let trimmed = input
            .trimmingCharacters(in: .whitespacesAndNewlines)
            .replacingOccurrences(of: " ", with: "")
        guard !trimmed.isEmpty else { return nil }
        let allowed = CharacterSet.alphanumerics.union(CharacterSet(charactersIn: "-_."))
        guard trimmed.unicodeScalars.allSatisfy(allowed.contains) else { return nil }
        return trimmed.contains("-") ? trimmed : trimmed + "-1"
    }
}

enum RebrickableError: LocalizedError, Equatable {
    case missingKey
    case badKey
    case setNotFound(String)
    case throttled
    case network(String)
    case server(Int)
    case unreadable(String)

    var errorDescription: String? {
        switch self {
        case .missingKey:
            "Add your Rebrickable API key in Settings first."
        case .badKey:
            "Rebrickable didn't accept the API key. Check it in Settings."
        case .setNotFound(let number):
            "Rebrickable has no set \(number). Check the number on the box; some sets end in -2 or -3."
        case .throttled:
            "Rebrickable is asking us to slow down. Wait a minute and try again."
        case .network(let message):
            "Couldn't reach Rebrickable: \(message)"
        case .server(let status):
            "Rebrickable answered with an error (\(status)). Try again later."
        case .unreadable:
            "Rebrickable sent something the app couldn't read."
        }
    }
}

// MARK: - API types (only the fields we use)

struct RBPage<Item: Decodable>: Decodable {
    var count: Int
    var next: String?
    var results: [Item]
}

struct RBSet: Decodable, Equatable {
    var setNumber: String
    var name: String
    var year: Int
    var themeID: Int
    var numParts: Int
    var imageURL: String?

    enum CodingKeys: String, CodingKey {
        case setNumber = "set_num"
        case name, year
        case themeID = "theme_id"
        case numParts = "num_parts"
        case imageURL = "set_img_url"
    }
}

struct RBPart: Decodable, Equatable {
    var partNumber: String
    var name: String
    var imageURL: String?

    enum CodingKeys: String, CodingKey {
        case partNumber = "part_num"
        case name
        case imageURL = "part_img_url"
    }
}

struct RBColor: Decodable, Equatable {
    var id: Int
    var name: String
    /// Hex without "#", for example "C91A09".
    var rgb: String?
}

struct RBSetPart: Decodable, Equatable {
    var part: RBPart
    var color: RBColor
    var quantity: Int
    var isSpare: Bool

    enum CodingKeys: String, CodingKey {
        case part, color, quantity
        case isSpare = "is_spare"
    }
}

// MARK: - Turning an inventory into lines to store

/// One part in one color, ready to become a Holding.
struct InventoryLine: Equatable {
    var partNumber: String
    var partName: String
    var colorID: Int
    var colorName: String
    var colorRGB: String
    var imageURL: String
    var quantity: Int
}

enum Inventory {
    /// Rebrickable can list the same part and color more than once in a set
    /// (once in the set itself, again inside a minifigure, again as a spare).
    /// This adds those rows together, so each part and color is one line.
    /// Lines keep the order Rebrickable gave.
    static func consolidate(_ rows: [RBSetPart], includeSpares: Bool) -> [InventoryLine] {
        var lines: [InventoryLine] = []
        var indexByKey: [String: Int] = [:]
        for row in rows where includeSpares || !row.isSpare {
            let key = "\(row.part.partNumber)|\(row.color.id)"
            if let index = indexByKey[key] {
                lines[index].quantity += row.quantity
            } else {
                indexByKey[key] = lines.count
                lines.append(InventoryLine(
                    partNumber: row.part.partNumber,
                    partName: row.part.name,
                    colorID: row.color.id,
                    colorName: row.color.name,
                    colorRGB: row.color.rgb ?? "",
                    imageURL: row.part.imageURL ?? "",
                    quantity: row.quantity
                ))
            }
        }
        return lines
    }
}
