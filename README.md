# Nosso Lar

Aplicação web para um casal organizar juntos a escolha do imóvel e as compras da casa nova: login individual com Google, dados compartilhados e persistidos, perfis de acesso, histórico e auditoria completos, além de acompanhamento financeiro.

| | |
|---|---|
| **Backend** | Google Apps Script (API JSON), executando como o dono |
| **Banco** | Google Sheets (6 abas), atrás de uma camada de repositório substituível |
| **Frontend** | HTML + CSS + JavaScript (ES modules), sem build, hospedado como site estático |
| **Login** | Google Identity Services → ID token validado no backend → sessão própria assinada (HMAC) |
| **Custo** | R$ 0 (Apps Script, Sheets, GitHub Pages e OAuth do Google são gratuitos nesse volume) |

## Estrutura

```
nosso-lar/
├── backend/                  # Apps Script (copiar para o projeto ou "clasp push")
│   ├── appsscript.json       # manifesto: escopos mínimos, executa como dono
│   ├── Config.gs             # enums, esquema das abas, padrões
│   ├── Main.gs               # doPost/doGet, roteador e matriz ação → permissão
│   ├── Auth.gs               # validação do ID token Google, sessão HMAC
│   ├── Permissions.gs        # matriz de permissões (fonte única de verdade)
│   ├── Validation.gs         # validação/whitelist de campos de entrada
│   ├── Repository.gs         # persistência no Sheets + cache de leitura (ÚNICO arquivo que conhece o Sheets)
│   ├── Audit.gs              # histórico e auditoria (append-only)
│   ├── Services_*.gs         # regras de negócio: Entity, Imoveis, Compras, Usuarios, Config, Dashboard
│   ├── Export.gs             # exportação completa (backup/migração)
│   └── Setup.gs              # implantação, migração de colunas, admin inicial
├── frontend/                 # site estático (GitHub Pages)
│   ├── index.html            # CSP restritiva
│   ├── assets/               # styles.css, ícone
│   └── js/
│       ├── config.js         # URL da API + Client ID (públicos, sem segredos)
│       ├── api.js            # cliente HTTP, estado, sincronização por versão
│       ├── ui.js             # componentes: modal, confirmação, toast, formulários, gráficos, ícones
│       ├── app.js            # login, layout, roteamento
│       └── views/            # dashboard, imoveis, compras, admin, common
├── migracao/                 # schema.sql (Postgres/Supabase + RLS) e json-para-sql.js
├── tests/                    # backend (node:test), E2E (Playwright) e migração (PostgreSQL)
├── docs/                     # arquitetura, publicação, testes, migração
└── .github/workflows/        # testes + publicação do frontend no Pages
```

## Documentação

1. [Arquitetura, segurança e modelo de dados](docs/ARQUITETURA.md): justificativa técnica, autenticação, permissões, contrato da API, abas e campos.
2. [Configuração e publicação](docs/PUBLICACAO.md): passo a passo para colocar no ar, compartilhar com a companheira, variáveis e credenciais.
3. [Testes realizados e resultados](docs/TESTES.md): o que foi testado, como e o que **não** foi.
4. [Migração para Supabase/Postgres](docs/MIGRACAO.md): estratégia, SQL de referência e importador.

## Rodar os testes

```bash
npm install
npm test                 # backend: 33 testes
npm run test:e2e         # navegador real: 33 cenários (gera prints em tests/e2e/screenshots)
npm run test:migracao    # export → SQL → PostgreSQL 16 + RLS (precisa do PostgreSQL instalado)
npm run dev              # app local em http://localhost:8080 com backend simulado
```

## Limitações conhecidas

- **Latência:** cada escrita leva cerca de 1 a 2 s (tempo de execução do Apps Script). As leituras usam cache, mas a primeira carga do dia é mais lenta (cold start).
- **Sem tempo real:** a outra pessoa vê as mudanças na próxima sincronização (padrão de 30 s, configurável) ou ao clicar em "sincronizar".
- **Cotas do Apps Script (conta gratuita):** 20 mil chamadas externas por dia (só o login usa) e 30 execuções simultâneas. Sobra muito para 2 pessoas.
- **Endpoint público:** a URL da API é pública por definição (o frontend precisa chamá-la). Toda ação exige sessão válida, e o login exige um ID token assinado pelo Google. Um ataque de volume poderia consumir a cota diária e deixar o app fora até o dia seguinte, sem expor nenhum dado.
- **Planilha:** quem tiver acesso de edição à planilha (só o dono) consegue alterar dados sem passar pelas regras. Não compartilhe a planilha.
- **Sessão em `localStorage`:** guarda só o token assinado (12 h, configurável). Não há dados da casa no navegador. A CSP e o escape de todo conteúdo reduzem o risco de XSS.
- **Exclusão:** é lógica e restrita a administradores, conforme a matriz da especificação. Para liberar a colaboradores, altere `imoveis.excluir`/`compras.excluir` em `Permissions.gs`.
- **Responsável "Eu / Minha companheira / Compartilhado":** é guardado como *id do usuário* ou `COMPARTILHADO`, para que "Eu" signifique a pessoa logada em cada aparelho.

## Melhorias futuras

- Notificação (e-mail ou push) quando a outra pessoa muda algo importante.
- Upload de fotos dos imóveis (Drive) e checklist de visita por imóvel.
- PWA instalável com leitura offline.
- Migrar para Supabase quando precisar de tempo real, mais usuários ou menor latência (já preparado: veja docs/MIGRACAO.md).
