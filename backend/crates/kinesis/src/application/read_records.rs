use super::KinesisUseCases;
use crate::{
    domain::{ReadRequest, ReadResult, rules::ReadLoop},
    error::KinesisError,
};

impl KinesisUseCases {
    /// From a position (or an earlier read's iterator), until `limit` records, the newest record,
    /// or the end of a closed shard. Going on from the iterator matters after LATEST: asking for
    /// LATEST again would skip what arrived meanwhile.
    #[tracing::instrument(skip(self, r), fields(stream = %r.stream, shard = %r.shard))]
    pub async fn read_records(&self, r: &ReadRequest) -> Result<ReadResult, KinesisError> {
        let work = async {
            let start = match &r.iterator {
                Some(i) => Some(i.clone()),
                None => self.store.iterator(r).await?,
            };
            let mut read = ReadLoop::new(start);
            while let Some((iterator, limit)) = read.next(r.limit) {
                read.take(self.store.records(&iterator, limit).await?);
            }
            Ok(read.finish())
        };
        work.await
            .map_err(|e: KinesisError| e.about("INVALID_POSITION"))
    }
}
