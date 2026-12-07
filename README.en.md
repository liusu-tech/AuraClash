<div align="center">
  <img src="assets/logo.svg" width="88" height="88" alt="AuraClash Logo" />
  <h1>AuraClash</h1>
  <p>
    Cross-Platform Proxy &amp; Traffic Diagnostics Client Powered by <a href="https://github.com/MetaCubeX/mihomo">mihomo</a><br />
    Connection-Level Rule Attribution · Local Subscription Compiler · Fail-Closed Leak Protection
  </p>
  <p>
    <a href="README.md">简体中文</a> · <strong>English</strong>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Version-0.2.0-2563eb?style=flat-square" alt="Version 0.2.0" />
    <img src="https://img.shields.io/badge/Core-mihomo%20v1.19-0ea5e9?style=flat-square" alt="Core mihomo v1.19" />
    <img src="https://img.shields.io/badge/Platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-475569?style=flat-square" alt="Platforms" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0-16a34a?style=flat-square" alt="License GPL-3.0" /></a>
  </p>
</div>

---

AuraClash is a cross-platform network proxy client built with **Tauri v2, React 19, Rust, and Go (mihomo)**. While staying fully compatible with the mihomo / Clash ecosystem, it focuses on three practical engineering problems: **explaining exactly which rule matched each connection**, **compiling and cleaning multiple subscriptions locally without external converters**, and **enforcing fail-closed leak protection so traffic never silently falls back to the local network**.

## Table of Contents

