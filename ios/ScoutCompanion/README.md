# Scout Companion for iOS

Local-network encrypted remote control for Scout on macOS.

## Architecture

- **Zero accounts, zero cloud**: Communicates strictly over the local Wi-Fi network via Bonjour (`_scout-remote._tcp`) and direct LAN HTTP with end-to-end **AES-256-GCM** encrypted envelopes.
- **Explicit pairing**: On the Mac, open **Scout → Settings → Companion**, enable the companion server, pin the commands you want to expose, and generate a short-lived **6-digit pairing code** (5-minute TTL, 5-attempt lockout).
- **Cryptographic protocol**:
  - Pairing derives a 256-bit AES-GCM key via **PBKDF2-SHA256** (100,000 iterations) over the 6-digit code + per-attempt random salt (`Crypto.swift` matches `resources/functions/companion.ts` byte-for-byte).
  - After pairing, every command list request and command execution payload is encrypted with a per-device 256-bit **AES-256-GCM** shared secret, a fresh 96-bit IV, a ±60s timestamp check, and a replay-rejecting nonce.
  - Only commands explicitly pinned in Scout Settings can be listed or executed. Revoking a device on the Mac takes effect immediately.

## Instant Mobile Use & iOS App Store Packaging

- **Immediate use on iPhone**: Open the local Wi-Fi URL shown in Scout Settings (`http://<mac-ip>:48621`) in Safari on iOS and tap **Add to Home Screen** — it speaks the exact same Web Crypto AES-256-GCM protocol.
- **Native iOS App Store release (separate product)**:
  - Create an iOS App target in Xcode importing this Swift package (`ios/ScoutCompanion`).
  - Declare `NSLocalNetworkUsageDescription` and `NSBonjourServices` (`["_scout-remote._tcp"]`) in `Info.plist`.
  - Use a separate App Store Connect iOS app record, signing profile, and review submission.
