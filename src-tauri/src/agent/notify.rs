use super::*;

/// Sent to the app when a notification is clicked, with the session it was about.
#[cfg(windows)]
const NOTIFICATION_OPEN_EVENT: &str = "notification-open";
/// Sent to the app when one of a notification's buttons is clicked: `{ chatId, action }`.
#[cfg(windows)]
const NOTIFICATION_ACTION_EVENT: &str = "notification-action";
/// The arguments a click on the notification's body carries, apart from its buttons'.
#[cfg(windows)]
const OPEN_ARGUMENT: &str = "open";
/// Every session's notification goes in this group, tagged by session, so a new one replaces
/// the session's last and opening the session removes it.
#[cfg(windows)]
const GROUP: &str = "nyxs-sessions";

/// A button on a notification: what the app is told (`id`) and what it says. Only Windows'
/// toasts show buttons; elsewhere they're accepted and left out.
#[derive(serde::Deserialize)]
#[cfg_attr(not(windows), allow(dead_code))]
pub struct NotifyAction {
    pub id: String,
    pub label: String,
}

#[cfg(windows)]
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
struct NotifyActionEvent {
    chat_id: String,
    action: String,
}

/// Clicking a notification brings Nyxs to the front and opens its session. Only while Nyxs
/// runs: Windows calls back into this process.
#[cfg(windows)]
fn on_click(app: AppHandle, chat_id: Option<String>) {
    crate::tray::show_main(&app);
    if let Some(id) = chat_id.filter(|id| !id.is_empty()) {
        let _ = app.emit(NOTIFICATION_OPEN_EVENT, id);
    }
}

#[cfg(windows)]
fn xml_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&apos;")
}

/// The toast's tag for a session: short and fixed-length, since older Windows 10 builds cap a
/// tag at 16 characters.
#[cfg(windows)]
fn tag_of(chat_id: &str) -> String {
    use std::hash::{Hash, Hasher};
    let mut hasher = std::collections::hash_map::DefaultHasher::new();
    chat_id.hash(&mut hasher);
    format!("{:016x}", hasher.finish())
}

#[cfg(windows)]
fn toast_xml(title: &str, body: &str, actions: &[NotifyAction]) -> String {
    let buttons: String = actions
        .iter()
        .map(|a| {
            format!(
                "<action content=\"{}\" arguments=\"action:{}\" activationType=\"foreground\"/>",
                xml_escape(&a.label),
                xml_escape(&a.id)
            )
        })
        .collect();
    let actions = if buttons.is_empty() {
        String::new()
    } else {
        format!("<actions>{buttons}</actions>")
    };
    format!(
        "<toast launch=\"{OPEN_ARGUMENT}\"><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual>{actions}</toast>",
        xml_escape(title),
        xml_escape(body)
    )
}

/// The arguments of the click: the body's, or `action:<id>` for a button.
#[cfg(windows)]
fn activated_arguments(args: &Option<windows::core::IInspectable>) -> Option<String> {
    use windows::core::Interface;
    use windows::UI::Notifications::ToastActivatedEventArgs;
    let args = args.as_ref()?.cast::<ToastActivatedEventArgs>().ok()?;
    args.Arguments().ok().map(|a| a.to_string())
}

/// Registers the app's name and icon for its toasts, under its AppUserModelID.
#[cfg(windows)]
fn register_app(app: &AppHandle, aumid: &str) -> Result<(), String> {
    use winreg::enums::HKEY_CURRENT_USER;
    use winreg::RegKey;

    // Named after its content: when the logo changes a new file is written, and Windows,
    // which caches the icon by path, can't keep showing the old one.
    let icon_path = {
        use std::hash::{Hash, Hasher};
        let bytes: &[u8] = include_bytes!("../../icons/128x128.png");
        let mut hasher = std::collections::hash_map::DefaultHasher::new();
        bytes.hash(&mut hasher);
        let name = format!("nyxs-icon-{:016x}.png", hasher.finish());
        let dir = app
            .path()
            .app_data_dir()
            .map_err(|e| format!("Couldn't get the data directory: {e}"))?;
        let _ = fs::create_dir_all(&dir);
        let p = dir.join(&name);
        if !p.exists() {
            fs::write(&p, bytes).map_err(|e| format!("Couldn't write the icon: {e}"))?;
            if let Ok(entries) = fs::read_dir(&dir) {
                for entry in entries.flatten() {
                    let old = entry.file_name().to_string_lossy().to_string();
                    if old.starts_with("nyxs-icon") && old.ends_with(".png") && old != name {
                        let _ = fs::remove_file(entry.path());
                    }
                }
            }
        }
        p
    };

    if let Ok((key, _)) = RegKey::predef(HKEY_CURRENT_USER)
        .create_subkey(format!("Software\\Classes\\AppUserModelId\\{aumid}"))
    {
        let _ = key.set_value("DisplayName", &"Nyxs");
        let _ = key.set_value("IconUri", &icon_path.to_string_lossy().to_string());
    }
    Ok(())
}

