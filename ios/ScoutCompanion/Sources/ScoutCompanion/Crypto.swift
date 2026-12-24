import Foundation
import CryptoKit
import CommonCrypto

public struct EncryptedEnvelope: Codable, Sendable {
  public let v: Int
  public let iv: String
  public let ct: String

  public init(v: Int = 1, iv: String, ct: String) {
    self.v = v
    self.iv = iv
    self.ct = ct
  }
}

public struct CompanionPayload<T: Codable>: Codable {
  public let ts: Int64
  public let nonce: String
  public let data: T
}

public enum CompanionCryptoError: Error {
  case invalidKey
  case keyDerivationFailed
  case invalidEnvelope
}

/// Wire-compatible with `resources/functions/companion.ts` (PBKDF2-SHA256 100k + AES-256-GCM).
public enum CompanionCrypto {
  public static func derivePairingKey(code: String, saltBase64: String) throws -> SymmetricKey {
    guard let salt = Data(base64Encoded: saltBase64),
          let password = code.trimmingCharacters(in: .whitespacesAndNewlines).data(using: .utf8)
    else { throw CompanionCryptoError.invalidKey }

    var derived = Data(count: 32)
    let status = derived.withUnsafeMutableBytes { derivedPtr in
      salt.withUnsafeBytes { saltPtr in
        password.withUnsafeBytes { passPtr in
          CCKeyDerivationPBKDF(
            CCPBKDFAlgorithm(kCCPBKDF2),
            passPtr.bindMemory(to: Int8.self).baseAddress,
            password.count,
            saltPtr.bindMemory(to: UInt8.self).baseAddress,
            salt.count,
            CCPseudoRandomAlgorithm(kCCPRFHmacAlgSHA256),
            100_000,
            derivedPtr.bindMemory(to: UInt8.self).baseAddress,
            32
          )
        }
      }
    }
    guard status == kCCSuccess else { throw CompanionCryptoError.keyDerivationFailed }
    return SymmetricKey(data: derived)
  }

  public static func importDeviceKey(base64: String) throws -> SymmetricKey {
    guard let raw = Data(base64Encoded: base64), raw.count == 32 else {
      throw CompanionCryptoError.invalidKey
    }
    return SymmetricKey(data: raw)
  }

  public static func encrypt<T: Codable>(_ value: T, using key: SymmetricKey) throws -> EncryptedEnvelope {
    var nonceBytes = [UInt8](repeating: 0, count: 12)
    _ = SecRandomCopyBytes(kSecRandomDefault, nonceBytes.count, &nonceBytes)
    let payload = CompanionPayload(
      ts: Int64(Date().timeIntervalSince1970 * 1000),
      nonce: Data(nonceBytes).base64EncodedString(),
      data: value
    )
    let plaintext = try JSONEncoder().encode(payload)
    let sealed = try AES.GCM.seal(plaintext, using: key)
    let combined = sealed.ciphertext + sealed.tag
    return EncryptedEnvelope(
      v: 1,
      iv: Data(sealed.nonce).base64EncodedString(),
      ct: combined.base64EncodedString()
    )
  }

  public static func decrypt<T: Codable>(_ envelope: EncryptedEnvelope, as type: T.Type, using key: SymmetricKey) throws -> T {
    guard envelope.v == 1,
          let ivData = Data(base64Encoded: envelope.iv),
          let ctAndTag = Data(base64Encoded: envelope.ct),
          ctAndTag.count >= 17
    else { throw CompanionCryptoError.invalidEnvelope }

    let nonce = try AES.GCM.Nonce(data: ivData)
    let ciphertext = ctAndTag.prefix(ctAndTag.count - 16)
    let tag = ctAndTag.suffix(16)
    let box = try AES.GCM.SealedBox(nonce: nonce, ciphertext: ciphertext, tag: tag)
    let plaintext = try AES.GCM.open(box, using: key)
    let decoded = try JSONDecoder().decode(CompanionPayload<T>.self, from: plaintext)
    return decoded.data
  }
}
