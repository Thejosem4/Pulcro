# Política de Seguridad — Pulcro Suite

Agradecemos el interés en mantener **Pulcro Suite** seguro. Esta política describe las versiones soportadas, el alcance de seguridad y cómo reportar vulnerabilidades de forma responsable.

## Versiones soportadas

| Versión / Rama | Soportada |
| :--- | :---: |
| `main` (último commit) | ✅ |
| `v0.1.x` (compilaciones draft release) | ✅ |
| Versiones anteriores / forks no oficiales | ❌ |

## Cómo reportar una vulnerabilidad

**Por favor, no abras un issue público** para reportar vulnerabilidades de seguridad.

Usa el canal privado de **GitHub Security Advisories** del repositorio:

- [Reportar una vulnerabilidad en Thejosem4/Pulcro](https://github.com/Thejosem4/Pulcro/security/advisories/new)

Al enviar el reporte, incluye en la medida de lo posible:

1. Descripción clara del problema y su impacto potencial.
2. Pasos reproducibles o prueba de concepto (PoC).
3. Versión de Windows y commit o tag de Pulcro Suite afectado.
4. Mitigación o corrección sugerida (si la conoces).

### Compromiso de respuesta

- Acuse de recibo inicial: idealmente en un plazo de **72 horas**.
- Evaluación y triaje: según severidad e impacto en el sistema.
- Publicación del aviso: una vez disponible la corrección o mitigación.

## Alcance de seguridad

Debido a la naturaleza de Pulcro Suite como utilidad de optimización para Windows, los siguientes componentes forman parte prioritaria del alcance de seguridad:

1. **Elevación de privilegios (UAC):** Acciones que requieren permisos de administrador, validación de comandos y principio de mínimo privilegio.
2. **Hooks de teclado de bajo nivel (`WH_KEYBOARD_LL`):** Aislamiento en un hilo dedicado en Rust, ausencia de asignaciones de heap en el callback y prohibición de registrar, almacenar o transmitir pulsaciones de teclas.
3. **Registro de Windows (`winreg`):** Modificaciones seguras y reversibles en claves de inicio y privacidad, evitando escrituras fuera de las rutas previstas.
4. **Limpieza y desinstalación:** Validación estricta de rutas antes de eliminar archivos temporales o invocar desinstaladores para evitar borrados accidentales o path traversal.
5. **Privacidad y cero telemetría (*local-first*):** Pulcro Suite almacena su configuración y reglas localmente en `%APPDATA%\Pulcro\config.json`. No recopila analítica ni envía datos a servidores externos. Cualquier tráfico de red inesperado o fuga de datos locales se considera una vulnerabilidad.

## Fuera de alcance

- Vulnerabilidades que dependan exclusivamente de malware preexistente con privilegios de administrador/SYSTEM.
- Dependencias transitivas de desarrollo sin explotabilidad real en el binario final (aunque se aceptan reportes informativos).
- Compilaciones modificadas por terceros fuera de los lanzamientos oficiales de `Thejosem4/Pulcro`.
