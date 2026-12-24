import SwiftUI

public struct ScoutCompanionView: View {
  @StateObject private var client = CompanionClient()
  @StateObject private var discovery = MacDiscovery()
  @State private var hostInput = "http://"
  @State private var pairingCode = ""
  @State private var deviceName = "iPhone"

  private let columns = [GridItem(.flexible(), spacing: 12), GridItem(.flexible(), spacing: 12)]

  public init() {}

  public var body: some View {
    NavigationStack {
      Group {
        if let session = client.session {
          ScrollView {
            LazyVGrid(columns: columns, spacing: 12) {
              ForEach(client.commands) { command in
                Button {
                  Task { await client.run(command) }
                } label: {
                  VStack(alignment: .leading, spacing: 8) {
                    Text(command.kind.uppercased())
                      .font(.caption2.weight(.semibold))
                      .foregroundStyle(.secondary)
                    Spacer(minLength: 8)
                    Text(command.title)
                      .font(.headline)
                      .foregroundStyle(.primary)
                      .multilineTextAlignment(.leading)
                  }
                  .frame(maxWidth: .infinity, minHeight: 88, alignment: .leading)
                  .padding(14)
                  .background(.thinMaterial, in: RoundedRectangle(cornerRadius: 16))
                }
                .buttonStyle(.plain)
              }
            }
            .padding()
            if !client.statusMessage.isEmpty {
              Text(client.statusMessage)
                .font(.footnote)
                .foregroundStyle(.secondary)
                .padding(.horizontal)
            }
          }
          .navigationTitle(session.macName)
          .toolbar {
            ToolbarItem(placement: .primaryAction) {
              Button("Refresh") { Task { try? await client.refreshCommands() } }
            }
            ToolbarItem(placement: .cancellationAction) {
              Button("Unpair", role: .destructive) { client.unpair() }
            }
          }
        }
        else {
          Form {
            Section("Nearby Macs on Wi-Fi") {
              if discovery.macs.isEmpty {
                Text("Enable Companion in Scout Settings on your Mac, then ensure both devices are on the same Wi-Fi network.")
                  .font(.footnote)
                  .foregroundStyle(.secondary)
              }
              ForEach(discovery.macs) { mac in
                Button(mac.name) {
                  hostInput = "http://\(mac.host):\(mac.port)"
                }
              }
            }
            Section("Local Pairing") {
              TextField("Mac address (http://192.168.x.x:48621)", text: $hostInput)
                .autocorrectionDisabled()
              TextField("Device name", text: $deviceName)
              TextField("6-digit code shown on Mac", text: $pairingCode)
                .autocorrectionDisabled()
              Button("Pair Over Local Network") {
                Task {
                  do {
                    try await client.pair(baseUrl: hostInput, code: pairingCode, deviceName: deviceName)
                  }
                  catch {
                    client.statusMessage = "Pairing failed. Check the code and Wi-Fi network."
                  }
                }
              }
              .disabled(pairingCode.count != 6 || hostInput.isEmpty)
            }
            if !client.statusMessage.isEmpty {
              Section {
                Text(client.statusMessage).foregroundStyle(.secondary)
              }
            }
          }
          .navigationTitle("Scout Companion")
        }
      }
      .onAppear { discovery.start() }
      .onDisappear { discovery.stop() }
    }
  }
}
