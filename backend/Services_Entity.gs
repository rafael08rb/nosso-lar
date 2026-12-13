/**
 * Regras comuns de escrita para Imóveis e Compras:
 * controle de versão (concorrência otimista), metadados, histórico e versão global.
 */

/** Carrega um registro para alteração, garantindo que o cliente viu a versão atual. */
function loadForWrite_(table, id, versao, entidadeLabel) {
  requireString_(id, 'id', 64);
  var v = requireVersion_(versao);
  var rec = table.findById(id);
  if (!rec || rec.excluido) throw new AppError(ERR.NOT_FOUND, entidadeLabel + ' não encontrado(a). Pode ter sido excluído(a).');
  if ((rec.versao || 1) !== v) {
    throw new AppError(ERR.CONFLICT,
      'Este registro foi alterado por ' + (nomeUsuario_(rec.atualizadoPor) || 'outra pessoa') +
      ' enquanto você editava. Os dados foram recarregados; revise e salve de novo.',
      { atual: plain_(rec) });
  }
  return rec;
}

/** Aplica mudanças, grava, registra histórico por campo e devolve o registro novo. */
function applyChanges_(ctx, table, entidade, rec, changes, operacao) {
  var before = clone(plain_(rec));
  var after = clone(before);
  Object.keys(changes).forEach(function (k) { after[k] = changes[k]; });
  var diff = diffObjects(before, after, Object.keys(changes));
  if (!Object.keys(diff).length) return before; // nada mudou: não gera versão nem histórico
  after.versao = (before.versao || 1) + 1;
  after.atualizadoPor = ctx.user.id;
  after.atualizadoEm = nowIso();
  table.update(after);
  logHistoricoDiff(ctx, operacao, entidade, rec.id, diff);
  bumpDataVersion();
  return after;
}

function createEntity_(ctx, table, entidade, prefix, data, operacao) {
  var rec = clone(data);
  rec.id = newId(prefix);
  rec.criadoPor = ctx.user.id;
  rec.criadoEm = nowIso();
  rec.atualizadoPor = ctx.user.id;
  rec.atualizadoEm = rec.criadoEm;
  rec.versao = 1;
  rec.excluido = false;
  table.insert(rec);
  logHistorico(ctx, operacao, entidade, rec.id, '', null, data);
  bumpDataVersion();
  return rec;
}

/** Exclusão lógica: a linha e o histórico permanecem (rastreabilidade). */
function softDelete_(ctx, table, entidade, rec) {
  var before = clone(plain_(rec));
  var after = clone(before);
  after.excluido = true;
  after.versao = (before.versao || 1) + 1;
  after.atualizadoPor = ctx.user.id;
  after.atualizadoEm = nowIso();
  table.update(after);
  logHistorico(ctx, 'EXCLUSAO', entidade, rec.id, '', before, null);
  bumpDataVersion();
  return { id: rec.id, excluido: true };
}

function comment_(ctx, table, entidade, id, texto) {
  requireString_(id, 'id', 64);
  var t = requireString_(texto, 'texto', 2000);
  var rec = table.findById(id);
  if (!rec || rec.excluido) throw new AppError(ERR.NOT_FOUND, 'Registro não encontrado.');
  logHistorico(ctx, 'COMENTARIO', entidade, id, '', null, null, t);
  bumpDataVersion();
  return { ok: true };
}

var userNameCache_ = null;
function nomeUsuario_(id) {
  if (!id) return '';
  if (!userNameCache_) {
    userNameCache_ = {};
    Repo.usuarios().all().forEach(function (u) { userNameCache_[u.id] = u.nome || u.email; });
  }
  return userNameCache_[id] || '';
}
