//! The keys of the voice services, in the system's secret store and never in a project. The screen
//! that asks for them only sends them here: they aren't read back.

use std::sync::atomic::AtomicBool;

use tauri::AppHandle;

use super::voice_services::{self as services, Access, KeyCheck, Service};
use crate::error::CmdError;

/// The secret that holds a service's key. Same shape as `providerSecretAccount` in secureStore.ts.
fn account(user: Option<&str>, service: Service) -> String {
    match user.filter(|u| !u.is_empty()) {
        Some(u) => format!("provider:{u}:voice-{}", service.id()),
        None => format!("provider:voice-{}", service.id()),
    }
}

pub fn get(
    app: &AppHandle,
    user: Option<&str>,
    service: Service,
) -> Result<Option<String>, String> {
    Ok(
        crate::agent::nyxs_secret_get(app.clone(), account(user, service))?
            .map(|k| k.trim().to_string())
            .filter(|k| !k.is_empty()),
    )
}

pub fn connected(app: &AppHandle, user: Option<&str>) -> Result<Vec<&'static str>, String> {
    let mut out = Vec::new();
    for service in Service::ALL {
        if get(app, user, service)?.is_some() {
            out.push(service.id());
        }
    }
    Ok(out)
}

fn service_of(id: &str) -> Result<Service, CmdError> {
    Service::from_id(id).ok_or_else(|| format!("There is no voice service {id:?}.").into())
}

/// Asks the service whether it takes the key, with a call that spends nothing.
fn check(service: Service, key: &str, base: &str) -> Result<(), CmdError> {
    let never = AtomicBool::new(false);
    let access = Access {
        service,
        key: key.to_string(),
        base: base.to_string(),
        cancelled: &never,
    };
    let name = service.name();
    match services::check_key(&access) {
        KeyCheck::Good => Ok(()),
        KeyCheck::Rejected => Err(CmdError::voice_key_rejected(name)),
        KeyCheck::CantReadVoices => Err(CmdError::voice_key_permission(name)),
        KeyCheck::Unreachable => Err(CmdError::voice_key_network(name)),
        KeyCheck::Failed(detail) => Err(CmdError::voice_key_failed(name, &detail)),
    }
}

pub fn connect(
    app: &AppHandle,
    user: Option<&str>,
    service: &str,
    key: &str,
) -> Result<(), CmdError> {
    let service = service_of(service)?;
    let key = key.trim();
    // What can't be a header can't be a key either.
    if key.is_empty() || !key.chars().all(|c| c.is_ascii_graphic()) {
        return Err(CmdError::voice_key_rejected(service.name()));
    }
    check(service, key, service.default_base())?;
    crate::agent::nyxs_secret_set(app.clone(), account(user, service), key.to_string()).map_err(
        |e| {
            log::warn!("voice: the key of {} wasn't saved: {e}", service.name());
            CmdError::voice_key_not_saved()
        },
    )
}

pub fn disconnect(app: &AppHandle, user: Option<&str>, service: &str) -> Result<(), CmdError> {
    let service = service_of(service)?;
    Ok(crate::agent::nyxs_secret_delete(
        app.clone(),
        account(user, service),
    )?)
}

#[cfg(test)]
mod tests {
    use super::super::voice_services::tests::serve_paths;
    use super::*;
    use serde_json::json;

    fn code(service: Service, path: &'static str, status: u16, body: serde_json::Value) -> String {
        let (base, seen) = serve_paths(vec![(path, status, body)]);
        let out = check(service, "sk_secret", &base)
            .map_or_else(|e| format!("{} {}", e.code, e.message), |()| "ok".into());
        assert!(!out.contains("sk_secret"), "{out}");
        assert!(seen.lock().unwrap()[0].starts_with("GET "));
        out
    }

    #[test]
    fn a_key_is_checked_without_spending() {
        let eleven = "/v2/voices";
        assert_eq!(
            code(Service::ElevenLabs, eleven, 200, json!({"voices": []})),
            "ok"
        );
        assert_eq!(
            code(Service::Cartesia, "/voices", 200, json!({"data": []})),
            "ok"
        );
        let bad = json!({"detail": {"type": "authentication_error", "code": "invalid_api_key"}});
        assert!(code(Service::ElevenLabs, eleven, 401, bad).starts_with("voiceKeyRejected"));
        let limited =
            json!({"detail": {"type": "authorization_error", "code": "insufficient_permissions"}});
        assert!(code(Service::ElevenLabs, eleven, 403, limited).starts_with("voiceKeyPermission"));
        // The code ElevenLabs used before, with the status of a bad key.
        let old = json!({"detail": {"status": "missing_permissions"}});
        assert!(code(Service::ElevenLabs, eleven, 401, old).starts_with("voiceKeyPermission"));
        let echo = json!({"message": "key sk_secret failed"});
        assert!(code(Service::Cartesia, "/voices", 500, echo).starts_with("voiceKeyFailed"));
    }

    #[test]
    fn no_internet_isnt_a_bad_key() {
        let port = std::net::TcpListener::bind("127.0.0.1:0")
            .unwrap()
            .local_addr()
            .unwrap()
            .port();
        let e = check(
            Service::Cartesia,
            "sk_secret",
            &format!("http://127.0.0.1:{port}"),
        )
        .unwrap_err();
        assert_eq!(e.code, "voiceKeyNetwork");
    }

    #[test]
    fn keys_are_per_account() {
        assert_eq!(
            account(Some("u1"), Service::Cartesia),
            "provider:u1:voice-cartesia"
        );
        assert_eq!(
            account(None, Service::ElevenLabs),
            "provider:voice-elevenlabs"
        );
    }
}