- [Key Capabilities](#key-capabilities)
- [Platform Support](#platform-support)
- [Architecture](#architecture)
- [Development & Quick Start](#development--quick-start)
- [Packaging & Distribution Modes](#packaging--distribution-modes)
- [Testing & Verification](#testing--verification)
- [Repository Layout](#repository-layout)
- [Technical Documentation](#technical-documentation)
- [License & Acknowledgements](#license--acknowledgements)

---

## Key Capabilities

### 1. Connection-Level Rule Attribution & Live Rewrite

- **Rule Source Mapping**: Click any active or historical connection to inspect the exact matched rule index and its upstream source—down to the profile line number, override module, or user-defined pinned rule.
- **One-Click Rewrite & Hot Reload**: Reassign a domain or connection directly to `DIRECT` or a target proxy group from the connection inspector and hot-reload the active configuration immediately.

### 2. Zero-Side-Effect Routing Simulator

- Enter any URL, hostname, or IP address (with an optional process name) to run a dry-run simulation inside the core.
- Traces the full pipeline (`DNS resolution mode → matched rule → outbound node & proxy chain`) **without establishing real outbound connections or polluting traffic statistics**.

### 3. AuraSub Local Subscription Compiler

All parsing, normalization, deduplication, and proxy-chaining run locally in Rust—no self-hosted Sub-Store service required:

- **Multi-Format Ingestion**: Combines Clash YAML, Base64 lists, SIP008 feeds, and standalone share URIs (`VLESS`, `Trojan`, `Hysteria2`, `TUIC`, `VMess`, `Shadowsocks`).
- **Noise Filtering & Fingerprint Deduplication**: Strips informational pseudo-nodes (expiry/quota banners) and deduplicates endpoints by real connection fingerprint while preserving distinct credentials, SNI, or transport settings.
- **Region Normalization & Landing Chains**: Recognizes regions and billing multipliers automatically and attaches landing-pool relays behind selectable front proxy groups without hand-editing YAML.

### 4. Fail-Closed Leak Protection & OS-Level Isolation

For high-sensitivity environments, AuraClash provides two complementary layers of zero-direct enforcement:

- **Single-Node Leak Lock (Safety Tool)**:
  - **Pre-Activation Node Verification**: Verifies public exit IP, ASN metadata, and relay reachability across independent sources before locking traffic onto the target node.
  - **Zero-Direct Runtime Projection**: Strips all `DIRECT` rules, LAN bypasses, and remote `proxy-providers` / `rule-providers`, pins the outbound node to a literal public IP, forces Fake-IP DoH resolution through the locked proxy, and closes pre-existing connections.
  - **Strict `proxy_only` Client Requests**: Internal HTTP/TCP tasks (account sync, profile refresh, latency checks, update checks) are strictly prohibited from falling back to direct connections while protection is active.
  - **Fail-Closed Lockout**: Forces `strict-route` TUN capture on desktop; on Android, captures both IPv4 and IPv6 (`::/0`) unconditionally, disables per-app exclusions, and holds the TUN interface in a blackhole `strictLock` state if the core crashes, stops, or hits lease limits.
- **OS Firewall Isolation**:
  - Ships a dedicated privileged daemon **`aura-isolation`** (**Windows Filtering Platform / WFP** on Windows; **`nftables` + policy routing** on Linux) and **`AuraGuard`** on macOS (isolated PF anchor), blocking all non-tunneled public egress at the kernel firewall boundary with crash/reboot state recovery.

### 5. Network Diagnostics & Service Probing

- **Service Reachability Probing**: Evaluates exit availability for Claude, ChatGPT, Gemini, Netflix, YouTube Premium, Disney+, and TikTok over any selected outbound group.
- **Exit IP Profiling**: Queries ASN, RIR, native vs. announced status, and residential vs. datacenter heuristics.
- **Transport & Leak Checks**: Detects NAT behavior via STUN and checks for DNS, IPv6, and WebRTC leaks.

### 6. Non-Destructive Overrides & Per-Process Routing

- **Composable Override Modules**: Toggle domain sniffing, DNS leak prevention, QUIC downgrade, WebRTC blocking, ad-blocking, LAN direct rules, and GEO mirrors independently of remote subscription updates.
- **Process Aggregation**: Aggregates live throughput and cumulative usage by process and lets you pin any application to a specific outbound with a top-priority `PROCESS-NAME` rule.

### 7. Local Multi-Dimensional Traffic Analytics

- Hourly traffic aggregation in the core with drill-downs by node, application process, rule category, root domain, and weekday × hour activity heatmaps.
- Detailed usage records remain stored locally (180-day retention). When built with managed account integration, optional telemetry adheres to explicit user consent and tiered reporting rules documented in [docs/PANEL_PROTOCOL.md](docs/PANEL_PROTOCOL.md).

---

## Platform Support

| Platform | Package Output | Traffic Capture | Leak Protection & Isolation |
| --- | --- | --- | --- |
| **Windows (x64)** | NSIS Installer (`*_x64-setup.exe`) | System Proxy / Wintun (`strict-route` TUN) | Single-node leak lock + `aura-isolation` Windows service (WFP) |
| **Linux (x64 / arm64)** | Debian Package (`*_amd64.deb`, etc.) | System Proxy / TUN | Single-node leak lock + `aura-isolation` systemd daemon (`nftables` + ip rule) |
| **macOS (arm64 / x64)** | App Bundle / DMG | System Proxy / utun TUN | Single-node leak lock + `AuraGuard` Swift helper (PF anchor) |
| **Android (arm64-v8a)** | V2/V3 Signed APK (`*_arm64.apk`) | Isolated `:vpn` foreground service (`AuraVpnService` + `libauracore.so`) | Dual-stack IPv4/IPv6 capture + `strictLock` TUN blackhole + guided Android *Always-on VPN* & *Block connections without VPN* |

---

## Architecture

```text
┌──────────────────────── AuraClash Control Plane (Tauri v2) ────────────────────────┐
│                                                                                    │
│   React 19 + TypeScript + Tailwind v4 UI                                           │
│   · Desktop Sidebar / Responsive Mobile Dock · ⌘K/Ctrl+K Palette · CodeMirror YAML │
│             │ Tauri IPC                                │ HTTP / WebSocket          │
│             ▼                                          │ (Random Per-Device Secret)│
│   Rust Backend (`src-tauri`)                           │                           │
│   · Config Pipeline (Profiles → AuraSub → Overrides → Custom Rules → Safe Overlay) │
│   · Rule Line-Number Attribution · Proxy Lease · Account & Ed25519 Lease Verifier  │
└─────────────────────────┬───────────────────────────────────┬──────────────────────┘
                          │                                   │
         Desktop Sidecar (`-watch-parent`)     Android `:vpn` Service + Unix Socket
         Windows Job / Unix Parent Monitor     16 KB Page-Aligned `libauracore.so`
                          │                                   │
                          ▼                                   ▼
┌──────────────────────────── AuraCore Data Plane (Go) ──────────────────────────────┐
│  Embedded MetaCubeX/mihomo v1.19                                                   │
│  · Controller API: 127.0.0.1:19097 (Loopback-only, compatible with external UIs)   │
│  · Aura API:       127.0.0.1:19098 (/aura/simulate, /probe, /ipinfo, /nat, etc.)   │
└─────────────────────────────────────────────────────────┬──────────────────────────┘
                                                          │ Verified Egress Only
                                                          ▼
┌──────────────────── OS Firewall Isolation (`guard` / Helper) ──────────────────────┐
│  Windows: `aura-isolation` (Windows Filtering Platform)                            │
│  Linux:   `aura-isolation` (`nftables` + policy routing)                           │
│  macOS:   `AuraGuard` (`com.apple/000.auraclash.guard` PF Anchor)                  │
└────────────────────────────────────────────────────────────────────────────────────┘
```

### Security Boundaries

- **Loopback-Only Control Surface**: Both the controller API and Aura extension API bind exclusively to `127.0.0.1` and require a per-installation random secret.
- **No Orphaned Core Processes**: Desktop sidecars terminate immediately when the parent UI exits or is killed (Windows Job Objects / parent wait handles; Unix parent process watchdog).
- **Credential Isolation**: Managed account tokens use OS secure storage where available (macOS Keychain / Windows Credential Manager, `0600` isolated storage otherwise) and are excluded from configuration backups.

---

## Development & Quick Start

### Prerequisites

| Tool | Requirement | Notes |
| --- | --- | --- |
| **Node.js** | `>= 22` | Includes `npm` for frontend builds and orchestration scripts |
| **Rust** | `stable` (`>= 1.90` recommended) | Windows requires `x86_64-pc-windows-msvc` (VS C++ Build Tools); Android builds require `aarch64-linux-android` target |
| **Go** | `>= 1.27.3` | Exact toolchain version specified in [core/go.mod](core/go.mod) |
| **Linux Desktop** | System libraries | Tauri 2 build dependencies such as `libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev` |
| **Android Builds** | JDK 21 + Android SDK / NDK | Android SDK Platform 36, Build-Tools, CMake/Ninja, and NDK |

### Running Locally

```bash
# 1. Install frontend dependencies
npm ci

# 2. Build the Go AuraCore binary into src-tauri/binaries/
npm run core:build

# 3. Launch the Tauri desktop app in development mode
npm run tauri dev
```

For UI-only iteration with simulated backend data:

```bash
npm run dev
# Open http://localhost:1420/?mock in a browser
```

---

## Packaging & Distribution Modes

Local release packaging across all supported platforms outputs installers and `SHA256SUMS` into `packages/` (see [docs/LOCAL_BUILD.md](docs/LOCAL_BUILD.md) for platform details):

```bash
# Package a specific target (omit arguments to build all targets supported on the host)
npm run pack -- windows
npm run pack -- linux           # Automatically uses Docker Desktop or WSL2 Docker from Windows
npm run pack -- linux-arm64
npm run pack -- macos           # Must run on macOS
npm run pack -- android         # Produces 16 KB page-aligned, V2/V3 signed arm64 APK
```

### Standalone Open-Source Build vs. Managed Deployment Build

AuraClash supports two build configurations controlled at package time:

- **Standalone Build (Default)**: Without `AURA_API_BASE` set (or with `AURA_PACK_ENV=none`), the application builds as a standalone client with no login gate—users can import any Clash or share-link subscription directly.
- **Managed Deployment Build**: Copy [.env.example](.env.example) to `.env.local` (ignored by Git) and configure:
  - `AURA_API_BASE`: Comma-separated HTTPS API endpoints with signed backup-domain failover;
  - `AURA_LEASE_PUBLIC_KEY`: Base64-encoded 32-byte Ed25519 public key for offline lease & domain-list verification;
  - `AURA_UPDATER_PUBKEY` / `TAURI_SIGNING_PRIVATE_KEY` *(optional)*: Signed in-app updates served via the managed backend.

---

## Testing & Verification

```bash
# Run the full host verification suite (Go fmt/vet/test/cross-build + Web typecheck/tests/build + Guard + Rust clippy & cargo test)
npm run check

# Run individual test suites
(cd core && go test -race ./...)      # Go core extensions, concurrency race checks & protection rules
(cd guard && cargo test)             # Firewall isolation policy engine tests
(cd src-tauri && cargo test)         # Config pipeline, AuraSub, safety mode & pipeline E2E tests
npm test                             # Vitest frontend unit & component tests
npm run typecheck                    # Strict TypeScript check
```

On macOS / Linux, run isolated end-to-end tests against a real compiled binary without modifying host proxy or network settings:

```bash
npm run core:build && npm run test:app
```

---

## Repository Layout

```text
.
├── assets/             # Vector app icon and system tray icon assets
├── core/               # AuraCore data plane: embedded mihomo + /aura extension endpoints (Go)
├── guard/              # OS-level isolation policy engine and Windows/Linux privileged daemons (Rust)
├── service/macos/      # macOS PF anchor helper AuraGuard (Swift)
├── src-tauri/          # Tauri v2 desktop/mobile backend and Android VPN bridge (Rust / Kotlin)
│   └── gen/android/    # Android Gradle project & AuraVpnService (:vpn process)
├── src/                # React 19 + TypeScript + Tailwind v4 UI and Zustand stores
├── scripts/            # Core build, multi-platform packaging, checks, and E2E scripts
└── docs/               # Architecture specifications, protocols, build handoffs, and audit records
```

---

## Technical Documentation

| Document | Summary |
| --- | --- |
| [docs/LOCAL_BUILD.md](docs/LOCAL_BUILD.md) | Host toolchain setup and local packaging guide for Windows, macOS, Linux, and Android |
| [docs/CONNECTION_SERVICE.md](docs/CONNECTION_SERVICE.md) | Connection lifecycle, proxy/TUN lease ownership, crash recovery, and E2E checks |
| [docs/CLAUDE_ROUTING.md](docs/CLAUDE_ROUTING.md) | Single-node leak lock, exit verification, and fail-closed recovery |
| [docs/NETWORK_ISOLATION.md](docs/NETWORK_ISOLATION.md) | System firewall isolation architecture and state-snapshot recovery |
| [docs/MACOS_GUARD.md](docs/MACOS_GUARD.md) | macOS `AuraGuard` code-signing verification and PF anchor isolation |
| [docs/ACCOUNT_API.md](docs/ACCOUNT_API.md) | Managed account authentication, device activation, and lease signature protocol |
| [docs/PANEL_PROTOCOL.md](docs/PANEL_PROTOCOL.md) | Tiered hourly usage reporting protocol and announcement feed |

---

## License & Acknowledgements

- Licensed under **[GPL-3.0-only](LICENSE)**. Because AuraCore links [MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo) (GPL-3.0) directly as a Go library, redistributions of this project or derivative works must comply with GPL-3.0.
- Built on top of **[MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo)** and **[Tauri](https://tauri.app/)**.

