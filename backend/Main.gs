/**
 * Ponto de entrada HTTP (API JSON).
 *
 * Requisição: POST com corpo JSON (Content-Type text/plain para evitar preflight CORS):
 *   { "action": "imoveis.criar", "session": "<token>", "payload": {...} }
 * Resposta: { ok: true, data: ... } | { ok: false, error: { code, message, details } }
 *
 * Cada ação declara a permissão exigida. O perfil vem SEMPRE da planilha,
 * nunca do payload.
 */

/** Lazy: evita depender da ordem de carregamento dos arquivos .gs. */
function routes_() {
  return {
  'auth.me':                 { perm: 'dados.ler',          fn: function (ctx) { return publicUser_(ctx.user); } },
  'dados.carregar':          { perm: 'dados.ler',          fn: function (ctx) { return bootstrap_(ctx); } },
  'dados.versao':            { perm: 'dados.ler',          fn: function () { return { dataVersion: getDataVersion() }; } },
  'dashboard.obter':         { perm: 'dados.ler',          fn: function (ctx) { return DashboardService.obter(ctx); } },

  'imoveis.criar':           { perm: 'imoveis.criar',      fn: ImoveisService.criar },
  'imoveis.editar':          { perm: 'imoveis.editar',     fn: ImoveisService.editar },
  'imoveis.alterarStatus':   { perm: 'imoveis.status',     fn: ImoveisService.alterarStatus },
  'imoveis.favoritar':       { perm: 'imoveis.editar',     fn: ImoveisService.favoritar },
  'imoveis.excluir':         { perm: 'imoveis.excluir',    fn: ImoveisService.excluir },
  'imoveis.comentar':        { perm: 'imoveis.comentar',   fn: ImoveisService.comentar },
  'imoveis.historico':       { perm: 'historico.ler',      fn: ImoveisService.historico },

  'compras.criar':           { perm: 'compras.criar',      fn: ComprasService.criar },
  'compras.editar':          { perm: 'compras.editar',     fn: ComprasService.editar },
  'compras.alterarCampo':    { perm: 'compras.editar',     fn: ComprasService.alterarCampo },
  'compras.duplicar':        { perm: 'compras.criar',      fn: ComprasService.duplicar },
  'compras.excluir':         { perm: 'compras.excluir',    fn: ComprasService.excluir },
  'compras.comentar':        { perm: 'compras.comentar',   fn: ComprasService.comentar },
  'compras.historico':       { perm: 'historico.ler',      fn: ComprasService.historico },
  'categorias.adicionar':    { perm: 'categorias.criar',   fn: ConfigService.adicionarCategoria },

  'admin.usuarios.listar':   { perm: 'usuarios.gerenciar', fn: UsuariosService.listar },
  'admin.usuarios.criar':    { perm: 'usuarios.gerenciar', fn: UsuariosService.criar },
  'admin.usuarios.editar':   { perm: 'usuarios.gerenciar', fn: UsuariosService.editar },
  'admin.usuarios.status':   { perm: 'usuarios.gerenciar', fn: UsuariosService.alterarStatus },
  'admin.auditoria.listar':  { perm: 'auditoria.ler',      fn: UsuariosService.auditoria },
  'admin.config.obter':      { perm: 'config.gerenciar',   fn: ConfigService.obter },
  'admin.config.salvar':     { perm: 'config.gerenciar',   fn: ConfigService.salvar },
  'admin.exportar':          { perm: 'config.gerenciar',   fn: exportarDados_ }
  };
}

function doPost(e) {
  return jsonOut_(handleRequest_(e && e.postData ? e.postData.contents : ''));
}

function doGet() {
  return jsonOut_({ ok: true, data: { app: APP.NAME, status: 'online', info: 'Use o frontend do Nosso Lar.' } });
}

function jsonOut_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

/** Separado de doPost para poder ser testado sem HTTP. */
function handleRequest_(body) {
  userNameCache_ = null;
  resetMemo_();
  var req;
  try {
    if (!body || body.length > 200000) throw new AppError(ERR.BAD_REQUEST, 'Requisição inválida.');
    try { req = JSON.parse(body); } catch (x) { throw new AppError(ERR.BAD_REQUEST, 'JSON inválido.'); }
    if (!req || typeof req.action !== 'string') throw new AppError(ERR.BAD_REQUEST, 'Ação não informada.');

    if (req.action === 'auth.login') {
      return { ok: true, data: login_(req.payload && req.payload.idToken) };
    }

    var route = routes_()[req.action];
    if (!route) throw new AppError(ERR.BAD_REQUEST, 'Ação desconhecida.');

    var user = authenticate_(req.session);
    var ctx = { user: user, action: req.action };
    require_(ctx, route.perm);
    var payload = req.payload && typeof req.payload === 'object' ? req.payload : {};
    return { ok: true, data: route.fn(ctx, payload) };
  } catch (err) {
    if (err instanceof AppError) {
      return { ok: false, error: { code: err.code, message: err.message, details: err.details } };
    }
    console.error('Erro interno: ' + (err && err.stack ? err.stack : err));
    return { ok: false, error: { code: ERR.INTERNAL, message: 'Erro inesperado no servidor. Tente novamente.' } };
  }
}
