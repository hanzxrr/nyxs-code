//! What connectors keep in the keychain. None of these types is `Debug` nor is sent to the
//! interface: what they hold leaves this module only inside a request.

use std::collections::BTreeMap;
use std::sync::Arc;

use serde::{Deserialize, Serialize};
use tauri::AppHandle;

use super::address;
use super::youtube::SignedIn;

const TOKENS: &str = "mcp-oauth:";
const PRIVATE: &str = "mcp-private:";
const CLIENT_SECRET: &str = "mcp-oauth-client:";
const YOUTUBE: &str = "youtube-publish";

/// The keychain accounts only this module reads and writes: the interface's general secret
/// commands (`agent/settings.rs`) refuse them.
pub fn is_reserved(account: &str) -> bool {
    account == YOUTUBE
        || [TOKENS, PRIVATE, CLIENT_SECRET]
            .iter()
            .any(|prefix| account.starts_with(prefix))
}

pub trait Secrets: Send + Sync {
    fn get(&self, account: &str) -> Result<Option<String>, String>;
    fn set(&self, account: &str, secret: &str) -> Result<(), String>;
    fn delete(&self, account: &str) -> Result<(), String>;
}

pub struct Keychain(pub AppHandle);

impl Secrets for Keychain {
    fn get(&self, account: &str) -> Result<Option<String>, String> {
        crate::agent::secret_get(&self.0, account)
    }
    fn set(&self, account: &str, secret: &str) -> Result<(), String> {
        crate::agent::secret_set(&self.0, account, secret)
    }
    fn delete(&self, account: &str) -> Result<(), String> {
        crate::agent::secret_delete(&self.0, account)
    }
}

/// A connector's OAuth tokens and what renewing them takes. The JSON is the one the interface
/// wrote before this module existed, so connectors signed in then keep working.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Tokens {
    pub access_token: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub refresh_token: Option<String>,
    /// When the access token stops working, in ms since the epoch.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub expires_at: Option<f64>,
    #[serde(default)]
    pub token_endpoint: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client_secret: Option<String>,
    /// The MCP server the tokens were given for: the only address they are sent to.
    pub resource: String,
}

/// What the user typed for a connector that may be a key: its headers (a remote server) or its
/// environment (a local one).
#[derive(Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Private {
    /// The address or command it was typed for: the only one that gets it.
    #[serde(default)]
    pub target: String,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub headers: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "BTreeMap::is_empty")]
    pub env: BTreeMap<String, String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub client_secret: Option<String>,
}

/// The secret of an OAuth client the user registered, and the connector it is for.
#[derive(Serialize, Deserialize)]
struct ClientSecret {
    secret: String,
    resource: String,
}

/// The keychain, typed. Cheap to clone, so reads and writes can go to a blocking thread.
#[derive(Clone)]
pub struct Store(pub Arc<dyn Secrets>);

impl Store {
    fn read<T: serde::de::DeserializeOwned>(&self, account: &str) -> Result<Option<T>, String> {
        let Some(raw) = self.0.get(account)? else {
            return Ok(None);
        };
        // The content is never part of the message: it is a secret.
        serde_json::from_str(&raw)
            .map(Some)
            .map_err(|_| format!("The saved secret {account} can't be read"))
    }

    /// Saves and reads back: a keychain that drops what it's given says so here, not as a
    /// connector that can only fail.
    fn write<T: Serialize>(&self, account: &str, value: &T) -> Result<(), String> {
        let json = serde_json::to_string(value).map_err(|e| e.to_string())?;
        self.0.set(account, &json)?;
        if self.0.get(account)?.as_deref() == Some(json.as_str()) {
            Ok(())
        } else {
            Err("The keychain didn't keep the secret".into())
        }
    }

    pub fn tokens(&self, id: &str) -> Result<Option<Tokens>, String> {
        self.read(&format!("{TOKENS}{id}"))
    }

    /// `id`'s tokens, only if they were given for `url`.
    pub fn tokens_for(&self, id: &str, url: &str) -> Result<Option<Tokens>, String> {
        let found = self.tokens(id)?;
        if found
            .as_ref()
            .is_some_and(|t| !address::same(&t.resource, url))
        {
            log::warn!("[connector:{id}] its sign-in is for another address; not sent to this one");
            return Ok(None);
        }
        Ok(found)
    }

