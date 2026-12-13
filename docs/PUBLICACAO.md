# Configuração e publicação

Tempo estimado: 30 a 40 minutos, uma única vez. Você precisa de uma conta Google (a sua, que será a administradora) e de uma conta GitHub.

## Variáveis e credenciais

| Nome | Onde fica | Secreto? | O que é |
|---|---|---|---|
| `GOOGLE_CLIENT_ID` | Script Properties **e** `frontend/js/config.js` | Não (é público por natureza) | Client ID OAuth "Aplicativo da Web" |
| `ADMIN_EMAIL` | Script Properties | Não | Seu e-mail Google: vira o 1º administrador no `setup()` |
| `SESSION_SECRET` | Script Properties (gerado pelo `setup()`) | **Sim** | Chave HMAC das sessões. Nunca copie para o frontend nem para o Git |
| `SPREADSHEET_ID` | Script Properties (opcional) | Não | Só se o script **não** estiver vinculado à planilha |
| `DATA_VERSION`, `TV_<aba>` | Script Properties (automático) | Não | Versões usadas pela sincronização e pelo cache |
| `API_URL` | `frontend/js/config.js` | Não | URL do web app (termina em `/exec`) |

Não há senha armazenada em lugar nenhum. O ID token do Google é usado só no login e descartado.

## Passo 1: planilha e Apps Script

1. Crie uma planilha nova em sheets.google.com chamada **Nosso Lar — Banco de dados**. Não compartilhe com ninguém.
2. Menu **Extensões → Apps Script**. Isso cria um script vinculado à planilha.
3. Em **Configurações do projeto** (engrenagem), marque **"Mostrar arquivo de manifesto appsscript.json"**.
4. Copie cada arquivo de `backend/` para o editor, com o mesmo nome (`Config.gs`, `Main.gs`… e o conteúdo de `appsscript.json`). Apague o `Código.gs` padrão.
   - Alternativa por terminal: `npm i -g @google/clasp`, `clasp login`, copie `.clasp.json.example` para `.clasp.json` com o ID do script (Configurações do projeto → ID do script) e rode `clasp push`.

## Passo 2: Client ID do Google (login)

Em console.cloud.google.com:

1. Crie um projeto (ex.: `nosso-lar`).
2. Menu **Google Auth Platform** (APIs e serviços → Tela de consentimento OAuth):
   - **Branding**: nome do app "Nosso Lar", e-mail de suporte = o seu.
   - **Público-alvo (Audience)**: tipo **Externo**. Escolha uma das opções:
     - **Publicar o app (Em produção)**: recomendado. O app só pede `openid`, `email` e `profile`, que não exigem verificação do Google; ou
     - manter **Em teste** e adicionar os dois e-mails como **usuários de teste**. Nesse modo, só esses e-mails conseguem passar pelo login do Google.
3. **Clientes → Criar cliente → Aplicativo da Web**:
   - **Origens JavaScript autorizadas**: `https://SEU_USUARIO.github.io` (só o domínio, sem caminho) e, para testar localmente, `http://localhost:8080`.
   - URIs de redirecionamento: deixe em branco (não são usadas).
4. Copie o **Client ID** (`…apps.googleusercontent.com`).

## Passo 3: configurar e rodar o setup

1. No Apps Script, vá em **Configurações do projeto → Propriedades do script → Adicionar**:
   - `GOOGLE_CLIENT_ID` = Client ID do passo 2
   - `ADMIN_EMAIL` = seu e-mail Google
2. No editor, selecione a função `setup` e clique em **Executar**. Autorize os dois escopos pedidos (planilhas e "conectar a serviço externo", que é usado para validar o login no Google). Se aparecer "app não verificado", clique em **Avançado → Acessar** (é o seu próprio script).
3. Confira a planilha: devem existir as abas `Usuarios` (com você como ADMIN), `Imoveis`, `Compras`, `Historico`, `Auditoria` e `Configuracoes`.

## Passo 4: publicar a API

1. **Implantar → Nova implantação → Tipo: App da Web**.
   - **Executar como:** Eu
   - **Quem pode acessar:** **Qualquer pessoa**
2. Copie a URL (termina em `/exec`).

