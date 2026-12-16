use super::*;

const MAX_ATTACHMENT_BYTES: usize = 50 * 1024 * 1024;

fn safe_file_name(name: &str) -> String {
    let base = name.rsplit(['/', '\\']).next().unwrap_or("");
    let cleaned: String = base
        .chars()
        .map(|c| {
            if c.is_control() || "<>:\"|?*".contains(c) {
                '_'
            } else {
                c
            }
        })
        .collect();
    let trimmed = cleaned.trim().trim_matches('.').trim();
    if trimmed.is_empty() {
        "attachment".to_string()
    } else {
        trimmed.chars().take(120).collect()
    }
}

fn attachment_dir(root: &Path) -> PathBuf {
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    root.join(format!("{stamp:x}"))
}

/// A header of a command whose body is raw bytes, percent-encoded by the page (header values are
/// ASCII; names and paths may not be).
pub(crate) fn raw_header(
    request: &tauri::ipc::Request<'_>,
    cmd: &str,
    key: &str,
) -> Result<String, String> {
    request
        .headers()
        .get(key)
        .and_then(|v| v.to_str().ok())
        .map(crate::video::percent_decode)
        .ok_or_else(|| format!("{cmd} is missing the {key} header."))
}

/// Saves a file the user attached, for the agent to open, and returns where. Its bytes come as
/// the raw body and its name in `x-name`: as base64 in JSON, 4 MB took the page's thread about
/// 100 ms to encode, and the IPC a third more to carry.
#[tauri::command(async)]
pub fn nyxs_save_attachment(request: tauri::ipc::Request<'_>) -> Result<String, String> {
    let tauri::ipc::InvokeBody::Raw(bytes) = request.body() else {
        return Err("nyxs_save_attachment expects the file's bytes as a raw body.".into());
    };
    let name = raw_header(&request, "nyxs_save_attachment", "x-name")?;
    save_attachment_in(&home_dir()?.join(".nyxs").join("attachments"), &name, bytes)
}

fn save_attachment_in(root: &Path, name: &str, bytes: &[u8]) -> Result<String, String> {
    if bytes.len() > MAX_ATTACHMENT_BYTES {
        return Err("The attachment is larger than 50 MB".to_string());
    }
    let dir = attachment_dir(root);
    fs::create_dir_all(&dir).map_err(|e| format!("Couldn't save the attachment: {e}"))?;
    let path = dir.join(safe_file_name(name));
    fs::write(&path, bytes).map_err(|e| format!("Couldn't save the attachment: {e}"))?;
    Ok(path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_a_harmless_base_name() {
        assert_eq!(safe_file_name("informe.pdf"), "informe.pdf");
        assert_eq!(safe_file_name("..\\..\\Windows\\evil.exe"), "evil.exe");
        assert_eq!(safe_file_name("a/b/c:d?.txt"), "c_d_.txt");
        assert_eq!(safe_file_name(".."), "attachment");
        assert_eq!(safe_file_name(""), "attachment");
    }

    #[test]
    fn every_save_gets_its_own_folder() {
        let root = Path::new("root");
        let a = attachment_dir(root);
        std::thread::sleep(Duration::from_millis(2));
        assert_ne!(a, attachment_dir(root));
        assert!(a.starts_with(root));
    }

    #[test]
    fn saves_the_bytes_as_they_came_and_refuses_too_many() {
        let root = std::env::temp_dir().join(format!("nyxs-attach-{}", std::process::id()));
        let bytes: Vec<u8> = (0..=255).collect();
        let path = save_attachment_in(&root, "..\\informe ñ.pdf", &bytes).unwrap();
        assert!(path.ends_with("informe ñ.pdf"), "{path}");
        assert_eq!(fs::read(&path).unwrap(), bytes);
        let big = vec![0u8; MAX_ATTACHMENT_BYTES + 1];
        assert!(save_attachment_in(&root, "big.bin", &big).is_err());
        let _ = fs::remove_dir_all(&root);
    }
}
