//! `web/src/server/config/status.ts`: the recorder, its delivery channel and what they record, and
//! why Config records or doesn't.

use cloudtrail::domain::{
    labels::utc,
    policy::{Deliverer, check_policy, needed_policy_text, needs_of},
};
use futures::future::try_join_all;
use percent_encoding::percent_decode_str;
use shared::aws::iso_from_millis;
use stepfunctions::domain::collate::locale_cmp;

use super::{ConfigUseCases, R};
use crate::{
    domain::{
        Channel, Check, ConfigStatus, Recorder, TypeCount,
        catalog::{RECORDED_TYPES, type_label},
        check,
    },
    error::config,
};

/// "arn:aws:iam::1:role/x" → "x".
fn last_part(arn: &str) -> &str {
    arn.rsplit('/').next().unwrap_or(arn)
}

impl ConfigUseCases {
    /// `recorderOf`: the first recorder, with its status.
    pub(super) async fn recorder_of(&self) -> R<Option<Recorder>> {
        let (list, statuses) = tokio::try_join!(
            async { self.config.recorders().await.map_err(config) },
            async { self.config.recorder_statuses().await.map_err(config) },
        )?;
        let Some(r) = list.into_iter().next() else {
            return Ok(None);
        };
        let s = statuses.into_iter().find(|x| x.name == r.name);
        let role_arn = r.role_arn.unwrap_or_default();
        Ok(Some(Recorder {
            name: r.name.unwrap_or_else(|| "default".into()),
            role_name: last_part(&role_arn).to_owned(),
            role_arn,
            all_supported: r.all_supported,
            types: r.types,
            recording: s.as_ref().is_some_and(|s| s.recording),
            last_status: s.as_ref().and_then(|s| s.last_status.clone()),
            last_error: s
                .as_ref()
                .and_then(|s| s.last_error.clone())
                .filter(|e| !e.is_empty()),
            last_start: s
                .as_ref()
                .and_then(|s| s.last_start_ms)
                .map(iso_from_millis),
            last_stop: s.as_ref().and_then(|s| s.last_stop_ms).map(iso_from_millis),
        }))
    }

    /// `channelOf`: the first delivery channel.
    pub(super) async fn channel_of(&self) -> R<Option<Channel>> {
        let channels = self.config.channels().await.map_err(config)?;
        Ok(channels.into_iter().next().map(|c| Channel {
            name: c.name.unwrap_or_else(|| "default".into()),
            bucket: c.bucket.unwrap_or_default(),
            prefix: c.prefix.filter(|p| !p.is_empty()),
            topic_arn: c.topic_arn.filter(|t| !t.is_empty()),
        }))
    }

    /// How many resources of one type are recorded (ListDiscoveredResources, every page).
    async fn count_of(&self, kind: &str) -> R<usize> {
        let mut count = 0;
        let mut token = None;
        loop {
            let (page, next) = self.config.discovered(kind, token).await.map_err(config)?;
            count += page.len();
            token = next;
            if token.is_none() {
                return Ok(count);
            }
        }
    }

    /// `countsOf`: resources recorded, by type. Counted from ListDiscoveredResources: the
    /// emulator's GetDiscoveredResourceCounts says 0 while the recorder is stopped, though the
    /// resources stay.
    pub(super) async fn counts_of(&self) -> R<Vec<TypeCount>> {
        let named = self.config.discovered_types().await.map_err(config)?;
        let mut types: Vec<String> = RECORDED_TYPES.iter().map(|t| (*t).to_owned()).collect();
        for t in named {
            if !types.contains(&t) {
                types.push(t);
            }
        }
        let counts = try_join_all(types.iter().map(|t| async move {
            Ok::<_, crate::error::AuditError>(TypeCount {
                kind: t.clone(),
                label: type_label(t),
                count: self.count_of(t).await?,
            })
        }))
        .await?;
        let mut counts: Vec<TypeCount> = counts
            .into_iter()
            .filter(|c| c.count > 0 || RECORDED_TYPES.contains(&c.kind.as_str()))
            .collect();
        counts.sort_by(|a, b| locale_cmp(&a.kind, &b.kind));
        Ok(counts)
    }

    /// `roleCheck`: does the role exist, and does it trust config.amazonaws.com?
    async fn role_check(&self, role_arn: &str) -> R<Check> {
        let name = last_part(role_arn);
        match self.settings.role_trust(name).await {
            Ok(doc) => {
                let doc = doc.unwrap_or_default();
                let trust = percent_decode_str(&doc).decode_utf8_lossy();
                Ok(if trust.contains("config.amazonaws.com") {
                    check(
                        "Role",
                        "pass",
                        format!("The role {name} trusts config.amazonaws.com."),
                    )
                } else {
                    check(
                        "Role",
                        "fail",
                        format!(
                            "The role {name} doesn't trust config.amazonaws.com: Config can't use it. Add the service to its trust policy."
                        ),
                    )
                })
            }
            Err(e) if matches!(e.code(), "NoSuchEntity" | "NoSuchEntityException") => Ok(check(
                "Role",
                "fail",
                format!(
                    "The role {name} doesn't exist. The emulator accepts it for the recorder, then refuses the delivery channel (\"unable to assume role\")."
                ),
            )),
            Err(e) => Err(e),
        }
    }

