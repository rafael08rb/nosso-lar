# Testes realizados e resultados

Executados em 13/12/2026 neste ambiente, com o código entregue. **Resultado: 33/33 testes do backend, 34/34 cenários E2E e 9/9 verificações de migração aprovados.**

## O que foi testado de verdade, e o que não foi

| Camada                                                                                    | Testado com                                                                                                                                                   | Real ou simulado                                                                       |
| ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Regras de negócio, permissões, validação, histórico, auditoria, sessão HMAC, concorrência | Os arquivos `.gs` **reais**, executados em Node                                                                                                               | Real                                                                                   |
| Google Sheets, LockService, CacheService, PropertiesService                               | Simulações fiéis (`tests/gas-env.js`): o mock do Sheets imita a remoção do apóstrofo, a execução de fórmulas e a conversão de datas, para provar as proteções | **Simulado**                                                                           |
| Validação do ID token pelo Google (`tokeninfo`)                                           | Simulada: tokens "emitidos" pelo teste, com casos de aud errado, expirado, e-mail não verificado e emissor falso                                              | **Simulado**                                                                           |
| Interface completa (login, telas, formulários, filtros, gráficos, responsivo)             | Chrome headless real (Playwright) contra o frontend real + backend real                                                                                       | Real (o botão do Google é substituído por um equivalente que entrega o token de teste) |
| SQL de migração e RLS                                                                     | PostgreSQL 16 real, com `auth.jwt()` simulado como no Supabase                                                                                                | Real                                                                                   |

**Não testado aqui** (depende das suas credenciais, e você faz no passo a passo de `PUBLICACAO.md`):

- login com contas Google reais e o popup do Google Identity Services;
- execução no runtime do Apps Script e na planilha real (cotas, latência, CacheService real);
- publicação no GitHub Pages e o CORS real do Apps Script.

O app **não foi publicado**: não há URL no ar ainda. Depois de publicar, faça o roteiro de validação no final deste documento (10 minutos).

Cada teste confere o que ficou gravado nas abas (`Imoveis`, `Compras`, `Usuarios`, `Historico`, `Auditoria`), não apenas a resposta da tela.

## Backend: `npm test` (33/33)

- ✔ setup cria abas, admin inicial, categorias e segredo de sessão
- ✔ setup sem GOOGLE_CLIENT_ID falha
- ✔ Auth 1-3: admin, colaborador e visualizador fazem login com Google
- ✔ Auth: e-mail normalizado (maiúsculas/espaços) no login
- ✔ Auth 4: usuário não autorizado é bloqueado e auditado
- ✔ Auth 5: usuário desativado não loga e perde sessão aberta na hora
- ✔ Auth 6: usuário tenta manipular o próprio perfil
- ✔ Auth 7: sessão inválida, expirada, ausente e token Google inválido
- ✔ Auth: conta Google diferente com o mesmo e-mail (sub diferente) é bloqueada
- ✔ Auth: rotacionar segredo derruba todas as sessões
- ✔ Perm 1-3: admin cadastra, altera perfil e revoga acesso (com auditoria)
- ✔ Perm 4: colaborador não acessa nenhuma ação administrativa
- ✔ Perm 5-6: visualizador não edita imóvel nem cadastra compra
- ✔ Perm 7: chamada direta ao backend sem sessão / ação inexistente / JSON quebrado
- ✔ Último administrador ativo não pode ser rebaixado, desativado ou revogado
- ✔ Admin: e-mail duplicado e e-mail inválido são rejeitados
- ✔ Setup recupera o admin inicial se não houver nenhum admin ativo
- ✔ Imóveis 1-6: cadastrar, editar, status, favoritar, histórico
- ✔ Imóveis: validação de link, números e status
- ✔ Imóveis: conflito de edição simultânea não sobrescreve silenciosamente
- ✔ Imóveis: exclusão é só admin, lógica, e preserva histórico
- ✔ Segurança: injeção de fórmula e datas não são interpretadas pelo Sheets
- ✔ Concorrência: lock ocupado retorna BUSY e não grava
- ✔ Compras 1-7: cadastrar, editar, responsável, prioridade, valor pago, status, histórico
- ✔ Compras: duplicar, excluir (admin) e nova categoria
- ✔ Compras 9: indicadores do dashboard batem com os dados gravados
- ✔ Compartilhamento 1-6: duas pessoas veem e alteram os mesmos dados
- ✔ Configurações: só admin altera; categorias e config persistem
- ✔ Auditoria: filtros por usuário, operação, tipo e data
- ✔ doGet responde (health check)
- ✔ Exportação: só admin, contém todas as tabelas e é auditada
- ✔ Cache de leitura: usa CacheService e nunca serve dado velho após escrita
- ✔ Login: JWT com aud errado ou expirado é recusado sem chamar o Google

## E2E no navegador: `npm run test:e2e` (34/34)

Os prints de cada etapa ficam em `tests/e2e/screenshots/`.

**Autenticação**

- ✔ Auth 4: não autorizado vê mensagem para pedir acesso
- ✔ Auth 7: token do Google inválido é recusado
- ✔ Auth 1: admin faz login e vê dashboard vazio com orientação

**Administração**

- ✔ Perm 1: admin autoriza companheira (colaboradora) e visualizador pela UI

**Imóveis**

- ✔ Imóveis 1: cadastrar imóvel (persistido na aba Imoveis)
- ✔ Imóveis 1b: validação de formulário (nome obrigatório, link inválido)
- ✔ Imóveis 3-4: alterar status (tabela) e favoritar (card)
- ✔ Imóveis 5: comparar dois imóveis com diferenças destacadas
- ✔ Imóveis 7: filtros e busca

