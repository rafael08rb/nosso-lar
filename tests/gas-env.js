/**
 * Ambiente Apps Script simulado para testes em Node.
 * Carrega os arquivos .gs REAIS do backend num contexto vm com mocks de
 * SpreadsheetApp, LockService, PropertiesService, CacheService, Utilities,
 * UrlFetchApp e ContentService.
 *
 * O mock do Sheets imita comportamentos que importam para o código:
 *  - setValues remove o apóstrofo inicial (força texto);
 *  - string "=..." sem apóstrofo vira FÓRMULA (marcada) -> detecta injeção;
 *  - string "AAAA-MM-DD" sem apóstrofo vira Date -> detecta conversão indevida.
 */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');

function createSheet(name) {
  const data = []; // linhas (arrays)
  const sheet = {
    _data: data,
    getName: () => name,
    getLastRow() {
      for (let r = data.length - 1; r >= 0; r--) {
        if ((data[r] || []).some((v) => v !== '' && v != null)) return r + 1;
      }
      return 0;
    },
    getLastColumn() {
      let max = 0;
      data.forEach((row) => {
        for (let c = (row || []).length - 1; c >= 0; c--) {
          if (row[c] !== '' && row[c] != null) { max = Math.max(max, c + 1); break; }
        }
      });
      return max;
    },
    getMaxRows: () => Math.max(1000, data.length),
    setFrozenRows() {},
    getRange(r, c, nr = 1, nc = 1) {
      const range = {
        getValues() {
          const out = [];
          for (let i = 0; i < nr; i++) {
            const row = [];
            for (let j = 0; j < nc; j++) {
              const v = (data[r - 1 + i] || [])[c - 1 + j];
              row.push(v === undefined || v === null ? '' : v);
            }
            out.push(row);
          }
          return out;
        },
        setValues(values) {
          if (values.length !== nr || values.some((row) => row.length !== nc)) {
            throw new Error('Dimensões incompatíveis em setValues');
          }
          for (let i = 0; i < nr; i++) {
            data[r - 1 + i] = data[r - 1 + i] || [];
            for (let j = 0; j < nc; j++) data[r - 1 + i][c - 1 + j] = sheetsParse(values[i][j]);
          }
          return range;
        },
        setFontWeight: () => range,
        setBackground: () => range,
        setNumberFormat: () => range
      };
      return range;
    }
  };
  return sheet;
}

function sheetsParse(v) {
  if (typeof v !== 'string') return v;
  if (v.startsWith("'")) return v.slice(1);
  if (v.startsWith('=')) return '#FORMULA_EXECUTADA#' + v;
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return new Date(v);
  if (v === 'TRUE') return true;
  if (v === 'FALSE') return false;
  if (v !== '' && !isNaN(Number(v))) return Number(v);
  return v;
}

function createSpreadsheet() {
  const sheets = new Map();
  return {
    _sheets: sheets,
    getId: () => 'ss_test',
    getUrl: () => 'https://docs.google.com/spreadsheets/d/ss_test',
    getSheetByName: (n) => sheets.get(n) || null,
    insertSheet(n) { const s = createSheet(n); sheets.set(n, s); return s; },
    getSheets: () => [...sheets.values()],
    deleteSheet(s) { sheets.delete(s.getName()); }
  };
}

function toSignedBytes(buf) { return [...buf].map((b) => (b > 127 ? b - 256 : b)); }
function toBuf(x) { return Array.isArray(x) ? Buffer.from(x.map((b) => (b < 0 ? b + 256 : b))) : Buffer.from(String(x), 'utf8'); }

