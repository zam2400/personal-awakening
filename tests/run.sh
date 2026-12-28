#!/usr/bin/env bash
# Needs a Postgres you can create databases on. Uses a throwaway database.
set -e
cd "$(dirname "$0")/.."
dropdb --if-exists awk_test; createdb awk_test
for f in tests/supabase_stub.sql supabase/migrations/001_schema.sql supabase/migrations/002_engine.sql tests/rules.sql; do
  psql -q -v ON_ERROR_STOP=1 -d awk_test -f "$f" >/dev/null
  echo "ok $f"
done
echo "ALL RULE TESTS PASSED"
