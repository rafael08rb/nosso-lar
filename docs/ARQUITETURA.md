# Arquitetura, segurança e modelo de dados

## 1. Decisão e justificativa

**Escolha:** Apps Script + Sheets como backend e banco, frontend estático separado e login com Google Identity Services, com o ID token validado no backend.

O que foi avaliado no Apps Script:

| Requisito | Web app "executar como **usuário**" | Web app "executar como **dono**" + `getActiveUser()` | **Escolhido:** "executar como dono" + ID token validado |
|---|---|---|---|
| Identificar quem está logado | Sim | **Não**: volta vazio para @gmail de outra pessoa | Sim, pelo e-mail verificado no token |
| Planilha privada | **Não**: precisa compartilhar com edição, e a pessoa edita a planilha direto e ignora as permissões | Sim | Sim |
| Permissões só no backend | Fraco | n/a | Sim |
| Tela de consentimento OAuth para cada usuário | Sim (app não verificado) | Não | Não (só login do Google) |

Por que o frontend fica fora do Apps Script: o HtmlService roda num iframe em um domínio `*.googleusercontent.com` dinâmico, o que torna o Google Identity Services instável lá. Com o frontend num domínio fixo (GitHub Pages), o login segue o fluxo oficial e a API é chamada com `fetch` (`Content-Type: text/plain` evita o preflight CORS, que o Apps Script não atende).

Quando trocar: tempo real, mais de algumas pessoas ou latência abaixo de 1 s. Nesses casos, Supabase (Postgres + RLS + Realtime). O código já está separado para isso (docs/MIGRACAO.md).

## 2. Autenticação

```
Navegador                         Apps Script (executa como dono)                 Google
   |  botão "Entrar com Google"  |                                                  |
   |------------------------------------------------------------------------------>|
   |<------------------ ID token (JWT assinado pelo Google) -----------------------|
   |  POST auth.login {idToken}  |                                                  |
   |---------------------------->|  pré-filtro local (aud/exp)                      |
   |                             |  tokeninfo?id_token=... ------------------------>|
   |                             |<----------- payload validado pelo Google --------|
   |                             |  confere aud == CLIENT_ID, iss, exp, email_verified
   |                             |  procura e-mail normalizado em Usuarios (ATIVO?)  |
   |                             |  vincula/confere googleSub (conta Google exata)   |
   |                             |  registra LOGIN ou LOGIN_NEGADO na Auditoria      |
   |<--- sessão: base64url({uid, sv, iat, exp}).HMAC-SHA256(SESSION_SECRET) -------|
   |  POST {action, session, payload} em toda chamada                               |
   |---------------------------->|  confere assinatura (tempo constante) e exp      |
                                 |  RELÊ o usuário na planilha: status ATIVO? sv igual?
                                 |  perfil vem da planilha -> checa permissão da ação
```

- O e-mail **nunca** é digitado nem enviado pelo frontend como prova de identidade.
- O ID token do Google não é armazenado; é usado uma vez no login.
- `sessaoVersao` (sv) é incrementado ao desativar/revogar: sessões abertas caem na hora.
- `googleSub` amarra o e-mail à conta Google exata do 1º login (protege contra e-mail reciclado).
- `rotacionarSegredoSessao()` (rodar no editor) invalida todas as sessões.

## 3. Permissões

Matriz única em `backend/Permissions.gs`. Toda rota em `Main.gs` declara a permissão exigida, e o roteador checa **antes** de chamar o serviço. Os serviços de usuários checam de novo (defesa em profundidade). Tentativas negadas são auditadas (`ACESSO_NEGADO`).

| Permissão | Admin | Colaborador | Visualizador |
|---|:-:|:-:|:-:|
| Ver dashboard, imóveis, compras, históricos | ✔ | ✔ | ✔ |
| Cadastrar/editar imóveis, mudar status, favoritar, comentar | ✔ | ✔ | |
| Cadastrar/editar/duplicar compras, responsável, prioridade, valor pago | ✔ | ✔ | |
| Criar categoria | ✔ | ✔ | |
| Excluir imóvel/compra (lógico) | ✔ | | |
| Usuários, perfis, ativar/desativar/revogar | ✔ | | |
| Auditoria, configurações, exportação | ✔ | | |

