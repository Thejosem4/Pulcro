# Especificación Técnica y Arquitectura: Suite de Optimización Windows ("Pulcro Clone")

> **Objetivo del documento:** Servir como *blueprint* ejecutable y libre de ambigüedades para un sistema multi-agente (**1 Orquestador + 5 Agentes Especializados**) o para desarrollo asistido por **Claude**, priorizando el **mínimo consumo de RAM y CPU**, ejecución **100 % local** y cero telemetría.

---

## 1. Stack Tecnológico Ultra-Ligero (Prioridad: Bajo Consumo de RAM y CPU)

Dado que el **peso del binario no es restricción**, pero el **consumo en tiempo de ejecución (RAM/CPU) y la velocidad nativa sí lo son**, se descarta Electron (Chromium embebido consume 150–300 MB en reposo).

### Opción Principal Recomendada: **Tauri v2 (Rust Backend) + React/Vite (Tailwind CSS)**
* **Consumo estimado en reposo:** ~25–45 MB RAM | 0.1 % – 0.5 % CPU.
* **Por qué es óptima:**
  * El backend en **Rust** compila a código máquina nativo, accede directamente a la Win32 API mediante el crate `windows-rs` sin *overhead* de *Garbage Collector* y con seguridad de memoria.
  * El frontend utiliza **Microsoft Edge WebView2** (ya preinstalado en Windows 11), evitando empaquetar otro navegador. Permite interfaces fluidas estilo *CleanMyMac* (gráficas SVG/Canvas, transiciones, Modo Claro/Oscuro/Sistema).
* **Alternativa 100 % Nativa (si se busca < 20 MB RAM):** **C# / .NET 8 (AOT Nativo) + WPF o WinUI 3** con `Windows.UI.Composition`. Sin embargo, Tauri v2 + Rust ofrece mayor velocidad de desarrollo UI para agentes de IA y mejor control sobre los *ticks* de CPU.

### Reglas de Optimización de Recursos (Innegociables)
1. **Polling Dinámico:** El backend solo consulta métricas en tiempo real (CPU, RAM, Red, Procesos) cuando la ventana está **visible y enfocada**. Si se minimiza a la bandeja (*System Tray*), el *polling* se pausa a **0 % CPU**.
2. **Throttling de Eventos:** Actualización de gráficas cada `1000 ms` (1 Hz); listado de procesos cada `2000 ms` (0.5 Hz).
3. **Hooks de Bajo Nivel Aislados:** Los *hooks* de teclado (`WH_KEYBOARD_LL`) corren en un hilo dedicado en Rust de prioridad estándar que no realiza asignaciones de memoria (`heap allocations`) dentro del callback.
4. **Cero Telemetría / Local-First:** Todas las configuraciones y reglas se persisten en `%APPDATA%\Pulcro\config.json`.

---

## 2. Arquitectura del Proyecto

```text
pulcro-suite/
├── src-tauri/                  # Backend Nativo en Rust (Win32 API / Registro / WMI)
│   ├── src/
│   │   ├── main.rs             # Inicialización, Elevación UAC, System Tray, IPC
│   │   ├── state.rs            # Estado compartido ligero (Arc<AtomicBool> para pausa)
│   │   ├── modules/
│   │   │   ├── telemetry.rs    # CPU, RAM, Disco, Red, Hardware Info (sysinfo / Win32)
│   │   │   ├── processes.rs    # Lista de procesos, árbol, kill, abrir ubicación
│   │   │   ├── cleaner.rs      # Escáner y borrado seguro de cachés y temporales
│   │   │   ├── privacy.rs      # Registro HKLM/HKCU, servicios Windows, Restore Point
│   │   │   ├── apps.rs         # Win32 Uninstall, UWP Appx, escáner de restos
│   │   │   ├── startup.rs      # Run keys, Startup folders, Scheduled Tasks
│   │   │   └── hooks.rs        # Low-Level Keyboard Hook (Launchpad + F1-F12)
│   ├── Cargo.toml
│   └── tauri.conf.json
├── src/                        # Frontend UI (React + TypeScript + Tailwind CSS)
│   ├── components/
│   │   ├── Sidebar.tsx         # Navegación fija (General, Mantenimiento, Personalización)
│   │   ├── CircularGauge.tsx   # Anillos SVG puros (sin librerías pesadas)
│   │   └── LiveChart.tsx       # Gráfica de área en HTML5 Canvas ultra-ligera
│   ├── views/                  # 1 vista por cada módulo funcional
│   ├── App.tsx                 # Router interno y gestión de tema (Claro/Oscuro/Sistema)
│   └── index.css               # Variables CSS de diseño y animaciones ligeras
└── package.json
```