**Compartilhamento**

- ✔ Comp 2-3: segunda pessoa entra e vê os imóveis do primeiro
- ✔ Perm 4: colaboradora força #/admin e é barrada (UI e backend)
- ✔ Comp 4: segunda pessoa edita o imóvel
- ✔ Comp 5-6: primeiro usuário vê a alteração (sincronização) e o histórico identifica quem fez
- ✔ Conflito: edição simultânea com versão antiga é recusada sem sobrescrever

**Compras**

- ✔ Compras 1: cadastrar itens (persistidos na aba Compras)
- ✔ Compras 3-4: alterar responsável e prioridade inline
- ✔ Compras 2 + quantidade: editar item e usar +/-
- ✔ Compras 5-6: registrar valor pago (marca como comprado) e mudar status
- ✔ Compras: duplicar item
- ✔ Compras 8: visualizações rápidas, filtros, agrupamento e ordenação
- ✔ Compras 7: histórico do item com responsável, prioridade e valor pago
- ✔ Compras: colaboradora não vê exclusão; admin exclui com confirmação
- ✔ Compras 9: indicadores do dashboard batem com os dados

**Visualizador**

- ✔ Auth 3 + Perm 5-6: visualizador entra, vê tudo e não consegue editar

**Permissões administrativas**

- ✔ Perm 2: admin altera perfil da visualizadora para colaboradora (vale na hora)
- ✔ Perm 3 + Auth 5: admin revoga acesso; sessão aberta cai e novo login é negado
- ✔ Último admin: botão de desativar não aparece para si e backend bloqueia rebaixamento
- ✔ Auditoria: tela com filtros por usuário e operação
- ✔ Configurações: orçamento salvo aparece no dashboard dos dois

**Sessão**

- ✔ Auth 7: sessão adulterada/expirada leva ao login
- ✔ Persistência: dados continuam após fechar e reabrir o navegador

**Responsivo**

- ✔ Layout celular: navegação inferior, cards e modal
  **Layout com valores altos**

- ✔ Layout: valores milionários (R$ 1.234.567,89) não estouram os cards nem desalinham a linha de compras em 8 larguras (1920, 1536, 1366, 1280, 1100, 1024, 820 e 390 px)
- ✔ Sem erros de JavaScript no console durante os testes

## Migração: `npm run test:migracao` (PostgreSQL 16)

```
Contagens importadas:
usuarios|3
imoveis|1
compras|1
historico|3
auditoria|7
configuracoes|7
RLS:
  ✔ colaboradora lê imóveis
  ✔ e-mail com maiúsculas é reconhecido
  ✔ não autorizado não lê nada
  ✔ visualizador não cadastra imóvel
  ✔ colaboradora não lê auditoria
  ✔ colaboradora não se promove
  ✔ colaboradora não exclui (lógico)
  ✔ admin lê auditoria
  ✔ tipos preservados (jsonb/data/num)
Migração OK
```

## Mapa da seção 13 da especificação

| Cenário                                        | Backend                                                        | E2E                                             |
| ---------------------------------------------- | -------------------------------------------------------------- | ----------------------------------------------- |
| Auth 1-3: login admin/colaborador/visualizador | Auth 1-3                                                       | Auth 1, Comp 2-3, Auth 3                        |
| Auth 4: não autorizado                         | Auth 4                                                         | Auth 4                                          |
| Auth 5: desativado                             | Auth 5                                                         | Perm 3 + Auth 5                                 |
| Auth 6: manipular o próprio perfil             | Auth 6 (payload, rota admin, token forjado, campos de sistema) | Perm 4 (`perfil` no payload ignorado)           |
| Auth 7: sessão inválida/expirada               | Auth 7, rotação de segredo, pré-filtro                         | Auth 7 (token adulterado e expirado)            |
| Perm 1-3: cadastrar, alterar perfil, revogar   | Perm 1-3                                                       | Perm 1, Perm 2, Perm 3                          |
| Perm 4: colaborador → administração            | Perm 4 (7 ações)                                               | Perm 4 (rota e chamada direta)                  |
| Perm 5-6: visualizador edita/cadastra          | Perm 5-6                                                       | Auth 3 + Perm 5-6                               |
| Perm 7: operação admin direto no backend       | Perm 7                                                         | Perm 4 (fetch direto)                           |
| Imóveis 1-7                                    | Imóveis 1-6, validação, conflito, exclusão                     | Imóveis 1, 1b, 3-4, 5, 7 e Comp 5-6 (histórico) |
| Compras 1-9                                    | Compras 1-7, duplicar/excluir, Compras 9                       | Compras 1 a 9                                   |
| Compartilhamento 1-6                           | Compartilhamento 1-6                                           | Comp 2-6 + conflito simultâneo                  |

## Roteiro de validação depois de publicar (você + companheira)

1. Abra o app numa aba anônima com uma conta Google **não** autorizada: deve aparecer "não tem acesso… peça ao administrador".
2. Entre com a sua conta, cadastre um imóvel e confira a linha na aba `Imoveis`.
3. Autorize a conta dela. Ela entra pelo celular e vê o imóvel.
4. Ela altera o valor. No seu computador, em até 30 s (ou clicando em sincronizar), aparece o valor novo, e o histórico do imóvel mostra o nome dela.
5. Cadastre um item de compra, marque como comprado com valor pago e confira o dashboard.
6. Em Administração → Auditoria, confira os logins e o login negado do passo 1.
