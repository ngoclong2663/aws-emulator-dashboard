#!/bin/sh
# migrate: run the migrations, then exit. serve: run the backend on port 18000.
set -e
case "$1" in
  migrate) exec alembic upgrade head ;;
  serve) exec uvicorn app.main:app --host 0.0.0.0 --port 18000 ;;
  *) exec "$@" ;;
esac
