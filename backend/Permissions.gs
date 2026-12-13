/**
 * Matriz de permissões. ÚNICA fonte de verdade: o router consulta esta tabela
 * antes de executar qualquer ação. O frontend recebe a lista só para esconder botões.
 */

var PERMISSOES = {
  // leitura
  'dados.ler':          ['ADMIN', 'COLABORADOR', 'VISUALIZADOR'],
  'historico.ler':      ['ADMIN', 'COLABORADOR', 'VISUALIZADOR'],
  // imóveis
  'imoveis.criar':      ['ADMIN', 'COLABORADOR'],
  'imoveis.editar':     ['ADMIN', 'COLABORADOR'],
  'imoveis.status':     ['ADMIN', 'COLABORADOR'],
  'imoveis.comentar':   ['ADMIN', 'COLABORADOR'],
  'imoveis.excluir':    ['ADMIN'],
  // compras
  'compras.criar':      ['ADMIN', 'COLABORADOR'],
  'compras.editar':     ['ADMIN', 'COLABORADOR'],
  'compras.comentar':   ['ADMIN', 'COLABORADOR'],
  'compras.excluir':    ['ADMIN'],
  'categorias.criar':   ['ADMIN', 'COLABORADOR'],
  // administração
  'usuarios.gerenciar': ['ADMIN'],
  'auditoria.ler':      ['ADMIN'],
  'config.gerenciar':   ['ADMIN']
};

function can_(perfil, permissao) {
  var allowed = PERMISSOES[permissao];
  return !!allowed && allowed.indexOf(perfil) >= 0;
}

function permissionsFor_(perfil) {
  return Object.keys(PERMISSOES).filter(function (p) { return can_(perfil, p); });
}

function require_(ctx, permissao) {
  if (!can_(ctx.user.perfil, permissao)) {
    withLock(function () {
      logAuditoria(ctx, 'ACESSO_NEGADO', 'PERMISSAO', permissao, 'NEGADO', null, null, 'Ação: ' + ctx.action);
    });
    throw new AppError(ERR.FORBIDDEN, 'Seu perfil não tem permissão para esta operação.');
  }
}
