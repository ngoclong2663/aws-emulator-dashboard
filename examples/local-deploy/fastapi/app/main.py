"""A small FastAPI backend: orders in PostgreSQL, a counter in Redis, settings from SSM and Secrets Manager."""
from contextlib import asynccontextmanager

import redis
from fastapi import FastAPI
from pydantic import BaseModel
from sqlalchemy import create_engine, text

from .config import SCHEMA, load

state = {}


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings = load()
    state["settings"] = settings
    state["db"] = create_engine(settings.database_url, pool_pre_ping=True, connect_args={"options": f"-csearch_path={SCHEMA}"})
    state["cache"] = redis.Redis.from_url(settings.cache_url, decode_responses=True)
    yield
    state["db"].dispose()


app = FastAPI(lifespan=lifespan)


class NewOrder(BaseModel):
    item: str


@app.get("/health")
def health():
    with state["db"].connect() as c:
        db = c.execute(text("select version()")).scalar()
    return {"stack": "fastapi", "db": db.split(",")[0], "cache": state["cache"].ping(), "settings": state["settings"].public()}


@app.post("/orders", status_code=201)
def create_order(order: NewOrder):
    with state["db"].begin() as c:
        row = c.execute(text("insert into orders (item) values (:item) returning id, item, created_at"), {"item": order.item}).mappings().one()
    return {**row, "created_at": row["created_at"].isoformat()}


@app.get("/orders")
def list_orders():
    reads = state["cache"].incr("orders:reads")
    with state["db"].connect() as c:
        rows = c.execute(text("select id, item, created_at from orders order by id")).mappings().all()
    return {"orders": [{**r, "created_at": r["created_at"].isoformat()} for r in rows], "reads": reads}