function createEnv(opts = {}) {
  const ss = createSpreadsheet();
  const props = new Map(Object.entries(opts.props || {}));
  const cache = new Map();
  const tokens = new Map(); // idToken -> tokeninfo payload | {httpError}
  const lockState = { busy: false, acquisitions: 0 };
  const logs = [];

  const ctx = {
    console: { log: (...a) => logs.push(a.join(' ')), error: (...a) => logs.push('ERR ' + a.join(' ')), warn: () => {} },
    JSON, Math, Date, Object, Array, String, Number, Boolean, Error, isNaN, isFinite, parseInt, parseFloat, encodeURIComponent, RegExp,
    SpreadsheetApp: {
      getActiveSpreadsheet: () => ss,
      openById: () => ss,
      create: () => ss,
      flush() {}
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => props.set(k, String(v)),
        deleteProperty: (k) => props.delete(k)
      })
    },
    LockService: {
      getScriptLock: () => ({
        tryLock: () => { if (lockState.busy) return false; lockState.acquisitions++; return true; },
        waitLock: () => { if (lockState.busy) throw new Error('lock timeout'); lockState.acquisitions++; },
        releaseLock: () => {}
      })
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => (cache.has(k) ? cache.get(k) : null),
        put: (k, v) => cache.set(k, v)
      })
    },
    Utilities: {
      Charset: { UTF_8: 'UTF-8' },
      DigestAlgorithm: { SHA_256: 'sha256' },
      getUuid: () => crypto.randomUUID(),
      computeHmacSha256Signature: (value, key) =>
        toSignedBytes(crypto.createHmac('sha256', toBuf(key)).update(toBuf(value)).digest()),
      computeDigest: (alg, value) => toSignedBytes(crypto.createHash(alg).update(toBuf(value)).digest()),
      base64EncodeWebSafe: (x) => toBuf(x).toString('base64').replace(/\+/g, '-').replace(/\//g, '_'),
      base64DecodeWebSafe: (s) => toSignedBytes(Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64')),
      newBlob: (bytes) => ({ getDataAsString: () => toBuf(bytes).toString('utf8') })
    },
    UrlFetchApp: {
      fetch(url) {
        const m = /id_token=([^&]+)/.exec(url);
        const tok = m ? decodeURIComponent(m[1]) : '';
        const info = tokens.get(tok);
        if (!info || info.httpError) {
          return { getResponseCode: () => 400, getContentText: () => JSON.stringify({ error: 'invalid_token' }) };
        }
        return { getResponseCode: () => 200, getContentText: () => JSON.stringify(info) };
      }
    },
    ContentService: {
      MimeType: { JSON: 'application/json' },
      createTextOutput: (s) => ({ _content: s, setMimeType() { return this; }, getContent() { return this._content; } })
    }
  };
  vm.createContext(ctx);
  const dir = path.join(__dirname, '..', 'backend');
  // Ordem embaralhada de propósito: o código não pode depender da ordem dos arquivos.
  const files = fs.readdirSync(dir).filter((f) => f.endsWith('.gs')).sort().reverse();
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(dir, f), 'utf8'), ctx, { filename: f });

  const env = {
    ctx, ss, props, cache, tokens, lockState, logs,
    /** Registra um ID token "emitido pelo Google" que o tokeninfo simulado aceitará. */
    googleToken(email, overrides = {}) {
      const tok = 'gtok_' + crypto.randomBytes(8).toString('hex');
      tokens.set(tok, {
        iss: 'https://accounts.google.com',
        aud: props.get('GOOGLE_CLIENT_ID'),
        sub: overrides.sub || 'sub_' + email,
        email,
        email_verified: 'true',
        name: overrides.name || email.split('@')[0],
        exp: String(Math.floor(Date.now() / 1000) + 3600),
        ...overrides
      });
      return tok;
    },
    /** Chamada HTTP completa (doPost -> JSON). */
    call(action, payload, session) {
      const body = JSON.stringify({ action, payload, session });
      const out = ctx.doPost({ postData: { contents: body } });
      return JSON.parse(out.getContent());
    },
    raw(body) { return JSON.parse(ctx.doPost({ postData: { contents: body } }).getContent()); },
    login(email, overrides) {
      const r = env.call('auth.login', { idToken: env.googleToken(email, overrides) });
      if (!r.ok) return r;
      return { ...r, session: r.data.session.token };
    },
    sheetRows(name) {
      const sh = ss.getSheetByName(name);
      return sh ? sh._data : [];
    }
  };
  return env;
}

function setupEnv(adminEmail = 'rafael@gmail.com') {
  const env = createEnv({ props: { GOOGLE_CLIENT_ID: 'client-123.apps.googleusercontent.com', ADMIN_EMAIL: adminEmail } });
  env.ctx.setup();
  return env;
}

module.exports = { createEnv, setupEnv };
