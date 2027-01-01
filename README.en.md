# Pulcro Suite v1.1.0

[Español](./README.md) | **English**

[![Build Pulcro Suite](https://github.com/Thejosem4/Pulcro/actions/workflows/build.yml/badge.svg)](https://github.com/Thejosem4/Pulcro/actions/workflows/build.yml)
[![CI](https://github.com/Thejosem4/Pulcro/actions/workflows/ci.yml/badge.svg)](https://github.com/Thejosem4/Pulcro/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/Version-1.1.0-0ea5e9)](https://github.com/Thejosem4/Pulcro/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](./LICENSE)
[![Platform](https://img.shields.io/badge/Platform-Windows%2010%2F11-0078D6?logo=windows&logoColor=white)](https://github.com/Thejosem4/Pulcro/releases)
[![Stack](https://img.shields.io/badge/Stack-Tauri%20v2%20%2B%20Rust%20%2B%20React-orange)](https://v2.tauri.app/)
[![Privacy](https://img.shields.io/badge/Privacy-Zero%20telemetry-2ea44f)](./SECURITY.md)

A lightweight optimization, monitoring, and maintenance suite for **Windows 10 and Windows 11**, built with **Tauri v2 (Rust)** and **React + TypeScript + Tailwind CSS**. Designed with a minimalist, local-first, bilingual (Spanish/English), low-overhead architecture.

---

## What's New in v1.1.0

- **Separate Spanish and English Builds:** `.github/workflows/build.yml` produces two standalone Windows installers in the `v1.1.0` draft release: **Pulcro Suite** (Spanish, `com.pulcro.suite`) and **Pulcro Suite EN** (English, `com.pulcro.suite.en` via `src-tauri/tauri.en.conf.json`).
- **Live ES/EN Language Switcher:** New `src/i18n.tsx` module allowing instant language switching in **Settings**, persisted in `%APPDATA%\Pulcro\config.json` (`language` field).
- **Privacy Overhaul:**
  - External JSON catalog (`src-tauri/src/modules/privacy_catalog.json`) with **46 tweaks** across 10 categories: *Telemetry & Diagnostics* (4), *Telemetry Services* (2), *Suggestions & Ads* (5), *AI: Copilot & Recall* (8), *Search & Bing in Start* (3), *Widgets & Taskbar* (2), *Typing & Activity Collection* (4), *Edge* (8), *Explorer* (6), and *Gaming* (4).
  - True original-state undo backup (`privacy_backup.json`) for accurate rollback.
  - Verified restore points before applying critical tweaks.
  - Explicit partial-failure reporting when individual tweaks lack permissions or are unavailable.
  - Windows Update **drift detector** to catch reverted settings.
  - Measured **Before / After** impact report (`privacy_baseline.json`).
  - Privacy profile export and import.
- **Startup Logos & Friendly Names:** `startup.rs` and `Startup.tsx` display application icons and human-readable names for startup entries.
- **Improved Application Size Calculation:** Bounded and cached size scanning in `apps.rs` for Win32 apps (including those missing `EstimatedSize` in the Registry) and UWP packages.
- **Phase 4 Taskbar Settings:** `desktop.rs` and `Desktop.tsx` add `SHAppBarMessage` auto-hide, button combining, clock seconds, *End Task* option, multi-monitor taskbar settings, badges/flashing, and accent color.
- **Performance & Responsiveness Fixes:**
  - Async `spawn_blocking` offloading across backend commands to keep the UI thread responsive.
  - Throttled disk refresh.
  - `LiveChart` observer decoupling.
  - Batched `job-progress-line` progress events.
  - In-flight polling guards to prevent overlapping metric queries.
  - Lazy loading for `LaunchpadOverlay`.
  - Debounced sliders and color picker controls.
- **Hardened Security & CI:**
  - Strict **Content Security Policy (CSP)** in `src-tauri/tauri.conf.json`.
  - Automated CI in [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) running TypeScript/Vite checks on Ubuntu and **`cargo test` + `cargo clippy`** on `windows-latest`.

---

## Features by Module

| Module | Description |
| :--- | :--- |
| **Monitoring** | *Dashboard*, real-time performance (CPU, RAM, network, throttled disk refresh), and process list with native SVG/Canvas charts and in-flight polling guards. |
| **Cleaner & Applications** | Safe temp/cache scanning and cleanup, Win32/UWP app management with bounded and cached size calculation, leftover scanner, and on-demand updater (**WinGet**, `pip`, `npm`, `scoop`, `choco`). |
| **Privacy & Startup** | 46 tweaks in `privacy_catalog.json`, true undo backup (`privacy_backup.json`), verified restore points, drift detector, Before/After report (`privacy_baseline.json`), export/import profiles, and startup manager with logos and friendly names. |
| **Drivers & Backup** | CIM/WMI inventory, `pnputil` backup/restore, and signed driver updates via the Windows Update API with a prior restore point. |
| **Persistent Job Manager** | Sequential Rust queue (`jobs.rs`) with batched `job-progress-line` events and a minimizable floating drawer: installs and updates keep running when switching tabs or minimizing to the tray. |
| **System Hooks & Launchpad** | Floating acrylic Start menu replacement (lazy-loaded `LaunchpadOverlay`) with clean native icons (no shortcut arrow) and F1–F12 remapping via `WH_KEYBOARD_LL`. |
| **Desktop & Taskbar** | Native customization (hide icons, alignment, search, widgets, transparency, wallpaper, dark mode, `SHAppBarMessage` auto-hide, button combining, clock seconds, *End Task*, multi-monitor taskbar, badges/flashing, and accent color) backed up to `%APPDATA%\Pulcro\desktop_backup.json`. |
| **UI, Language & Settings** | Live **ES/EN** language switcher, **System / Dark / Light** themes, lightweight `lucide-react` icons, and local preferences in `%APPDATA%\Pulcro\config.json`. |

---

## Architecture & Optimization Principles

Pulcro Suite is built to stay out of your way when you don't need it:

- **Dynamic Polling (`Arc<AtomicBool>`):** The backend only queries real-time metrics (CPU, RAM, network, processes) while the window is visible and focused. Minimizing to the System Tray pauses polling to **0% CPU**.
- **Throttling & In-Flight Guards:** Charts update at **1000 ms (1 Hz)**, the process list at **2000 ms (0.5 Hz)**, disk refreshes are throttled, and in-flight guards prevent overlapping calls.
- **Non-blocking UI Thread:** Heavy backend commands run via `spawn_blocking`, `job-progress-line` events are batched, and sliders/color pickers are debounced.
- **Isolated Hooks:** `WH_KEYBOARD_LL` runs on a dedicated Rust thread with zero heap allocations inside the callback.
- **Local-first Security:** Strict CSP in `tauri.conf.json`, zero telemetry or external analytics; all configuration and backups stay in `%APPDATA%\Pulcro\`.
- **Idle Target:** ~25–45 MB RAM and < 1% CPU while minimized.

See [AGENTS.md](./AGENTS.md) for detailed architecture rules and module ownership.

---

## Download

1. Go to the [**Releases**](https://github.com/Thejosem4/Pulcro/releases) page.
2. Pick the build for your language:
   - **Spanish:** `Pulcro Suite` (NSIS `.exe` / WiX `.msi`, `es-ES`).
   - **English:** `Pulcro Suite EN` (NSIS `.exe` / WiX `.msi`, `en-US`).
3. Run the installer or executable directly (automated `v1.1.0` builds are initially published as a *draft release* from GitHub Actions).
4. You can also switch languages at any time in **Settings** without reinstalling.

---

## Building & CI

### Recommended: Cloud Builds via GitHub Actions (zero local disk bloat)

To avoid installing *VS Build Tools* and accumulating several GB locally (`src-tauri/target/`), the project uses two official workflows:

- **[`.github/workflows/build.yml`](./.github/workflows/build.yml):** Runs on `windows-latest` with `tauri-apps/tauri-action@v0` on every `push` to `main` or manual `workflow_dispatch`. Builds both **Pulcro Suite (ES)** and **Pulcro Suite EN (EN)** `.exe`/`.msi` installers into the `v1.1.0` *draft release*.
- **[`.github/workflows/ci.yml`](./.github/workflows/ci.yml):** Runs on `pull_request` and `push` to `main`:
  - `ubuntu-latest`: `npx tsc --noEmit`, `npm run build`, and `npm audit --audit-level=high`.
  - `windows-latest`: `cargo test` and `cargo clippy --all-targets -- -W clippy::all`.

### Lightweight Local Validation (Frontend)

To check types and bundle the frontend locally:

```bash
npm install
npx tsc --noEmit
npm run build
```

---

## Project Structure

```text
Pulcro/
├── .github/
│   ├── ISSUE_TEMPLATE/        # Bug report and feature request templates
│   ├── workflows/
│   │   ├── build.yml          # ES + EN Windows release build (draft v1.1.0)
│   │   └── ci.yml             # Frontend checks + cargo test & clippy on Windows
│   ├── dependabot.yml
│   └── pull_request_template.md
├── src/                       # React + TypeScript + Tailwind CSS frontend
│   ├── components/            # CircularGauge, LiveChart, Sidebar, AppUpdatesTab, JobsDrawer
│   ├── context/               # JobsContext (global background task state)
│   ├── types/ipc.ts           # Typed IPC contracts with Rust
│   ├── views/                 # Dashboard, Performance, Processes, Cleaner, Applications,
│   │                          # Privacy, Startup, Drivers, Launcher, LaunchpadOverlay,
│   │                          # Keyboard, Desktop, Settings, About
│   ├── App.tsx
│   ├── i18n.tsx               # Live ES/EN language switcher & strings
│   ├── index.css
│   ├── main.tsx
│   └── vite-env.d.ts
├── src-tauri/                 # Tauri v2 native backend (Rust)
│   ├── capabilities/
│   ├── icons/
│   ├── src/
│   │   ├── modules/           # apps, cleaner, desktop, drivers, hooks, jobs,
│   │   │                      # privacy, privacy_catalog.json, processes,
│   │   │                      # startup, telemetry, updater
│   │   ├── main.rs
│   │   └── state.rs
│   ├── Cargo.toml
│   ├── tauri.conf.json        # ES config (com.pulcro.suite, strict CSP)
│   └── tauri.en.conf.json     # EN config overlay (com.pulcro.suite.en)
├── AGENTS.md                  # Architecture rules and conventions
├── CODE_OF_CONDUCT.md         # Code of conduct
├── CONTRIBUTING.md            # Contribution guide
├── LICENSE                    # MIT License
├── README.md                  # Spanish documentation
├── README.en.md               # English documentation
├── RELEASE_FILES_v1.1.md      # Checklist of tracked vs ignored files
├── SECURITY.md                # Security & privacy policy
└── package.json
```

---

## Documentation & Community

- **Spanish version:** [README.md](./README.md)
- **v1.1.0 release file checklist:** [RELEASE_FILES_v1.1.md](./RELEASE_FILES_v1.1.md)
- **Security & vulnerabilities:** [SECURITY.md](./SECURITY.md)
- **Contributing:** [CONTRIBUTING.md](./CONTRIBUTING.md)
- **Code of conduct:** [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)
- **Architecture & agent rules:** [AGENTS.md](./AGENTS.md)
- **License:** [MIT](./LICENSE) © 2026 Thejosem4 / Pulcro Suite