---

## 3. Especificaciones Detalladas por Módulo (Qué hace y con qué lo hace)

### 3.1. Requisitos de Sistema y Arranque
* **Elevación UAC:** Manifiesto de aplicación con `requestedExecutionLevel level="requireAdministrator"` para poder limpiar `C:\Windows\Temp`, modificar `HKLM`, detener servicios y desinstalar programas.
* **Instancia Única:** Mutex nombrado en Windows (`CreateMutexW`) para evitar que el usuario abra dos instancias y duplique el consumo de RAM.

---

### 3.2. Módulo: Inicio (Dashboard)
* **Qué hace:** Muestra saludo con nombre del equipo, versión de Windows, tiempo encendido (*uptime*), banner de estado (*"Todo en orden"*), botones rápidos (**Liberar RAM** y **Limpieza inteligente**), 3 anillos en vivo (CPU, RAM, Disco libre), tarjeta **Tu equipo** (CPU, RAM, GPU, placa base, almacenamiento) y lista **Lo que más consume ahora** (top 5 procesos).
* **Con qué lo hace:**
  * *Hardware Info:* `winreg` + consultas WMI puntuales (cacheadas al iniciar, nunca en bucle): `Win32_Processor`, `Win32_BaseBoard`, `Win32_VideoController`.
  * *Uptime:* `GetTickCount64()`.
  * *Liberar RAM:* Iteración de procesos con `OpenProcess` + `EmptyWorkingSet` (API `psapi.dll` / `K32EmptyWorkingSet`).
  * *UI:* Anillos construidos con SVG nativo (`stroke-dasharray` / `stroke-dashoffset`) actualizados por CSS sin re-renderizar todo el DOM.

### 3.3. Módulo: Rendimiento
* **Qué hace:** Gráficas de área en tiempo real para **CPU** (uso global, por núcleo lógico, velocidad base, hilos y procesos), **Memoria RAM** (en uso, en espera, confirmada, paginada + botón *Liberar memoria*), **Red** (bajada y subida en Kbps/Mbps) y barra de **Espacio ocupado**.
* **Con qué lo hace:**
  * *CPU / RAM / Red:* Crate `sysinfo` (o directamente `GetSystemTimes`, `GlobalMemoryStatusEx`, `GetIfTable2` en `windows-rs` para menor overhead).
  * *Gráficas:* `<canvas>` 2D nativo dibujando con un *ring buffer* fijo de 60 puntos (evita *memory leaks* y el alto consumo de librerías como Chart.js o Recharts).

### 3.4. Módulo: Procesos
* **Qué hace:** Administrador de tareas simplificado con contador de procesos totales, indicadores superiores de CPU y RAM, buscador por nombre o PID, columnas (*PID, CPU, Memoria, E/S, Hilos*), y acciones: **Abrir ubicación**, **Finalizar árbol** y **Finalizar tarea**.
* **Con qué lo hace:**
  * *Enumeración:* `CreateToolhelp32Snapshot` (`TH32CS_SNAPPROCESS`) + `GetProcessMemoryInfo` + `GetProcessIoCounters`.
  * *Abrir ubicación:* `QueryFullProcessImageNameW` + `ShellExecuteW` con `/select,"ruta"`.
  * *Finalizar tarea / árbol:* `TerminateProcess` y recorrido recursivo de `th32ParentProcessID`.

### 3.5. Módulo: Limpieza
* **Qué hace:** Botones **Analizar** y **Limpiar** con presets (*Recomendado, Todo, Nada*). Calcula y elimina de forma segura (sin tocar contraseñas, marcadores ni documentos):
  1. Archivos temporales de usuario (`%TEMP%`) y sistema (`C:\Windows\Temp`).
  2. Papelera de reciclaje.
  3. Caché de miniaturas (`thumbcache_*.db`) e iconos.
  4. Volcados de memoria (`C:\Windows\Minidump`).
  5. Descargas de Windows Update (`C:\Windows\SoftwareDistribution\Download`).
  6. Caché de navegadores (Chrome, Edge, Firefox).
  7. Caché de apps (Discord, Spotify, Teams, etc.).
  8. Caché de desarrollo (`pip`, `npm`).
* **Con qué lo hace:**
  * *Recorrido de archivos:* Crate `walkdir` en paralelo con `rayon` (solo durante el escaneo) ignorando archivos en uso (`ERROR_SHARING_VIOLATION`).
  * *Papelera:* `SHEmptyRecycleBinW` (`shell32.dll`) con flags `SHERB_NOCONFIRMATION | SHERB_NOPROGRESSUI | SHERB_NOSOUND`.

