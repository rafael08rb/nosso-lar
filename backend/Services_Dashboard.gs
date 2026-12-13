/** Indicadores calculados a partir dos dados persistidos (nunca de cache do cliente). */

var COMPRADOS_ = ['COMPRADO', 'ENTREGUE'];

function totalEstimadoItem_(c) {
  return (Number(c.valorEstimado) || 0) * (Number(c.quantidade) || 1);
}
function round2_(n) { return Math.round(n * 100) / 100; }

function calcDashboardImoveis_(imoveis) {
  var porStatus = {};
  IMOVEL_STATUS.forEach(function (s) { porStatus[s] = 0; });
  imoveis.forEach(function (i) { porStatus[i.status] = (porStatus[i.status] || 0) + 1; });
  var agora = nowIso();
  return {
    total: imoveis.length,
    emAnalise: porStatus.EM_ANALISE,
    favoritos: imoveis.filter(function (i) { return i.favorito; }).length,
    visitasAgendadas: porStatus.VISITA_AGENDADA,
    aprovados: porStatus.APROVADO,
    descartados: porStatus.DESCARTADO,
    porStatus: porStatus,
    listaFavoritos: imoveis.filter(function (i) { return i.favorito && i.status !== 'DESCARTADO'; })
      .slice(0, 6).map(function (i) { return pick(i, ['id', 'nome', 'bairro', 'valor', 'condominio', 'status', 'negocio']); }),
    proximasVisitas: imoveis.filter(function (i) { return i.status === 'VISITA_AGENDADA' && i.dataVisita && i.dataVisita >= agora.slice(0, 10); })
      .sort(function (a, b) { return a.dataVisita < b.dataVisita ? -1 : 1; }).slice(0, 5)
      .map(function (i) { return pick(i, ['id', 'nome', 'bairro', 'dataVisita']); })
  };
}

function calcDashboardCompras_(compras, usuarios) {
  var ativos = compras.filter(function (c) { return c.status !== 'CANCELADO'; });
  var comprados = ativos.filter(function (c) { return COMPRADOS_.indexOf(c.status) >= 0; });
  var porStatus = {};
  COMPRA_STATUS.forEach(function (s) { porStatus[s] = 0; });
  compras.forEach(function (c) { porStatus[c.status] = (porStatus[c.status] || 0) + 1; });

  var estimado = ativos.reduce(function (s, c) { return s + totalEstimadoItem_(c); }, 0);
  var gasto = compras.reduce(function (s, c) { return s + (Number(c.valorPago) || 0); }, 0);
  var estimadoComprados = comprados.reduce(function (s, c) { return s + totalEstimadoItem_(c); }, 0);

  var nomes = {};
  usuarios.forEach(function (u) { nomes[u.id] = u.nome || u.email; });
  nomes[RESPONSAVEL_COMPARTILHADO] = 'Compartilhado';

  var porCategoria = {};
  var porResponsavel = {};
  ativos.forEach(function (c) {
    var cat = c.categoria || 'Outros';
    porCategoria[cat] = porCategoria[cat] || { categoria: cat, itens: 0, estimado: 0, gasto: 0 };
    porCategoria[cat].itens++;
    porCategoria[cat].estimado += totalEstimadoItem_(c);
    porCategoria[cat].gasto += Number(c.valorPago) || 0;

    var r = c.responsavel || RESPONSAVEL_COMPARTILHADO;
    porResponsavel[r] = porResponsavel[r] || { responsavel: r, nome: nomes[r] || 'Usuário removido', itens: 0, comprados: 0, estimado: 0, gasto: 0 };
    porResponsavel[r].itens++;
    if (COMPRADOS_.indexOf(c.status) >= 0) porResponsavel[r].comprados++;
    porResponsavel[r].estimado += totalEstimadoItem_(c);
    porResponsavel[r].gasto += Number(c.valorPago) || 0;
  });
  var mapRound = function (o) {
    return Object.keys(o).map(function (k) {
      var v = o[k]; v.estimado = round2_(v.estimado); v.gasto = round2_(v.gasto); return v;
    });
  };

  var pendentes = ativos.filter(function (c) { return COMPRADOS_.indexOf(c.status) < 0; });
  var prioOrder = { ALTA: 0, MEDIA: 1, BAIXA: 2 };
  return {
    total: ativos.length,
    comprados: comprados.length,
    pendentes: pendentes.length,
    emPesquisa: porStatus.PESQUISANDO,
    planejados: porStatus.PLANEJADO,
    cancelados: porStatus.CANCELADO,
    percentualConclusao: ativos.length ? Math.round((comprados.length / ativos.length) * 1000) / 10 : 0,
    valorEstimado: round2_(estimado),
    valorGasto: round2_(gasto),
    estimadoDosComprados: round2_(estimadoComprados),
    diferencaComprados: round2_(estimadoComprados - gasto), // >0 = economizou
    porStatus: porStatus,
    porCategoria: mapRound(porCategoria).sort(function (a, b) { return b.estimado - a.estimado; }),
    porResponsavel: mapRound(porResponsavel).sort(function (a, b) { return b.itens - a.itens; }),
    proximasCompras: pendentes.filter(function (c) { return c.dataPrevista; })
      .sort(function (a, b) { return a.dataPrevista < b.dataPrevista ? -1 : 1; }).slice(0, 6)
      .map(function (c) { return pick(c, ['id', 'nome', 'categoria', 'dataPrevista', 'valorEstimado', 'quantidade', 'responsavel', 'prioridade', 'status']); }),
    prioritarios: pendentes.filter(function (c) { return c.prioridade === 'ALTA'; })
      .sort(function (a, b) { return (prioOrder[a.prioridade] - prioOrder[b.prioridade]) || ((a.dataPrevista || '9') < (b.dataPrevista || '9') ? -1 : 1); })
      .slice(0, 6)
      .map(function (c) { return pick(c, ['id', 'nome', 'categoria', 'dataPrevista', 'valorEstimado', 'quantidade', 'responsavel', 'status']); })
  };
}

var DashboardService = {
  obter: function () {
    var imoveis = ImoveisService.listar();
    var compras = ComprasService.listar();
    var usuarios = Repo.usuarios().all();
    var orc = Number(getConfigValue_('orcamentoCompras')) || 0;
    var dc = calcDashboardCompras_(compras, usuarios);
    dc.orcamento = orc;
    var atividades = Repo.historico().all()
      .sort(function (a, b) { return a.dataHora < b.dataHora ? 1 : -1; })
      .slice(0, 12).map(plain_);
    // anexa o nome do registro afetado para a timeline
    var nomesReg = {};
    Repo.imoveis().all().forEach(function (i) { nomesReg[i.id] = i.nome; });
    Repo.compras().all().forEach(function (c) { nomesReg[c.id] = c.nome; });
    atividades.forEach(function (a) { a.registroNome = nomesReg[a.entidadeId] || ''; });
    return {
      imoveis: calcDashboardImoveis_(imoveis),
      compras: dc,
      atividades: atividades,
      geradoEm: nowIso()
    };
  }
};

function bootstrap_(ctx) {
  var usuarios = Repo.usuarios().all();
  return {
    user: publicUser_(ctx.user),
    imoveis: ImoveisService.listar(),
    compras: ComprasService.listar(),
    categorias: getCategorias_(),
    // Pessoas: só o necessário para exibir nomes e escolher responsáveis.
    pessoas: usuarios.map(function (u) {
      return { id: u.id, nome: u.nome || u.email, email: u.email, perfil: u.perfil, ativo: u.status === 'ATIVO' };
    }),
    config: getAppConfig_(),
    dataVersion: getDataVersion()
  };
}
