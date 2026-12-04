//! AWS's public prices saved by `make prices` (scripts/prices.py) in prices/<region>.json at the
//! repository's root: they need no AWS credentials. PRICES_DIR points elsewhere (the containers
//! mount the folder at /prices).

use std::{collections::HashMap, path::PathBuf, sync::Arc};

use async_trait::async_trait;
use tokio::sync::Mutex;

use crate::{domain::cost::SavedPrices, ports::out::SavedPriceFiles};

pub struct FileSavedPrices {
    folders: Vec<PathBuf>,
    /// Files read once. A missing file isn't remembered: `make prices` may write it meanwhile.
    kept: Mutex<HashMap<String, Arc<SavedPrices>>>,
}

impl Default for FileSavedPrices {
    fn default() -> Self {
        Self::new()
    }
}

impl FileSavedPrices {
    pub fn new() -> Self {
        let folders = match std::env::var("PRICES_DIR").ok().filter(|d| !d.is_empty()) {
            Some(dir) => vec![PathBuf::from(dir)],
            // `make be` runs in backend/; a binary run elsewhere may sit beside prices/.
            None => vec![PathBuf::from("../prices"), PathBuf::from("prices")],
        };
        Self {
            folders,
            kept: Mutex::new(HashMap::new()),
        }
    }

    async fn load(&self, region: &str) -> Option<SavedPrices> {
        for folder in &self.folders {
            let Ok(text) = tokio::fs::read_to_string(folder.join(format!("{region}.json"))).await
            else {
                continue;
            };
            if let Ok(saved) = serde_json::from_str::<SavedPrices>(&text)
                && saved.version == 1
                && saved.region == region
            {
                return Some(saved);
            }
        }
        None
    }
}

/// "us-east-1", "ap-southeast-2": nothing that could leave the folder.
fn is_region(region: &str) -> bool {
    let parts: Vec<&str> = region.split('-').collect();
    parts.len() >= 3
        && parts[0].len() == 2
        && parts[..parts.len() - 1]
            .iter()
            .all(|p| !p.is_empty() && p.bytes().all(|b| b.is_ascii_lowercase()))
        && parts[parts.len() - 1].len() == 1
        && parts[parts.len() - 1].bytes().all(|b| b.is_ascii_digit())
}

#[async_trait]
impl SavedPriceFiles for FileSavedPrices {
    async fn saved(&self, region: &str) -> Option<Arc<SavedPrices>> {
        if !is_region(region) {
            return None;
        }
        let mut kept = self.kept.lock().await;
        if let Some(saved) = kept.get(region) {
            return Some(saved.clone());
        }
        let saved = Arc::new(self.load(region).await?);
        kept.insert(region.to_owned(), saved.clone());
        Some(saved)
    }
}

#[cfg(test)]
mod tests {
    use super::is_region;

    #[test]
    fn only_region_names_are_read() {
        assert!(is_region("us-east-1"));
        assert!(is_region("ap-southeast-2"));
        assert!(!is_region("../etc"));
        assert!(!is_region("us-east-1/../../x"));
        assert!(!is_region("US-EAST-1"));
        assert!(!is_region(""));
    }
}
