# Migração para Supabase/Postgres (ou outro banco)

## O que já está preparado

| Preparação | Onde |
|---|---|
| Persistência isolada: só `Repository.gs` conhece o Sheets. Services, permissões, histórico e auditoria só usam `Repo.x().all()/findById/insert/update` | `backend/Repository.gs` |
| Contrato da API estável e independente do banco (`{action, session, payload}` → `{ok, data, error}`) | `docs/ARQUITETURA.md §6` |
| IDs gerados (nunca o número da linha), `versao` por registro, datas ISO 8601, exclusão lógica | todos os registros |
| Esquema relacional equivalente, com FKs, índices e **RLS** espelhando a matriz de permissões | `migracao/schema.sql` |
| Exportação completa em JSON (painel admin ou `exportarDadosNoLog()`) | `backend/Export.gs` |
| Conversor JSON → SQL | `migracao/json-para-sql.js` |
| Teste automatizado do caminho inteiro: export real → SQL → PostgreSQL 16 → checagem de RLS | `tests/migracao-test.sh` |

## Caminho recomendado (Supabase)

1. **Criar o projeto** no Supabase e rodar `migracao/schema.sql` no SQL Editor.
2. **Auth → Providers → Google**: use o mesmo Client ID do Google Cloud (acrescente o Client Secret e a URL de callback do Supabase no cliente OAuth).
3. **Exportar** os dados: Administração → Configurações → Exportar dados.
4. **Importar**: `node migracao/json-para-sql.js backup.json > dados.sql` e depois `psql "$SUPABASE_DB_URL" -f dados.sql`. Os ids são mantidos, então histórico, responsáveis e autores continuam ligados.
5. **Backend**: implemente as mesmas ações do contrato numa Edge Function (ou Next.js API route), portando os Services:
   - `Repository.gs` vira um adaptador SQL (`select/insert/update` com `where versao = $n` para a concorrência otimista, o que dispensa o LockService);
   - `Auth.gs` vira a validação do JWT do Supabase (o e-mail vem do token), mantendo a consulta à tabela `usuarios` para perfil e status;
   - `Services_*.gs`, `Permissions.gs`, `Validation.gs` e `Audit.gs` são portados quase literalmente (JS puro).
6. **Frontend**: troque `API_URL` em `config.js` e, no `app.js`, o login do GIS por `supabase.auth.signInWithOAuth({ provider: 'google' })`, enviando o access token no lugar de `session`. As views não mudam.
7. **Tempo real** (opcional): Supabase Realtime nas tabelas `imoveis` e `compras` chamando `store.load()`, no lugar do polling.
8. Rode o app em paralelo por uns dias e só então desligue o Apps Script (mantenha a planilha como arquivo).

## Custo e manutenção comparados

| | Apps Script + Sheets (atual) | Supabase + Edge Functions |
|---|---|---|
| Custo | R$ 0 | R$ 0 no plano free (projeto pausa após 7 dias sem uso); US$ 25/mês no Pro |
| Latência de escrita | 1 a 2 s | 100 a 300 ms |
| Tempo real | Polling de 30 s | Nativo |
| Manutenção | Mínima, sem dependências | Atualizar SDKs, acompanhar plano e pausas |
| Quando migrar | | Mais usuários, necessidade de tempo real, ou se a latência incomodar no uso diário |

## Outro banco (Firestore, MySQL…)

Implemente a mesma interface de `Table` (`all`, `findById`, `insert`, `update`) num novo adaptador e use o export JSON como fonte de importação: cada chave de `tabelas` é uma coleção/tabela e cada objeto é um registro com os mesmos campos.
