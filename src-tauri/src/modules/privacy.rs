use serde::{Deserialize, Serialize};
use std::os::windows::process::CommandExt;
use std::process::Command;
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};
use winreg::RegKey;

const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrivacyItem {
    pub id: String,
    pub group: String,
    pub title: String,
    pub description: String,
    pub recommended: bool,
    pub enabled: bool,
    pub target_type: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PrivacySummary {
    pub total: usize,
    pub active: usize,
    pub items: Vec<PrivacyItem>,
}

#[derive(Clone, Copy)]
enum HiveKind {
    Hkcu,
    Hklm,
}

#[derive(Clone, Copy)]
enum PrivacySpec {
    Registry {
        id: &'static str,
        group: &'static str,
        title: &'static str,
        description: &'static str,
        recommended: bool,
        hive: HiveKind,
        subkey: &'static str,
        value_name: &'static str,
        protected_value: u32,
        default_value: u32,
    },
    Service {
        id: &'static str,
        group: &'static str,
        title: &'static str,
        description: &'static str,
        recommended: bool,
        service_name: &'static str,
    },
}

const PRIVACY_SPECS: &[PrivacySpec] = &[
    // --- Telemetría y Diagnóstico (4) ---
    PrivacySpec::Registry {
        id: "telemetry_allow",
        group: "Telemetría y Diagnóstico",
        title: "Desactivar telemetría de Windows",
        description: "Establece AllowTelemetry en 0 para minimizar los datos de diagnóstico enviados a Microsoft.",
        recommended: true,
        hive: HiveKind::Hklm,
        subkey: r"SOFTWARE\Policies\Microsoft\Windows\DataCollection",
        value_name: "AllowTelemetry",
        protected_value: 0,
        default_value: 1,
    },
    PrivacySpec::Registry {
        id: "telemetry_max_allowed",
        group: "Telemetría y Diagnóstico",
        title: "Limitar nivel máximo de diagnóstico",
        description: "Configura MaxTelemetryAllowed en 0 en las directivas de recopilación de datos.",
        recommended: true,
        hive: HiveKind::Hklm,
        subkey: r"SOFTWARE\Microsoft\Windows\CurrentVersion\Policies\DataCollection",
        value_name: "MaxTelemetryAllowed",
        protected_value: 0,
        default_value: 1,
    },
    PrivacySpec::Registry {
        id: "feedback_frequency",
        group: "Telemetría y Diagnóstico",
        title: "Desactivar solicitudes de comentarios",
        description: "Evita que Windows muestre encuestas y peticiones de valoración de forma periódica.",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Microsoft\Siuf\Rules",
        value_name: "NumberOfSIUFInPeriod",
        protected_value: 0,
        default_value: 1,
    },
    PrivacySpec::Registry {
        id: "ceip_enabled",
        group: "Telemetría y Diagnóstico",
        title: "Desactivar programa CEIP",
        description: "Deshabilita la participación en el Programa para la mejora de la experiencia del usuario.",
        recommended: true,
        hive: HiveKind::Hklm,
        subkey: r"SOFTWARE\Policies\Microsoft\SQMClient\Windows",
        value_name: "CEIPEnable",
        protected_value: 0,
        default_value: 1,
    },
    // --- Servicios de Telemetría (2) ---
    PrivacySpec::Service {
        id: "svc_diagtrack",
        group: "Servicios de Telemetría",
        title: "Servicio DiagTrack",
        description: "Detiene y deshabilita Experiencias del usuario conectado y telemetría.",
        recommended: true,
        service_name: "DiagTrack",
    },
    PrivacySpec::Service {
        id: "svc_dmwappush",
        group: "Servicios de Telemetría",
        title: "Servicio dmwappushservice",
        description: "Detiene y deshabilita el enrutamiento de mensajes push WAP de telemetría.",
        recommended: true,
        service_name: "dmwappushservice",
    },
    // --- Sugerencias y Anuncios (5) ---
    PrivacySpec::Registry {
        id: "advertising_id",
        group: "Sugerencias y Anuncios",
        title: "Desactivar ID de publicidad",
        description: "Impide que las aplicaciones usen tu identificador único para mostrarte anuncios personalizados.",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Microsoft\Windows\CurrentVersion\AdvertisingInfo",
        value_name: "Enabled",
        protected_value: 0,
        default_value: 1,
    },
    PrivacySpec::Registry {
        id: "tailored_experiences",
        group: "Sugerencias y Anuncios",
        title: "Desactivar experiencias personalizadas",
        description: "Evita que Microsoft use datos de diagnóstico para ofrecer consejos y anuncios adaptados.",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Microsoft\Windows\CurrentVersion\Privacy",
        value_name: "TailoredExperiencesWithDiagnosticDataEnabled",
        protected_value: 0,
        default_value: 1,
    },
    PrivacySpec::Registry {
        id: "suggested_apps_silent",
        group: "Sugerencias y Anuncios",
        title: "Bloquear apps sugeridas silenciosas",
        description: "Impide la instalación automática de aplicaciones patrocinadas sin tu consentimiento.",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Microsoft\Windows\CurrentVersion\ContentDeliveryManager",
        value_name: "SilentInstalledAppsEnabled",
        protected_value: 0,
        default_value: 1,
    },
    PrivacySpec::Registry {
        id: "system_pane_suggestions",
        group: "Sugerencias y Anuncios",
        title: "Ocultar sugerencias en Inicio",
        description: "Desactiva las recomendaciones promocionales en el menú Inicio.",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Microsoft\Windows\CurrentVersion\ContentDeliveryManager",
        value_name: "SystemPaneSuggestionsEnabled",
        protected_value: 0,
        default_value: 1,
    },
    PrivacySpec::Registry {
        id: "subscribed_tips",
        group: "Sugerencias y Anuncios",
        title: "Desactivar consejos y trucos",
        description: "Evita notificaciones promocionales de funciones y trucos del sistema (SubscribedContent-338389).",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Microsoft\Windows\CurrentVersion\ContentDeliveryManager",
        value_name: "SubscribedContent-338389Enabled",
        protected_value: 0,
        default_value: 1,
    },
    // --- IA: Copilot y Recall (3) ---
    PrivacySpec::Registry {
        id: "copilot_policy",
        group: "IA: Copilot y Recall",
        title: "Desactivar Windows Copilot",
        description: "Aplica la directiva TurnOffWindowsCopilot para deshabilitar el asistente Copilot.",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Policies\Microsoft\Windows\WindowsCopilot",
        value_name: "TurnOffWindowsCopilot",
        protected_value: 1,
        default_value: 0,
    },
    PrivacySpec::Registry {
        id: "copilot_taskbar",
        group: "IA: Copilot y Recall",
        title: "Ocultar botón de Copilot",
        description: "Oculta el acceso directo de Copilot en la barra de tareas.",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\Advanced",
        value_name: "ShowCopilotButton",
        protected_value: 0,
        default_value: 1,
    },
    PrivacySpec::Registry {
        id: "windows_recall",
        group: "IA: Copilot y Recall",
        title: "Desactivar Windows Recall",
        description: "Establece DisableAIDataAnalysis en 1 para impedir las capturas y análisis de pantalla.",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Policies\Microsoft\Windows\WindowsAI",
        value_name: "DisableAIDataAnalysis",
        protected_value: 1,
        default_value: 0,
    },
    // --- Búsqueda y Bing en Inicio (3) ---
    PrivacySpec::Registry {
        id: "bing_search_box",
        group: "Búsqueda y Bing en Inicio",
        title: "Bloquear sugerencias web en búsqueda",
        description: "Evita que el cuadro de búsqueda del Explorador y el menú Inicio envíen consultas a Bing.",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Policies\Microsoft\Windows\Explorer",
        value_name: "DisableSearchBoxSuggestions",
        protected_value: 1,
        default_value: 0,
    },
    PrivacySpec::Registry {
        id: "bing_search_enabled",
        group: "Búsqueda y Bing en Inicio",
        title: "Desactivar resultados de Bing",
        description: "Configura BingSearchEnabled en 0 para limitar el menú Inicio a resultados locales.",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Microsoft\Windows\CurrentVersion\Search",
        value_name: "BingSearchEnabled",
        protected_value: 0,
        default_value: 1,
    },
    PrivacySpec::Registry {
        id: "cortana_consent",
        group: "Búsqueda y Bing en Inicio",
        title: "Desactivar consentimiento de Cortana",
        description: "Revoca el permiso de recopilación asociado a la búsqueda por voz y Cortana.",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Microsoft\Windows\CurrentVersion\Search",
        value_name: "CortanaConsent",
        protected_value: 0,
        default_value: 1,
    },
    // --- Widgets y Barra de Tareas (2) ---
    PrivacySpec::Registry {
        id: "widgets_disable",
        group: "Widgets y Barra de Tareas",
        title: "Desactivar Widgets y Noticias",
        description: "Aplica AllowNewsAndInterests = 0 para bloquear el panel de noticias e intereses.",
        recommended: true,
        hive: HiveKind::Hklm,
        subkey: r"SOFTWARE\Policies\Microsoft\Dsh",
        value_name: "AllowNewsAndInterests",
        protected_value: 0,
        default_value: 1,
    },
    PrivacySpec::Registry {
        id: "taskbar_widgets_button",
        group: "Widgets y Barra de Tareas",
        title: "Ocultar botón de Widgets",
        description: "Oculta el icono de Widgets en la barra de tareas de Windows 11.",
        recommended: false,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Microsoft\Windows\CurrentVersion\Explorer\Advanced",
        value_name: "TaskbarDa",
        protected_value: 0,
        default_value: 1,
    },
    // --- Recopilación de Escritura y Actividad (4) ---
    PrivacySpec::Registry {
        id: "typing_harvest",
        group: "Recopilación de Escritura y Actividad",
        title: "Detener recopilación de contactos y escritura",
        description: "Desactiva HarvestContacts para que Windows no indexe tus contactos ni hábitos de escritura.",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Microsoft\InputPersonalization\TrainedDataStore",
        value_name: "HarvestContacts",
        protected_value: 0,
        default_value: 1,
    },
    PrivacySpec::Registry {
        id: "implicit_ink_collection",
        group: "Recopilación de Escritura y Actividad",
        title: "Restringir recopilación de tinta",
        description: "Impide el envío implícito de datos de escritura a mano y lápiz óptico.",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Microsoft\InputPersonalization",
        value_name: "RestrictImplicitInkCollection",
        protected_value: 1,
        default_value: 0,
    },
    PrivacySpec::Registry {
        id: "implicit_text_collection",
        group: "Recopilación de Escritura y Actividad",
        title: "Restringir recopilación de texto",
        description: "Impide el aprendizaje implícito sobre el texto que escribes en el equipo.",
        recommended: true,
        hive: HiveKind::Hkcu,
        subkey: r"SOFTWARE\Microsoft\InputPersonalization",
        value_name: "RestrictImplicitTextCollection",
        protected_value: 1,
        default_value: 0,
    },
    PrivacySpec::Registry {
        id: "activity_history_publish",
        group: "Recopilación de Escritura y Actividad",
        title: "Desactivar historial de actividad",
        description: "Establece PublishUserActivities = 0 para no subir tu historial de apps y documentos.",
        recommended: true,
        hive: HiveKind::Hklm,
        subkey: r"SOFTWARE\Policies\Microsoft\Windows\System",
        value_name: "PublishUserActivities",
        protected_value: 0,
        default_value: 1,
    },
];

fn root_key(hive: HiveKind) -> RegKey {
    match hive {
        HiveKind::Hkcu => RegKey::predef(HKEY_CURRENT_USER),
        HiveKind::Hklm => RegKey::predef(HKEY_LOCAL_MACHINE),
    }
}

fn read_registry_protected(
    hive: HiveKind,
    subkey: &str,
    value_name: &str,
    protected_value: u32,
) -> bool {
    let root = root_key(hive);
    match root.open_subkey_with_flags(subkey, KEY_READ) {
        Ok(key) => match key.get_value::<u32, _>(value_name) {
            Ok(val) => val == protected_value,
            Err(_) => false,
        },
        Err(_) => false,
    }
}

fn write_registry_value(
    hive: HiveKind,
    subkey: &str,
    value_name: &str,
    value: u32,
) -> Result<(), String> {
    let root = root_key(hive);
    let (key, _) = root.create_subkey(subkey).map_err(|e| {
        format!(
            "No se pudo abrir/crear la clave de registro (¿ejecutando como administrador?): {}",
            e
        )
    })?;
    key.set_value(value_name, &value)
        .map_err(|e| format!("No se pudo escribir {}: {}", value_name, e))?;
    Ok(())
}

fn is_service_disabled(service_name: &str) -> bool {
    let output = Command::new("sc.exe")
        .args(["qc", service_name])
        .creation_flags(CREATE_NO_WINDOW)
        .output();

    match output {
        Ok(out) => {
            let stdout = String::from_utf8_lossy(&out.stdout).to_uppercase();
            stdout.contains("DISABLED") || stdout.contains("DESHABILITADO")
        }
        Err(_) => false,
    }
}

fn set_service_protected(service_name: &str, enable_protection: bool) -> Result<(), String> {
    if enable_protection {
        // Intentar detener (puede fallar si ya está detenido)
        let _ = Command::new("sc.exe")
            .args(["stop", service_name])
            .creation_flags(CREATE_NO_WINDOW)
            .output();

        let out = Command::new("sc.exe")
            .args(["config", service_name, "start=", "disabled"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Error ejecutando sc.exe: {}", e))?;

        if !out.status.success() {
            let msg = String::from_utf8_lossy(&out.stdout);
            let err = String::from_utf8_lossy(&out.stderr);
            return Err(format!(
                "No se pudo deshabilitar el servicio {} (requiere administrador). {} {}",
                service_name,
                msg.trim(),
                err.trim()
            ));
        }
    } else {
        let out = Command::new("sc.exe")
            .args(["config", service_name, "start=", "auto"])
            .creation_flags(CREATE_NO_WINDOW)
            .output()
            .map_err(|e| format!("Error ejecutando sc.exe: {}", e))?;

        if !out.status.success() {
            let msg = String::from_utf8_lossy(&out.stdout);
            let err = String::from_utf8_lossy(&out.stderr);
            return Err(format!(
                "No se pudo rehabilitar el servicio {} (requiere administrador). {} {}",
                service_name,
                msg.trim(),
                err.trim()
            ));
        }

        let _ = Command::new("sc.exe")
            .args(["start", service_name])
            .creation_flags(CREATE_NO_WINDOW)
            .output();
    }
    Ok(())
}

fn eval_spec(spec: &PrivacySpec) -> PrivacyItem {
    match *spec {
        PrivacySpec::Registry {
            id,
            group,
            title,
            description,
            recommended,
            hive,
            subkey,
            value_name,
            protected_value,
            ..
        } => PrivacyItem {
            id: id.to_string(),
            group: group.to_string(),
            title: title.to_string(),
            description: description.to_string(),
            recommended,
            enabled: read_registry_protected(hive, subkey, value_name, protected_value),
            target_type: "registry".to_string(),
        },
        PrivacySpec::Service {
            id,
            group,
            title,
            description,
            recommended,
            service_name,
        } => PrivacyItem {
            id: id.to_string(),
            group: group.to_string(),
            title: title.to_string(),
            description: description.to_string(),
            recommended,
            enabled: is_service_disabled(service_name),
            target_type: "service".to_string(),
        },
    }
}

fn apply_spec(spec: &PrivacySpec, enable: bool) -> Result<(), String> {
    match *spec {
        PrivacySpec::Registry {
            hive,
            subkey,
            value_name,
            protected_value,
            default_value,
            ..
        } => {
            let val = if enable {
                protected_value
            } else {
                default_value
            };
            write_registry_value(hive, subkey, value_name, val)
        }
        PrivacySpec::Service { service_name, .. } => set_service_protected(service_name, enable),
    }
}

fn spec_id(spec: &PrivacySpec) -> &'static str {
    match *spec {
        PrivacySpec::Registry { id, .. } | PrivacySpec::Service { id, .. } => id,
    }
}

fn spec_recommended(spec: &PrivacySpec) -> bool {
    match *spec {
        PrivacySpec::Registry { recommended, .. } | PrivacySpec::Service { recommended, .. } => {
            recommended
        }
    }
}

fn get_privacy_status_sync() -> PrivacySummary {
    let items: Vec<PrivacyItem> = PRIVACY_SPECS.iter().map(eval_spec).collect();
    let total = items.len();
    let active = items.iter().filter(|i| i.enabled).count();
    PrivacySummary {
        total,
        active,
        items,
    }
}

#[tauri::command]
pub async fn get_privacy_status() -> Result<PrivacySummary, String> {
    tauri::async_runtime::spawn_blocking(get_privacy_status_sync)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn toggle_privacy_item(id: String, enable: bool) -> Result<bool, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let spec = PRIVACY_SPECS
            .iter()
            .find(|s| spec_id(s) == id)
            .ok_or_else(|| format!("Protección de privacidad desconocida: {}", id))?;

        apply_spec(spec, enable)?;
        Ok(eval_spec(spec).enabled)
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub async fn apply_recommended_privacy() -> Result<PrivacySummary, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let mut errors = Vec::new();
        for spec in PRIVACY_SPECS {
            if spec_recommended(spec) {
                if let Err(e) = apply_spec(spec, true) {
                    errors.push(format!("{}: {}", spec_id(spec), e));
                }
            }
        }

        let summary = get_privacy_status_sync();
        if !errors.is_empty() && summary.active == 0 {
            return Err(format!(
                "No se pudieron aplicar las protecciones recomendadas (ejecuta como administrador): {}",
                errors.join(" | ")
            ));
        }
        Ok(summary)
    })
    .await
    .map_err(|e| e.to_string())?
}

pub fn create_restore_point_sync() -> Result<String, String> {
    let output = Command::new("powershell.exe")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Checkpoint-Computer -Description \"Pulcro Backup\" -RestorePointType \"MODIFY_SETTINGS\"",
        ])
        .creation_flags(CREATE_NO_WINDOW)
        .output()
        .map_err(|e| format!("No se pudo ejecutar PowerShell: {}", e))?;

    if output.status.success() {
        Ok("Punto de restauración \"Pulcro Backup\" creado correctamente.".to_string())
    } else {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        let stdout = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let detail = if !stderr.is_empty() { stderr } else { stdout };
        Err(format!(
            "No se pudo crear el punto de restauración (requiere permisos de administrador y Protección del sistema activa). {}",
            detail
        ))
    }
}

#[tauri::command]
pub async fn create_restore_point() -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(create_restore_point_sync)
        .await
        .map_err(|e| e.to_string())?
}
