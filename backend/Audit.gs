/**
 * Histórico (imóveis e compras) e Auditoria (usuários, configurações, segurança).
 * Ambos são append-only: nada aqui altera ou apaga linhas existentes.
 */

function logHistorico(ctx, operacao, entidade, entidadeId, campo, anterior, novo, comentario) {
  Repo.historico().insert({
    id: newId('h'),
    dataHora: nowIso(),
    operacao: operacao,
    entidade: entidade,
    entidadeId: entidadeId,
    usuarioId: ctx.user ? ctx.user.id : '',
    usuarioNome: ctx.user ? ctx.user.nome : '',
    usuarioEmail: ctx.user ? ctx.user.email : '',
    campo: campo || '',
    valorAnterior: anterior === undefined ? null : anterior,
    valorNovo: novo === undefined ? null : novo,
    comentario: comentario || ''
  });
}

/** Registra uma linha de histórico por campo alterado (mais legível na timeline). */
function logHistoricoDiff(ctx, operacao, entidade, entidadeId, diff) {
  Object.keys(diff).forEach(function (campo) {
    var op = operacao;
    if (campo === 'status') op = 'ALTERACAO_STATUS';
    else if (campo === 'responsavel') op = 'ALTERACAO_RESPONSAVEL';
    else if (campo === 'prioridade') op = 'ALTERACAO_PRIORIDADE';
    else if (campo === 'valorPago') op = 'REGISTRO_VALOR_PAGO';
    else if (campo === 'favorito') op = 'ALTERACAO_FAVORITO';
    else if (campo === 'quantidade') op = 'ALTERACAO_QUANTIDADE';
    logHistorico(ctx, op, entidade, entidadeId, campo, diff[campo].de, diff[campo].para);
  });
}

function logAuditoria(ctx, operacao, entidade, entidadeId, resultado, anterior, novo, detalhe) {
  try {
    Repo.auditoria().insert({
      id: newId('a'),
      dataHora: nowIso(),
      operacao: operacao,
      entidade: entidade || '',
      entidadeId: entidadeId || '',
      usuarioId: ctx && ctx.user ? ctx.user.id : '',
      usuarioNome: ctx && ctx.user ? ctx.user.nome : '',
      usuarioEmail: ctx && ctx.user ? ctx.user.email : (ctx && ctx.email ? ctx.email : ''),
      resultado: resultado || 'OK',
      valorAnterior: anterior === undefined ? null : anterior,
      valorNovo: novo === undefined ? null : novo,
      detalhe: detalhe || ''
    });
  } catch (e) {
    console.error('Falha ao gravar auditoria: ' + e);
  }
}

function historicoDe(entidade, entidadeId) {
  return Repo.historico().all()
    .filter(function (h) { return h.entidade === entidade && h.entidadeId === entidadeId; })
    .sort(function (a, b) { return a.dataHora < b.dataHora ? 1 : -1; })
    .map(plain_);
}
