/**
 * Implantação e manutenção. Estas funções só rodam pelo editor do Apps Script
 * (pelo dono do projeto). Não são expostas pela API (doPost só usa routes_()).
 *
 * Antes de rodar setup(), defina em Configurações do projeto > Propriedades do script:
 *   GOOGLE_CLIENT_ID = <Client ID OAuth do tipo "Aplicativo da Web">
 *   ADMIN_EMAIL      = <seu e-mail Google>
 */

function setup() {
  var props = PropertiesService.getScriptProperties();
  var clientId = props.getProperty(PROPS.CLIENT_ID);
  var adminEmail = normalizeEmail(props.getProperty(PROPS.ADMIN_EMAIL));
  if (!clientId) throw new Error('Defina a propriedade GOOGLE_CLIENT_ID antes de rodar setup().');
  if (!EMAIL_RE.test(adminEmail)) throw new Error('Defina a propriedade ADMIN_EMAIL com um e-mail válido.');

  if (!props.getProperty(PROPS.SESSION_SECRET)) {
    props.setProperty(PROPS.SESSION_SECRET, gerarSegredo_());
  }
  // Se o script não está vinculado a uma planilha, cria uma e guarda o ID.
  if (!props.getProperty(PROPS.SPREADSHEET_ID) && !SpreadsheetApp.getActiveSpreadsheet()) {
    var ss = SpreadsheetApp.create('Nosso Lar — Banco de dados');
    props.setProperty(PROPS.SPREADSHEET_ID, ss.getId());
  }

  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    migrate_();
    garantirConfig_();
    garantirAdmin_(adminEmail);
    SpreadsheetApp.flush();
  } finally {
    lock.releaseLock();
  }
  console.log('Setup concluído. Planilha: ' + getSpreadsheet_().getUrl());
  return 'OK';
}

/** Cria abas que faltam e acrescenta colunas novas ao final, sem tocar nos dados. */
function migrate_() {
  var ss = getSpreadsheet_();
  Object.keys(SCHEMA).forEach(function (name) {
    var sh = ss.getSheetByName(name) || ss.insertSheet(name);
    var cols = Object.keys(SCHEMA[name]);
    var lastCol = sh.getLastColumn();
    var header = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
    var faltando = cols.filter(function (c) { return header.indexOf(c) < 0; });
    if (faltando.length) {
      sh.getRange(1, header.length + 1, 1, faltando.length).setValues([faltando]);
    }
    sh.setFrozenRows(1);
    var total = header.length + faltando.length;
    sh.getRange(1, 1, 1, total).setFontWeight('bold').setBackground('#f3ece4');
  });
  var padrao = ss.getSheetByName('Página1') || ss.getSheetByName('Sheet1');
  if (padrao && ss.getSheets().length > 1 && padrao.getLastRow() === 0) ss.deleteSheet(padrao);
}

function garantirConfig_() {
  var t = Repo.config();
  if (!t.findById('categorias')) setConfigValue_(null, 'categorias', CATEGORIAS_INICIAIS.slice());
  Object.keys(CONFIG_DEFAULTS).forEach(function (k) {
    if (!t.findById(k)) setConfigValue_(null, k, CONFIG_DEFAULTS[k]);
  });
  if (!t.findById('schemaVersion')) setConfigValue_(null, 'schemaVersion', APP.SCHEMA_VERSION);
}

/**
 * Garante que ADMIN_EMAIL seja administrador ativo quando não existe nenhum admin ativo.
 * É a ÚNICA forma de criar o primeiro admin (fora do painel administrativo).
 */
function garantirAdmin_(adminEmail) {
  var t = Repo.usuarios();
  var all = t.all();
  if (adminsAtivos_(all).length) return;
  var agora = nowIso();
  var ctx = { user: { id: 'setup', nome: 'Configuração inicial', email: 'setup' } };
  var u = all.filter(function (x) { return normalizeEmail(x.email) === adminEmail; })[0];
  if (u) {
    var antes = pick(u, ['perfil', 'status']);
    u.perfil = 'ADMIN'; u.status = 'ATIVO'; u.autorizadoEm = agora; u.autorizadoPor = 'setup';
    u.versao = (u.versao || 1) + 1; u.atualizadoEm = agora; u.atualizadoPor = 'setup';
    t.update(u);
    logAuditoria(ctx, 'ADMIN_INICIAL_RESTAURADO', 'USUARIO', u.id, 'OK', antes, pick(u, ['perfil', 'status']));
  } else {
    u = {
      id: newId('u'), nome: '', email: adminEmail, perfil: 'ADMIN', status: 'ATIVO',
      criadoEm: agora, criadoPor: 'setup', autorizadoEm: agora, autorizadoPor: 'setup',
      ultimoAcesso: '', googleSub: '', sessaoVersao: 0, atualizadoEm: agora, atualizadoPor: 'setup', versao: 1
    };
    t.insert(u);
    logAuditoria(ctx, 'ADMIN_INICIAL_CRIADO', 'USUARIO', u.id, 'OK', null, pick(u, ['email', 'perfil']));
  }
}

/** Invalida TODAS as sessões abertas (use se suspeitar de vazamento de token). */
function rotacionarSegredoSessao() {
  PropertiesService.getScriptProperties().setProperty(PROPS.SESSION_SECRET, gerarSegredo_());
  logAuditoria({ user: { id: 'setup', nome: 'Dono do script', email: 'setup' } }, 'ROTACAO_SEGREDO', 'SESSAO', '', 'OK');
  return 'Todas as sessões foram invalidadas.';
}

function gerarSegredo_() {
  var raw = [Utilities.getUuid(), Utilities.getUuid(), Utilities.getUuid(), String(Date.now())].join(':');
  return Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, raw))
    + Utilities.getUuid().replace(/-/g, '');
}