> **Por que "Qualquer pessoa" é seguro aqui:** a opção "Qualquer pessoa com Conta do Google" faz o Google redirecionar a chamada `fetch` do frontend para uma tela de login, o que quebra a API. A proteção está no código: toda ação exige sessão assinada, e a sessão só é emitida para um ID token válido do Google de um e-mail autorizado e ativo. A planilha continua privada.

## Passo 5: publicar o frontend

1. Edite `frontend/js/config.js` com `API_URL` (passo 4) e `GOOGLE_CLIENT_ID` (passo 2).
2. Crie um repositório no GitHub (ex.: `nosso-lar`) e envie o projeto.
   - O GitHub Pages gratuito exige **repositório público**. O frontend não tem segredo nenhum (Client ID e URL da API são públicos por natureza). Se preferir o repositório privado, use Cloudflare Pages ou Netlify apontando para a pasta `frontend/`, e use o domínio deles como "Origem JavaScript autorizada".
3. No repositório: **Settings → Pages → Source: GitHub Actions**. O workflow `.github/workflows/pages.yml` publica a pasta `frontend/` a cada push.
4. A URL final será `https://SEU_USUARIO.github.io/nosso-lar/`.

## Passo 6: primeiro acesso

Abra a URL e clique em **Fazer login com o Google** com o seu e-mail. Você cai no dashboard vazio. Em **Administração → Configurações**, ajuste o nome da casa e o orçamento.

## Passo 7: dar acesso à sua companheira

1. **Administração → Usuários → Autorizar pessoa**.
2. Informe o **e-mail da conta Google** dela (o mesmo que ela usa no celular) e o perfil:
   - **Administrador**: recomendado num casal. Ela também gerencia acessos e exclui itens, e vocês não dependem de uma pessoa só. A regra de "último administrador" impede que alguém fique trancado do lado de fora.
   - **Colaborador**: faz tudo no dia a dia, mas não exclui nem gerencia acessos.
3. Envie a URL para ela. No 1º login, o sistema vincula a conta Google dela e preenche o nome automaticamente.
4. Se o app estiver "Em teste" no Google Cloud, adicione o e-mail dela como usuário de teste (passo 2).

Para revogar o acesso de alguém: **Administração → Usuários → Desativar** (temporário) ou **Revogar**. A sessão da pessoa cai na próxima requisição, e o histórico do que ela fez é mantido.

## Atualizar o backend depois de mudanças

Altere os arquivos (ou `clasp push`) e depois vá em **Implantar → Gerenciar implantações → lápis → Versão: Nova versão → Implantar**. Isso **mantém a mesma URL**. Criar uma "Nova implantação" geraria outra URL e exigiria atualizar o `config.js`.

Se acrescentar colunas em `SCHEMA` (`Config.gs`), rode `setup()` de novo: ele só acrescenta o que falta, sem tocar nos dados.

## Manutenção

| Situação | O que fazer |
|---|---|
| Backup | Administração → Configurações → **Exportar dados (JSON)**. O Sheets também tem histórico de versões (Arquivo → Histórico de versões) |
| Suspeita de sessão vazada | Rode `rotacionarSegredoSessao()` no editor: todos precisam entrar de novo |
| Ninguém mais é admin (ex.: edição manual errada na planilha) | Rode `setup()`: ele restaura `ADMIN_EMAIL` como admin se não houver nenhum admin ativo |
| Ver erros do servidor | Apps Script → **Execuções** |
| Trocar o domínio do frontend | Atualize a "Origem JavaScript autorizada" no Google Cloud |

## Problemas comuns

- **Botão do Google não aparece / erro `origin_mismatch`**: a origem do site não está entre as "Origens JavaScript autorizadas" (confira https, usuário e ausência de barra final).
- **"Erro inesperado no servidor"**: veja em Execuções. Normalmente é `GOOGLE_CLIENT_ID` diferente entre backend e frontend ou `setup()` não executado.
- **"A conta … não tem acesso"**: o e-mail não foi autorizado no painel, ou a pessoa entrou com outra conta Google.
- **Mudança no código não aparece**: faltou publicar a **nova versão** da implantação.
- **Sem conexão / CORS**: confirme que a URL em `config.js` termina em `/exec` (não `/dev`) e que o acesso está como "Qualquer pessoa".
