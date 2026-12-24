# Pulcro Suite

[![Build Pulcro Suite](https://github.com/Thejosem4/Pulcro/actions/workflows/build.yml/badge.svg)](https://github.com/Thejosem4/Pulcro/actions/workflows/build.yml)
[![Licencia: MIT](https://img.shields.io/badge/Licencia-MIT-blue.svg)](./LICENSE)
[![Plataforma](https://img.shields.io/badge/Plataforma-Windows%2010%2F11-0078D6?logo=windows&logoColor=white)](https://github.com/Thejosem4/Pulcro/releases)
[![Stack](https://img.shields.io/badge/Stack-Tauri%20v2%20%2B%20Rust%20%2B%20React-orange)](https://v2.tauri.app/)
[![Privacidad](https://img.shields.io/badge/Privacidad-Sin%20telemetr%C3%ADa-2ea44f)](./SECURITY.md)

Suite ligera de optimización, monitorización y mantenimiento para **Windows 10 y Windows 11**, construida con **Tauri v2 (Rust)** y **React + TypeScript + Tailwind CSS**. Diseñada con un enfoque minimalista, local-first y de muy bajo consumo de recursos.

---

## Características por módulo

| Módulo | Descripción |
| :--- | :--- |
| **Monitorización** | Panel principal (*Dashboard*), rendimiento en tiempo real (CPU, RAM, red) y listado de procesos con gráficas SVG/Canvas nativas. |
| **Limpieza y Aplicaciones** | Análisis y limpieza segura de temporales/caché, gestión Win32/UWP, escáner de restos y actualizador bajo demanda (**WinGet**, `pip`, `npm`, `scoop`, `choco`). |
| **Privacidad y Arranque** | 23 protecciones de privacidad (Registro y servicios), punto de restauración y control de programas de inicio. |
| **Controladores y Respaldo** | Inventario CIM/WMI, exportación/restauración con `pnputil` y actualizaciones firmadas vía Windows Update API con punto de restauración previo. |
| **Gestor Persistente de Tareas** | Cola secuencial en Rust (`jobs.rs`) y panel flotante minimizable: las instalaciones y actualizaciones siguen en segundo plano al cambiar de pestaña o minimizar a la bandeja. |
| **Hooks de Sistema y Launchpad** | Reemplazo flotante acrílico del menú Inicio (tecla Windows) con iconos nativos limpios sin flecha de acceso directo y remapeo F1–F12 mediante `WH_KEYBOARD_LL`. |
| **Escritorio y Barra de Tareas** | Personalización nativa (ocultar iconos, alineación, búsqueda, widgets, transparencia, fondo y modo oscuro) con respaldo automático en `%APPDATA%\Pulcro\desktop_backup.json`. |
| **Interfaz y Configuración** | Temas **Sistema / Oscuro / Claro**, iconos ligeros con `lucide-react` y preferencias guardadas en local. |

---

## Arquitectura y principios de optimización

Pulcro Suite está pensada para pasar desapercibida cuando no la necesitas:

- **Polling dinámico (`Arc<AtomicBool>`):** El backend solo consulta métricas en tiempo real (CPU, RAM, red y procesos) cuando la ventana está visible y enfocada. Al minimizarse a la bandeja del sistema (*System Tray*), el polling se pausa a **0 % CPU**.
- **Throttling controlado:** Actualización de gráficas a **1000 ms (1 Hz)** y listado de procesos a **2000 ms (0.5 Hz)**.
- **Hooks aislados:** El hook `WH_KEYBOARD_LL` corre en un hilo dedicado en Rust sin asignaciones de *heap* dentro del callback.
- **Cero telemetría / Local-first:** Sin analíticas ni envíos externos; la configuración y reglas se almacenan en `%APPDATA%\Pulcro\config.json`.
- **Objetivo en reposo:** ~25–45 MB de RAM y < 1 % de CPU minimizado.

Consulta [AGENTS.md](./AGENTS.md) para ver la arquitectura detallada y la asignación modular de archivos.

---

## Descarga

1. Ve a la sección de [**Releases**](https://github.com/Thejosem4/Pulcro/releases).
2. Descarga el ejecutable (`.exe`) o instalador más reciente para Windows.
3. Ejecútalo directamente (nota: los artefactos automáticos de `v0.1.0` se publican inicialmente como *draft release* desde GitHub Actions).

---

## Compilación

### Opción recomendada: GitHub Actions en la nube (sin ocupar disco local)

Para evitar instalar *VS Build Tools* y acumular varios GB en el disco local (`src-tauri/target/`), el proyecto utiliza un pipeline oficial en [`.github/workflows/build.yml`](./.github/workflows/build.yml):

- Se ejecuta en runners `windows-latest` con `tauri-apps/tauri-action@v0`.
- Se dispara automáticamente en cada `push` a `main` o manualmente desde la pestaña **Actions → Build Pulcro Suite → Run workflow** (`workflow_dispatch`).
- Genera el `.exe` y el instalador como *draft release* (`v0.1.0`).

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
│   ├── workflows/build.yml    # Pipeline de compilación en GitHub Actions
│   └── pull_request_template.md
├── src/                       # Frontend React + TypeScript + Tailwind CSS
│   ├── components/            # CircularGauge, LiveChart, Sidebar, AppUpdatesTab, JobsDrawer
│   ├── context/               # JobsContext (estado global de tareas en segundo plano)
│   ├── types/ipc.ts           # Contratos IPC tipados con Rust
│   ├── views/                 # Dashboard, Performance, Processes, Cleaner, Applications,
│   │                          # Privacy, Startup, Drivers, Launcher, LaunchpadOverlay,
│   │                          # Keyboard, Desktop, Settings, About
│   ├── App.tsx
│   ├── index.css
│   └── main.tsx
├── src-tauri/                 # Backend nativo Tauri v2 (Rust)
│   ├── capabilities/
│   ├── icons/
│   ├── src/
│   │   ├── modules/           # apps, cleaner, desktop, drivers, hooks, jobs,
│   │   │                      # privacy, processes, startup, telemetry, updater
│   │   ├── main.rs
│   │   └── state.rs
│   ├── Cargo.toml
│   └── tauri.conf.json
├── AGENTS.md                  # Reglas de arquitectura y convenciones
├── CODE_OF_CONDUCT.md         # Código de conducta
├── CONTRIBUTING.md            # Guía para contribuir
├── LICENSE                    # Licencia MIT
├── SECURITY.md                # Política de seguridad y privacidad
└── package.json
```

---

## Documentación y comunidad

- **Seguridad y vulnerabilidades:** [SECURITY.md](./SECURITY.md)
- **Cómo contribuir:** [CONTRIBUTING.md](./CONTRIBUTING.md)
- **Código de conducta:** [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)
- **Reglas de arquitectura y agentes:** [AGENTS.md](./AGENTS.md)
- **Licencia:** [MIT](./LICENSE) © 2026 Thejosem4 / Pulcro Suite
