import Foundation
import CryptoKit

public struct CompanionCommand: Identifiable, Codable, Sendable {
  public let id: Int
  public let title: String
  public let kind: String
  public let alias: String
}

public struct PairedMacSession: Codable, Sendable {
  public let baseUrl: String
  public let deviceId: String
  public let sharedSecret: String
  public let macName: String
}

@MainActor
public final class CompanionClient: ObservableObject {
  @Published public var session: PairedMacSession?
  @Published public var commands: [CompanionCommand] = []
  @Published public var statusMessage: String = ""

  private let defaultsKey = "com.stacksjs.scout.companion.session"

  public init() {
    if let data = UserDefaults.standard.data(forKey: defaultsKey),
       let decoded = try? JSONDecoder().decode(PairedMacSession.self, from: data) {
      self.session = decoded
    }
  }

  public func pair(baseUrl: String, code: String, deviceName: String) async throws {
    guard let url = URL(string: "\(baseUrl)/companion/pair") else { throw URLError(.badURL) }
    var saltBytes = [UInt8](repeating: 0, count: 16)
    _ = SecRandomCopyBytes(kSecRandomDefault, saltBytes.count, &saltBytes)
    let salt = Data(saltBytes).base64EncodedString()
    let pairingKey = try CompanionCrypto.derivePairingKey(code: code, saltBase64: salt)

    struct PairReq: Codable { let deviceName: String }
    struct PairBody: Codable { let salt: String; let envelope: EncryptedEnvelope }
    struct PairResEnvelope: Codable { let envelope: EncryptedEnvelope }
    struct PairReply: Codable { let deviceId: String; let sharedSecret: String; let macName: String }

    var req = URLRequest(url: url)
    req.httpMethod = "POST"
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.httpBody = try JSONEncoder().encode(PairBody(
      salt: salt,
      envelope: try CompanionCrypto.encrypt(PairReq(deviceName: deviceName), using: pairingKey)
    ))

    let (data, response) = try await URLSession.shared.data(for: req)
    guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
      throw URLError(.userAuthenticationRequired)
    }
    let wrapped = try JSONDecoder().decode(PairResEnvelope.self, from: data)
    let reply = try CompanionCrypto.decrypt(wrapped.envelope, as: PairReply.self, using: pairingKey)
    let newSession = PairedMacSession(baseUrl: baseUrl, deviceId: reply.deviceId, sharedSecret: reply.sharedSecret, macName: reply.macName)
    self.session = newSession
    if let encoded = try? JSONEncoder().encode(newSession) {
      UserDefaults.standard.set(encoded, forKey: defaultsKey)
    }
    try await refreshCommands()
  }

  public func refreshCommands() async throws {
    guard let session, let url = URL(string: "\(session.baseUrl)/companion/commands") else { return }
    let key = try CompanionCrypto.importDeviceKey(base64: session.sharedSecret)
    struct ListReq: Codable { let action: String }
    struct SignedBody: Codable { let deviceId: String; let envelope: EncryptedEnvelope }
    struct ResEnvelope: Codable { let envelope: EncryptedEnvelope }

    var req = URLRequest(url: url)
    req.httpMethod = "POST"
    req.setValue("application/json", forHTTPHeaderField: "Content-Type")
    req.httpBody = try JSONEncoder().encode(SignedBody(
      deviceId: session.deviceId,
      envelope: try CompanionCrypto.encrypt(ListReq(action: "list"), using: key)
    ))
    let (data, response) = try await URLSession.shared.data(for: req)
    guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
      throw URLError(.userAuthenticationRequired)
    }
    let wrapped = try JSONDecoder().decode(ResEnvelope.self, from: data)
    self.commands = try CompanionCrypto.decrypt(wrapped.envelope, as: [CompanionCommand].self, using: key)
  }

  public func run(_ command: CompanionCommand) async {
    guard let session, let url = URL(string: "\(session.baseUrl)/companion/run") else { return }
    do {
      let key = try CompanionCrypto.importDeviceKey(base64: session.sharedSecret)
      struct RunReq: Codable { let commandId: Int }
      struct SignedBody: Codable { let deviceId: String; let envelope: EncryptedEnvelope }
      struct ResEnvelope: Codable { let envelope: EncryptedEnvelope }
      struct RunReply: Codable { let ok: Bool; let message: String }

      var req = URLRequest(url: url)
      req.httpMethod = "POST"
      req.setValue("application/json", forHTTPHeaderField: "Content-Type")
      req.httpBody = try JSONEncoder().encode(SignedBody(
        deviceId: session.deviceId,
        envelope: try CompanionCrypto.encrypt(RunReq(commandId: command.id), using: key)
      ))
      let (data, response) = try await URLSession.shared.data(for: req)
      guard let http = response as? HTTPURLResponse, (200...299).contains(http.statusCode) else {
        statusMessage = "Mac refused \(command.title)."
        return
      }
      let wrapped = try JSONDecoder().decode(ResEnvelope.self, from: data)
      let reply = try CompanionCrypto.decrypt(wrapped.envelope, as: RunReply.self, using: key)
      statusMessage = reply.message
    }
    catch {
      statusMessage = "Could not reach \(session.macName) on the local network."
    }
  }

  public func unpair() {
    session = nil
    commands = []
    statusMessage = ""
    UserDefaults.standard.removeObject(forKey: defaultsKey)
  }
}
