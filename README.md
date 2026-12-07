<div align="center">
  <img src="assets/logo.svg" width="88" height="88" alt="AuraClash Logo" />
  <h1>AuraClash</h1>
  <p>
    基于 <a href="https://github.com/MetaCubeX/mihomo">mihomo</a> 内核的跨平台代理与分流诊断客户端<br />
    连接级规则溯源 · 本地订阅聚合清洗 · 故障闭合（Fail-Closed）全网防泄漏保护
  </p>
  <p>
    <strong>简体中文</strong> · <a href="README.en.md">English</a>
  </p>
  <p>
    <img src="https://img.shields.io/badge/Version-0.2.0-2563eb?style=flat-square" alt="Version 0.2.0" />
    <img src="https://img.shields.io/badge/Core-mihomo%20v1.19-0ea5e9?style=flat-square" alt="Core mihomo v1.19" />
    <img src="https://img.shields.io/badge/Platforms-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Android-475569?style=flat-square" alt="Platforms" />
    <a href="LICENSE"><img src="https://img.shields.io/badge/License-GPL--3.0-16a34a?style=flat-square" alt="License GPL-3.0" /></a>
  </p>
</div>

---

AuraClash 是一款基于 **Tauri v2 + React 19 + Rust + Go (mihomo)** 构建的现代跨平台网络代理客户端。它在保留与 mihomo / Clash 生态高度兼容的同时，着力解决高频工程痛点：**“连接为什么走了某个出口”**、**“多订阅源如何免部署清洗编排”** 以及 **“代理失效或系统重启时如何做到零本地直连泄漏”**。

## 目录

