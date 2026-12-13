#!/bin/bash
# Single-replica Railway preview. Only the Unix socket accepts database clients.
set -euo pipefail
install -d -m 0700 -o postgres -g postgres "$PGDATA"
install -d -m 0775 -o postgres -g postgres /var/run/postgresql
if [[ ! -s "$PGDATA/PG_VERSION" ]]; then
  gosu postgres initdb -D "$PGDATA" --auth-local=peer --auth-host=reject --encoding=UTF8 --locale=C.UTF-8
fi
gosu postgres postgres -D "$PGDATA" -c listen_addresses='' -c shared_buffers=32MB -c max_connections=35 -c max_wal_size=128MB -c min_wal_size=32MB -c unix_socket_directories=/var/run/postgresql &
dbpid=$!
webpid=""
stop() {
  trap - EXIT TERM INT
  if [[ -n "$webpid" ]]; then kill -TERM "$webpid" 2>/dev/null || true; wait "$webpid" || true; fi
  kill -INT "$dbpid" 2>/dev/null || true
  wait "$dbpid" || true
}
trap stop EXIT
trap 'exit 0' TERM INT
for i in {1..60}; do
  if gosu postgres pg_isready -q -h /var/run/postgresql; then break; fi
  kill -0 "$dbpid" || exit 1
  sleep 1
done
gosu postgres psql -X -v ON_ERROR_STOP=1 -d postgres <<'SQL'
SELECT 'CREATE ROLE devaro LOGIN' WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='devaro') \gexec
SELECT 'CREATE DATABASE devaro_v3 OWNER devaro' WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname='devaro_v3') \gexec
SQL
export DATABASE_URL='postgresql:///devaro_v3?host=/var/run/postgresql&user=devaro'
gosu devaro node database/init.js
gosu devaro node backend/server.js &
webpid=$!
wait -n "$webpid" "$dbpid" || exit 1
exit 1
