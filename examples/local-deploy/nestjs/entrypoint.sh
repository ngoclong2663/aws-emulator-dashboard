#!/bin/sh
# migrate: run the migrations, then exit. serve: run the backend on port 18000.
set -e
case "$1" in
  migrate) exec node dist/migrate.js ;;
  serve) exec node dist/main.js ;;
  *) exec "$@" ;;
esac
