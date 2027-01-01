# Pulcro Suite v1.1.0

**Español** | [English](./README.en.md)

[![Build Pulcro Suite](https://github.com/Thejosem4/Pulcro/actions/workflows/build.yml/badge.svg)](https://github.com/Thejosem4/Pulcro/actions/workflows/build.yml)
[![CI](https://github.com/Thejosem4/Pulcro/actions/workflows/ci.yml/badge.svg)](https://github.com/Thejosem4/Pulcro/actions/workflows/ci.yml)
[![Versión](https://img.shields.io/badge/Versi%C3%B3n-1.1.0-0ea5e9)](https://github.com/Thejosem4/Pulcro/releases)
[![Licencia: MIT](https://img.shields.io/badge/Licencia-MIT-blue.svg)](./LICENSE)
[![Plataforma](https://img.shields.io/badge/Plataforma-Windows%2010%2F11-0078D6?logo=windows&logoColor=white)](https://github.com/Thejosem4/Pulcro/releases)
[![Stack](https://img.shields.io/badge/Stack-Tauri%20v2%20%2B%20Rust%20%2B%20React-orange)](https://v2.tauri.app/)
[![Privacidad](https://img.shields.io/badge/Privacidad-Sin%20telemetr%C3%ADa-2ea44f)](./SECURITY.md)

Suite ligera de optimización, monitorización y mantenimiento para **Windows 10 y Windows 11**, construida con **Tauri v2 (Rust)** y **React + TypeScript + Tailwind CSS**. Diseñada con un enfoque minimalista, local-first, bilingüe (español/inglés) y de muy bajo consumo de recursos.

---

## Novedades en v1.1.0

- **Compilaciones separadas en Español e Inglés:** `.github/workflows/build.yml` genera dos instaladores independientes para Windows en el *draft release* `v1.1.0`: **Pulcro Suite** (español, `com.pulcro.suite`) y **Pulcro Suite EN** (inglés, `com.pulcro.suite.en` mediante `src-tauri/tauri.en.conf.json`).
- **Selector de idioma en vivo (ES/EN):** Nuevo sistema `src/i18n.tsx` con cambio instantáneo en **Configuración**, persistido en `%APPDATA%\Pulcro\config.json` (campo `language`).
- **Renovación integral de Privacidad:**
  - Catálogo externo JSON (`src-tauri/src/modules/privacy_catalog.json`) con **46 ajustes** en 10 categorías: *Telemetría y Diagnóstico* (4), *Servicios de Telemetría* (2), *Sugerencias y Anuncios* (5), *IA: Copilot y Recall* (8), *Búsqueda y Bing en Inicio* (3), *Widgets y Barra de Tareas* (2), *Recopilación de Escritura y Actividad* (4), *Edge* (8), *Explorador* (6) y *Juegos* (4).
  - Respaldo del estado original real (`privacy_backup.json`) para revertir cambios con precisión.
  - Puntos de restauración verificados antes de aplicar cambios críticos.
  - Reporte explícito de fallos parciales cuando algún ajuste requiere permisos o no está disponible.
  - Detector de *drift* (cambios revertidos por Windows Update).
  - Informe de impacto medido **Antes / Después** (`privacy_baseline.json`).
  - Exportación e importación de perfiles de privacidad.
- **Logos y nombres amigables en Arranque:** `startup.rs` y `Startup.tsx` muestran iconos y nombres legibles para los programas de inicio.
- **Cálculo de tamaño mejorado para aplicaciones:** Escaneo acotado y con caché en `apps.rs` para apps Win32 (incluyendo aquellas sin `EstimatedSize` en el Registro) y paquetes UWP.
- **Barra de tareas (Fase 4) en Escritorio:** `desktop.rs` y `Desktop.tsx` añaden ocultación automática vía `SHAppBarMessage`, combinación de botones, segundos en el reloj, opción *Finalizar tarea*, barra en múltiples monitores, insignias/parpadeo y color de énfasis.
- **Optimizaciones de rendimiento y fluidez:**
  - Descarga asíncrona mediante `spawn_blocking` en comandos del backend para no bloquear la UI.
  - Refresco de disco limitado (*throttled*).
  - Desacoplamiento del observador en `LiveChart`.
  - Eventos `job-progress-line` agrupados en lotes (*batched*).
  - Guardias *in-flight* en el polling para evitar llamadas solapadas.
  - Carga diferida (*lazy*) de `LaunchpadOverlay`.
  - *Debounce* en controles deslizantes y selector de color.
- **Seguridad y CI reforzados:**
  - Política **CSP estricta** en `src-tauri/tauri.conf.json`.
  - Pipeline de integración continua en [`.github/workflows/ci.yml`](./.github/workflows/ci.yml) que ejecuta validación TypeScript/Vite en Ubuntu y **`cargo test` + `cargo clippy`** en `windows-latest`.

---

## Características por módulo

| Módulo | Descripción |
| :--- | :--- |
| **Monitorización** | Panel principal (*Dashboard*), rendimiento en tiempo real (CPU, RAM, red, disco con refresco limitado) y listado de procesos con gráficas SVG/Canvas nativas y guardias *in-flight*. |
| **Limpieza y Aplicaciones** | Análisis y limpieza segura de temporales/caché, gestión Win32/UWP con cálculo acotado y en caché de tamaños, escáner de restos y actualizador bajo demanda (**WinGet**, `pip`, `npm`, `scoop`, `choco`). |
| **Privacidad y Arranque** | 46 ajustes en `privacy_catalog.json`, respaldo real (`privacy_backup.json`), puntos de restauración verificados, detector de *drift*, informe Antes/Después (`privacy_baseline.json`), perfiles exportables/importables y programas de inicio con iconos y nombres amigables. |
| **Controladores y Respaldo** | Inventario CIM/WMI, exportación/restauración con `pnputil` y actualizaciones firmadas vía Windows Update API con punto de restauración previo. |
| **Gestor Persistente de Tareas** | Cola secuencial en Rust (`jobs.rs`) con eventos `job-progress-line` en lotes y panel flotante minimizable: las instalaciones y actualizaciones siguen en segundo plano al cambiar de pestaña o minimizar a la bandeja. |
| **Hooks de Sistema y Launchpad** | Reemplazo flotante acrílico del menú Inicio (carga diferida de `LaunchpadOverlay`) con iconos nativos limpios sin flecha de acceso directo y remapeo F1–F12 mediante `WH_KEYBOARD_LL`. |
| **Escritorio y Barra de Tareas** | Personalización nativa (ocultar iconos, alineación, búsqueda, widgets, transparencia, fondo, modo oscuro, auto-ocultar con `SHAppBarMessage`, combinación de botones, segundos del reloj, *Finalizar tarea*, multi-monitor, insignias/parpadeo y color de énfasis) con respaldo automático en `%APPDATA%\Pulcro\desktop_backup.json`. |
| **Interfaz, Idioma y Configuración** | Selector de idioma en vivo **ES/EN**, temas **Sistema / Oscuro / Claro**, iconos ligeros con `lucide-react` y preferencias locales en `%APPDATA%\Pulcro\config.json`. |

---

## Arquitectura y principios de optimización

Pulcro Suite está pensada para pasar desapercibida cuando no la necesitas:

- **Polling dinámico (`Arc<AtomicBool>`):** El backend solo consulta métricas en tiempo real (CPU, RAM, red y procesos) cuando la ventana está visible y enfocada. Al minimizarse a la bandeja del sistema (*System Tray*), el polling se pausa a **0 % CPU**.
- **Throttling y guardias *in-flight*:** Actualización de gráficas a **1000 ms (1 Hz)**, listado de procesos a **2000 ms (0.5 Hz)**, refresco de disco limitado y protección contra peticiones concurrentes solapadas.
- **No bloqueo del hilo UI:** Comandos pesados descargados con `spawn_blocking`, eventos `job-progress-line` agrupados y controles deslizantes/color con *debounce*.
- **Hooks aislados:** El hook `WH_KEYBOARD_LL` corre en un hilo dedicado en Rust sin asignaciones de *heap* dentro del callback.
- **Seguridad local-first:** CSP estricta en `tauri.conf.json`, sin telemetría ni analíticas externas; toda la configuración y respaldos viven en `%APPDATA%\Pulcro\`.
- **Objetivo en reposo:** ~25–45 MB de RAM y < 1 % de CPU minimizado.

Consulta [AGENTS.md](./AGENTS.md) para ver la arquitectura detallada y la asignación modular de archivos.

---

## Descarga

1. Ve a la sección de [**Releases**](https://github.com/Thejosem4/Pulcro/releases).
2. Elige la edición según tu idioma:
   - **Español:** `Pulcro Suite` (`.exe` NSIS / `.msi` WiX en `es-ES`).
   - **English:** `Pulcro Suite EN` (`.exe` NSIS / `.msi` WiX en `en-US`).
3. Ejecuta el instalador o ejecutable directamente (los artefactos automáticos de `v1.1.0` se publican inicialmente como *draft release* desde GitHub Actions).
4. También puedes cambiar el idioma en cualquier momento desde **Configuración** sin reinstalar.

---

## Compilación y CI

### Opción recomendada: GitHub Actions en la nube (sin ocupar disco local)

Para evitar instalar *VS Build Tools* y acumular varios GB en el disco local (`src-tauri/target/`), el proyecto utiliza dos pipelines oficiales:

- **[`.github/workflows/build.yml`](./.github/workflows/build.yml):** Se ejecuta en runners `windows-latest` con `tauri-apps/tauri-action@v0` en cada `push` a `main` o manualmente (`workflow_dispatch`). Genera los instaladores `.exe`/`.msi` de **Pulcro Suite (ES)** y **Pulcro Suite EN (EN)** como *draft release* `v1.1.0`.
- **[`.github/workflows/ci.yml`](./.github/workflows/ci.yml):** Se ejecuta en `pull_request` y `push` a `main`:
  - `ubuntu-latest`: `npx tsc --noEmit`, `npm run build` y `npm audit --audit-level=high`.
  - `windows-latest`: `cargo test` y `cargo clippy --all-targets -- -W clippy::all`.

### Validación local ligera (frontend)

Si solo necesitas comprobar tipos y empaquetado del frontend:

```bash
npm install
npx tsc --noEmit
npm run build
```

---

## Estructura del proyecto

```text
Pulcro/
├── .github/
│   ├── ISSUE_TEMPLATE/        # Formularios de reporte de errores y sugerencias
│   ├── workflows/
│   │   ├── build.yml          # Pipeline de compilación ES + EN (draft release v1.1.0)
│   │   └── ci.yml             # Validación frontend + cargo test & clippy en Windows
│   ├── dependabot.yml
│   └── pull_request_template.md
├── src/                       # Frontend React + TypeScript + Tailwind CSS
│   ├── components/            # CircularGauge, LiveChart, Sidebar, AppUpdatesTab, JobsDrawer
│   ├── context/               # JobsContext (estado global de tareas en segundo plano)
│   ├── types/ipc.ts           # Contratos IPC tipados con Rust
│   ├── views/                 # Dashboard, Performance, Processes, Cleaner, Applications,
│   │                          # Privacy, Startup, Drivers, Launcher, LaunchpadOverlay,
│   │                          # Keyboard, Desktop, Settings, About
│   ├── App.tsx
│   ├── i18n.tsx               # Selector y traducciones en vivo ES/EN
│   ├── index.css
│   ├── main.tsx
│   └── vite-env.d.ts
├── src-tauri/                 # Backend nativo Tauri v2 (Rust)
│   ├── capabilities/
│   ├── icons/
│   ├── src/
│   │   ├── modules/           # apps, cleaner, desktop, drivers, hooks, jobs,
│   │   │                      # privacy, privacy_catalog.json, processes,
│   │   │                      # startup, telemetry, updater
│   │   ├── main.rs
│   │   └── state.rs
│   ├── Cargo.toml
│   ├── tauri.conf.json        # Configuración ES (com.pulcro.suite, CSP estricta)
│   └── tauri.en.conf.json     # Overlay de configuración EN (com.pulcro.suite.en)
├── AGENTS.md                  # Reglas de arquitectura y convenciones
├── CODE_OF_CONDUCT.md         # Código de conducta
├── CONTRIBUTING.md            # Guía para contribuir
├── LICENSE                    # Licencia MIT
├── README.md                  # Documentación en español
├── README.en.md               # Documentación en inglés
├── RELEASE_FILES_v1.1.md      # Checklist de archivos incluidos vs ignorados por Git
├── SECURITY.md                # Política de seguridad y privacidad
└── package.json
```

---

## Documentación y comunidad

- **Versión en inglés:** [README.en.md](./README.en.md)
- **Archivos de la release v1.1.0:** [RELEASE_FILES_v1.1.md](./RELEASE_FILES_v1.1.md)
- **Seguridad y vulnerabilidades:** [SECURITY.md](./SECURITY.md)
- **Cómo contribuir:** [CONTRIBUTING.md](./CONTRIBUTING.md)
- **Código de conducta:** [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)
- **Reglas de arquitectura y agentes:** [AGENTS.md](./AGENTS.md)
- **Licencia:** [MIT](./LICENSE) © 2026 Thejosem4 / Pulcro Suite
