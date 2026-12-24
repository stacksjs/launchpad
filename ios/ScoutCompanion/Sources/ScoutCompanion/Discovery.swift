import Foundation
import Network

public struct DiscoveredMac: Identifiable, Hashable, Sendable {
  public let id: String
  public let name: String
  public let host: String
  public let port: Int
}

/// Discovers Scout Macs advertising `_scout-remote._tcp` on the local Wi-Fi network via Bonjour.
/// Zero hosted service and zero accounts — only Macs on the same LAN appear.
@MainActor
public final class MacDiscovery: ObservableObject {
  @Published public private(set) var macs: [DiscoveredMac] = []
  private var browser: NWBrowser?

  public init() {}

  public func start() {
    stop()
    let params = NWParameters()
    params.includePeerToPeer = false
    let browser = NWBrowser(for: .bonjour(type: "_scout-remote._tcp", domain: "local."), using: params)
    browser.browseResultsChangedHandler = { [weak self] results, _ in
      Task { @MainActor in
        guard let self else { return }
        var found: [DiscoveredMac] = []
        for result in results {
          if case let .service(name, _, domain, _) = result.endpoint {
            found.append(DiscoveredMac(id: "\(name).\(domain)", name: name, host: "\(name).local", port: 48621))
          }
        }
        self.macs = found
      }
    }
    browser.start(queue: .main)
    self.browser = browser
  }

  public func stop() {
    browser?.cancel()
    browser = nil
  }
}
