//! `pools.ts`: the user pools, one pool with everything it holds, and its users.

use futures::future::try_join_all;
use ordered::OrderedMap;

use super::{CognitoUseCases, R};
use crate::{
    domain::{
        Attribute, CustomAttribute, Domain, PasswordPolicy, PoolUser, Tag, Trigger, UserPool,
        UserPoolSummary, UserRecord,
        collate::{js_cmp, locale_cmp},
        rules::{self, client_of, cognito_may_invoke, label_of, trigger_pairs},
    },
    error::{Missing, cognito, pool_err},
};

/// Insertion-ordered map by key, as JavaScript's `Map`.
mod ordered {
    pub struct OrderedMap<V> {
        items: Vec<(String, V)>,
    }

    impl<V> OrderedMap<V> {
        pub fn new() -> Self {
            Self { items: Vec::new() }
        }
        pub fn len(&self) -> usize {
            self.items.len()
        }
        /// `map.set(key, value)`: a key already there keeps its place.
        pub fn set(&mut self, key: String, value: V) {
            match self.items.iter_mut().find(|(k, _)| *k == key) {
                Some(item) => item.1 = value,
                None => self.items.push((key, value)),
            }
        }
        pub fn into_values(self) -> impl Iterator<Item = V> {
            self.items.into_iter().map(|(_, v)| v)
        }
    }
}

pub(super) fn tags_of(pairs: &[(String, String)]) -> Vec<Tag> {
    let mut tags: Vec<Tag> = pairs
        .iter()
        .map(|(key, value)| Tag {
            key: key.clone(),
            value: value.clone(),
        })
        .collect();
    tags.sort_by(|a, b| locale_cmp(&a.key, &b.key));
    tags
}

fn attr(u: &UserRecord, name: &str) -> Option<String> {
    u.attributes
        .iter()
        .find(|(n, _)| n.as_deref() == Some(name))
        .and_then(|(_, v)| v.clone())
}

impl CognitoUseCases {
    pub async fn list_pools(&self) -> R<Vec<UserPoolSummary>> {
        let mut pools = self.pools.pools().await.map_err(pool_err)?;
        pools.sort_by(|a, b| locale_cmp(&a.name, &b.name));
        Ok(pools)
    }

    async fn triggers(&self, pairs: Vec<(String, String)>, pool_arn: &str) -> R<Vec<Trigger>> {
        try_join_all(pairs.into_iter().map(|(name, arn)| async move {
            let exists = self.functions.exists(&arn).await;
            let policy = if exists {
                self.functions.policy(&arn).await?
            } else {
                None
            };
            Ok(Trigger {
                label: label_of(&name).unwrap_or_default().to_owned(),
                function_name: rules::function_name_of(&arn),
                allowed: cognito_may_invoke(policy.as_deref(), pool_arn),
                exists,
                function_arn: arn,
                name,
            })
        }))
        .await
    }

