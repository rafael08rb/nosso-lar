/** Regras de negócio do módulo Imóveis. */

var ImoveisService = {
  criar: function (ctx, p) {
    var data = validate(p.data, rules_().imovel);
    return withLock(function () {
      return withIdempotency(p.requestId, function () {
        return createEntity_(ctx, Repo.imoveis(), 'IMOVEL', 'im', data, 'CADASTRO');
      });
    });
  },

  editar: function (ctx, p) {
    var data = validate(p.data, rules_().imovel, { partial: true });
    return withLock(function () {
      var t = Repo.imoveis();
      var rec = loadForWrite_(t, p.id, p.versao, 'Imóvel');
      return applyChanges_(ctx, t, 'IMOVEL', rec, data, 'EDICAO');
    });
  },

  alterarStatus: function (ctx, p) {
    var data = validate({ status: p.status }, { status: rules_().imovel.status });
    return withLock(function () {
      var t = Repo.imoveis();
      var rec = loadForWrite_(t, p.id, p.versao, 'Imóvel');
      var out = applyChanges_(ctx, t, 'IMOVEL', rec, data, 'ALTERACAO_STATUS');
      if (p.comentario) logHistorico(ctx, 'COMENTARIO', 'IMOVEL', rec.id, '', null, null, String(p.comentario).slice(0, 2000));
      return out;
    });
  },

  favoritar: function (ctx, p) {
    var data = validate({ favorito: p.favorito }, { favorito: { t: 'bool', req: true } });
    return withLock(function () {
      var t = Repo.imoveis();
      var rec = loadForWrite_(t, p.id, p.versao, 'Imóvel');
      return applyChanges_(ctx, t, 'IMOVEL', rec, data, 'ALTERACAO_FAVORITO');
    });
  },

  excluir: function (ctx, p) {
    return withLock(function () {
      var t = Repo.imoveis();
      var rec = loadForWrite_(t, p.id, p.versao, 'Imóvel');
      return softDelete_(ctx, t, 'IMOVEL', rec);
    });
  },

  comentar: function (ctx, p) {
    return withLock(function () { return comment_(ctx, Repo.imoveis(), 'IMOVEL', p.id, p.texto); });
  },

  historico: function (ctx, p) {
    requireString_(p.id, 'id', 64);
    return historicoDe('IMOVEL', p.id);
  },

  listar: function () {
    return Repo.imoveis().all().filter(function (i) { return !i.excluido; }).map(plain_);
  }
};
