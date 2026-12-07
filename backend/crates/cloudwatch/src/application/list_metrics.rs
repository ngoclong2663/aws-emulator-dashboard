use std::collections::HashMap;

use serde_json::{Value, json};

use super::CloudWatchUseCases;
use crate::{
    domain::{
        Metric, Namespace,
        rules::{METRICS_MAX, metric_key, sorted},
    },
    error::CloudWatchError,
};

impl CloudWatchUseCases {
    /// Every namespace with its metric count, or one namespace's metrics (up to 500).
    #[tracing::instrument(skip(self))]
    pub async fn list_metrics(&self, namespace: Option<&str>) -> Result<Value, CloudWatchError> {
        let listed = self.store.metrics(namespace).await?;
        // The first place of each metric, holding its last copy.
        let mut index: HashMap<String, usize> = HashMap::new();
        let mut metrics: Vec<(String, Metric)> = Vec::new();
        for m in listed {
            let m = Metric {
                dimensions: sorted(m.dimensions),
                ..m
            };
            let key = metric_key(&m.namespace, &m.name, &m.dimensions);
            match index.get(&key) {
                Some(&i) => metrics[i].1 = m,
                None => {
                    index.insert(key.clone(), metrics.len());
                    metrics.push((key, m));
                }
            }
        }
        if namespace.is_none() {
            let mut counts: Vec<Namespace> = Vec::new();
            for (_, m) in &metrics {
                match counts.iter_mut().find(|n| n.name == m.namespace) {
                    Some(n) => n.metrics += 1,
                    None => counts.push(Namespace {
                        name: m.namespace.clone(),
                        metrics: 1,
                    }),
                }
            }
            counts.sort_by(|a, b| a.name.cmp(&b.name));
            return Ok(json!({ "namespaces": counts }));
        }
        metrics.sort_by(|(ka, a), (kb, b)| a.name.cmp(&b.name).then_with(|| ka.cmp(kb)));
        let truncated = metrics.len() > METRICS_MAX;
        let shown: Vec<Metric> = metrics
            .into_iter()
            .take(METRICS_MAX)
            .map(|(_, m)| m)
            .collect();
        Ok(json!({ "metrics": shown, "truncated": truncated }))
    }
}
