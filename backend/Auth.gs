/**
 * Autenticação.
 *
 * Fluxo:
 * 1. Frontend obtém um ID token (JWT) do Google Identity Services.
 * 2. auth.login envia o ID token; o backend valida com o Google (tokeninfo):
 *    assinatura (feita pelo Google), aud == nosso CLIENT_ID, iss do Google,
 *    exp no futuro e email_verified == true.
 * 3. O e-mail verificado é procurado na aba Usuarios (normalizado). Se não estiver
 *    autorizado/ativo, o acesso é negado e auditado.
 * 4. O backend emite um token de sessão próprio: payload base64url + HMAC-SHA256
 *    com SESSION_SECRET (Script Properties). Ele só carrega o id do usuário:
 *    perfil e status são relidos da planilha em TODA requisição.
 *
 * Por que não Session.getActiveUser(): com o web app executando como o dono,
 * o e-mail de contas de outro domínio (ex.: @gmail.com de outra pessoa) volta vazio.
 */

function verifyGoogleIdToken_(idToken) {
  if (!idToken || typeof idToken !== 'string' || idToken.length > 4096) {
    throw new AppError(ERR.UNAUTHENTICATED, 'Token de login ausente ou inválido.');
  }
  var clientId = getProp(PROPS.CLIENT_ID);
  if (!clientId) throw new AppError(ERR.INTERNAL, 'GOOGLE_CLIENT_ID não configurado no backend.');

  // Pré-filtro barato (sem chamada de rede): descarta lixo antes de gastar cota de UrlFetch.
  // NÃO é a validação de segurança — a assinatura é conferida pelo Google logo abaixo.
  var parts = idToken.split('.');
  if (parts.length === 3) {
    try {
      var pre = JSON.parse(b64urlDecode_(parts[1]));
      if (pre.aud && pre.aud !== clientId) throw new AppError(ERR.UNAUTHENTICATED, 'Token emitido para outro aplicativo.');
      if (pre.exp && Number(pre.exp) < Math.floor(Date.now() / 1000)) throw new AppError(ERR.SESSION_EXPIRED, 'Login do Google expirado. Entre novamente.');
    } catch (e) { if (e instanceof AppError) throw e; }
  }

  var resp = UrlFetchApp.fetch(APP.TOKENINFO_URL + encodeURIComponent(idToken), { muteHttpExceptions: true });
  if (resp.getResponseCode() !== 200) {
    throw new AppError(ERR.UNAUTHENTICATED, 'Login do Google inválido ou expirado. Entre novamente.');
  }
  var info = JSON.parse(resp.getContentText());
  var nowS = Math.floor(Date.now() / 1000);

  if (info.aud !== clientId) throw new AppError(ERR.UNAUTHENTICATED, 'Token emitido para outro aplicativo.');
  if (APP.GOOGLE_ISSUERS.indexOf(info.iss) < 0) throw new AppError(ERR.UNAUTHENTICATED, 'Emissor do token inválido.');
  if (!info.exp || Number(info.exp) < nowS) throw new AppError(ERR.SESSION_EXPIRED, 'Login do Google expirado. Entre novamente.');
  if (String(info.email_verified) !== 'true') throw new AppError(ERR.UNAUTHENTICATED, 'E-mail Google não verificado.');
  if (!info.email || !info.sub) throw new AppError(ERR.UNAUTHENTICATED, 'Token sem identificação do usuário.');

  return { email: normalizeEmail(info.email), sub: String(info.sub), name: info.name || '', picture: info.picture || '' };
}

function sessionSecret_() {
  var s = getProp(PROPS.SESSION_SECRET);
  if (!s || s.length < 32) throw new AppError(ERR.INTERNAL, 'SESSION_SECRET não configurado. Rode setup().');
  return s;
}

function sign_(data) {
  var sig = Utilities.computeHmacSha256Signature(data, sessionSecret_());
  return Utilities.base64EncodeWebSafe(sig).replace(/=+$/, '');
}

function b64urlEncode_(str) {
  return Utilities.base64EncodeWebSafe(str, Utilities.Charset.UTF_8).replace(/=+$/, '');
}
function b64urlDecode_(str) {
  var pad = str.length % 4 ? '===='.slice(str.length % 4) : '';
  return Utilities.newBlob(Utilities.base64DecodeWebSafe(str + pad)).getDataAsString('UTF-8');
}

