/** Utilitários gerais. */

function AppError(code, message, details) {
  this.name = 'AppError';
  this.code = code;
  this.message = message;
  this.details = details || null;
}
AppError.prototype = Object.create(Error.prototype);
AppError.prototype.constructor = AppError;

var ERR = {
  BAD_REQUEST: 'BAD_REQUEST',
  VALIDATION: 'VALIDATION',
  UNAUTHENTICATED: 'UNAUTHENTICATED',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  NOT_AUTHORIZED: 'NOT_AUTHORIZED',      // e-mail não cadastrado
  ACCOUNT_DISABLED: 'ACCOUNT_DISABLED',  // inativo/revogado
  FORBIDDEN: 'FORBIDDEN',                // perfil sem permissão
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',                  // versão desatualizada
  BUSY: 'BUSY',                          // lock não obtido
  INTERNAL: 'INTERNAL'
};

function nowIso() {
  return new Date().toISOString();
}

function newId(prefix) {
  return (prefix ? prefix + '_' : '') + Utilities.getUuid().replace(/-/g, '').slice(0, 20);
}

function normalizeEmail(email) {
  return String(email == null ? '' : email).trim().toLowerCase();
}

function clone(o) {
  return o == null ? o : JSON.parse(JSON.stringify(o));
}

function pick(obj, keys) {
  var out = {};
  keys.forEach(function (k) { if (obj && Object.prototype.hasOwnProperty.call(obj, k)) out[k] = obj[k]; });
  return out;
}

/** Retorna {campo: {de, para}} apenas para campos que mudaram. */
function diffObjects(before, after, keys) {
  var d = {};
  keys.forEach(function (k) {
    var a = before ? before[k] : undefined;
    var b = after ? after[k] : undefined;
    if (JSON.stringify(a === undefined ? null : a) !== JSON.stringify(b === undefined ? null : b)) {
      d[k] = { de: a === undefined ? null : a, para: b === undefined ? null : b };
    }
  });
  return d;
}

/** Comparação em tempo constante (evita timing attacks na assinatura da sessão). */
function safeEqual(a, b) {
  a = String(a); b = String(b);
  if (a.length !== b.length) return false;
  var r = 0;
  for (var i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

function getProp(key) {
  return PropertiesService.getScriptProperties().getProperty(key);
}
function setProp(key, value) {
  PropertiesService.getScriptProperties().setProperty(key, String(value));
}

function bumpDataVersion() {
  var v = Number(getProp(PROPS.DATA_VERSION) || 0) + 1;
  setProp(PROPS.DATA_VERSION, v);
  return v;
}
function getDataVersion() {
  return Number(getProp(PROPS.DATA_VERSION) || 0);
}

/** Executa fn com lock global de script (serializa escritas). */
function withLock(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(APP.LOCK_TIMEOUT_MS)) {
    throw new AppError(ERR.BUSY, 'O sistema está ocupado com outra alteração. Tente novamente em instantes.');
  }
  try {
    return fn();
  } finally {
    SpreadsheetApp.flush();
    lock.releaseLock();
  }
}

/**
 * Idempotência: se o mesmo requestId já foi processado, devolve o resultado anterior
 * em vez de executar de novo (evita duplicar cadastro em duplo clique / retry de rede).
 */
function withIdempotency(requestId, fn) {
  if (!requestId) return fn();
  var key = 'req:' + String(requestId).slice(0, 80);
  var cache = CacheService.getScriptCache();
  var prev = cache.get(key);
  if (prev) return JSON.parse(prev);
  var result = fn();
  try { cache.put(key, JSON.stringify(result), APP.IDEMPOTENCY_TTL_S); } catch (e) { /* resultado grande: ignora */ }
  return result;
}
