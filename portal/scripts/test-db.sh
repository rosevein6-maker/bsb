#!/usr/bin/env bash
# 로컬 Postgres로 마이그레이션·권한(RLS) 검증. 테스트 파일마다 새 DB를 만든다.
# 사용: PGHOST=... PGPORT=... PGUSER=postgres bash scripts/test-db.sh
set -euo pipefail
cd "$(dirname "$0")/../supabase"
for t in tests/rls_test*.sql; do
  db="portal_test_$$"
  dropdb --if-exists "$db" >/dev/null 2>&1 || true
  createdb "$db"
  echo "== $t"
  psql -d "$db" -qtA -v ON_ERROR_STOP=1 -f tests/auth_stub.sql $(for m in $(ls migrations/*.sql | sort); do printf -- "-f %s " "$m"; done) -f "$t" 2>&1 \
    | grep -oE "(FAIL): .*|ALL_[A-Z0-9_]+|ERROR.*" || true
  dropdb "$db"
done
