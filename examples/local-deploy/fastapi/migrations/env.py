"""Alembic reads the database URL the same way the app does: from SSM and the secret."""
from alembic import context
from sqlalchemy import create_engine, text

from app.config import SCHEMA, load

engine = create_engine(load().database_url, connect_args={"options": f"-csearch_path={SCHEMA}"})
with engine.connect() as connection:
    connection.execute(text(f'create schema if not exists "{SCHEMA}"'))
    connection.commit()
    context.configure(connection=connection, target_metadata=None, version_table_schema=SCHEMA)
    with context.begin_transaction():
        context.run_migrations()