    /// `bucketCheck`: the channel's bucket and its policy. (checks, policy ok, needed policy).
    async fn bucket_check(&self, c: &Channel, account: &str) -> R<(Vec<Check>, bool, String)> {
        let prefix = c.prefix.clone().unwrap_or_default();
        let needs = needs_of(Deliverer::Config, &c.bucket, &prefix, account);
        let needed = needed_policy_text(Deliverer::Config, &needs);
        if self.buckets.head(&c.bucket).await.is_err() {
            let text = format!(
                "The channel's bucket {} doesn't exist: Config can't deliver.",
                c.bucket
            );
            return Ok((vec![check("Bucket", "fail", text)], false, needed));
        }
        let policy = match self.buckets.policy(&c.bucket).await {
            Ok(p) => p,
            Err(e) if e.code() == "NoSuchBucketPolicy" => None,
            Err(e) => return Err(e),
        };
        let results = check_policy(policy.as_deref(), Deliverer::Config, &needs);
        let ok = results.iter().all(|r| r.allowed && !r.denied);
        let missing: Vec<&str> = results
            .iter()
            .filter(|r| !r.allowed || r.denied)
            .map(|r| r.need.action)
            .collect();
        let at = match &c.prefix {
            Some(p) => format!("{}/{p}", c.bucket),
            None => c.bucket.clone(),
        };
        let checks = vec![
            check("Bucket", "pass", format!("The channel delivers to {at}.")),
            if ok {
                check(
                    "Bucket policy",
                    "pass",
                    "Lets config.amazonaws.com read the bucket's ACL and write its files.",
                )
            } else {
                check(
                    "Bucket policy",
                    "fail",
                    format!(
                        "Doesn't let config.amazonaws.com {}. The emulator checks it when the channel is set; AWS stops delivering as soon as it's wrong.",
                        missing.join(" and ")
                    ),
                )
            },
        ];
        Ok((checks, ok, needed))
    }

    /// `getStatus`.
    #[tracing::instrument(skip(self))]
    pub async fn get_status(&self) -> R<ConfigStatus> {
        let (recorder, channel, counts, rules, account) = tokio::try_join!(
            self.recorder_of(),
            self.channel_of(),
            self.counts_of(),
            async { self.config.rules(None, None).await.map_err(config) },
            self.account.account(),
        )?;
        let rule_count = rules.0.len();
        let mut checks = Vec::new();
        let mut needed_policy = None;
        let mut policy_ok = None;
        match &recorder {
            None => checks.push(check("Recorder", "fail", "No configuration recorder: Config records nothing. Set one up with a role and a bucket.")),
            Some(r) => {
                let what = if r.all_supported {
                    "every supported type".to_owned()
                } else {
                    let types: Vec<String> = r.types.iter().map(|t| type_label(t)).collect();
                    if types.is_empty() {
                        "nothing".to_owned()
                    } else {
                        types.join(", ")
                    }
                };
                checks.push(check("Recorder", "pass", format!("The recorder {} records {what}.", r.name)));
                checks.push(self.role_check(&r.role_arn).await?);
            }
        }
        match &channel {
            None => checks.push(check(
                "Delivery channel",
                "fail",
                "No delivery channel: the recorder can't start without one.",
            )),
            Some(c) => {
                let (b, ok, needed) = self.bucket_check(c, &account).await?;
                checks.extend(b);
                needed_policy = Some(needed);
                policy_ok = Some(ok);
            }
        }
        if let Some(r) = &recorder {
            checks.push(if r.recording {
                let since = r
                    .last_start
                    .as_deref()
                    .map_or_else(|| "it started".to_owned(), utc);
                check("Recording", "pass", format!("Recording since {since}."))
            } else {
                check(
                    "Recording",
                    "fail",
                    "The recorder is stopped: changes aren't recorded. Start it.",
                )
            });
            if let Some(e) = &r.last_error {
                checks.push(check("Last error", "fail", e.clone()));
            }
        }
        let recorded: Vec<String> = RECORDED_TYPES
            .iter()
            .map(|t| {
                let n = counts.iter().find(|c| c.kind == *t).map_or(0, |c| c.count);
                format!("{n} {}{}", type_label(t), if n == 1 { "" } else { "s" })
            })
            .collect();
        checks.push(check(
            "Emulator",
            "info",
            format!(
                "The emulator records only S3 buckets and SQS queues: {} so far.",
                recorded.join(" and ")
            ),
        ));
        if recorder.as_ref().is_some_and(|r| r.recording) {
            checks.push(check("Event history", "info", "While recording, the emulator reads every bucket and queue about twice a second. Those calls push other events out of CloudTrail's event history, which keeps about 20,000."));
        }
        let verdict = match (&recorder, checks.iter().find(|c| c.result == "fail")) {
            (None, _) => "Config isn't set up: no recorder.".to_owned(),
            (Some(_), Some(failed)) if failed.step == "Recording" => {
                "Config is set up, but the recorder is stopped.".to_owned()
            }
            (Some(_), Some(failed)) => {
                let mut chars = failed.text.chars();
                let first: String = chars
                    .next()
                    .map(|c| c.to_lowercase().collect())
                    .unwrap_or_default();
                format!(
                    "Config can't record as it should: {first}{}",
                    chars.as_str()
                )
            }
            (Some(_), None) => format!(
                "Config is recording {} resources, with {rule_count} rules.",
                counts.iter().map(|c| c.count).sum::<usize>()
            ),
        };
        Ok(ConfigStatus {
            recorder,
            channel,
            counts,
            rule_count,
            verdict,
            checks,
            needed_policy,
            policy_ok,
        })
    }
}