### 3.6. Módulo: Privacidad
* **Qué hace:** Contador de protecciones activas (ej. **23 de 23**), botón para crear **Punto de restauración** previo y botón **Aplicar recomendados**. Toggles agrupados para desactivar: telemetría, CEIP, sugerencias/anuncios, **Copilot**, **Recall**, búsqueda Bing en Inicio, widgets y recopilación de escritura.
* **Con qué lo hace:**
  * *Punto de restauración:* Invocación directa a `Checkpoint-Computer -Description "Pulcro Backup" -RestorePointType "MODIFY_SETTINGS"` vía `powershell.exe -NoProfile -NonInteractive`.
  * *Servicios de Telemetría:* API de Service Control Manager (`OpenSCManagerW`, `ControlService`, `ChangeServiceConfigW`) para detener y deshabilitar `DiagTrack` y `dmwappushservice`.
  * *Registro (HKLM / HKCU):* Crate `winreg` modificando claves estándar, por ejemplo:
    * Telemetría: `HKLM\SOFTWARE\Policies\Microsoft\Windows\DataCollection` -> `AllowTelemetry = 0`.
    * Copilot: `HKCU\Software\Policies\Microsoft\Windows\WindowsCopilot` -> `TurnOffWindowsCopilot = 1`.
    * Recall: `HKLM\SOFTWARE\Policies\Microsoft\Windows\WindowsAI` -> `DisableAIDataAnalysis = 1`.
    * Bing en Inicio: `HKCU\SOFTWARE\Policies\Microsoft\Windows\Explorer` -> `DisableSearchBoxSuggestions = 1`.
    * Anuncios/ID: `HKCU\SOFTWARE\Microsoft\Windows\CurrentVersion\AdvertisingInfo` -> `Enabled = 0`.

### 3.7. Módulo: Aplicaciones
* **Qué hace:** Pestañas para **Programas clásicos (Win32)** y **Apps de Windows (UWP)**. Incluye buscador, botón *Marcar sugeridas* (bloatware), desinstalación masiva y **escáner de restos** post-desinstalación.
* **Con qué lo hace:**
  * *Win32 List:* Lectura de `HKLM\...\Uninstall`, `HKLM\SOFTWARE\WOW6432Node\...\Uninstall` y `HKCU\...\Uninstall` extrayendo `DisplayName`, `UninstallString`, `Publisher`, `InstallLocation`.
  * *UWP List & Remove:* Ejecución asíncrona de `Get-AppxPackage` y `Remove-AppxPackage` filtrando por una lista JSON local de bloatware conocido.
  * *Escáner de restos:* Comparación heurística del nombre/editor en `%APPDATA%`, `%LOCALAPPDATA%` y `%PROGRAMDATA%`.

### 3.8. Módulo: Arranque
* **Qué hace:** Lista los programas que inician con Windows mostrando nombre, ruta, editor e impacto, con un interruptor (*toggle*) para habilitar/deshabilitar sin borrarlos.
* **Con qué lo hace:**
  * Lectura y movimiento seguro de claves entre `...\CurrentVersion\Run` y `...\Explorer\StartupApproved\Run` (o respaldo interno en `config.json`) más inspección de carpetas `shell:startup` y `shell:common startup`.

### 3.9. Módulo: Lanzador (Launchpad)
* **Qué hace:** Sustituye el menú Inicio por una cuadrícula a pantalla completa estilo macOS con buscador, *drag & drop* para reordenar/paginar, clic derecho (*Abrir como admin* / *Ocultar*) y ajustes de columnas, filas y tamaño de iconos. Mantiene `Ctrl + Esc` para el menú nativo de Windows.
* **Con qué lo hace:**
  * *Indexación de apps:* Escaneo rápido de archivos `.lnk` en `ProgramData\Microsoft\Windows\Start Menu\Programs` y `%APPDATA%\Microsoft\Windows\Start Menu\Programs` + extracción de iconos en caché PNG local para no consumir CPU al abrir.
  * *Intercepción de tecla Windows:* `SetWindowsHookExW(WH_KEYBOARD_LL, ...)` capturando `VK_LWIN` / `VK_RWIN` (cuando se pulsan y sueltan solas, sin combinaciones como `Win + E` o `Win + R`). Muestra/oculta una ventana Tauri *frameless* transparente pre-cargada en segundo plano (latencia < 15 ms).

