## Descripción

<!-- Resume qué cambia este Pull Request y por qué es necesario. -->

## Tipo de cambio

- [ ] Corrección de error (`fix`)
- [ ] Nueva funcionalidad (`feat`)
- [ ] Mejora de rendimiento / optimización (`perf`)
- [ ] Refactorización (`refactor`)
- [ ] Documentación / configuración (`docs` / `chore`)

## Módulo(s) afectado(s)

- [ ] Monitorización (`telemetry.rs` / `processes.rs` / vistas asociadas)
- [ ] Limpieza y Aplicaciones (`cleaner.rs` / `apps.rs` / vistas asociadas)
- [ ] Privacidad y Arranque (`privacy.rs` / `startup.rs` / vistas asociadas)
- [ ] Hooks de Sistema (`hooks.rs` / `Launcher.tsx` / `Keyboard.tsx`)
- [ ] UI System / Configuración / Temas
- [ ] Documentación / CI / Comunidad

## Lista de verificación

- [ ] Sigue las reglas de [AGENTS.md](./AGENTS.md) (polling dinámico, throttling, sin telemetría, UI en español con temas Sistema/Oscuro/Claro).
- [ ] No se han incluido `src-tauri/target/`, `node_modules/` ni archivos temporales.
- [ ] Los comandos Tauri (si aplica) son `pub fn`/`pub async fn` con `#[tauri::command]` y retornan `Result<T, String>`.
- [ ] Se ejecutó validación local ligera sin errores:
  - [ ] `npx tsc --noEmit`
  - [ ] `npm run build`
- [ ] La compilación nativa Rust/Tauri se verificará en GitHub Actions (`build.yml`).

## Cómo probarlo

<!-- Indica brevemente los pasos para validar este cambio. -->
