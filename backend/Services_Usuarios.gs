/** Gestão de usuários (somente ADMIN — verificado no router e aqui de novo). */

function adminsAtivos_(usuarios) {
  return usuarios.filter(function (u) { return u.perfil === 'ADMIN' && u.status === 'ATIVO'; });
}

function assertNaoUltimoAdmin_(usuarios, alvo, novoPerfil, novoStatus) {
  var eraAdminAtivo = alvo.perfil === 'ADMIN' && alvo.status === 'ATIVO';
  var continuaAdminAtivo = (novoPerfil || alvo.perfil) === 'ADMIN' && (novoStatus || alvo.status) === 'ATIVO';
  if (eraAdminAtivo && !continuaAdminAtivo && adminsAtivos_(usuarios).length <= 1) {
    throw new AppError(ERR.VALIDATION, 'Não é possível remover, desativar ou rebaixar o último administrador ativo.');
  }
}

function adminUserView_(u, nomes) {
  return {
    id: u.id, nome: u.nome, email: u.email, perfil: u.perfil, status: u.status,
    criadoEm: u.criadoEm, criadoPor: u.criadoPor, criadoPorNome: nomes[u.criadoPor] || u.criadoPor || '',
    autorizadoEm: u.autorizadoEm, autorizadoPor: u.autorizadoPor,
    autorizadoPorNome: nomes[u.autorizadoPor] || u.autorizadoPor || '',
    ultimoAcesso: u.ultimoAcesso, vinculadoGoogle: !!u.googleSub, versao: u.versao
  };
}