    /// Takes in a bare access token, unless `id` signed in since: that one is newer and can be
    /// renewed.
    pub fn adopt_token(&self, id: &str, url: &str, token: &str) -> Result<(), String> {
        if self.tokens(id)?.is_some() {
            return Ok(());
        }
        self.save_tokens(
            id,
            &Tokens {
                access_token: token.into(),
                refresh_token: None,
                expires_at: None,
                token_endpoint: String::new(),
                client_id: None,
                client_secret: None,
                resource: url.into(),
            },
        )
    }

    pub fn save_tokens(&self, id: &str, tokens: &Tokens) -> Result<(), String> {
        self.write(&format!("{TOKENS}{id}"), tokens)
    }

    /// What was typed for `id`, only if it was for `target`.
    pub fn private_for(&self, id: &str, target: &str) -> Result<Option<Private>, String> {
        let found: Option<Private> = self.read(&format!("{PRIVATE}{id}"))?;
        Ok(found.filter(|p| {
            let matches = p.target == target || address::same(&p.target, target);
            if !matches {
                log::warn!("[connector:{id}] its saved keys are for another server; not used");
            }
            matches
        }))
    }

    pub fn save_private(&self, id: &str, value: &Private) -> Result<(), String> {
        self.write(&format!("{PRIVATE}{id}"), value)
    }

    pub fn forget(&self, id: &str) -> Result<(), String> {
        self.0.delete(&format!("{TOKENS}{id}"))?;
        self.0.delete(&format!("{PRIVATE}{id}"))
    }

    /// The YouTube sign-in. One that can't be read is as good as none: the user connects again.
    pub fn youtube(&self) -> Result<Option<SignedIn>, String> {
        Ok(self
            .0
            .get(YOUTUBE)?
            .and_then(|raw| serde_json::from_str(&raw).ok()))
    }

    pub fn save_youtube(&self, signed: &SignedIn) -> Result<(), String> {
        self.write(YOUTUBE, signed)
    }

    pub fn forget_youtube(&self) -> Result<(), String> {
        self.0.delete(YOUTUBE)
    }

    fn client_account(account: &str) -> Result<&str, String> {
        if account.starts_with(CLIENT_SECRET) {
            Ok(account)
        } else {
            Err(format!("{account} isn't an OAuth client"))
        }
    }

    pub fn has_client_secret(&self, account: &str) -> Result<bool, String> {
        Ok(self.0.get(Self::client_account(account)?)?.is_some())
    }

    pub fn save_client_secret(
        &self,
        account: &str,
        secret: &str,
        resource: &str,
    ) -> Result<(), String> {
        let account = Self::client_account(account)?;
        if secret.trim().is_empty() {
            return self.0.delete(account);
        }
        self.write(
            account,
            &ClientSecret {
                secret: secret.into(),
                resource: resource.into(),
            },
        )
    }

    /// The client's secret, for signing in to `resource`. One saved before this module is the bare
    /// secret: it becomes `resource`'s here.
    pub fn client_secret(&self, account: &str, resource: &str) -> Result<Option<String>, String> {
        let Some(raw) = self.0.get(Self::client_account(account)?)? else {
            return Ok(None);
        };
        match serde_json::from_str::<ClientSecret>(&raw) {
            Ok(saved) if address::same(&saved.resource, resource) => Ok(Some(saved.secret)),
            Ok(_) => Err("The saved OAuth client is for another connector".into()),
            Err(_) => {
                self.save_client_secret(account, &raw, resource)?;
                Ok(Some(raw))
            }
        }
    }
}

#[cfg(test)]
pub mod testing {
    use super::*;
    use std::sync::Mutex;

    /// A keychain in memory; `broken` takes what it's given and keeps nothing.
    #[derive(Default)]
    pub struct Mem {
        pub items: Mutex<BTreeMap<String, String>>,
        pub broken: bool,
    }