### 3.10. Módulo: Teclado
* **Qué hace:** Remapea la fila **F1–F12** para acciones multimedia (brillo, volumen, silencio, play/pausa, captura) sin pulsar `Fn`, manteniendo las teclas F originales al combinar con `Ctrl`, `Alt`, `Mayús` o `Win`. Permite añadir/editar teclas y revertir al modo normal.
* **Con qué lo hace:**
  * Mismo hook `WH_KEYBOARD_LL` en `hooks.rs`. Al detectar `VK_F1`–`VK_F12` sin modificadores activos, bloquea la tecla (`return LRESULT(1)`) y dispara `SendInput` con los códigos virtuales multimedia (`VK_VOLUME_DOWN`, `VK_VOLUME_UP`, `VK_VOLUME_MUTE`, `VK_MEDIA_PLAY_PAUSE`, etc.) o API `SetMonitorBrightness` (DDC/CI / WMI).

### 3.11. Módulo: Ajustes y Acerca de
* **Qué hace:** Selector de tema (*Sistema / Oscuro / Claro*), botón para abrir `%APPDATA%\Pulcro` en el Explorador y resumen transparente de permisos de administrador.
* **Con qué lo hace:** `tauri-plugin-store` o serialización directa con `serde_json` + `ShellExecuteW` para abrir la carpeta.

---

## 4. Plan de Ejecución para 1 Orquestador + 5 Agentes (o Claude)

Si utilizas un sistema multi-agente o ejecutas por fases en Claude, asigna exactamente estas responsabilidades en paralelo para evitar colisiones de archivos:

| Rol | Archivos Asignados | Responsabilidad Exacta |
| :--- | :--- | :--- |
| **Orquestador** | `Cargo.toml`, `tauri.conf.json`, `src-tauri/src/main.rs`, `src-tauri/src/state.rs`, `src/App.tsx` | Configura el proyecto Tauri v2, el manifiesto UAC, el System Tray, el mutex de instancia única, los contratos IPC (`invoke`) y el enrutador principal del frontend. |
| **Agente 1 (Monitorización)** | `src-tauri/src/modules/telemetry.rs`, `src-tauri/src/modules/processes.rs`, `src/views/Dashboard.tsx`, `src/views/Performance.tsx`, `src/views/Processes.tsx` | Implementa lectura eficiente de CPU/RAM/Red/Hardware, `EmptyWorkingSet`, anillos SVG, gráficas Canvas con *ring buffer* y gestión de procesos. |
| **Agente 2 (Limpieza y Apps)** | `src-tauri/src/modules/cleaner.rs`, `src-tauri/src/modules/apps.rs`, `src/views/Cleaner.tsx`, `src/views/Applications.tsx` | Implementa escaneo paralelo con `walkdir`, `SHEmptyRecycleBinW`, listado/desinstalación Win32 y UWP, y escáner heurístico de restos. |
| **Agente 3 (Privacidad y Arranque)** | `src-tauri/src/modules/privacy.rs`, `src-tauri/src/modules/startup.rs`, `src/views/Privacy.tsx`, `src/views/Startup.tsx` | Implementa el punto de restauración, gestión de servicios (`DiagTrack`), diccionario de las 23 claves de registro de privacidad y control de arranque. |
| **Agente 4 (Hooks de Sistema)** | `src-tauri/src/modules/hooks.rs`, `src/views/Launcher.tsx`, `src/views/Keyboard.tsx` | Implementa el hilo de bajo nivel `WH_KEYBOARD_LL` (tecla Windows -> Launchpad + F1–F12 -> Multimedia), indexación de `.lnk` con caché de iconos y UI del Launchpad. |
| **Agente 5 (UI System y QA)** | `src/index.css`, `src/components/Sidebar.tsx`, `src/views/Settings.tsx`, `src/views/About.tsx` | Diseña el sistema visual (Claro/Oscuro/Sistema), tarjetas, toggles animados, distintivo *"Sin telemetría"*, validación de errores y pruebas de consumo en reposo (< 45 MB RAM). |

### Secuencia de Integración
1. **Fase 0 (Orquestador):** Crea el esqueleto compilable y define las firmas de los comandos `#[tauri::command]`.
2. **Fase 1 (Agentes 1–5 en paralelo):** Cada agente implementa exclusivamente sus módulos asignados respetando las firmas IPC.
3. **Fase 2 (Orquestador + Agente 5):** Registra todos los comandos en `generate_handler![]`, compila en modo `--release` con `lto = true` y `opt-level = "s"` en `Cargo.toml`, y verifica que el consumo en reposo minimizado sea `< 1 % CPU`.