- [核心能力](#核心能力)
- [跨平台支持](#跨平台支持)
- [系统架构](#系统架构)
- [开发环境与快速开始](#开发环境与快速开始)
- [打包与发行形态](#打包与发行形态)
- [测试与质量验证](#测试与质量验证)
- [目录结构](#目录结构)
- [技术文档索引](#技术文档索引)
- [开源许可证与致谢](#开源许可证与致谢)

---

## 核心能力

### 1. 连接级规则命中回溯与热改写

- **精准溯源**：点击任意活跃或历史连接，直接展示命中的规则序号及其原始出处（具体订阅文件的第几行、哪一个覆写模块或自定义置顶规则）。
- **当场改写与热重载**：可在连接详情中一键将目标域名或规则改为直连或指定策略组，自动生成规则并热重载生效，无需翻找冗长 YAML 配置文件。

### 2. 零副作用分流模拟器

- 输入任意网址、域名或 IP（可选附带进程名），在内核内存中完整推演 `DNS 解析路径 → 规则链匹配 → 策略组落点与前置链`。
- 全程**不建立真实外网连接、不污染历史连接与流量命中统计**，适合在发布分流策略前离线验证规则优先级。

### 3. AuraSub 本地订阅聚合与清洗

无需部署外部 Sub-Store 或第三方转换服务，全部解析、清洗与编译均在本地 Rust 层完成：

- **多格式融合**：原生支持 Clash YAML、Base64、SIP008 及常见单链分享协议（VLESS / Trojan / Hysteria2 / TUIC / VMess / Shadowsocks）。
- **伪节点过滤与指纹去重**：自动剔除到期时间、剩余流量提示等伪节点；按真实连接指纹去重，同时保留同入口不同凭证、SNI 或传输层参数的节点。
- **地区与倍率识别**：内置地区与线路倍率标准化命名，并支持将“落地池”节点自动挂载至前置代理组，零手工 YAML 编排即可构建链式代理。

### 4. 全网零直连防漏与系统级严格隔离

针对高敏感网络环境，AuraClash 提供覆盖应用层与操作系统防火墙层的双重 Fail-Closed（故障闭合）保护：

- **单节点防漏锁定（安全工具）**：
  - **节点准入核验**：启用前自动对目标出口执行多源公网 IP、ASN 与通道一致性探测，确认出口有效且无本地混流后再接管。
  - **零直连运行态编译**：启用后自动剔除配置中全部 `DIRECT`、局域网绕行规则与远程 `proxy-providers` / `rule-providers`，出口节点锁定为字面量公网 IP，强制 Fake-IP DNS 经代理解析；同时清理切换前的历史残留连接。
  - **客户端后台请求零回退**：内置账号校验、订阅拉取、节点延迟测试与更新探测在保护开启时强制启用 `proxy_only` 约束，禁止任何直连或失败降级直连。
  - **异常锁死（Fail-Closed）**：桌面端强制开启 `strict-route` TUN 接管；Android 端无条件接管 IPv4 / IPv6 双栈路由（`::/0`）并自动禁用分应用排除，当内核异常退出、未就绪或租约失效时保持 TUN 黑洞锁死状态，绝不交还本地网关。
- **系统防火墙级整机隔离**：
  - 提供独立特权守护进程 **`aura-isolation`**（Windows 基于 **WFP** 过滤引擎，Linux 基于 **`nftables` + 策略路由**）及 macOS **`AuraGuard`** 系统助手（基于独立 PF 锚点），在操作系统内核防火墙层封堵除受控代理节点外的所有非隧道公网出站流量。
  - 状态快照原子持久化，支持异常崩溃、强杀或断电重启后的恢复与管理员紧急解锁。

### 5. 网络体检与流媒体 / AI 可用性探测

- **多服务可用性检测**：经指定代理出口探测 Claude、ChatGPT、Gemini、Netflix、YouTube Premium、Disney+ 与 TikTok 的真实连通与解锁状态。
- **出口 IP 画像**：展示出口 IP 的 ASN、RIR 注册机构、原生/广播属性及住宅/机房倾向判定。
- **传输与泄漏体检**：支持 STUN 检测当前出口 NAT 类型（判断联机与 P2P 友好度），以及 DNS、IPv6 与 WebRTC 泄漏检查。

### 6. 无侵入覆写模块与进程级路由

- **零代码覆写**：域名嗅探、DNS 防泄漏、QUIC 降级、WebRTC 阻断、广告过滤、局域网直连、GEO 镜像等开关独立叠加于原始订阅之上，远程订阅刷新后仍然持续生效。
- **进程级流量与一键分流**：按应用进程实时聚合上传/下载速率与累计流量，支持将任意应用一键绑定至指定策略组或节点（自动生成置顶 `PROCESS-NAME` 规则）。

### 7. 本机多维流量统计

- 内核按小时聚合代理与直连流量统计，支持按节点、应用进程、规则分类、主域名钻取，并提供“星期 × 时段”使用习惯热力图。
- 所有明细数据默认仅存储于本机（保留 180 天）；针对配合托管后台的运营版本，支持在用户明确知情下的分级上报协议与流量保护策略（详见 [docs/PANEL_PROTOCOL.md](docs/PANEL_PROTOCOL.md)）。

---

## 跨平台支持

| 平台 | 构建产物 | 流量接管机制 | 系统级防漏 / 严格隔离 |
| --- | --- | --- | --- |
| **Windows (x64)** | NSIS 安装包（`*_x64-setup.exe`） | 系统代理 / Wintun (`strict-route` TUN) | 单节点防漏锁定 + `aura-isolation` Windows 服务（WFP 防火墙规则） |
| **Linux (x64 / arm64)** | Debian 软件包（`*_amd64.deb` 等） | 系统代理 / TUN | 单节点防漏锁定 + `aura-isolation` systemd 守护进程（`nftables` + 策略路由） |
| **macOS (arm64 / x64)** | App Bundle / DMG | 系统代理 / utun TUN | 单节点防漏锁定 + `AuraGuard` Swift 系统助手（PF 独立锚点） |
| **Android (arm64-v8a)** | V2/V3 签名 APK（`*_arm64.apk`） | 独立 `:vpn` 前台服务（`AuraVpnService` + `libauracore.so`） | IPv4/IPv6 全接管 + `strictLock` 内核故障黑洞锁死 + 引导开启系统「始终开启 VPN / 阻止未使用 VPN 的连接」 |

---

## 系统架构

```text
┌─────────────────────────── AuraClash 控制面 (Tauri v2) ───────────────────────────┐
│                                                                                   │
│   React 19 + TypeScript + Tailwind v4 UI                                          │
│   · 桌面端侧边导航 / 窄屏与移动端底部 Dock · ⌘K/Ctrl+K 命令面板 · CodeMirror YAML │
│             │ Tauri IPC                                │ HTTP / WebSocket         │
│             ▼                                          │ (随机密钥鉴权)            │
│   Rust 后端 (`src-tauri`)                              │                          │
│   · 配置编译流水线（订阅 → AuraSub 聚合 → 覆写模块 → 自定义规则 → 运行时安全投影） │
│   · 规则序号 ↔ 源文件行号映射 · 系统代理租约与清理 · 账号会话与 Ed25519 离线验签   │
└─────────────────────────┬───────────────────────────────────┬─────────────────────┘
                          │                                   │
         桌面端 sidecar (`-watch-parent`)      Android `:vpn` 前台服务 + Unix Socket
         Windows Job / Unix 父进程监护         16 KB 页对齐 `libauracore.so` + `protect()`
                          │                                   │
                          ▼                                   ▼
┌────────────────────────────── AuraCore 数据面 (Go) ───────────────────────────────┐
│  嵌入 MetaCubeX/mihomo v1.19                                                      │
│  · 原版控制器 API：127.0.0.1:19097（兼容第三方 Web UI，仅监听本地回环）             │
│  · Aura 扩展 API： 127.0.0.1:19098（/aura/simulate、/probe、/ipinfo、/nat 等）     │
└─────────────────────────────────────────────────────────┬─────────────────────────┘
                                                          │ 仅放行已核验节点与安全通道
                                                          ▼
┌───────────────────────── 系统级防火墙守护 (`guard` / 助手) ─────────────────────────┐
│  Windows: `aura-isolation` (WFP 过滤器)                                           │
│  Linux:   `aura-isolation` (`nftables` + ip rule)                                 │
│  macOS:   `AuraGuard` (`com.apple/000.auraclash.guard` PF Anchor)                 │
└───────────────────────────────────────────────────────────────────────────────────┘
```

### 安全设计边界

- **本地控制面隔离**：控制器与扩展 API 默认仅绑定 `127.0.0.1` 回环地址，并由客户端按设备生成高熵随机密钥进行鉴权，不向局域网暴露控制端口。
- **防孤儿进程保护**：桌面端 Go 内核在 Windows 下绑定 Job Object 并监听父进程句柄，在 Unix 下持续监控父进程存活；前端或主进程被强制终止后内核立即回收退出。
- **凭证不落盘暴露**：运营版令牌优先存放于系统凭据库（macOS Keychain / Windows Credential Manager，Linux 等受限环境以 `0600` 权限单独存放），导出备份文件时自动排除登录会话与私钥。

---

## 开发环境与快速开始

### 环境依赖

| 组件 | 版本要求 | 说明 |
| --- | --- | --- |
| **Node.js** | `>= 22` | 随附 `npm` 管理前端与构建脚本 |
| **Rust** | `stable`（建议 `>= 1.90`） | Windows 需使用 `x86_64-pc-windows-msvc`（搭配 VS Build Tools C++ 桌面开发组件）；打包 Android 需添加 `aarch64-linux-android` target |
| **Go** | `>= 1.27.3` | 精确版本以 [core/go.mod](core/go.mod) 为准 |
| **Linux 桌面开发** | 系统依赖 | 需安装 `libwebkit2gtk-4.1-dev`、`libayatana-appindicator3-dev`、`librsvg2-dev` 等 Tauri 2 构建依赖 |
| **Android 构建** | JDK 21 + Android SDK / NDK | 需安装 Android SDK Platform 36、Build-Tools、CMake/Ninja 与 NDK |

### 本地运行

```bash
# 1. 安装前端依赖
npm ci

# 2. 编译 Go 数据面内核 (输出至 src-tauri/binaries/)
npm run core:build

# 3. 启动完整 Tauri 桌面开发环境
npm run tauri dev
```

如果仅调试界面交互而不需要启动系统内核，可启动纯浏览器 Mock 模式：

```bash
npm run dev
# 在浏览器中访问 http://localhost:1420/?mock
```

---

## 打包与发行形态

项目支持在本机一键交叉/原生构建各平台发行包，产物及校验文件 `SHA256SUMS` 统一输出至 `packages/` 目录（详细步骤见 [docs/LOCAL_BUILD.md](docs/LOCAL_BUILD.md)）：

```bash
# 按需打包指定平台（不传参数时自动构建当前宿主环境支持的目标）
npm run pack -- windows
npm run pack -- linux           # Windows 下可自动调用 Docker Desktop / WSL2 容器构建
npm run pack -- linux-arm64
npm run pack -- macos           # 需在 macOS 上执行
npm run pack -- android         # 生成 16 KB 页对齐且完成 V2/V3 签名的 arm64 APK
```

### 通用开源版 vs 托管运营版

AuraClash 支持通过构建期环境变量在**免登录通用客户端**与**自建后台托管版本**之间切换：

- **通用基础版（默认）**：未设置 `AURA_API_BASE`（或设置 `AURA_PACK_ENV=none`）时，构建出纯本地客户端，免账号直接导入任意 Clash / 单链订阅使用。
- **托管运营版**：复制 [.env.example](.env.example) 为 `.env.local`（已被 `.gitignore` 忽略，切勿提交到仓库），按需填入：
  - `AURA_API_BASE`：后端 API 地址，多个域名可用英文逗号分隔，配合后台签名域名列表实现自动故障切换；
  - `AURA_LEASE_PUBLIC_KEY`：Ed25519 离线租约与域名列表验签公钥（32 字节 Base64）；
  - `AURA_UPDATER_PUBKEY` / `TAURI_SIGNING_PRIVATE_KEY`（可选）：启用托管在线更新包验签。

---

## 测试与质量验证

```bash
# 一键运行本机全量检查（Go fmt/vet/test/交叉编译 + 前端类型/单测/构建 + Guard + Rust clippy & cargo test）
npm run check

# 分模块执行测试
(cd core && go test -race ./...)      # Go 内核扩展、并发竞态与防护路由测试
(cd guard && cargo test)             # 防火墙隔离策略引擎测试
(cd src-tauri && cargo test)         # 配置流水线、AuraSub、安全模式及端到端管线测试
npm test                             # Vitest 前端组件与状态机单测
npm run typecheck                    # TypeScript 严格类型检查
```

在 macOS / Linux 上如需在独立 `HOME` 沙箱中启动真实可执行文件进行全链路验证（不污染本机代理与网络配置）：

```bash
npm run core:build && npm run test:app
```

---

## 目录结构

```text
.
├── assets/             # 应用矢量图标与托盘图标资源
├── core/               # AuraCore 数据面：嵌入 mihomo 与 /aura 扩展接口（Go）
├── guard/              # 系统级严格隔离策略引擎与 Windows/Linux 特权服务（Rust）
├── service/macos/      # macOS PF 锚点守护助手 AuraGuard（Swift）
├── src-tauri/          # Tauri v2 桌面及 Android 控制面与原生 VPN 插件（Rust / Kotlin）
│   └── gen/android/    # Android 工程骨架与 AuraVpnService（:vpn 进程与 Socket 桥接）
├── src/                # React 19 + TypeScript + Tailwind v4 前端界面与状态管理
├── scripts/            # 内核构建、全端打包、全量检查与端到端实测脚本
└── docs/               # 架构设计、协议规范、打包交接与测试验证文档
```

---

## 技术文档索引

| 文档 | 说明 |
| --- | --- |
| [docs/LOCAL_BUILD.md](docs/LOCAL_BUILD.md) | Windows / macOS / Linux / Android 本机工具链配置与一键打包指南 |
| [docs/CONNECTION_SERVICE.md](docs/CONNECTION_SERVICE.md) | 独立连接控制、系统代理/TUN 状态机、租约恢复与真机隔离测试 |
| [docs/CLAUDE_ROUTING.md](docs/CLAUDE_ROUTING.md) | 单节点防漏锁定（安全工具）与节点出口校验、故障闭合恢复机制 |
| [docs/NETWORK_ISOLATION.md](docs/NETWORK_ISOLATION.md) | 操作系统防火墙级严格隔离架构与崩溃恢复设计 |
| [docs/MACOS_GUARD.md](docs/MACOS_GUARD.md) | macOS `AuraGuard` 特权助手权限签名与 PF 规则锚点隔离规范 |
| [docs/ACCOUNT_API.md](docs/ACCOUNT_API.md) | 托管账号注册登录、设备激活与离线凭证验签接口协议 |
| [docs/PANEL_PROTOCOL.md](docs/PANEL_PROTOCOL.md) | 匿名/分级用量汇总上报协议与公告通道规范 |

---

## 开源许可证与致谢

- 本项目以 **[GPL-3.0-only](LICENSE)** 开源许可证发布。由于 AuraCore 直接以 Go 库方式静态/原生链接 [MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo)（GPL-3.0），任何基于本仓库源码的二次分发均需遵守 GPL-3.0 开源合规要求。
- 感谢 **[MetaCubeX/mihomo](https://github.com/MetaCubeX/mihomo)** 提供高性能核心代理引擎，以及 **[Tauri](https://tauri.app/)** 提供轻量跨平台桌面与移动应用运行时。
