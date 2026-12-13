/**
 * Camada de persistência sobre Google Sheets.
 * - Cada aba tem cabeçalho na linha 1; colunas mapeadas por NOME (não por posição fixa).
 * - Registros identificados pela coluna "id" (nunca pelo número da linha).
 * - Toda a regra de negócio fica nos Services; aqui só leitura/escrita/conversão.
 */

function getSpreadsheet_() {
  var id = getProp(PROPS.SPREADSHEET_ID);
  if (id) return SpreadsheetApp.openById(id);
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) throw new AppError(ERR.INTERNAL, 'Planilha não configurada. Rode setup() no editor do Apps Script.');
  return ss;
}

function toCell_(value, type) {
  if (value === null || value === undefined || value === '') return '';
  switch (type) {
    case 'n': case 'i': return Number(value);
    case 'b': return value ? 'TRUE' : 'FALSE';
    case 'j': return "'" + JSON.stringify(value); // apóstrofo: força texto, evita fórmula
    default:
      // Apóstrofo inicial força o Sheets a guardar TEXTO literal: evita injeção de fórmula
      // (ex.: "=IMPORTXML(...)") e conversão automática de "2027-06-01" em data.
      // O Sheets não inclui o apóstrofo no valor lido.
      return "'" + String(value);
  }
}

