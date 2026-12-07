use super::Route53UseCases;
use crate::{
    domain::{Record, TestInput, TestResult, Viewer, answer, rules},
    error::{Missing, Route53Error},
};

impl Route53UseCases {
    /// The emulator's answer, and the one AWS would give from its documented rules.
    #[tracing::instrument(skip(self))]
    pub async fn test_record(&self, input: &TestInput) -> Result<TestResult, Route53Error> {
        let work = async {
            let zone = self.store.zone(&input.zone_id).await?;
            let zone_name = rules::plain_name(zone.as_ref().map(|z| z.zone.name.as_str()));
            let name = rules::plain_name(Some(&input.name));
            if !rules::in_zone(&name, &zone_name) {
                return Err(Route53Error::NotInZone {
                    name,
                    zone: zone_name,
                });
            }
            let sets = self.store.records(&input.zone_id).await?;
            let targets = rules::record_targets(&input.zone_id, &sets);
            let records: Vec<Record> = sets.iter().map(|r| rules::record_of(r, &targets)).collect();
            let mut ids: Vec<String> = Vec::new();
            for id in records.iter().filter_map(|r| r.health_check_id.clone()) {
                if !ids.contains(&id) {
                    ids.push(id);
                }
            }
            let (emulator, health) = tokio::join!(
                self.store.test_dns(&input.zone_id, &name, &input.kind),
                self.health_of(&ids)
            );
            let (emulator, health) = (emulator?, health?);
            let viewer = Viewer {
                country: input.country.clone(),
                region: input.region.clone(),
            };
            let aws = answer::answer(&records, &name, &input.kind, &health, &viewer);
            Ok(TestResult {
                name,
                kind: input.kind.clone(),
                emulator,
                aws,
            })
        };
        work.await
            .map_err(|e: Route53Error| e.worded(Missing::Zone))
    }
}
