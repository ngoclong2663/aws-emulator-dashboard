use shared::error::AppError;

use super::{CloudTrailUseCases, R};
use crate::{
    domain::{
        Event, EventPage, EventsQuery, Lookup,
        events::{event_of, keep, lookup_of, summary_of},
        labels::date_millis,
    },
    error::{AuditError, trail},
};

/// How many events one page of the history may read to find its matches.
const SCAN_LIMIT: usize = 500;
/// The matches a page looks for, and the events one LookupEvents call reads.
const PAGE: usize = 50;

impl CloudTrailUseCases {
    /// `listEvents`: a page of the history, newest first: at least 50 matches, or as many as 500
    /// events give.
    #[tracing::instrument(skip(self))]
    pub async fn list_events(&self, q: &EventsQuery) -> R<EventPage> {
        let start = (!q.start.is_empty())
            .then(|| date_millis(&q.start))
            .flatten();
        let end = (!q.end.is_empty()).then(|| date_millis(&q.end)).flatten();
        if let (Some(s), Some(e)) = (start, end)
            && s > e
        {
            return Err(AuditError::Refused(AppError::field(
                "start",
                "The start is after the end",
            )));
        }
        let attribute = lookup_of(q);
        let mut events = Vec::new();
        let mut next = (!q.next.is_empty()).then(|| q.next.clone());
        let mut scanned = 0;
        loop {
            let lookup = Lookup {
                attribute: attribute.clone(),
                start_ms: start,
                end_ms: end,
                max: PAGE as i32,
                token: next.take(),
            };
            let (got, token) = self.trails.lookup(&lookup).await.map_err(trail)?;
            scanned += got.len();
            events.extend(got.iter().map(summary_of).filter(|s| keep(s, q)));
            next = token.filter(|t| !t.is_empty());
            if next.is_none() || events.len() >= PAGE || scanned >= SCAN_LIMIT {
                break;
            }
        }
        Ok(EventPage {
            events,
            next,
            scanned,
        })
    }

    /// `getEvent`.
    #[tracing::instrument(skip(self))]
    pub async fn get_event(&self, id: &str) -> R<Event> {
        let lookup = Lookup {
            attribute: Some(("EventId".into(), id.to_owned())),
            max: 1,
            ..Default::default()
        };
        let (got, _) = self.trails.lookup(&lookup).await.map_err(trail)?;
        let e = got
            .iter()
            .find(|e| e.event_id.as_deref() == Some(id))
            .ok_or_else(|| {
                AuditError::Refused(AppError::not_found(
                    "EVENT_NOT_FOUND",
                    "No event has this ID",
                ))
            })?;
        Ok(event_of(e))
    }
}
