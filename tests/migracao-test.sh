#!/usr/bin/env bash
# Teste da migração: export real do backend (.gs) -> json-para-sql.js -> PostgreSQL 16,
# incluindo as políticas RLS (com auth.jwt() simulado como no Supabase).
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
TMP="$(mktemp -d)"; trap 'pg_ctl -D "$TMP/db" stop -m fast >/dev/null 2>&1 || true; rm -rf "$TMP"' EXIT
BIN=/usr/lib/postgresql/16/bin
if [ "$(id -u)" = "0" ]; then RUN="runuser -u postgres --"; chown -R postgres "$TMP"; else RUN=""; fi
$RUN $BIN/initdb -D "$TMP/db" -A trust -U postgres >/dev/null
$RUN $BIN/pg_ctl -D "$TMP/db" -o "-p 55432 -k $TMP -c listen_addresses=''" -l "$TMP/log" start >/dev/null
PSQL="psql -h $TMP -p 55432 -U postgres -v ON_ERROR_STOP=1 -q"
sleep 1

# 1) gera um export com dados reais passando pela API do backend
node -e '
const { setupEnv } = require("'"$ROOT"'/tests/gas-env");
const env = setupEnv("rafael@gmail.com");
const a = env.login("rafael@gmail.com");
env.call("admin.usuarios.criar", { data: { email: "ana@gmail.com", perfil: "COLABORADOR", nome: "Ana O\x27Neil" } }, a.session);
env.call("admin.usuarios.criar", { data: { email: "visita@gmail.com", perfil: "VISUALIZADOR" } }, a.session);
const c = env.login("ana@gmail.com");
const im = env.call("imoveis.criar", { data: { nome: "Apto \"2Q\"", valor: 3200, link: "https://x.com/a", dataVisita: "2027-01-10T10:00" } }, c.session).data;
env.call("imoveis.alterarStatus", { id: im.id, versao: 1, status: "APROVADO" }, a.session);
env.call("compras.criar", { data: { nome: "Geladeira", categoria: "Eletrodomésticos", valorEstimado: 3500, status: "COMPRADO", valorPago: 3299.9, dataPrevista: "2027-06-10" } }, c.session);
env.call("admin.config.salvar", { data: { orcamentoCompras: 25000 } }, a.session);
const ex = env.call("admin.exportar", {}, a.session).data;
require("fs").writeFileSync("'"$TMP"'/export.json", JSON.stringify(ex));
'
node "$ROOT/migracao/json-para-sql.js" "$TMP/export.json" > "$TMP/dados.sql"

# 2) emula o schema auth do Supabase
$PSQL -d postgres <<'SQL'
create role authenticated nologin;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb $$;
grant usage on schema auth to authenticated;
SQL
$PSQL -d postgres -f "$ROOT/migracao/schema.sql"
$PSQL -d postgres -c "grant select, insert, update on all tables in schema public to authenticated;"
$PSQL -d postgres -f "$TMP/dados.sql"

echo "Contagens importadas:"
$PSQL -d postgres -At -c "select 'usuarios', count(*) from usuarios union all select 'imoveis', count(*) from imoveis union all select 'compras', count(*) from compras union all select 'historico', count(*) from historico union all select 'auditoria', count(*) from auditoria union all select 'configuracoes', count(*) from configuracoes;"

check() { # $1 descrição, $2 email, $3 SQL, $4 esperado
  local got
  got=$($PSQL -d postgres -At -c "set role authenticated; set request.jwt.claims = '{\"email\":\"$2\"}'; $3" 2>&1 | tail -1 || true)
  if [[ "$got" == *"$4"* ]]; then echo "  ✔ $1"; else echo "  ✘ $1 -> $got"; exit 1; fi
}
echo "RLS:"
check "colaboradora lê imóveis"              ana@gmail.com    "select count(*) from imoveis;" "1"
check "e-mail com maiúsculas é reconhecido"  ANA@gmail.com    "select count(*) from imoveis;" "1"
check "não autorizado não lê nada"           x@gmail.com      "select count(*) from imoveis;" "0"
check "visualizador não cadastra imóvel"     visita@gmail.com "insert into imoveis (id,nome,status,\"criadoPor\",\"criadoEm\") values ('i2','h','ENCONTRADO',(select id from usuarios limit 1),now());" "row-level security"
check "colaboradora não lê auditoria"        ana@gmail.com    "select count(*) from auditoria;" "0"
check "colaboradora não se promove"          ana@gmail.com    "update usuarios set perfil='ADMIN' where email='ana@gmail.com'; select perfil from usuarios where email='ana@gmail.com';" "COLABORADOR"
check "colaboradora não exclui (lógico)"     ana@gmail.com    "update imoveis set excluido=true;" "row-level security"
check "admin lê auditoria"                   rafael@gmail.com "select count(*) > 0 from auditoria;" "t"
check "tipos preservados (jsonb/data/num)"   rafael@gmail.com "select (select valor from configuracoes where chave='orcamentoCompras')::text || '|' || (select \"dataPrevista\" from compras)::text || '|' || (select \"valorPago\" from compras)::text;" "25000|2027-06-10|3299.90"
echo "Migração OK"
