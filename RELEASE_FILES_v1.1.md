# Pulcro Suite v1.1.0 — Checklist de archivos (Git vs Ignorados)

Resumen exacto basado en `git ls-files` (**71** archivos rastreados actualmente) y `git status --ignored --short` (**5** archivos nuevos por añadir para `v1.1.0` incluyendo esta lista y `README.en.md`).

Total incluido en el push `v1.1.0`: **76 archivos**.

---

## 1. Archivos incluidos en el push `v1.1.0`

### CI/CD y GitHub (9 archivos)
- [x] `.github/ISSUE_TEMPLATE/bug_report.yml`
- [x] `.github/ISSUE_TEMPLATE/config.yml`
- [x] `.github/ISSUE_TEMPLATE/feature_request.yml`
- [x] `.github/dependabot.yml`
- [x] `.github/pull_request_template.md`
- [x] `.github/workflows/build.yml` *(modificado — compila ES + EN para `v1.1.0`)*
- [x] `.github/workflows/ci.yml` *(incluye `cargo test` y `cargo clippy` en `windows-latest`)*
- [x] `.editorconfig`
- [x] `.gitattributes`

### Configuración y Documentación (17 archivos)
- [x] `.gitignore` *(modificado)*
- [x] `.agents/skills/pulcro-tauri-rust/SKILL.md`
- [x] `AGENTS.md`
- [x] `CODE_OF_CONDUCT.md`
- [x] `CONTRIBUTING.md`
- [x] `LICENSE`
- [x] `README.md` *(actualizado para v1.1.0)*
- [x] `README.en.md` *(nuevo — documentación completa en inglés)*
- [x] `RELEASE_FILES_v1.1.md` *(nuevo — este checklist)*
- [x] `SECURITY.md`
- [x] `especificaci_n_t_cnica_y_arquitectura_suite_de_optimizaci_n_windows.md`
- [x] `index.html`
- [x] `package.json` *(modificado — versión `1.1.0`)*
- [x] `package-lock.json`
- [x] `tsconfig.json`
- [x] `tsconfig.node.json`
- [x] `vite.config.ts`

### Backend Rust / Tauri (`src-tauri/`, 24 archivos)
- [x] `src-tauri/Cargo.toml` *(modificado)*
- [x] `src-tauri/Cargo.lock`
- [x] `src-tauri/build.rs`
- [x] `src-tauri/tauri.conf.json` *(modificado — v1.1.0, `es-ES`/`Spanish`, CSP estricta)*
- [x] `src-tauri/tauri.en.conf.json` *(nuevo — overlay v1.1.0, `Pulcro Suite EN`, `com.pulcro.suite.en`, `en-US`/`English`)*
- [x] `src-tauri/capabilities/default.json`
- [x] `src-tauri/icons/128x128.png`
- [x] `src-tauri/icons/32x32.png`
- [x] `src-tauri/icons/icon.ico`
- [x] `src-tauri/src/main.rs`
- [x] `src-tauri/src/state.rs` *(modificado)*
- [x] `src-tauri/src/modules/mod.rs`
- [x] `src-tauri/src/modules/apps.rs`
- [x] `src-tauri/src/modules/cleaner.rs`
- [x] `src-tauri/src/modules/desktop.rs`
- [x] `src-tauri/src/modules/drivers.rs`
- [x] `src-tauri/src/modules/hooks.rs`
- [x] `src-tauri/src/modules/jobs.rs`
- [x] `src-tauri/src/modules/privacy.rs`
- [x] `src-tauri/src/modules/privacy_catalog.json` *(46 ajustes en 10 categorías)*
- [x] `src-tauri/src/modules/processes.rs`
- [x] `src-tauri/src/modules/startup.rs`
- [x] `src-tauri/src/modules/telemetry.rs`
- [x] `src-tauri/src/modules/updater.rs`

### Frontend React / TypeScript (`src/`, 26 archivos)
- [x] `src/App.tsx` *(modificado)*
- [x] `src/i18n.tsx` *(nuevo — selector y textos ES/EN)*
- [x] `src/index.css`
- [x] `src/main.tsx`
- [x] `src/vite-env.d.ts` *(nuevo)*
- [x] `src/types/ipc.ts` *(modificado)*
- [x] `src/context/JobsContext.tsx`
- [x] `src/components/AppUpdatesTab.tsx`
- [x] `src/components/CircularGauge.tsx`
- [x] `src/components/JobsDrawer.tsx`
- [x] `src/components/LiveChart.tsx`
- [x] `src/components/Sidebar.tsx`
- [x] `src/views/About.tsx`
- [x] `src/views/Applications.tsx`
- [x] `src/views/Cleaner.tsx`
- [x] `src/views/Dashboard.tsx`
- [x] `src/views/Desktop.tsx`
- [x] `src/views/Drivers.tsx`
- [x] `src/views/Keyboard.tsx`
- [x] `src/views/Launcher.tsx`
- [x] `src/views/LaunchpadOverlay.tsx`
- [x] `src/views/Performance.tsx`
- [x] `src/views/Privacy.tsx`
- [x] `src/views/Processes.tsx`
- [x] `src/views/Settings.tsx`
- [x] `src/views/Startup.tsx`

---

## 2. Archivos y carpetas ignorados por `.gitignore`

Estos elementos **no** se suben al repositorio:

| Ruta / Patrón | Estado actual en disco | Motivo |
| :--- | :--- | :--- |
| `node_modules/` | Presente (`!!`) | Dependencias npm (se instalan en CI con `npm install`). |
| `dist/` | Presente (`!!`) | Build temporal del frontend generado por Vite. |
| `dist-ssr/` | Patrón activo | Salida SSR opcional. |
| `src-tauri/target/` | Presente (`!!`) | Artefactos de compilación Rust/Tauri. |
| `src-tauri/gen/` | Patrón activo | Archivos generados por Tauri CLI. |
| `transcript_full.jsonl` | Presente (`!!`) | Transcripción local de sesión. |
| `CONVERSACION_EXPORT.md` | Patrón activo | Exportación local de conversación. |
| `*.tmp` | Patrón activo | Archivos temporales. |
| `*.log` | Patrón activo | Registros locales. |
| `.vscode/*` (excepto `!.vscode/extensions.json`), `.idea/` | Patrón activo | Configuración local de IDE. |
| `*.local`, `src-tauri/tauri.*.local.json` | Patrón activo | Configuraciones locales privadas. |
| `.DS_Store`, `Thumbs.db` | Patrón activo | Metadatos del sistema operativo. |

---

## 3. Artefactos de release generados por GitHub Actions (`v1.1.0`)

Generados automáticamente por [`.github/workflows/build.yml`](./.github/workflows/build.yml) en runners `windows-latest` y subidos como *draft release* `v1.1.0`:

| Edición | Identificador | Instaladores generados |
| :--- | :--- | :--- |
| **Español (`Pulcro Suite`)** | `com.pulcro.suite` | Instalador NSIS (`.exe`, idioma `Spanish`) e instalador WiX (`.msi`, idioma `es-ES`). |
| **Inglés (`Pulcro Suite EN`)** | `com.pulcro.suite.en` | Instalador NSIS (`.exe`, idioma `English`) e instalador WiX (`.msi`, idioma `en-US`). |
