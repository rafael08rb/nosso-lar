/**
 * Validação de entrada. Toda entrada do cliente passa por aqui:
 * só campos declarados são aceitos (campos extras como "perfil", "criadoPor",
 * "versao" ou "id" enviados pelo frontend são descartados).
 */

/** Lazy (ver routes_): as enums vêm de Config.gs. */
var RULES_CACHE_ = null;
function rules_() {
  if (RULES_CACHE_) return RULES_CACHE_;
  RULES_CACHE_ = {
  imovel: {
    nome: { t: 'str', req: true, max: 120 },
    link: { t: 'url' },
    negocio: { t: 'enum', values: IMOVEL_NEGOCIO, def: 'ALUGUEL' },
    valor: { t: 'num', min: 0, max: 100000000 },
    condominio: { t: 'num', min: 0, max: 1000000 },
    iptu: { t: 'num', min: 0, max: 1000000 },
    localizacao: { t: 'str', max: 200 },
    bairro: { t: 'str', max: 80 },
    quartos: { t: 'int', min: 0, max: 50 },
    banheiros: { t: 'int', min: 0, max: 50 },
    vagas: { t: 'int', min: 0, max: 50 },
    area: { t: 'num', min: 0, max: 100000 },
    descricao: { t: 'str', max: 3000 },
    pontosPositivos: { t: 'str', max: 2000 },
    pontosNegativos: { t: 'str', max: 2000 },
    observacoes: { t: 'str', max: 3000 },
    status: { t: 'enum', values: IMOVEL_STATUS, def: 'ENCONTRADO' },
    favorito: { t: 'bool' },
    dataVisita: { t: 'datetime' }
  },
  compra: {
    nome: { t: 'str', req: true, max: 120 },
    categoria: { t: 'str', req: true, max: 40 },
    descricao: { t: 'str', max: 2000 },
    quantidade: { t: 'int', min: 1, max: 1000, def: 1 },
    valorEstimado: { t: 'num', min: 0, max: 10000000 },
    valorPago: { t: 'num', min: 0, max: 10000000 },
    link: { t: 'url' },
    responsavel: { t: 'str', max: 40, def: RESPONSAVEL_COMPARTILHADO },
    prioridade: { t: 'enum', values: PRIORIDADES, def: 'MEDIA' },
    status: { t: 'enum', values: COMPRA_STATUS, def: 'NAO_INICIADO' },
    dataPrevista: { t: 'date' },
    dataCompra: { t: 'date' },
    observacoes: { t: 'str', max: 3000 }
  },
  usuario: {
    nome: { t: 'str', max: 80 },
    email: { t: 'email', req: true },
    perfil: { t: 'enum', values: PERFIS, req: true }
  },
  config: {
    nomeCasa: { t: 'str', max: 60 },
    orcamentoCompras: { t: 'num', min: 0, max: 100000000 },
    orcamentoAluguelMax: { t: 'num', min: 0, max: 100000000 },
    duracaoSessaoHoras: { t: 'num', min: 1, max: 168 },
    intervaloSyncSegundos: { t: 'int', min: 15, max: 600 }
  }
  };
  return RULES_CACHE_;
}

var DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
var DATETIME_RE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})?)?$/;
var EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * @param {Object} input dados do cliente
 * @param {Object} rules regras (RULES.x)
 * @param {Object} opts {partial: bool} — partial: só valida campos presentes (edição/patch)
 */
function validate(input, rules, opts) {
  opts = opts || {};
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new AppError(ERR.VALIDATION, 'Dados inválidos.');
  }
  var out = {};
  var errors = {};
  Object.keys(rules).forEach(function (field) {
    var r = rules[field];
    var present = Object.prototype.hasOwnProperty.call(input, field);
    if (opts.partial && !present) return;
    var v = present ? input[field] : undefined;
    var empty = v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

    if (empty) {
      if (r.req) { errors[field] = 'Obrigatório.'; return; }
      if (r.def !== undefined) out[field] = r.def;
      else out[field] = r.t === 'bool' ? false : null;
      return;
    }
    try {
      out[field] = coerce_(v, r);
    } catch (e) {
      errors[field] = e.message;
    }
  });
  if (Object.keys(errors).length) {
    throw new AppError(ERR.VALIDATION, 'Verifique os campos destacados.', errors);
  }
  return out;
}

function coerce_(v, r) {
  switch (r.t) {
    case 'str':
      var s = String(v).trim();
      if (r.max && s.length > r.max) throw new Error('Máximo de ' + r.max + ' caracteres.');
      return s;
    case 'num':
    case 'int':
      var n = typeof v === 'number' ? v : Number(String(v).replace(/\s/g, '').replace(',', '.'));
      if (!isFinite(n)) throw new Error('Número inválido.');
      if (r.t === 'int' && Math.floor(n) !== n) throw new Error('Use um número inteiro.');
      if (r.min !== undefined && n < r.min) throw new Error('Mínimo: ' + r.min + '.');
      if (r.max !== undefined && n > r.max) throw new Error('Máximo: ' + r.max + '.');
      return r.t === 'num' ? Math.round(n * 100) / 100 : n;
    case 'bool':
      if (v === true || v === 'true') return true;
      if (v === false || v === 'false') return false;
      throw new Error('Valor inválido.');
    case 'enum':
      if (r.values.indexOf(v) < 0) throw new Error('Opção inválida.');
      return v;
    case 'url':
      var u = String(v).trim();
      if (u.length > 2000) throw new Error('Link muito longo.');
      if (!/^https?:\/\/[^\s]+$/i.test(u)) throw new Error('Use um link começando com http:// ou https://');
      return u;
    case 'email':
      var e = normalizeEmail(v);
      if (!EMAIL_RE.test(e) || e.length > 254) throw new Error('E-mail inválido.');
      return e;
    case 'date':
      var d = String(v).trim();
      if (!DATE_RE.test(d) || isNaN(new Date(d + 'T00:00:00Z').getTime())) throw new Error('Data inválida (AAAA-MM-DD).');
      return d;
    case 'datetime':
      var dt = String(v).trim();
      if (!DATETIME_RE.test(dt) || isNaN(new Date(dt).getTime())) throw new Error('Data/hora inválida.');
      return dt;
    default:
      throw new Error('Tipo desconhecido.');
  }
}

function requireString_(v, name, max) {
  if (typeof v !== 'string' || !v.trim()) throw new AppError(ERR.VALIDATION, 'Parâmetro "' + name + '" obrigatório.');
  if (max && v.length > max) throw new AppError(ERR.VALIDATION, 'Parâmetro "' + name + '" inválido.');
  return v.trim();
}

function requireVersion_(v) {
  var n = Number(v);
  if (!isFinite(n) || n < 1 || Math.floor(n) !== n) {
    throw new AppError(ERR.VALIDATION, 'Versão do registro ausente. Recarregue os dados.');
  }
  return n;
}
