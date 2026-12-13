/**
 * Exportação completa (backup e migração). Formato estável e independente do Sheets:
 * { formato: 'nosso-lar-export', versaoSchema, exportadoEm, tabelas: { Usuarios: [...], Imoveis: [...], ... } }
 * Campos sensíveis de sessão (googleSub, sessaoVersao) são mantidos porque são necessários
 * para migrar sem forçar novo vínculo; o arquivo deve ser tratado como confidencial.
 */
function exportarDados_(ctx) {
  if (ctx && ctx.user) {
    withLock(function () { logAuditoria(ctx, 'EXPORTACAO_DADOS', 'CONFIG', 'export', 'OK'); });
  }
  var out = { formato: 'nosso-lar-export', versaoSchema: APP.SCHEMA_VERSION, exportadoEm: nowIso(), tabelas: {} };
  Object.keys(SCHEMA).forEach(function (name) {
    out.tabelas[name] = new Table(name).all().map(plain_);
  });
  return out;
}

/** Para rodar no editor: grava o JSON nos logs de execução (alternativa ao botão do painel). */
function exportarDadosNoLog() {
  console.log(JSON.stringify(exportarDados_(null)));
}
