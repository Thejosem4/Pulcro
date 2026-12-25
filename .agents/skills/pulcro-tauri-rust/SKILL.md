---
name: pulcro-tauri-rust
description: Desarrollo ultra-ligero en Rust, Tauri v2 y Windows API para Pulcro Suite sin compilación local, integrando las skills de actionbook/rust-skills.
---

# Estándares de Desarrollo — Pulcro Suite

## 1. Flujo de Validación (Sin MSVC Local)
- **NO ejecutar `cargo build`, `cargo check` ni `cargo clippy` en local** si no hay `link.exe` / VS Build Tools instalados (el disco `C:` tiene espacio limitado).
- **Validación de Frontend obligatoria** tras cualquier cambio en `src/`:
  1. `npx tsc --noEmit`
  2. `npm run build`
- **Revisión estática rigurosa de Rust** antes de hacer `push`:
  - Verificar manualmente cada `use`, feature flag en `src-tauri/Cargo.toml` (`windows 0.58`), firma de función Win32, lifetimes y tipos de retorno (`Result<T, String>`).
  - La compilación nativa (`cargo check` + `tauri build`) corre en `windows-latest` vía `.github/workflows/build.yml`.

## 2. Uso Integrado de `actionbook/rust-skills`
Antes o durante la edición de código Rust en `src-tauri/`, aplicar las prácticas de las skills instaladas en `~/.agents/skills/`:
- **Propiedad y memoria (`m01-ownership`, `m10-performance`):** evitar `.clone()` innecesarios; pasar `&str` / `&[u8]`; usar iteradores idiomáticos.
- **Errores (`m06-error-handling`, `m15-anti-pattern`):** cero `.unwrap()` o `.expect()` en código de producción (usar `?`, `map_err`, `unwrap_or_default`, o `if let Ok(...)`); evitar pánicos en comandos Tauri o hilos en segundo plano.
- **Concurrencia (`m07-concurrency`):** usar `Arc<AtomicBool>` / `AtomicU32` para flags de estado; no mantener `MutexGuard` bloqueado mientras se ejecutan subprocesos o esperas (`spawn_blocking` / `std::process::Command`).
- **Ciclo de vida y `unsafe` (`m12-lifecycle`, `unsafe-checker`):** todo `HANDLE`, `HICON`, `HDC`, `HBITMAP` o `CoInitializeEx` (`S_OK` / `S_FALSE` vs `RPC_E_CHANGED_MODE`) debe liberarse explícitamente en todas las rutas de retorno.

## 3. Contratos IPC, Tauri v2 y Capacidades
- **Sincronización estricta:** Todo `#[tauri::command]` en `src-tauri/src/modules/` debe registrarse en `tauri::generate_handler![]` en `src-tauri/src/main.rs` y reflejarse exactamente en `src/types/ipc.ts` (recordar conversión `snake_case` Rust ↔ `camelCase` JS en parámetros).
- **Permisos Tauri v2:** Declarar permisos en `src-tauri/capabilities/default.json` (nunca sintaxis Tauri v1).
- **Ventanas separadas:** `"main"` (gestión, `JobsProvider`, `JobsDrawer`) vs `"launchpad"` (ultraligera, sin polling ni timers).

## 4. Windows API (`windows 0.58`) y Subprocesos
- **Cero ventanas de consola:** Todo `std::process::Command` externo (`powershell.exe`, `cmd.exe`, `pnputil.exe`, `winget`, `sc.exe`, `taskkill.exe`, `pip`, `npm`, `scoop`, `choco`) DEBE usar `.creation_flags(0x0800_0000)` (`CREATE_NO_WINDOW`).
- **Comillas Win32:** Al ejecutar `UninstallString` o comandos con comillas internas vía `cmd.exe /C`, usar `CommandExt::raw_arg` (no `.args()`) y manejar elevación UAC (`ShellExecuteExW` con `"runas"`).
- **Sin deadlocks de pipes:** Cuando un subproceso use `Stdio::piped()` en `stdout` y `stderr`, drenar **ambos** en hilos separados.
- **Hooks `WH_KEYBOARD_LL`:** Cero asignaciones de *heap* (`String`, `Vec`, `Box`, `Mutex::lock`) dentro del callback `low_level_keyboard_proc`.

## 5. Presupuesto de Recursos (Objetivo: 25–45 MB RAM / < 1 % CPU)
- **Polling dinámico:** Pausar telemetría cuando `polling_active` sea `false` (ventana oculta en bandeja o sin foco).
- **Cero procesos residentes extra:** WinGet, gestores Dev, Drivers y Escritorio corren 100 % bajo demanda o en la cola secuencial `JobsManager` (`jobs.rs`).
