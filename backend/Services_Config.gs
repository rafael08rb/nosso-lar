/** Configurações da aplicação e categorias (aba Configuracoes, chave/valor JSON). */

function getConfigValue_(chave) {
  try {
    var rec = Repo.config().findById(chave);
    if (rec && rec.valor !== null && rec.valor !== undefined) return rec.valor;
  } catch (e) { /* aba ainda não criada */ }
  return CONFIG_DEFAULTS[chave];
}

function setConfigValue_(ctx, chave, valor) {
  var t = Repo.config();
  var rec = t.findById(chave);
  var obj = { chave: chave, valor: valor, atualizadoPor: ctx && ctx.user ? ctx.user.id : 'setup', atualizadoEm: nowIso() };
  if (rec) t.update(obj); else t.insert(obj);
}

function getCategorias_() {
  var c = getConfigValue_('categorias');
  return Array.isArray(c) && c.length ? c : CATEGORIAS_INICIAIS.slice();
}

function getAppConfig_() {
  var out = {};
  Object.keys(CONFIG_DEFAULTS).forEach(function (k) { out[k] = getConfigValue_(k); });
  return out;
}

var ConfigService = {
  obter: function () { return getAppConfig_(); },

  salvar: function (ctx, p) {
    var data = validate(p.data, rules_().config, { partial: true });
    return withLock(function () {
      var before = getAppConfig_();
      Object.keys(data).forEach(function (k) {
        if (data[k] !== null) setConfigValue_(ctx, k, data[k]);
      });
      var after = getAppConfig_();
      var diff = diffObjects(before, after, Object.keys(data));
      if (Object.keys(diff).length) {
        logAuditoria(ctx, 'ALTERACAO_CONFIGURACAO', 'CONFIG', 'app', 'OK', before, after);
        bumpDataVersion();
      }
      return after;
    });
  },

  adicionarCategoria: function (ctx, p) {
    var nome = requireString_(p.nome, 'nome', 40);
    return withLock(function () {
      var cats = getCategorias_();
      var existe = cats.some(function (c) { return c.toLowerCase() === nome.toLowerCase(); });
      if (existe) throw new AppError(ERR.VALIDATION, 'Essa categoria já existe.');
      var novas = cats.concat([nome]);
      setConfigValue_(ctx, 'categorias', novas);
      logAuditoria(ctx, 'CADASTRO_CATEGORIA', 'CONFIG', 'categorias', 'OK', cats, novas);
      bumpDataVersion();
      return novas;
    });
  }
};