function fromCell_(value, type) {
  if (value === '' || value === null || value === undefined) {
    if (type === 'b') return false;
    return null;
  }
  switch (type) {
    case 'n': var n = Number(value); return isNaN(n) ? null : n;
    case 'i': var i = parseInt(value, 10); return isNaN(i) ? null : i;
    case 'b': return value === true || String(value).toUpperCase() === 'TRUE';
    case 'j':
      try { return JSON.parse(String(value).replace(/^'/, '')); } catch (e) { return String(value); }
    default:
      if (value instanceof Date) return value.toISOString();
      return String(value);
  }
}

function Table(name) {
  if (!SCHEMA[name]) throw new Error('Tabela desconhecida: ' + name);
  this.name = name;
  this.schema = SCHEMA[name];
  this.columns = Object.keys(this.schema);
  this._sheet = null;
  this._header = null;
}

Table.prototype.sheet = function () {
  if (!this._sheet) {
    this._sheet = getSpreadsheet_().getSheetByName(this.name);
    if (!this._sheet) throw new AppError(ERR.INTERNAL, 'Aba "' + this.name + '" não existe. Rode setup().');
  }
  return this._sheet;
};

Table.prototype.header = function () {
  if (!this._header) {
    var sh = this.sheet();
    var lastCol = sh.getLastColumn();
    this._header = lastCol ? sh.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
  }
  return this._header;
};

Table.prototype._rowToObj = function (row) {
  var obj = {};
  var header = this.header();
  var schema = this.schema;
  for (var c = 0; c < header.length; c++) {
    var key = header[c];
    if (schema[key]) obj[key] = fromCell_(row[c], schema[key]);
  }
  return obj;
};

Table.prototype._objToRow = function (obj) {
  var header = this.header();
  var schema = this.schema;
  return header.map(function (key) {
    return schema[key] ? toCell_(obj[key], schema[key]) : '';
  });
};

/** Lê todas as linhas como objetos. Retorna [{_row, ...campos}] internamente. */
Table.prototype._readAll = function () {
  var sh = this.sheet();
  var lastRow = sh.getLastRow();
  var header = this.header();
  if (lastRow < 2 || !header.length) return [];
  var values = sh.getRange(2, 1, lastRow - 1, header.length).getValues();
  var out = [];
  for (var r = 0; r < values.length; r++) {
    var o = this._rowToObj(values[r]);
    if (!o.id && this.name !== 'Configuracoes') continue; // linha vazia
    if (this.name === 'Configuracoes' && !o.chave) continue;
    Object.defineProperty(o, '_row', { value: r + 2, enumerable: false });
    out.push(o);
  }
  return out;
};

/**
 * Cache de leitura em 2 níveis:
 *  1) memória da execução (várias leituras da mesma aba numa requisição = 1 leitura);
 *  2) CacheService, chaveado pela versão da aba (TV_<aba>), que muda a cada escrita.
 *     Assim o cache nunca serve dado velho: escrita => versão nova => chave nova.
 * Valores acima de ~90 KB não vão para o CacheService (limite de 100 KB por chave).
 */
var MEMO_ = {};
function resetMemo_() { MEMO_ = {}; }

Table.prototype._version = function () {
  return getProp('TV_' + this.name) || '0';
};
Table.prototype._bumpVersion = function () {
  setProp('TV_' + this.name, Date.now() + '-' + Utilities.getUuid().slice(0, 8));
  delete MEMO_[this.name];
};

Table.prototype._readCached = function () {
  var ver = this._version();
  var memo = MEMO_[this.name];
  if (memo && memo.ver === ver) return memo.rows;
  var key = 'tbl:' + this.name + ':' + ver;
  var rows = null;
  var cache = CacheService.getScriptCache();
  try {
    var hit = cache.get(key);
    if (hit) rows = JSON.parse(hit).map(function (r) {
      var o = r.o; Object.defineProperty(o, '_row', { value: r.n, enumerable: false }); return o;
    });
  } catch (e) { rows = null; }
  if (!rows) {
    rows = this._readAll();
    try {
      var ser = JSON.stringify(rows.map(function (o) { return { n: o._row, o: o }; }));
      if (ser.length < 90000) cache.put(key, ser, 21600);
    } catch (e) { /* cache é opcional */ }
  }
  MEMO_[this.name] = { ver: ver, rows: rows };
  return rows;
};

/** Devolve cópias (quem altera o objeto não contamina o cache). */
Table.prototype.all = function () {
  return this._readCached().map(function (o) {
    var c = JSON.parse(JSON.stringify(o));
    Object.defineProperty(c, '_row', { value: o._row, enumerable: false });
    return c;
  });
};

Table.prototype.findById = function (id) {
  var keyField = this.name === 'Configuracoes' ? 'chave' : 'id';
  var rows = this.all();
  for (var i = 0; i < rows.length; i++) if (rows[i][keyField] === id) return rows[i];
  return null;
};

Table.prototype.insert = function (obj) {
  var sh = this.sheet();
  var row = this._objToRow(obj);
  sh.getRange(sh.getLastRow() + 1, 1, 1, row.length).setValues([row]);
  this._bumpVersion();
  return obj;
};

/** Sobrescreve o registro localizando a linha pelo id NO MOMENTO da escrita. */
Table.prototype.update = function (obj) {
  var keyField = this.name === 'Configuracoes' ? 'chave' : 'id';
  // Localiza a linha lendo a planilha direto (não o cache): a posição física é a verdade.
  var id = obj[keyField];
  var current = this._readAll().filter(function (r) { return r[keyField] === id; })[0];
  if (!current) throw new AppError(ERR.NOT_FOUND, 'Registro não encontrado.');
  var row = this._objToRow(obj);
  this.sheet().getRange(current._row, 1, 1, row.length).setValues([row]);
  this._bumpVersion();
  return obj;
};

/** Remove objetos internos e devolve cópia limpa para o cliente. */
function plain_(o) {
  if (!o) return o;
  var out = {};
  Object.keys(o).forEach(function (k) { out[k] = o[k]; });
  return out;
}

var Repo = {
  usuarios: function () { return new Table('Usuarios'); },
  imoveis: function () { return new Table('Imoveis'); },
  compras: function () { return new Table('Compras'); },
  historico: function () { return new Table('Historico'); },
  auditoria: function () { return new Table('Auditoria'); },
  config: function () { return new Table('Configuracoes'); }
};