Regras extras: o último admin ativo não pode ser rebaixado, desativado nem revogado; ninguém altera a situação do próprio acesso; o primeiro admin só nasce via `setup()` a partir de `ADMIN_EMAIL` (Script Properties), nunca por requisição.

## 4. Integridade e concorrência

- **LockService** (lock de script) em toda escrita: as escritas são serializadas.
- **Concorrência otimista:** cada registro tem `versao`. Editar exige enviar a versão lida; se outra pessoa salvou antes, o backend responde `CONFLICT` (com o registro atual) em vez de sobrescrever, e o frontend recarrega e avisa.
- **Idempotência:** cadastros e duplicações levam um `requestId`. Duplo clique ou nova tentativa de rede não duplicam (CacheService, 6 h).
- **IDs** gerados (`im_…`, `cp_…`, `u_…`, `h_…`, `a_…`); a linha é sempre localizada pelo id no momento da escrita.
- **Injeção de fórmula:** todo texto é gravado com apóstrofo inicial, então o Sheets guarda texto literal (`=IMPORTXML(...)` não executa, `2027-06-01` não vira data).
- **Whitelist de campos:** só campos declarados em `Validation.gs` entram. `perfil`, `criadoPor`, `versao`, `id` etc. enviados pelo cliente são descartados.
- **Exclusão lógica:** `excluido=true`; a linha e o histórico ficam.

## 5. Desempenho

- Cache em 2 níveis por aba (`Repository.gs`): memória da execução + CacheService, chaveado pela versão da aba (`TV_<aba>` em Script Properties), que muda a cada escrita. Nunca serve dado velho.
- O frontend carrega tudo uma vez (`dados.carregar`), filtra e ordena localmente (busca instantânea) e a cada 30 s só consulta `dados.versao` (resposta minúscula). Recarrega apenas se algo mudou.
- Ações rápidas (favoritar, status, prioridade, responsável) refletem na tela antes da resposta e voltam se o servidor recusar.

## 6. Contrato da API

`POST <URL do web app>` com corpo JSON (`Content-Type: text/plain`):

```json
{ "action": "compras.alterarCampo", "session": "<token>", "payload": { "id": "cp_…", "versao": 3, "campo": "status", "valor": "COMPRADO" } }
```

Resposta: `{ "ok": true, "data": … }` ou `{ "ok": false, "error": { "code": "CONFLICT", "message": "…", "details": … } }`.

Códigos: `BAD_REQUEST`, `VALIDATION` (details = erros por campo), `UNAUTHENTICATED`, `SESSION_EXPIRED`, `NOT_AUTHORIZED`, `ACCOUNT_DISABLED`, `FORBIDDEN`, `NOT_FOUND`, `CONFLICT`, `BUSY`, `INTERNAL`.

| Ação | Payload |
|---|---|
| `auth.login` | `{ idToken }` |
| `auth.me`, `dados.carregar`, `dados.versao`, `dashboard.obter` | `{}` |
| `imoveis.criar` | `{ data, requestId }` |
| `imoveis.editar` | `{ id, versao, data }` (parcial) |
| `imoveis.alterarStatus` | `{ id, versao, status, comentario? }` |
| `imoveis.favoritar` | `{ id, versao, favorito }` |
| `imoveis.excluir` | `{ id, versao }` |
| `imoveis.comentar` / `compras.comentar` | `{ id, texto }` |
| `imoveis.historico` / `compras.historico` | `{ id }` |
| `compras.criar` | `{ data, requestId }` |
| `compras.editar` | `{ id, versao, data }` |
| `compras.alterarCampo` | `{ id, versao, campo, valor }`, campo ∈ quantidade, responsavel, prioridade, status, valorPago, dataCompra, dataPrevista |
| `compras.duplicar` | `{ id, requestId }` |
| `compras.excluir` | `{ id, versao }` |
| `categorias.adicionar` | `{ nome }` |
| `admin.usuarios.listar` | `{}` |
| `admin.usuarios.criar` | `{ data: { email, perfil, nome? }, requestId }` |
| `admin.usuarios.editar` | `{ id, versao, data: { nome?, perfil? } }` |
| `admin.usuarios.status` | `{ id, versao, status: ATIVO, INATIVO ou REVOGADO }` |
| `admin.auditoria.listar` | `{ fonte?, usuario?, operacao?, entidade?, de?, ate?, limite? }` |
| `admin.config.obter` / `admin.config.salvar` | `{}` / `{ data }` |
| `admin.exportar` | `{}` |

