-- =====================================================================
-- Nosso Lar — esquema relacional de referência (PostgreSQL / Supabase)
-- Espelha 1:1 as abas do Google Sheets. Os nomes de colunas são os mesmos
-- do export JSON, então a importação é direta (migracao/json-para-sql.js).
-- =====================================================================

create extension if not exists citext;

create table usuarios (
  id             text primary key,                 -- mantém os ids do Sheets (u_xxx)
  nome           text,
  email          citext not null unique,           -- comparação sem maiúsc./minúsc.
  perfil         text not null check (perfil in ('ADMIN','COLABORADOR','VISUALIZADOR')),
  status         text not null check (status in ('ATIVO','INATIVO','REVOGADO')),
  "criadoEm"     timestamptz not null,
  "criadoPor"    text not null,                    -- id do usuário ou 'setup'
  "autorizadoEm" timestamptz,
  "autorizadoPor" text,
  "ultimoAcesso" timestamptz,
  "googleSub"    text,                             -- vínculo com a conta Google
  "sessaoVersao" integer not null default 0,
  "atualizadoEm" timestamptz,
  "atualizadoPor" text,
  versao         integer not null default 1
);

create table imoveis (
  id               text primary key,
  nome             text not null,
  link             text check (link is null or link ~* '^https?://'),
  negocio          text not null default 'ALUGUEL' check (negocio in ('ALUGUEL','COMPRA')),
  valor            numeric(14,2),
  condominio       numeric(12,2),
  iptu             numeric(12,2),
  localizacao      text,
  bairro           text,
  quartos          smallint,
  banheiros        smallint,
  vagas            smallint,
  area             numeric(10,2),
  descricao        text,
  "pontosPositivos" text,
  "pontosNegativos" text,
  observacoes      text,
  status           text not null check (status in ('ENCONTRADO','EM_ANALISE','INTERESSANTE','VISITA_AGENDADA','VISITADO','EM_NEGOCIACAO','APROVADO','DESCARTADO')),
  favorito         boolean not null default false,
  "dataVisita"     timestamp,
  "criadoPor"      text not null references usuarios(id),
  "criadoEm"       timestamptz not null,
  "atualizadoPor"  text references usuarios(id),
  "atualizadoEm"   timestamptz,
  versao           integer not null default 1,     -- concorrência otimista
  excluido         boolean not null default false  -- exclusão lógica
);
create index on imoveis (status) where not excluido;
create index on imoveis (bairro) where not excluido;

create table compras (
  id              text primary key,
  nome            text not null,
  categoria       text not null,
  descricao       text,
  quantidade      integer not null default 1 check (quantidade >= 1),
  "valorEstimado" numeric(12,2),                   -- unitário
  "valorPago"     numeric(12,2),                   -- total pago
  link            text check (link is null or link ~* '^https?://'),
  responsavel     text not null default 'COMPARTILHADO', -- id de usuário ou 'COMPARTILHADO'
  prioridade      text not null check (prioridade in ('ALTA','MEDIA','BAIXA')),
  status          text not null check (status in ('NAO_INICIADO','PRETENDO_COMPRAR','PESQUISANDO','PLANEJADO','COMPRADO','ENTREGUE','CANCELADO')),
  "dataPrevista"  date,
  "dataCompra"    date,
  observacoes     text,
  "criadoPor"     text not null references usuarios(id),
  "criadoEm"      timestamptz not null,
  "atualizadoPor" text references usuarios(id),
  "atualizadoEm"  timestamptz,
  versao          integer not null default 1,
  excluido        boolean not null default false
);
create index on compras (status) where not excluido;
create index on compras (categoria) where not excluido;
create index on compras (responsavel) where not excluido;

-- Histórico e auditoria: append-only. Sem FK para o registro afetado de propósito:
-- o histórico sobrevive à exclusão do registro e à revogação do usuário.
create table historico (
  id              text primary key,
  "dataHora"      timestamptz not null,
  operacao        text not null,
  entidade        text not null check (entidade in ('IMOVEL','COMPRA')),
  "entidadeId"    text not null,
  "usuarioId"     text,
  "usuarioNome"   text,
  "usuarioEmail"  text,
  campo           text,
  "valorAnterior" jsonb,
  "valorNovo"     jsonb,
  comentario      text
);
create index on historico (entidade, "entidadeId", "dataHora" desc);

create table auditoria (
  id              text primary key,
  "dataHora"      timestamptz not null,
  operacao        text not null,
  entidade        text,
  "entidadeId"    text,
  "usuarioId"     text,
  "usuarioNome"   text,
  "usuarioEmail"  text,
  resultado       text not null default 'OK',
  "valorAnterior" jsonb,
  "valorNovo"     jsonb,
  detalhe         text
);
create index on auditoria ("dataHora" desc);
create index on auditoria ("usuarioEmail");

create table configuracoes (
  chave           text primary key,
  valor           jsonb,
  "atualizadoPor" text,
  "atualizadoEm"  timestamptz
);

-- =====================================================================
-- Supabase: RLS equivalente à matriz de permissões (backend/Permissions.gs).
-- O perfil vem SEMPRE da tabela usuarios, a partir do e-mail verificado no JWT.
-- Recomendado: manter as escritas numa API/Edge Function que reaproveite as
-- regras dos Services (histórico, versão, último admin). As políticas abaixo
-- são a rede de segurança caso alguém acesse o banco direto com o token.
-- =====================================================================
create or replace function perfil_atual() returns text
language sql stable security definer set search_path = public as $$
  select perfil from usuarios
  where email = trim(auth.jwt() ->> 'email')::citext and status = 'ATIVO'
  limit 1
$$;

alter table usuarios      enable row level security;
alter table imoveis       enable row level security;
alter table compras       enable row level security;
alter table historico     enable row level security;
alter table auditoria     enable row level security;
alter table configuracoes enable row level security;

-- leitura: qualquer usuário ativo
create policy ler_imoveis   on imoveis       for select using (perfil_atual() is not null);
create policy ler_compras   on compras       for select using (perfil_atual() is not null);
create policy ler_historico on historico     for select using (perfil_atual() is not null);
create policy ler_config    on configuracoes for select using (perfil_atual() is not null);
create policy ler_usuarios  on usuarios      for select using (perfil_atual() is not null);

-- escrita: admin e colaborador (exclusão lógica = update; delete físico ninguém)
create policy criar_imoveis  on imoveis for insert with check (perfil_atual() in ('ADMIN','COLABORADOR'));
create policy editar_imoveis on imoveis for update using (perfil_atual() in ('ADMIN','COLABORADOR'))
  with check (perfil_atual() = 'ADMIN' or excluido = false);
create policy criar_compras  on compras for insert with check (perfil_atual() in ('ADMIN','COLABORADOR'));
create policy editar_compras on compras for update using (perfil_atual() in ('ADMIN','COLABORADOR'))
  with check (perfil_atual() = 'ADMIN' or excluido = false);
create policy inserir_historico on historico for insert with check (perfil_atual() in ('ADMIN','COLABORADOR'));

-- administração: só admin
create policy admin_usuarios  on usuarios      for all using (perfil_atual() = 'ADMIN') with check (perfil_atual() = 'ADMIN');
create policy admin_auditoria on auditoria     for select using (perfil_atual() = 'ADMIN');
create policy admin_config    on configuracoes for update using (perfil_atual() = 'ADMIN');
-- auditoria só é gravada pelo backend (service role), nunca pelo cliente.
