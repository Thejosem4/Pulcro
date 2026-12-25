# Pulcro Suite — Arquitectura y Reglas de Agentes

Suite de optimización para Windows ("Pulcro Clone") construida con **Tauri v2 (Rust)** + **React/Vite/TypeScript/Tailwind CSS**.
Especificación maestra: [especificaci_n_t_cnica_y_arquitectura_suite_de_optimizaci_n_windows.md](./especificaci_n_t_cnica_y_arquitectura_suite_de_optimizaci_n_windows.md).

## Reglas Innegociables de Optimización
1. **Polling dinámico:** El backend solo consulta métricas en tiempo real (CPU, RAM, Red, Procesos) cuando la ventana está visible y enfocada (`Arc<AtomicBool>`). Si se minimiza a la bandeja (*System Tray*), el polling se pausa a **0 % CPU**.
2. **Throttling:** Gráficas a `1000 ms` (1 Hz); listado de procesos a `2000 ms` (0.5 Hz).
3. **Hooks aislados:** `WH_KEYBOARD_LL` en hilo dedicado en Rust sin asignaciones de heap dentro del callback.
4. **Cero telemetría / Local-first:** Configuración y reglas en `%APPDATA%\Pulcro\config.json`.
5. **Objetivo en reposo:** ~25–45 MB RAM, < 1 % CPU minimizado.

## Propiedad de Archivos (Evitar Colisiones)

| Rol | Subagente | Archivos Asignados |
| :--- | :--- | :--- |
| **Orquestador** | (Agente principal) | `Cargo.toml`, `tauri.conf.json`, `src-tauri/src/main.rs`, `src-tauri/src/state.rs`, `src/App.tsx`, `src/types/ipc.ts` |
| **Agente 1 (Monitorización)** | `pulcro-monitor` | `src-tauri/src/modules/telemetry.rs`, `src-tauri/src/modules/processes.rs`, `src/components/CircularGauge.tsx`, `src/components/LiveChart.tsx`, `src/views/Dashboard.tsx`, `src/views/Performance.tsx`, `src/views/Processes.tsx` |
| **Agente 2 (Limpieza y Apps)** | `pulcro-cleaner` | `src-tauri/src/modules/cleaner.rs`, `src-tauri/src/modules/apps.rs`, `src/views/Cleaner.tsx`, `src/views/Applications.tsx` |
| **Agente 3 (Privacidad y Arranque)** | `pulcro-privacy` | `src-tauri/src/modules/privacy.rs`, `src-tauri/src/modules/startup.rs`, `src/views/Privacy.tsx`, `src/views/Startup.tsx` |
| **Agente 4 (Hooks de Sistema)** | `pulcro-hooks` | `src-tauri/src/modules/hooks.rs`, `src/views/Launcher.tsx`, `src/views/Keyboard.tsx` |
| **Agente 5 (UI System y QA)** | `pulcro-ui` | `src/index.css`, `src/components/Sidebar.tsx`, `src/views/Settings.tsx`, `src/views/About.tsx` |

## Convenciones
- Todos los comandos Tauri se declaran como `pub fn` / `pub async fn` con `#[tauri::command]` dentro de su módulo correspondiente y retornan `Result<T, String>`.
- No modificar archivos fuera de los asignados al propio agente.
- UI en **español**, minimalista estilo *CleanMyMac*, compatible con tema **Sistema / Oscuro / Claro** usando variables CSS definidas en `src/index.css`.
- Usar `lucide-react` para iconos ligeros y SVGs/Canvas nativos para anillos y gráficas (sin Chart.js ni Recharts).

## Compilación y CI/CD (GitHub Actions)
- **Sin compilación nativa local:** El disco `C:` tiene espacio limitado; **no** instalar VS Build Tools localmente ni subir `src-tauri/target/` o `node_modules/`.
- **Pipeline oficial:** [.github/workflows/build.yml](./.github/workflows/build.yml) compila en `windows-latest` con `tauri-apps/tauri-action@v0` en cada `push` a `main` o ejecución manual (`workflow_dispatch`), generando el `.exe` e instalador como *draft release* (`v0.1.0`).
- **Validación local permitida:** `npx tsc --noEmit` y `npm run build` (ligeros en disco). La validación de Rust/Tauri (`cargo` + enlazado MSVC) corre en GitHub Actions.

## Skills Activas (Rust + Tauri v2 + Windows)
- Todo agente que trabaje en `src-tauri/` debe seguir [.agents/skills/pulcro-tauri-rust/SKILL.md](./.agents/skills/pulcro-tauri-rust/SKILL.md) y aplicar las skills globales de `actionbook/rust-skills` (`m01-ownership`, `m06-error-handling`, `m07-concurrency`, `m10-performance`, `m12-lifecycle`, `m15-anti-pattern`, `unsafe-checker`, `coding-guidelines`).