    pub async fn get_pool(&self, id: &str) -> R<UserPool> {
        let p = self.pools.pool(id).await.map_err(pool_err)?;
        let arn = p.arn.clone().unwrap_or_else(|| {
            format!(
                "arn:aws:cognito-idp:{}:000000000000:userpool/{id}",
                self.region
            )
        });
        let pairs = trigger_pairs(&p.lambda, p.pre_token_arn.as_deref());
        let (ids, groups, servers, triggers) = tokio::try_join!(
            async { self.pools.client_ids(id).await.map_err(pool_err) },
            async { self.pools.groups(id).await.map_err(pool_err) },
            async { self.pools.resource_servers(id).await.map_err(pool_err) },
            self.triggers(pairs, &arn),
        )?;
        let mut clients = try_join_all(ids.iter().map(|client| async move {
            let c = self
                .pools
                .client(id, client)
                .await
                .map_err(|e| cognito(e, Missing::Client))?;
            Ok::<_, crate::error::CognitoError>(client_of(&c))
        }))
        .await?;
        clients.sort_by(|a, b| locale_cmp(&a.name, &b.name));
        let mut groups = groups;
        groups.sort_by(|a, b| locale_cmp(&a.name, &b.name));
        let mut servers = servers;
        servers.sort_by(|a, b| locale_cmp(&a.identifier, &b.identifier));
        let region = arn
            .split(':')
            .nth(3)
            .filter(|r| !r.is_empty())
            .unwrap_or(&self.region)
            .to_owned();
        let endpoint = &self.endpoint;
        Ok(UserPool {
            id: id.to_owned(),
            name: p.name.clone().unwrap_or_else(|| id.to_owned()),
            created: p.created.clone(),
            modified: p.modified.clone(),
            issuer: format!("{endpoint}/{id}"),
            jwks_url: format!("{endpoint}/{id}/.well-known/jwks.json"),
            aws_issuer: format!("https://cognito-idp.{region}.amazonaws.com/{id}"),
            arn,
            username_attributes: p.username_attributes.clone(),
            auto_verified: p.auto_verified.clone(),
            admin_create_only: p.admin_create_only.unwrap_or(false),
            mfa: p.mfa.clone().unwrap_or_else(|| "OFF".to_owned()),
            deletion_protection: p.deletion_protection.as_deref() == Some("ACTIVE"),
            estimated_users: p.estimated_users.unwrap_or(0),
            password_policy: PasswordPolicy {
                min_length: p.min_length.unwrap_or(8),
                require_uppercase: p.require_uppercase.unwrap_or(false),
                require_lowercase: p.require_lowercase.unwrap_or(false),
                require_numbers: p.require_numbers.unwrap_or(false),
                require_symbols: p.require_symbols.unwrap_or(false),
                temporary_days: p.temporary_days.unwrap_or(7),
            },
            custom_attributes: p
                .schema
                .iter()
                .filter(|(name, _, _)| name.as_deref().is_some_and(|n| n.starts_with("custom:")))
                .map(|(name, kind, mutable)| CustomAttribute {
                    name: name.clone().unwrap_or_default(),
                    kind: kind.clone().unwrap_or_else(|| "String".to_owned()),
                    mutable: mutable.unwrap_or(true),
                })
                .collect(),
            clients,
            groups,
            triggers,
            domain: p.domain.as_ref().filter(|d| !d.is_empty()).map(|d| Domain {
                domain: d.clone(),
                token_url: format!("{endpoint}/{d}/oauth2/token"),
            }),
            resource_servers: servers,
            tags: tags_of(&p.tags),
        })
    }

    /// Up to 60 users, with their groups. A filter matches the start of the username or the email.
    pub async fn list_users(&self, pool: &str, filter: &str) -> R<Vec<PoolUser>> {
        let safe: String = filter.chars().filter(|c| *c != '"' && *c != '\\').collect();
        let filters: Vec<Option<String>> = if safe.is_empty() {
            vec![None]
        } else {
            vec![
                Some(format!("username ^= \"{safe}\"")),
                Some(format!("email ^= \"{safe}\"")),
            ]
        };
        let mut found = OrderedMap::new();
        for f in &filters {
            let users = self
                .pools
                .users(pool, f.as_deref())
                .await
                .map_err(pool_err)?;
            for u in users {
                if let Some(name) = u.username.clone().filter(|n| !n.is_empty())
                    && found.len() < 60
                {
                    found.set(name, u);
                }
            }
        }
        let mut users = try_join_all(found.into_values().map(|u| async move {
            let username = u.username.clone().unwrap_or_default();
            let mut groups = self
                .pools
                .user_groups(pool, &username)
                .await
                .map_err(pool_err)?;
            groups.sort_by(|a, b| js_cmp(a, b));
            let mut attributes: Vec<Attribute> = u
                .attributes
                .iter()
                .map(|(n, v)| Attribute {
                    name: n.clone().unwrap_or_default(),
                    value: v.clone().unwrap_or_default(),
                })
                .collect();
            attributes.sort_by(|a, b| locale_cmp(&a.name, &b.name));
            Ok::<_, crate::error::CognitoError>(PoolUser {
                sub: attr(&u, "sub"),
                email: attr(&u, "email"),
                email_verified: attr(&u, "email_verified").as_deref() == Some("true"),
                status: u.status.clone().unwrap_or_else(|| "UNKNOWN".to_owned()),
                enabled: u.enabled.unwrap_or(true),
                groups,
                attributes,
                created: u.created.clone(),
                modified: u.modified.clone(),
                username,
            })
        }))
        .await?;
        users.sort_by(|a, b| {
            let ka = a.email.as_deref().unwrap_or(&a.username);
            let kb = b.email.as_deref().unwrap_or(&b.username);
            locale_cmp(ka, kb)
        });
        Ok(users)
    }
}
