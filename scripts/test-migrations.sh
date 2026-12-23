#!/usr/bin/env bash
# Testa as migrations num Postgres LOCAL descartável. Nunca aponte para o banco real.
# Uso: PGHOST=/tmp/pg PGPORT=54329 PGUSER=postgres scripts/test-migrations.sh
set -euo pipefail
cd "$(dirname "$0")/.."
DB=ionext_builder_test
psql -q -d postgres -c "drop database if exists $DB" -c "create database $DB"
run() { psql -q -v ON_ERROR_STOP=1 -d "$DB" "$@"; }
run -f supabase/tests/_supabase_shim.sql
# sem pgvector no Postgres local: troca o tipo e pula o índice e a busca por vetor
sed -e '/create extension if not exists vector/d' -e 's/embedding vector(1536)/embedding text/' -e '/items_embedding_idx/d' \
    -e '/^create or replace function public.match_knowledge/,/^\$\$;/d' supabase/migrations/0001_init.sql | run -f - >/dev/null
for f in supabase/migrations/0*.sql; do [[ $f == */0001_* ]] || run -f "$f" >/dev/null; done
for t in supabase/tests/*.test.sql; do run -f "$t" >/dev/null && echo "ok  $t"; done
psql -q -d postgres -c "drop database $DB"
