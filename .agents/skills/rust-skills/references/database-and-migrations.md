# Database & Migrations (optional)

The dashboard's data lives in AWS Emulator, so **no database is needed** to start. Add one only when the product needs data of its own: saved queries, history, users, settings shared by a team.

## Setup (sqlx + Postgres)

```bash
cargo add sqlx --features postgres,runtime-tokio,tls-rustls,migrate,chrono,uuid
cargo install sqlx-cli --no-default-features --features postgres,rustls
```

```rust
// crates/shared/src/db.rs
use sqlx::{postgres::PgPoolOptions, PgPool};

pub async fn connect(url: &str) -> Result<PgPool, sqlx::Error> {
    PgPoolOptions::new().max_connections(10).connect(url).await
}

pub async fn migrate(pool: &PgPool) -> Result<(), sqlx::migrate::MigrateError> {
    sqlx::migrate!("../../migrations").run(pool).await
}
```

Run `migrate()` in `bootstrap.rs` before building the state, or run `sqlx migrate run` in deploy scripts. Pick one and keep it.

## Migrations

Reversible migrations, timestamped:

```bash
sqlx migrate add -r create_saved_queries   # creates <ts>_create_saved_queries.up.sql / .down.sql
sqlx migrate run
sqlx migrate revert
```

```sql
-- migrations/20261127000000_create_saved_queries.up.sql
CREATE TABLE IF NOT EXISTS saved_queries (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    service TEXT NOT NULL,
    name TEXT NOT NULL,
    query JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
```

```sql
-- migrations/20261127000000_create_saved_queries.down.sql
DROP TABLE IF EXISTS saved_queries;
```

Never edit a migration that has been applied anywhere. Add a new one.

## Repositories

A repository is an adapter that implements a port. Pass the executor explicitly so the same method works inside and outside a transaction.

```rust
// crates/queries/src/adapters/postgres.rs
use sqlx::{PgExecutor, PgPool};

pub struct PgSavedQueries {
    pool: PgPool,
}

impl PgSavedQueries {
    pub async fn insert<'e>(exec: impl PgExecutor<'e>, q: &NewSavedQuery) -> Result<Uuid, sqlx::Error> {
        sqlx::query_scalar!(
            "INSERT INTO saved_queries (service, name, query) VALUES ($1, $2, $3) RETURNING id",
            q.service, q.name, q.query
        )
        .fetch_one(exec)
        .await
    }
}
```

Use the `query!` / `query_as!` macros so SQL is checked at compile time (`DATABASE_URL` at build time, or `cargo sqlx prepare` for offline builds in CI).

## Transactions

Begin the transaction in the use case, pass `&mut *tx` to every step, then commit. If the function returns early with `?`, dropping `tx` rolls it back.

```rust
impl QueryUseCases {
    pub async fn duplicate(&self, id: Uuid) -> Result<Uuid, QueriesError> {
        let mut tx = self.pool.begin().await?;
        let original = PgSavedQueries::get(&mut *tx, id).await?.ok_or(QueriesError::NotFound(id))?;
        let copy_id = PgSavedQueries::insert(&mut *tx, &original.as_copy()).await?;
        tx.commit().await?;
        Ok(copy_id)
    }
}
```

Never hold a transaction open across an AWS SDK call. Remote calls can be slow, and they can't be rolled back anyway.
