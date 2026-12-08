//! API keys (keys.ts: listKeys, keyValue, putKey, deleteKey).

use super::{ApiGatewayUseCases, R, text};
use crate::{
    domain::{ApiKey, KeyInput, NamedRef, Patch, collate::locale_cmp},
    error::{API_MISSING, KEY_MISSING, gateway},
};

impl ApiGatewayUseCases {
    pub async fn list_keys(&self) -> R<Vec<ApiKey>> {
        let (keys, plans) = futures::try_join!(
            async { self.store.keys(false).await.map_err(gateway(API_MISSING)) },
            self.all_plans()
        )?;
        let mut out: Vec<ApiKey> = keys
            .into_iter()
            .map(|k| {
                let id = k.id.unwrap_or_default();
                ApiKey {
                    plans: plans
                        .iter()
                        .filter(|p| p.keys.iter().any(|x| x.id == id))
                        .map(|p| NamedRef {
                            id: p.id.clone(),
                            name: p.name.clone(),
                        })
                        .collect(),
                    id,
                    name: k.name.unwrap_or_default(),
                    enabled: k.enabled.unwrap_or(false),
                    description: text(k.description),
                    created: k.created,
                }
            })
            .collect();
        out.sort_by(|a, b| locale_cmp(&a.name, &b.name).then_with(|| locale_cmp(&a.id, &b.id)));
        Ok(out)
    }

    pub async fn key_value(&self, id: &str) -> R<String> {
        let k = self.store.key(id).await.map_err(gateway(KEY_MISSING))?;
        Ok(k.value.unwrap_or_default())
    }

    pub async fn put_key(&self, b: &KeyInput) -> R<String> {
        let Some(id) = b.id.as_deref().filter(|s| !s.is_empty()) else {
            return self
                .store
                .create_key(
                    &b.name,
                    Some(b.description.as_str()).filter(|s| !s.is_empty()),
                    b.enabled,
                )
                .await
                .map_err(gateway(API_MISSING));
        };
        let ops = [
            Patch::replace("/name", b.name.clone()),
            Patch::replace("/description", b.description.clone()),
            Patch::replace("/enabled", b.enabled.to_string()),
        ];
        self.store
            .patch_key(id, &ops)
            .await
            .map_err(gateway(KEY_MISSING))?;
        Ok(id.to_owned())
    }

    pub async fn delete_key(&self, id: &str) -> R<()> {
        self.store
            .delete_key(id)
            .await
            .map_err(gateway(KEY_MISSING))
    }
}
