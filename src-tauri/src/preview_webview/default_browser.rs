//! The system's default web browser, for "Open in …".

/// The name of the system's default web browser, for "Open in …".
#[tauri::command(async)]
pub fn default_browser_name() -> Option<String> {
    #[cfg(windows)]
    {
        use winreg::enums::{HKEY_CLASSES_ROOT, HKEY_CURRENT_USER};
        use winreg::RegKey;
        let choice = RegKey::predef(HKEY_CURRENT_USER)
            .open_subkey(
                r"Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice",
            )
            .ok()?;
        let prog_id: String = choice.get_value("ProgId").ok()?;
        let known = [
            ("MSEdge", "Microsoft Edge"),
            ("Chrome", "Google Chrome"),
            ("Firefox", "Firefox"),
            ("Brave", "Brave"),
            ("Opera", "Opera"),
            ("Vivaldi", "Vivaldi"),
            ("Arc", "Arc"),
        ];
        if let Some((_, name)) = known.iter().find(|(p, _)| prog_id.starts_with(p)) {
            return Some((*name).to_string());
        }
        let app_name: Option<String> = RegKey::predef(HKEY_CLASSES_ROOT)
            .open_subkey(format!(r"{prog_id}\Application"))
            .ok()
            .and_then(|k| k.get_value("ApplicationName").ok());
        app_name.filter(|n| !n.is_empty() && !n.starts_with('@'))
    }
    #[cfg(not(windows))]
    {
        None
    }
}
