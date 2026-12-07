use super::{LogsUseCases, now_ms};
use crate::{
    domain::{
        Found, LogEvent, SearchInput,
        rules::{SEARCH_PAGE, SEARCH_READ_MAX, SEARCH_SHOW_MAX},
    },
    error::LogsError,
};

impl LogsUseCases {
    /// The lines of a group matching a filter pattern: up to 1,000 read, 200 shown, newest first.
    #[tracing::instrument(skip(self))]
    pub async fn search(&self, input: &SearchInput) -> Result<Found, LogsError> {
        self.group_named(&input.group).await?;
        let start = now_ms() - input.minutes * 60_000;
        let pattern = Some(input.pattern.as_str()).filter(|p| !p.is_empty());
        let mut found: Vec<LogEvent> = Vec::new();
        let mut token: Option<String> = None;
        loop {
            let page = self
                .store
                .filter_events(&input.group, pattern, start, token.take(), SEARCH_PAGE)
                .await?;
            let any = !page.events.is_empty();
            found.extend(page.events);
            token = page.next_token.filter(|t| !t.is_empty() && any);
            if token.is_none() || found.len() >= SEARCH_READ_MAX {
                break;
            }
        }
        found.sort_by(|a, b| b.t.cmp(&a.t));
        let matched = found.len();
        let truncated = token.is_some() || matched > SEARCH_SHOW_MAX;
        found.truncate(SEARCH_SHOW_MAX);
        Ok(Found {
            events: found,
            matched,
            truncated,
        })
    }
}
