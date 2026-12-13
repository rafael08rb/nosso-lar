/**
 * Nosso Lar — constantes e enumerações do domínio.
 * Valores de configuração sensíveis (CLIENT_ID, ADMIN_EMAIL, SESSION_SECRET)
 * ficam em Script Properties, nunca no código.
 */

var APP = {
  NAME: 'Nosso Lar',
  SCHEMA_VERSION: 1,
  SESSION_HOURS_DEFAULT: 12,
  LOCK_TIMEOUT_MS: 20000,
  IDEMPOTENCY_TTL_S: 21600, // 6h
  GOOGLE_ISSUERS: ['accounts.google.com', 'https://accounts.google.com'],
  TOKENINFO_URL: 'https://oauth2.googleapis.com/tokeninfo?id_token='
};

var PROPS = {
  CLIENT_ID: 'GOOGLE_CLIENT_ID',
  ADMIN_EMAIL: 'ADMIN_EMAIL',
  SESSION_SECRET: 'SESSION_SECRET',
  SPREADSHEET_ID: 'SPREADSHEET_ID',
  DATA_VERSION: 'DATA_VERSION'
};

var PERFIS = ['ADMIN', 'COLABORADOR', 'VISUALIZADOR'];
var USER_STATUS = ['ATIVO', 'INATIVO', 'REVOGADO'];

var IMOVEL_STATUS = [
  'ENCONTRADO', 'EM_ANALISE', 'INTERESSANTE', 'VISITA_AGENDADA',
  'VISITADO', 'EM_NEGOCIACAO', 'APROVADO', 'DESCARTADO'
];
var IMOVEL_NEGOCIO = ['ALUGUEL', 'COMPRA'];

var COMPRA_STATUS = [
  'NAO_INICIADO', 'PRETENDO_COMPRAR', 'PESQUISANDO', 'PLANEJADO',
  'COMPRADO', 'ENTREGUE', 'CANCELADO'
];
var PRIORIDADES = ['ALTA', 'MEDIA', 'BAIXA'];
var RESPONSAVEL_COMPARTILHADO = 'COMPARTILHADO';

var CATEGORIAS_INICIAIS = [
  'Cozinha', 'Eletrodomésticos', 'Quarto', 'Sala', 'Banheiro', 'Lavanderia',
  'Móveis', 'Organização', 'Limpeza', 'Decoração', 'Eletrônicos', 'Outros'
];

/** Configurações editáveis pelo admin (aba Configuracoes). */
var CONFIG_DEFAULTS = {
  nomeCasa: 'Nosso Lar',
  orcamentoCompras: 0,
  orcamentoAluguelMax: 0,
  duracaoSessaoHoras: APP.SESSION_HOURS_DEFAULT,
  intervaloSyncSegundos: 30
};

/**
 * Esquema das abas. A ordem das colunas é a ordem física no Sheets.
 * Novas colunas devem ser adicionadas AO FINAL (migrate() acrescenta sem mexer nos dados).
 * type: s=texto, n=número, i=inteiro, b=booleano, j=JSON
 */
var SCHEMA = {
  Usuarios: {
    id: 's', nome: 's', email: 's', perfil: 's', status: 's',
    criadoEm: 's', criadoPor: 's', autorizadoEm: 's', autorizadoPor: 's',
    ultimoAcesso: 's', googleSub: 's', sessaoVersao: 'i',
    atualizadoEm: 's', atualizadoPor: 's', versao: 'i'
  },
  Imoveis: {
    id: 's', nome: 's', link: 's', negocio: 's', valor: 'n', condominio: 'n',
    iptu: 'n', localizacao: 's', bairro: 's', quartos: 'i', banheiros: 'i',
    vagas: 'i', area: 'n', descricao: 's', pontosPositivos: 's',
    pontosNegativos: 's', observacoes: 's', status: 's', favorito: 'b',
    dataVisita: 's', criadoPor: 's', criadoEm: 's', atualizadoPor: 's',
    atualizadoEm: 's', versao: 'i', excluido: 'b'
  },
  Compras: {
    id: 's', nome: 's', categoria: 's', descricao: 's', quantidade: 'i',
    valorEstimado: 'n', valorPago: 'n', link: 's', responsavel: 's',
    prioridade: 's', status: 's', dataPrevista: 's', dataCompra: 's',
    observacoes: 's', criadoPor: 's', criadoEm: 's', atualizadoPor: 's',
    atualizadoEm: 's', versao: 'i', excluido: 'b'
  },
  Historico: {
    id: 's', dataHora: 's', operacao: 's', entidade: 's', entidadeId: 's',
    usuarioId: 's', usuarioNome: 's', usuarioEmail: 's', campo: 's',
    valorAnterior: 'j', valorNovo: 'j', comentario: 's'
  },
  Auditoria: {
    id: 's', dataHora: 's', operacao: 's', entidade: 's', entidadeId: 's',
    usuarioId: 's', usuarioNome: 's', usuarioEmail: 's', resultado: 's',
    valorAnterior: 'j', valorNovo: 'j', detalhe: 's'
  },
  Configuracoes: {
    chave: 's', valor: 'j', atualizadoPor: 's', atualizadoEm: 's'
  }
};