function createSessionToken_(user) {
  var hours = Number(getConfigValue_('duracaoSessaoHoras')) || APP.SESSION_HOURS_DEFAULT;
  var nowS = Math.floor(Date.now() / 1000);
  var payload = { uid: user.id, sv: user.sessaoVersao || 0, iat: nowS, exp: nowS + Math.round(hours * 3600) };
  var body = b64urlEncode_(JSON.stringify(payload));
  return { token: body + '.' + sign_(body), expiresAt: new Date(payload.exp * 1000).toISOString() };
}

/** Valida sessão e devolve o usuário ATUAL (relido da planilha). */
function authenticate_(sessionToken) {
  if (!sessionToken || typeof sessionToken !== 'string' || sessionToken.indexOf('.') < 0) {
    throw new AppError(ERR.UNAUTHENTICATED, 'Sessão ausente. Faça login.');
  }
  var parts = sessionToken.split('.');
  if (parts.length !== 2 || !safeEqual(sign_(parts[0]), parts[1])) {
    throw new AppError(ERR.UNAUTHENTICATED, 'Sessão inválida. Faça login novamente.');
  }
  var payload;
  try { payload = JSON.parse(b64urlDecode_(parts[0])); } catch (e) {
    throw new AppError(ERR.UNAUTHENTICATED, 'Sessão inválida. Faça login novamente.');
  }
  if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
    throw new AppError(ERR.SESSION_EXPIRED, 'Sua sessão expirou. Faça login novamente.');
  }
  var user = Repo.usuarios().findById(payload.uid);
  if (!user) throw new AppError(ERR.UNAUTHENTICATED, 'Usuário não encontrado.');
  if (user.status !== 'ATIVO') {
    throw new AppError(ERR.ACCOUNT_DISABLED, 'Seu acesso foi desativado. Fale com o administrador.');
  }
  if ((user.sessaoVersao || 0) !== (payload.sv || 0)) {
    throw new AppError(ERR.SESSION_EXPIRED, 'Seu acesso foi alterado pelo administrador. Faça login novamente.');
  }
  return user;
}

/** auth.login: troca ID token do Google por sessão do Nosso Lar. */
function login_(idToken) {
  var g = verifyGoogleIdToken_(idToken);
  return withLock(function () {
    var table = Repo.usuarios();
    var user = table.all().filter(function (u) { return normalizeEmail(u.email) === g.email; })[0];
    var ctx = { email: g.email };

    if (!user) {
      logAuditoria(ctx, 'LOGIN_NEGADO', 'SESSAO', '', 'NEGADO', null, null, 'E-mail não autorizado');
      throw new AppError(ERR.NOT_AUTHORIZED,
        'A conta ' + g.email + ' não tem acesso ao Nosso Lar. Peça ao administrador para autorizar seu e-mail.');
    }
    if (user.status !== 'ATIVO') {
      ctx.user = user;
      logAuditoria(ctx, 'LOGIN_NEGADO', 'SESSAO', user.id, 'NEGADO', null, null, 'Usuário ' + user.status);
      throw new AppError(ERR.ACCOUNT_DISABLED, 'Seu acesso está desativado. Fale com o administrador.');
    }
    // Vincula a conta Google (sub) no 1º login; depois exige o mesmo sub.
    // Protege contra um e-mail reciclado/reatribuído a outra conta Google.
    if (user.googleSub && user.googleSub !== g.sub) {
      ctx.user = user;
      logAuditoria(ctx, 'LOGIN_NEGADO', 'SESSAO', user.id, 'NEGADO', null, null, 'sub do Google diferente do vinculado');
      throw new AppError(ERR.NOT_AUTHORIZED, 'Esta conta Google não corresponde à conta autorizada. Fale com o administrador.');
    }
    user.googleSub = g.sub;
    if (!user.nome && g.name) user.nome = g.name;
    user.ultimoAcesso = nowIso();
    table.update(user);
    logAuditoria({ user: user }, 'LOGIN', 'SESSAO', user.id, 'OK');

    var session = createSessionToken_(user);
    return { session: session, user: publicUser_(user), picture: g.picture };
  });
}

function publicUser_(u) {
  return {
    id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, status: u.status,
    permissoes: permissionsFor_(u.perfil)
  };
}
