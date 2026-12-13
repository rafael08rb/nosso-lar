/** Regras de negócio do módulo Compras da Casa. */

var PATCH_FIELDS_COMPRA = ['quantidade', 'responsavel', 'prioridade', 'status', 'valorPago', 'dataCompra', 'dataPrevista'];

function validarCompraRefs_(data) {
  if (data.categoria !== undefined && data.categoria !== null) {
    var cats = getCategorias_();
    if (cats.indexOf(data.categoria) < 0) {
      throw new AppError(ERR.VALIDATION, 'Verifique os campos destacados.', { categoria: 'Categoria inexistente.' });
    }
  }
  if (data.responsavel !== undefined && data.responsavel !== null && data.responsavel !== RESPONSAVEL_COMPARTILHADO) {
    var u = Repo.usuarios().findById(data.responsavel);
    if (!u || u.status !== 'ATIVO' || u.perfil === 'VISUALIZADOR') {
      throw new AppError(ERR.VALIDATION, 'Verifique os campos destacados.',
        { responsavel: 'Responsável deve ser um usuário ativo (admin/colaborador) ou Compartilhado.' });
    }
  }
}

/** Preenche a data de compra automaticamente quando o item vira Comprado/Entregue. */
function autoDataCompra_(rec, changes) {
  var st = changes.status || (rec && rec.status);
  var temData = changes.dataCompra || (rec && rec.dataCompra);
  if ((st === 'COMPRADO' || st === 'ENTREGUE') && !temData && changes.dataCompra === undefined) {
    changes.dataCompra = nowIso().slice(0, 10);
  }
  return changes;
}

var ComprasService = {
  criar: function (ctx, p) {
    var data = validate(p.data, rules_().compra);
    return withLock(function () {
      validarCompraRefs_(data);
      autoDataCompra_(null, data);
      return withIdempotency(p.requestId, function () {
        return createEntity_(ctx, Repo.compras(), 'COMPRA', 'cp', data, 'CADASTRO');
      });
    });
  },

  editar: function (ctx, p) {
    var data = validate(p.data, rules_().compra, { partial: true });
    return withLock(function () {
      validarCompraRefs_(data);
      var t = Repo.compras();
      var rec = loadForWrite_(t, p.id, p.versao, 'Item');
      return applyChanges_(ctx, t, 'COMPRA', rec, autoDataCompra_(rec, data), 'EDICAO');
    });
  },

  /** Alteração rápida de um campo (status, responsável, prioridade, quantidade, valor pago...). */
  alterarCampo: function (ctx, p) {
    var campo = requireString_(p.campo, 'campo', 40);
    if (PATCH_FIELDS_COMPRA.indexOf(campo) < 0) throw new AppError(ERR.VALIDATION, 'Campo não pode ser alterado por aqui.');
    var input = {}; input[campo] = p.valor;
    var rules = {}; rules[campo] = rules_().compra[campo];
    var data = validate(input, rules, { partial: true });
    return withLock(function () {
      validarCompraRefs_(data);
      var t = Repo.compras();
      var rec = loadForWrite_(t, p.id, p.versao, 'Item');
      return applyChanges_(ctx, t, 'COMPRA', rec, autoDataCompra_(rec, data), 'EDICAO');
    });
  },

  duplicar: function (ctx, p) {
    return withLock(function () {
      return withIdempotency(p.requestId, function () {
        var t = Repo.compras();
        var orig = t.findById(requireString_(p.id, 'id', 64));
        if (!orig || orig.excluido) throw new AppError(ERR.NOT_FOUND, 'Item não encontrado.');
        var data = pick(orig, Object.keys(rules_().compra));
        data.nome = (orig.nome + ' (cópia)').slice(0, 120);
        data.status = 'NAO_INICIADO';
        data.valorPago = null;
        data.dataCompra = null;
        var rec = createEntity_(ctx, t, 'COMPRA', 'cp', data, 'CADASTRO');
        logHistorico(ctx, 'DUPLICACAO', 'COMPRA', rec.id, '', { origem: orig.id }, null, 'Duplicado de "' + orig.nome + '"');
        return rec;
      });
    });
  },

  excluir: function (ctx, p) {
    return withLock(function () {
      var t = Repo.compras();
      var rec = loadForWrite_(t, p.id, p.versao, 'Item');
      return softDelete_(ctx, t, 'COMPRA', rec);
    });
  },

  comentar: function (ctx, p) {
    return withLock(function () { return comment_(ctx, Repo.compras(), 'COMPRA', p.id, p.texto); });
  },

  historico: function (ctx, p) {
    requireString_(p.id, 'id', 64);
    return historicoDe('COMPRA', p.id);
  },

  listar: function () {
    return Repo.compras().all().filter(function (c) { return !c.excluido; }).map(plain_);
  }
};
