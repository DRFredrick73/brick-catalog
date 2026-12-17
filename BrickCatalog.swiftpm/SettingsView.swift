import SwiftUI

/// Where the Rebrickable API key is kept on this iPad.
enum AppSettings {
    static let apiKeyKey = "rebrickableAPIKey"
}

struct SettingsView: View {
    var body: some View {
        NavigationStack {
            Form {
                APIKeySection()
                Section("About") {
                    Text("Part numbers, colors, and set inventories come from Rebrickable. LEGO® is a trademark of the LEGO Group, which does not sponsor or endorse this app.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Settings")
        }
    }
}

/// Enter and check the Rebrickable API key. Used in Settings and in Add Set.
struct APIKeySection: View {
    @AppStorage(AppSettings.apiKeyKey) private var apiKey = ""
    @State private var checkResult: String?
    @State private var checking = false

    var body: some View {
        Section {
            SecureField("Rebrickable API key", text: $apiKey)
                .textInputAutocapitalization(.never)
                .autocorrectionDisabled()
            Button {
                Task { await check() }
            } label: {
                HStack {
                    Text("Check key")
                    if checking {
                        Spacer()
                        ProgressView()
                    }
                }
            }
            .disabled(apiKey.trimmingCharacters(in: .whitespaces).isEmpty || checking)
            if let checkResult {
                Text(checkResult)
                    .font(.footnote)
            }
        } header: {
            Text("Rebrickable")
        } footer: {
            Text("Adding a set needs a free API key. Make a Rebrickable account, then go to Settings › API on rebrickable.com and copy the key here. It is kept only on this iPad.")
        }
    }

    private func check() async {
        checking = true
        defer { checking = false }
        do {
            // A small, well-known set makes a cheap test request.
            let set = try await RebrickableClient(apiKey: apiKey).set("6080-1")
            checkResult = "✓ Key works (found \(set.name))."
        } catch {
            checkResult = error.localizedDescription
        }
    }
}
