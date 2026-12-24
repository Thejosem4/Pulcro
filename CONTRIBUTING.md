# Guía de Contribución — Pulcro Suite

¡Gracias por tu interés en contribuir a **Pulcro Suite**! Para mantener la aplicación ligera, mantenible y coherente con su arquitectura, sigue estas pautas antes de abrir un *Pull Request*.

---

## 1. Reglas de arquitectura (`AGENTS.md`)

Todo cambio debe respetar las reglas innegociables definidas en [AGENTS.md](./AGENTS.md):

1. **Polling dinámico:** Las métricas en tiempo real solo se consultan cuando la ventana está visible y enfocada (`Arc<AtomicBool>`). Minimizada en la bandeja del sistema (*System Tray*), el consumo debe bajar a **0 % CPU**.
2. **Throttling estricto:** Gráficas a `1000 ms` (1 Hz) y listado de procesos a `2000 ms` (0.5 Hz).
3. **Hooks aislados:** `WH_KEYBOARD_LL` se ejecuta en un hilo dedicado en Rust **sin asignaciones de heap** dentro del callback.
4. **Cero telemetría / Local-first:** Todo se guarda en `%APPDATA%\Pulcro\config.json`.
5. **Convenciones de código:**
   - Comandos Tauri en `pub fn` / `pub async fn` con `#[tauri::command]` dentro de su módulo correspondiente, retornando `Result<T, String>`.
   - Interfaz en **español**, compatible con temas **Sistema / Oscuro / Claro** usando las variables CSS de `src/index.css`.
   - Iconos con `lucide-react` y gráficas/anillos en SVG o Canvas nativo (sin librerías pesadas como Chart.js o Recharts).
   - No mezclar cambios fuera del módulo correspondiente para evitar colisiones.

---

## 2. Validación local ligera y compilación en la nube

Para no saturar el disco local con compilaciones nativas de Rust/MSVC:

- **Validación local permitida (frontend):**
  ```bash
  npx tsc --noEmit
  npm run build
  ```
- **No subas** `src-tauri/target/`, `node_modules/` ni archivos temporales.
- **Compilación nativa (Rust + Tauri):** Se ejecuta en la nube mediante GitHub Actions ([`.github/workflows/build.yml`](./.github/workflows/build.yml)) en runners `windows-latest`.

---

## 3. Flujo de Pull Requests

1. Haz un **fork** del repositorio y crea una rama descriptiva desde `main` (por ejemplo: `feat/filtro-procesos` o `fix/tema-claro`).
2. Realiza tus cambios manteniendo el alcance lo más acotado posible.
3. Ejecuta `npx tsc --noEmit` y `npm run build` para verificar el frontend.
4. Abre un **Pull Request** completando la plantilla (`.github/pull_request_template.md`) y describiendo:
   - Qué cambia y por qué.
   - Cómo probarlo.
   - Confirmación de cumplimiento de las reglas de `AGENTS.md`.
5. Espera a que la revisión y el flujo de CI en GitHub Actions finalicen correctamente.

---

## 4. Reporte de errores y seguridad

- Para errores o sugerencias, usa las [plantillas de Issues](./.github/ISSUE_TEMPLATE).
- Para vulnerabilidades de seguridad, **no** abras un issue público; consulta [SECURITY.md](./SECURITY.md).