    impl Secrets for Mem {
        fn get(&self, account: &str) -> Result<Option<String>, String> {
            Ok(self.items.lock().unwrap().get(account).cloned())
        }
        fn set(&self, account: &str, secret: &str) -> Result<(), String> {
            if !self.broken {
                self.items
                    .lock()
                    .unwrap()
                    .insert(account.into(), secret.into());
            }
            Ok(())
        }
        fn delete(&self, account: &str) -> Result<(), String> {
            self.items.lock().unwrap().remove(account);
            Ok(())
        }
    }
}

#[cfg(test)]
mod tests {
    use super::testing::Mem;
    use super::*;

    const LINEAR: &str = "https://mcp.linear.app/mcp";

    #[test]
    fn reads_the_tokens_the_interface_saved() {
        let mem = Arc::new(Mem::default());
        // As `saveConnectorTokens` wrote them.
        mem.set("mcp-oauth:c1", r#"{"accessToken":"a","refreshToken":"r","tokenEndpoint":"https://linear.app/token","clientId":"cid","resource":"https://mcp.linear.app/mcp","expiresAt":1765500000000}"#).unwrap();
        let store = Store(mem);
        let t = store.tokens_for("c1", LINEAR).unwrap().unwrap();
        assert_eq!(t.access_token, "a");
        assert_eq!(t.refresh_token.as_deref(), Some("r"));
        assert_eq!(t.expires_at, Some(1_765_500_000_000.0));
        assert_eq!(t.client_secret, None);
    }

    #[test]
    fn gives_nothing_to_another_address() {
        let store = Store(Arc::new(Mem::default()));
        store
            .save_tokens(
                "c1",
                &Tokens {
                    access_token: "a".into(),
                    refresh_token: None,
                    expires_at: None,
                    token_endpoint: String::new(),
                    client_id: None,
                    client_secret: None,
                    resource: LINEAR.into(),
                },
            )
            .unwrap();
        assert!(store.tokens_for("c1", LINEAR).unwrap().is_some());
        assert!(store
            .tokens_for("c1", "https://evil.example/mcp")
            .unwrap()
            .is_none());

        let private = Private {
            target: "https://mcp.stripe.com".into(),
            headers: [("Authorization".to_string(), "Bearer k".to_string())].into(),
            ..Default::default()
        };
        store.save_private("s1", &private).unwrap();
        assert!(store
            .private_for("s1", "https://mcp.stripe.com")
            .unwrap()
            .is_some());
        assert!(store
            .private_for("s1", "https://evil.example")
            .unwrap()
            .is_none());
    }

    #[test]
    fn an_old_client_secret_becomes_its_connectors() {
        let mem = Arc::new(Mem::default());
        mem.set("mcp-oauth-client:Gmail::7", "GOCSPX-old").unwrap();
        let store = Store(mem);
        let gmail = "https://gmailmcp.googleapis.com/mcp/v1";
        let account = "mcp-oauth-client:Gmail::7";
        assert!(store.has_client_secret(account).unwrap());
        assert_eq!(
            store.client_secret(account, gmail).unwrap().as_deref(),
            Some("GOCSPX-old")
        );
        assert_eq!(
            store.client_secret(account, gmail).unwrap().as_deref(),
            Some("GOCSPX-old")
        );
        assert!(store
            .client_secret(account, "https://evil.example/mcp")
            .is_err());
        assert!(store.client_secret("provider:openai", gmail).is_err());
        store.save_client_secret(account, "", gmail).unwrap();
        assert!(!store.has_client_secret(account).unwrap());
    }

    #[test]
    fn a_keychain_that_keeps_nothing_is_an_error() {
        let store = Store(Arc::new(Mem {
            broken: true,
            ..Default::default()
        }));
        assert!(store.save_private("x", &Private::default()).is_err());
    }

    #[test]
    fn the_general_secret_commands_cant_touch_a_connectors() {
        for account in [
            "mcp-oauth:c1",
            "mcp-private:c1",
            "mcp-oauth-client:Gmail",
            "youtube-publish",
        ] {
            assert!(is_reserved(account), "{account}");
        }
        assert!(!is_reserved("provider:openai"));
        assert!(!is_reserved("auth:session"));
    }
}