/// Shows a notification about a session (or about the app, without `chat_id`). Its buttons
/// (`actions`) tell the app which was clicked without bringing it to the front; a click on the
/// rest opens the session. A session's new notification replaces its last one.
///
/// Off the window's thread, as the other notification commands: showing a toast waits on COM and
/// registering the app writes the registry, and on a busy PC that froze the window (1.5 s seen).
#[cfg(windows)]
#[tauri::command(async)]
pub fn nyxs_notify(
    app: AppHandle,
    title: String,
    body: String,
    chat_id: Option<String>,
    actions: Option<Vec<NotifyAction>>,
) -> Result<bool, String> {
    // A test run (NYXS_DATA_DIR) doesn't show toasts on the user's desktop or register the app
    // in their registry.
    if crate::test_data_dir::active() {
        return Ok(false);
    }
    use windows::core::HSTRING;
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Foundation::TypedEventHandler;
    use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};

    let aumid = app.config().identifier.clone();
    // Once per run: the name and icon don't change while the app is open.
    static REGISTERED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
    if !REGISTERED.load(std::sync::atomic::Ordering::Relaxed) {
        register_app(&app, &aumid)?;
        REGISTERED.store(true, std::sync::atomic::Ordering::Relaxed);
    }

    let shown = (|| -> windows::core::Result<()> {
        let doc = XmlDocument::new()?;
        doc.LoadXml(&HSTRING::from(toast_xml(
            &title,
            &body,
            actions.as_deref().unwrap_or_default(),
        )))?;
        let toast = ToastNotification::CreateToastNotification(&doc)?;
        if let Some(id) = chat_id.as_deref().filter(|id| !id.is_empty()) {
            toast.SetTag(&HSTRING::from(tag_of(id)))?;
            toast.SetGroup(&HSTRING::from(GROUP))?;
        }
        let click_app = app.clone();
        let click_chat = chat_id.clone();
        toast.Activated(&TypedEventHandler::new(move |_, args| {
            match activated_arguments(&args)
                .as_deref()
                .and_then(|a| a.strip_prefix("action:"))
            {
                Some(action) => {
                    if let Some(id) = click_chat.clone().filter(|id| !id.is_empty()) {
                        let _ = click_app.emit(
                            NOTIFICATION_ACTION_EVENT,
                            NotifyActionEvent {
                                chat_id: id,
                                action: action.to_string(),
                            },
                        );
                    }
                }
                None => on_click(click_app.clone(), click_chat.clone()),
            }
            Ok(())
        }))?;
        ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(&aumid))?.Show(&toast)
    })();
    shown.map_err(|e| format!("Couldn't show the notification: {e}"))?;
    Ok(true)
}

#[cfg(not(windows))]
#[tauri::command(async)]
pub fn nyxs_notify(
    _app: AppHandle,
    _title: String,
    _body: String,
    _chat_id: Option<String>,
    _actions: Option<Vec<NotifyAction>>,
) -> Result<bool, String> {
    Ok(false)
}

