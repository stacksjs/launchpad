# First-Party GitHub OAuth Onboarding Evaluation

This document records the security and distribution evaluation for Scout's first-party GitHub OAuth onboarding (follow-up from #10, tracked in #37).

## Protocol Decision: Device Flow (RFC 8628) as Primary, PAT Fallback Preserved

| Approach | Embedded Client Secret? | Works in Mac App Store Sandbox? | Works in Direct Download? | Needs Local Callback Port / Custom URL Scheme? | Decision |
| --- | --- | --- | --- | --- | --- |
| **GitHub Device Flow (RFC 8628)** | **No** (public `client_id` only) | **Yes** (outbound HTTPS only) | **Yes** (outbound HTTPS only) | **No** | **Selected primary OAuth flow** |
| **Authorization Code + PKCE (S256)** | No for GitHub Apps with PKCE; requires registered callback URI | Yes with `ASWebAuthenticationSession` or custom URL scheme | Yes with custom URL scheme or loopback callback | Yes (`scout://` scheme or loopback callback) | Supported via S256 helper (`createPkcePair`, `buildGitHubPkceAuthorizeUrl`) for future GitHub App callback flows |
| **Personal Access Token (PAT)** | No | **Yes** | **Yes** | **No** | **Preserved as explicit fallback** |

### Why Device Flow Fits Scout Best

1. **Zero embedded client secret:** Both GitHub OAuth Apps (with Device Flow enabled) and GitHub Apps accept `POST https://github.com/login/device/code` and `POST https://github.com/login/oauth/access_token` with only a public `client_id`. No secret is ever compiled into the desktop bundle or helper binary.
2. **Identical behavior in Mac App Store and direct-download builds:** Device Flow opens `https://github.com/login/device` in the user's default browser and polls over outbound HTTPS (`com.apple.security.network.client`). It does not require opening an external listening port, avoiding port conflicts and preserving Scout's loopback-only App Store policy.
3. **WKWebView CORS-safe loopback proxy:** Because `github.com/login/device/code` and `github.com/login/oauth/access_token` do not send CORS headers, Scout proxies those two outbound HTTPS calls through its authenticated local backend (`app/Desktop/github-oauth.ts`) with `cache-control: private, no-store` and never writes any token to SQLite.
4. **Strict Keychain-only secret storage:** The renderer stores the access token (`token`) and optional OAuth session metadata (`oauth_meta`, including expiry and optional refresh token for GitHub App user-to-server tokens) exclusively under macOS Keychain service `com.stacksjs.launchpad.github`. Settings export (`transfer.ts`), SQLite models, and local usage logs never touch GitHub tokens.
5. **Phishing resistance:** Verification URLs returned by the device endpoint are strictly validated to `https://github.com/login...` before Scout ever displays or opens them.

## Token Lifecycle & Error Handling

- **Pending & rate-limit backoff:** `authorization_pending` continues polling at `intervalSeconds` (`>= 5s`); `slow_down` strictly raises the poll interval by at least `+5s` per RFC 8628.
- **Expiry & cancellation:** Local `expiresAt` is enforced before polling; `expired_token`, `access_denied`, and `AbortSignal` cancellation terminate cleanly without mutating saved Keychain credentials.
- **Expiring GitHub App tokens:** If an OAuth token carries `expires_in` and `refresh_token`, `restoreGitHub()` detects expiry (`isGitHubTokenExpired`) and refreshes via `/api/github-oauth/refresh` (updating Keychain atomically) before calling `fetchGitHubViewer`, or clears the expired session cleanly with a prompt to sign in again.
- **PAT fallback:** Manual personal access token entry remains available in Settings at all times and works without configuring a GitHub OAuth `client_id`.