O contrato não depende do Sheets: um backend em Supabase/Next.js pode implementar as mesmas ações e o frontend não muda.

## 7. Modelo de dados (abas)

Cabeçalho na linha 1. As colunas são lidas **pelo nome**, então novas colunas entram no fim sem quebrar nada (`setup()` acrescenta as que faltarem). Equivalente relacional: `migracao/schema.sql`.

**Usuarios**: `id, nome, email, perfil, status, criadoEm, criadoPor, autorizadoEm, autorizadoPor, ultimoAcesso, googleSub, sessaoVersao, atualizadoEm, atualizadoPor, versao`

**Imoveis**: `id, nome, link, negocio (ALUGUEL|COMPRA), valor, condominio, iptu, localizacao, bairro, quartos, banheiros, vagas, area, descricao, pontosPositivos, pontosNegativos, observacoes, status, favorito, dataVisita, criadoPor, criadoEm, atualizadoPor, atualizadoEm, versao, excluido`

**Compras**: `id, nome, categoria, descricao, quantidade, valorEstimado (unitário), valorPago (total), link, responsavel (id de usuário | COMPARTILHADO), prioridade, status, dataPrevista, dataCompra, observacoes, criadoPor, criadoEm, atualizadoPor, atualizadoEm, versao, excluido`

**Historico** (imóveis e compras, append-only): `id, dataHora, operacao, entidade, entidadeId, usuarioId, usuarioNome, usuarioEmail, campo, valorAnterior (JSON), valorNovo (JSON), comentario`. Uma linha por campo alterado. Operações: CADASTRO, EDICAO, ALTERACAO_STATUS, ALTERACAO_RESPONSAVEL, ALTERACAO_PRIORIDADE, ALTERACAO_QUANTIDADE, REGISTRO_VALOR_PAGO, ALTERACAO_FAVORITO, COMENTARIO, DUPLICACAO, EXCLUSAO.

**Auditoria** (segurança e administração, append-only): `id, dataHora, operacao, entidade, entidadeId, usuarioId, usuarioNome, usuarioEmail, resultado (OK|NEGADO), valorAnterior, valorNovo, detalhe`. Operações: LOGIN, LOGIN_NEGADO, ACESSO_NEGADO, CADASTRO_USUARIO, REAUTORIZACAO_USUARIO, EDICAO_USUARIO, ALTERACAO_PERFIL, ATIVACAO_USUARIO, DESATIVACAO_USUARIO, REVOGACAO_ACESSO, ALTERACAO_CONFIGURACAO, CADASTRO_CATEGORIA, EXPORTACAO_DADOS, ADMIN_INICIAL_CRIADO/RESTAURADO, ROTACAO_SEGREDO.

**Configuracoes**: `chave, valor (JSON), atualizadoPor, atualizadoEm`. Chaves: `categorias`, `nomeCasa`, `orcamentoCompras`, `orcamentoAluguelMax`, `duracaoSessaoHoras`, `intervaloSyncSegundos`, `schemaVersion`.

Relacionamentos: `Imoveis.criadoPor/atualizadoPor`, `Compras.criadoPor/atualizadoPor/responsavel` e `Historico/Auditoria.usuarioId` → `Usuarios.id`; `Historico.entidadeId` → `Imoveis.id`/`Compras.id` (sem FK rígida, para sobreviver à exclusão). O histórico guarda também o nome e o e-mail no momento da ação, então continua legível mesmo se a pessoa perder o acesso.

## 8. Frontend

- Sem framework nem build: ES modules nativos. Componentes reutilizáveis em `ui.js` (modal, confirmação, toast, campos, validação, estado de carregamento em botões, gráficos de barra e rosca, ícones SVG).
- Todo conteúdo vindo do banco passa por `esc()`. Links só abrem se forem `http(s)` (`safeUrl`), em nova aba com `rel="noopener noreferrer"`.
- CSP no `index.html`: scripts só do próprio site e do Google Identity; conexões só com o Apps Script.
- A visibilidade de menus e botões segue `user.permissoes` (vinda do backend), mas é só conveniência. O backend recusa de qualquer forma.