/// Removes a session's notification from the screen and the notification center: the user
/// opened the session, so it has been seen.
#[tauri::command(async)]
pub fn nyxs_notify_clear(app: AppHandle, chat_id: String) -> Result<(), String> {
    #[cfg(windows)]
    {
        if crate::test_data_dir::active() || chat_id.is_empty() {
            return Ok(());
        }
        use windows::core::HSTRING;
        use windows::UI::Notifications::ToastNotificationManager;
        let aumid = app.config().identifier.clone();
        // Nothing to remove is not an error worth reporting.
        if let Ok(history) = ToastNotificationManager::History() {
            let _ = history.RemoveGroupedTagWithId(
                &HSTRING::from(tag_of(&chat_id)),
                &HSTRING::from(GROUP),
                &HSTRING::from(&aumid),
            );
        }
    }
    #[cfg(not(windows))]
    let _ = (app, chat_id);
    Ok(())
}

/// Whether the system shows the app's notifications: "enabled", "disabledForApp" (Nyxs is off in
/// Windows' notification settings), "disabledForUser" (all notifications are off),
/// "disabledByPolicy", or "unknown" (not Windows, or Windows didn't say).
#[tauri::command(async)]
pub fn nyxs_notify_setting(app: AppHandle) -> String {
    #[cfg(windows)]
    {
        use windows::core::HSTRING;
        use windows::UI::Notifications::{NotificationSetting, ToastNotificationManager};
        let aumid = app.config().identifier.clone();
        let setting = ToastNotificationManager::CreateToastNotifierWithId(&HSTRING::from(&aumid))
            .and_then(|n| n.Setting());
        match setting {
            Ok(NotificationSetting::Enabled) => "enabled",
            Ok(NotificationSetting::DisabledForApplication) => "disabledForApp",
            Ok(NotificationSetting::DisabledForUser) => "disabledForUser",
            Ok(NotificationSetting::DisabledByGroupPolicy) => "disabledByPolicy",
            _ => "unknown",
        }
        .to_string()
    }
    #[cfg(not(windows))]
    {
        let _ = app;
        "unknown".to_string()
    }
}

/// Opens Windows' notification settings, where Nyxs' notifications are turned back on.
#[tauri::command(async)]
pub fn nyxs_open_notify_settings() -> Result<(), String> {
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg("ms-settings:notifications")
            .spawn()
            .map(|_| ())
            .map_err(|e| format!("Couldn't open the notification settings: {e}"))
    }
    #[cfg(not(windows))]
    Ok(())
}

/// The count of sessions waiting on the user, on the app's taskbar or dock icon. Windows has no
/// badge for a desktop app, so the app draws the count (`rgba`, `size`×`size` pixels) and it
/// goes on the taskbar button as an overlay; elsewhere the system draws `count` itself.
#[tauri::command]
pub fn nyxs_set_badge(
    app: AppHandle,
    count: u32,
    rgba: Option<Vec<u8>>,
    size: Option<u32>,
) -> Result<(), String> {
    let Some(window) = app.get_window("main") else {
        return Ok(());
    };
    #[cfg(windows)]
    {
        let _ = count;
        let icon = match (rgba, size) {
            (Some(rgba), Some(size))
                if rgba.len() as u64 == u64::from(size) * u64::from(size) * 4 =>
            {
                Some(tauri::image::Image::new_owned(rgba, size, size))
            }
            _ => None,
        };
        window.set_overlay_icon(icon).map_err(|e| e.to_string())
    }
    #[cfg(not(windows))]
    {
        let _ = (rgba, size);
        window
            .set_badge_count((count > 0).then_some(i64::from(count)))
            .map_err(|e| e.to_string())
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn escapes_the_text_and_marks_the_buttons() {
        let xml = toast_xml(
            "Fix <login> & \"tests\"",
            "Allow: Bash",
            &[NotifyAction {
                id: "approve".into(),
                label: "Allow".into(),
            }],
        );
        assert!(xml.contains("<text>Fix &lt;login&gt; &amp; &quot;tests&quot;</text>"));
        assert!(xml.contains("arguments=\"action:approve\""));
        assert!(xml.starts_with("<toast launch=\"open\">"));
    }

    #[test]
    fn tags_are_short_and_stable() {
        assert_eq!(tag_of("abc").len(), 16);
        assert_eq!(tag_of("abc"), tag_of("abc"));
        assert_ne!(tag_of("abc"), tag_of("abd"));
    }
}