var UsuariosService = {
  listar: function (ctx) {
    require_(ctx, 'usuarios.gerenciar');
    var all = Repo.usuarios().all();
    var nomes = {};
    all.forEach(function (u) { nomes[u.id] = u.nome || u.email; });
    nomes.setup = 'Configuração inicial';
    return all.map(function (u) { return adminUserView_(u, nomes); });
  },

  criar: function (ctx, p) {
    require_(ctx, 'usuarios.gerenciar');
    var data = validate(p.data, rules_().usuario);
    return withLock(function () {
      return withIdempotency(p.requestId, function () {
        var t = Repo.usuarios();
        var all = t.all();
        var existente = all.filter(function (u) { return normalizeEmail(u.email) === data.email; })[0];
        var agora = nowIso();
        if (existente) {
          if (existente.status !== 'REVOGADO') {
            throw new AppError(ERR.VALIDATION, 'Este e-mail já está cadastrado. Edite o usuário existente.');
          }
          // Reautorização de um acesso revogado: mantém o mesmo id (histórico continua ligado).
          var before = clone(plain_(existente));
          existente.perfil = data.perfil;
          existente.status = 'ATIVO';
          if (data.nome) existente.nome = data.nome;
          existente.autorizadoEm = agora;
          existente.autorizadoPor = ctx.user.id;
          existente.googleSub = ''; // novo vínculo no próximo login
          existente.sessaoVersao = (existente.sessaoVersao || 0) + 1;
          existente.versao = (existente.versao || 1) + 1;
          existente.atualizadoEm = agora;
          existente.atualizadoPor = ctx.user.id;
          t.update(existente);
          logAuditoria(ctx, 'REAUTORIZACAO_USUARIO', 'USUARIO', existente.id, 'OK',
            pick(before, ['perfil', 'status']), pick(existente, ['perfil', 'status']));
          bumpDataVersion();
          return adminUserView_(existente, {});
        }
        var u = {
          id: newId('u'), nome: data.nome || '', email: data.email, perfil: data.perfil, status: 'ATIVO',
          criadoEm: agora, criadoPor: ctx.user.id, autorizadoEm: agora, autorizadoPor: ctx.user.id,
          ultimoAcesso: '', googleSub: '', sessaoVersao: 0, atualizadoEm: agora, atualizadoPor: ctx.user.id, versao: 1
        };
        t.insert(u);
        logAuditoria(ctx, 'CADASTRO_USUARIO', 'USUARIO', u.id, 'OK', null, pick(u, ['nome', 'email', 'perfil', 'status']));
        bumpDataVersion();
        return adminUserView_(u, {});
      });
    });
  },

  editar: function (ctx, p) {
    require_(ctx, 'usuarios.gerenciar');
    var data = validate(p.data || {}, { nome: rules_().usuario.nome, perfil: rules_().usuario.perfil }, { partial: true });
    return withLock(function () {
      var t = Repo.usuarios();
      var all = t.all();
      var alvo = loadUserForWrite_(t, p.id, p.versao);
      var before = clone(plain_(alvo));
      if (data.perfil && data.perfil !== alvo.perfil) {
        assertNaoUltimoAdmin_(all, alvo, data.perfil, null);
      }
      if (data.nome !== undefined && data.nome !== null) alvo.nome = data.nome;
      if (data.perfil) alvo.perfil = data.perfil;
      var diff = diffObjects(before, alvo, ['nome', 'perfil']);
      if (!Object.keys(diff).length) return adminUserView_(alvo, {});
      alvo.versao = (alvo.versao || 1) + 1;
      alvo.atualizadoEm = nowIso();
      alvo.atualizadoPor = ctx.user.id;
      t.update(alvo);
      if (diff.perfil) logAuditoria(ctx, 'ALTERACAO_PERFIL', 'USUARIO', alvo.id, 'OK', { perfil: diff.perfil.de }, { perfil: diff.perfil.para });
      if (diff.nome) logAuditoria(ctx, 'EDICAO_USUARIO', 'USUARIO', alvo.id, 'OK', { nome: diff.nome.de }, { nome: diff.nome.para });
      bumpDataVersion();
      return adminUserView_(alvo, {});
    });
  },

  /** status: ATIVO (ativar), INATIVO (desativar), REVOGADO (revogar acesso). */
  alterarStatus: function (ctx, p) {
    require_(ctx, 'usuarios.gerenciar');
    var status = validate({ status: p.status }, { status: { t: 'enum', values: USER_STATUS, req: true } }).status;
    return withLock(function () {
      var t = Repo.usuarios();
      var all = t.all();
      var alvo = loadUserForWrite_(t, p.id, p.versao);
      if (alvo.status === status) return adminUserView_(alvo, {});
      if (alvo.id === ctx.user.id) {
        throw new AppError(ERR.VALIDATION, 'Você não pode alterar a situação do seu próprio acesso.');
      }
      assertNaoUltimoAdmin_(all, alvo, null, status);
      var anterior = alvo.status;
      alvo.status = status;
      if (status !== 'ATIVO') alvo.sessaoVersao = (alvo.sessaoVersao || 0) + 1; // derruba sessões abertas
      if (status === 'ATIVO') { alvo.autorizadoEm = nowIso(); alvo.autorizadoPor = ctx.user.id; }
      alvo.versao = (alvo.versao || 1) + 1;
      alvo.atualizadoEm = nowIso();
      alvo.atualizadoPor = ctx.user.id;
      t.update(alvo);
      var op = status === 'ATIVO' ? 'ATIVACAO_USUARIO' : status === 'INATIVO' ? 'DESATIVACAO_USUARIO' : 'REVOGACAO_ACESSO';
      logAuditoria(ctx, op, 'USUARIO', alvo.id, 'OK', { status: anterior }, { status: status });
      bumpDataVersion();
      return adminUserView_(alvo, {});
    });
  },

  /** Lista combinada de Auditoria + Histórico, com filtros. */
  auditoria: function (ctx, p) {
    require_(ctx, 'auditoria.ler');
    p = p || {};
    var fonte = p.fonte || 'TODAS';
    var linhas = [];
    if (fonte === 'TODAS' || fonte === 'AUDITORIA') {
      linhas = linhas.concat(Repo.auditoria().all().map(function (a) { var o = plain_(a); o.fonte = 'AUDITORIA'; return o; }));
    }
    if (fonte === 'TODAS' || fonte === 'HISTORICO') {
      linhas = linhas.concat(Repo.historico().all().map(function (h) { var o = plain_(h); o.fonte = 'HISTORICO'; return o; }));
    }
    var usuario = p.usuario ? normalizeEmail(p.usuario) : '';
    var de = p.de ? String(p.de) : '';
    var ate = p.ate ? String(p.ate) + 'T23:59:59.999Z' : '';
    linhas = linhas.filter(function (l) {
      if (usuario && normalizeEmail(l.usuarioEmail) !== usuario) return false;
      if (p.operacao && l.operacao !== p.operacao) return false;
      if (p.entidade && l.entidade !== p.entidade) return false;
      if (de && l.dataHora < de) return false;
      if (ate && l.dataHora > ate) return false;
      return true;
    });
    linhas.sort(function (a, b) { return a.dataHora < b.dataHora ? 1 : -1; });
    var limite = Math.min(Number(p.limite) || 300, 1000);
    return { total: linhas.length, itens: linhas.slice(0, limite) };
  }
};

function loadUserForWrite_(t, id, versao) {
  requireString_(id, 'id', 64);
  var v = requireVersion_(versao);
  var u = t.findById(id);
  if (!u) throw new AppError(ERR.NOT_FOUND, 'Usuário não encontrado.');
  if ((u.versao || 1) !== v) throw new AppError(ERR.CONFLICT, 'Este usuário foi alterado por outro administrador. Recarregue a lista.');
  return u;
}
