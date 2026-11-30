use crate::error::{AppError, ErrorCode};
use serde::Serialize;
use ts_rs::TS;

pub const SERVICE: &str = "com.floorplan.studio";
pub const ACCOUNT: &str = "gemini_api_key";
pub const PLACEHOLDER: &str = "your-google-ai-studio-api-key";

/// Mockable secret storage.
pub trait KeyStore: Send + Sync {
    fn get(&self) -> Result<Option<String>, AppError>;
    fn set(&self, value: &str) -> Result<(), AppError>;
    fn clear(&self) -> Result<(), AppError>;
}

pub struct KeyringStore;

fn unavailable(e: keyring::Error) -> AppError {
    AppError::new(
        ErrorCode::NotConfigured,
        format!(
            "The system keyring is unavailable ({e}). On Linux, install and unlock a Secret Service provider \
             (for example GNOME Keyring or KeePassXC), or set the GEMINI_API_KEY environment variable."
        ),
    )
}

impl KeyringStore {
    fn entry() -> Result<keyring::Entry, AppError> {
        keyring::Entry::new(SERVICE, ACCOUNT).map_err(unavailable)
    }
}

impl KeyStore for KeyringStore {
    fn get(&self) -> Result<Option<String>, AppError> {
        match Self::entry()?.get_password() {
            Ok(v) => Ok(Some(v)),
            Err(keyring::Error::NoEntry) => Ok(None),
            Err(e) => Err(unavailable(e)),
        }
    }
    fn set(&self, value: &str) -> Result<(), AppError> {
        Self::entry()?.set_password(value).map_err(unavailable)
    }
    fn clear(&self) -> Result<(), AppError> {
        match Self::entry()?.delete_credential() {
            Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
            Err(e) => Err(unavailable(e)),
        }
    }
}

pub fn is_real_key(value: &str) -> bool {
    let v = value.trim();
    !v.is_empty() && v != PLACEHOLDER
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub enum SecretSource {
    Env,
    Keyring,
    None,
}

#[derive(Debug, Clone, Serialize, TS)]
#[serde(rename_all = "camelCase")]
#[ts(export, export_to = "../../src/infra/ipc/generated/")]
pub struct SecretsStatus {
    pub gemini_configured: bool,
    pub source: SecretSource,
}

/// Resolves the key with precedence env > keyring. The value never leaves Rust.
pub fn resolve_gemini_key(
    store: &dyn KeyStore,
    env_value: Option<String>,
) -> Result<Option<(String, SecretSource)>, AppError> {
    if let Some(v) = env_value.filter(|v| is_real_key(v)) {
        return Ok(Some((v.trim().to_string(), SecretSource::Env)));
    }
    Ok(store
        .get()?
        .filter(|v| is_real_key(v))
        .map(|v| (v, SecretSource::Keyring)))
}

pub fn status(store: &dyn KeyStore, env_value: Option<String>) -> SecretsStatus {
    // A keyring failure must not hide a configured env key, and just reads as "none".
    match resolve_gemini_key(store, env_value) {
        Ok(Some((_, source))) => SecretsStatus {
            gemini_configured: true,
            source,
        },
        _ => SecretsStatus {
            gemini_configured: false,
            source: SecretSource::None,
        },
    }
}

pub fn set_gemini_key(store: &dyn KeyStore, key: &str) -> Result<(), AppError> {
    if !is_real_key(key) {
        return Err(AppError::new(
            ErrorCode::Validation,
            "Enter a valid Gemini API key.",
        ));
    }
    store.set(key.trim())
}

pub fn env_gemini_key() -> Option<String> {
    std::env::var("GEMINI_API_KEY").ok()
}

#[cfg(test)]
pub mod tests {
    use super::*;
    use std::sync::Mutex;

    #[derive(Default)]
    pub struct MemStore(pub Mutex<Option<String>>);
    impl KeyStore for MemStore {
        fn get(&self) -> Result<Option<String>, AppError> {
            Ok(self.0.lock().unwrap().clone())
        }
        fn set(&self, v: &str) -> Result<(), AppError> {
            *self.0.lock().unwrap() = Some(v.to_string());
            Ok(())
        }
        fn clear(&self) -> Result<(), AppError> {
            *self.0.lock().unwrap() = None;
            Ok(())
        }
    }

    struct BrokenStore;
    impl KeyStore for BrokenStore {
        fn get(&self) -> Result<Option<String>, AppError> {
            Err(AppError::new(ErrorCode::NotConfigured, "no keyring"))
        }
        fn set(&self, _: &str) -> Result<(), AppError> {
            self.get().map(|_| ())
        }
        fn clear(&self) -> Result<(), AppError> {
            self.get().map(|_| ())
        }
    }

    #[test]
    fn precedence_env_over_keyring_over_none() {
        let s = MemStore::default();
        assert_eq!(status(&s, None).source, SecretSource::None);
        s.set("keyring-key").unwrap();
        assert_eq!(status(&s, None).source, SecretSource::Keyring);
        assert_eq!(status(&s, Some("env-key".into())).source, SecretSource::Env);
        assert_eq!(
            resolve_gemini_key(&s, Some("env-key".into()))
                .unwrap()
                .unwrap()
                .0,
            "env-key"
        );
    }

    #[test]
    fn blank_and_placeholder_are_missing() {
        let s = MemStore::default();
        assert!(!status(&s, Some("   ".into())).gemini_configured);
        assert!(!status(&s, Some(PLACEHOLDER.into())).gemini_configured);
        s.set(PLACEHOLDER).unwrap();
        assert!(!status(&s, None).gemini_configured);
    }

    #[test]
    fn status_payload_never_contains_the_key() {
        let s = MemStore::default();
        s.set("AIza-super-secret").unwrap();
        let json = serde_json::to_string(&status(&s, None)).unwrap();
        assert!(!json.contains("AIza"));
        assert_eq!(json, r#"{"geminiConfigured":true,"source":"keyring"}"#);
    }

    #[test]
    fn set_validates_and_clear_works() {
        let s = MemStore::default();
        assert_eq!(
            set_gemini_key(&s, "  ").unwrap_err().code,
            ErrorCode::Validation
        );
        set_gemini_key(&s, " abc ").unwrap();
        assert_eq!(s.get().unwrap().as_deref(), Some("abc"));
        s.clear().unwrap();
        assert!(s.get().unwrap().is_none());
    }

    #[test]
    fn broken_keyring_still_allows_env_override() {
        assert!(status(&BrokenStore, Some("env".into())).gemini_configured);
        assert!(!status(&BrokenStore, None).gemini_configured);
        assert_eq!(
            set_gemini_key(&BrokenStore, "k").unwrap_err().code,
            ErrorCode::NotConfigured
        );
    }
}
