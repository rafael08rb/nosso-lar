// Cliente da API (Apps Script) + estado compartilhado + sincronização periódica.
import { CONFIG } from './config.js';

const SESSION_KEY = 'nossolar.session';

export class ApiError extends Error {
  constructor(code, message, details) { super(message); this.code = code; this.details = details; }
}

// ------------------------------------------------------------------ Sessão
// Guarda apenas o token de sessão do Nosso Lar (assinado pelo backend, expira).
// Nenhum dado da casa fica no navegador: tudo vem do backend.
export const session = {
  get() {
    try {
      const s = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
      if (!s || !s.token || new Date(s.expiresAt) <= new Date()) return null;
      return s;
    } catch { return null; }
  },
  set(s) { localStorage.setItem(SESSION_KEY, JSON.stringify({ token: s.token, expiresAt: s.expiresAt })); },
  clear() { localStorage.removeItem(SESSION_KEY); }
};

const AUTH_ERRORS = ['UNAUTHENTICATED', 'SESSION_EXPIRED', 'ACCOUNT_DISABLED'];
let onAuthLost = () => {};
export const setAuthLostHandler = (fn) => { onAuthLost = fn; };

export async function call(action, payload = {}, { retries = 1 } = {}) {
  const s = session.get();
  let res;
  try {
    res = await fetch(CONFIG.API_URL, {
      method: 'POST',
      // text/plain = "simple request": sem preflight CORS (Apps Script não responde OPTIONS)
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action, payload, session: action === 'auth.login' ? undefined : s?.token }),
      redirect: 'follow'
    });
  } catch (e) {
    if (retries > 0) { await new Promise((r) => setTimeout(r, 800)); return call(action, payload, { retries: retries - 1 }); }
    throw new ApiError('NETWORK', 'Sem conexão com o servidor. Verifique sua internet.');
  }
  let body;
  try { body = await res.json(); } catch { throw new ApiError('INTERNAL', 'Resposta inesperada do servidor.'); }
  if (!body.ok) {
    const err = new ApiError(body.error?.code || 'INTERNAL', body.error?.message || 'Erro desconhecido.', body.error?.details);
    if (AUTH_ERRORS.includes(err.code) && action !== 'auth.login') { session.clear(); onAuthLost(err); }
    throw err;
  }
  return body.data;
}

// ------------------------------------------------------------------ Estado
export const store = {
  user: null,
  imoveis: [],
  compras: [],
  categorias: [],
  pessoas: [],
  config: {},
  dataVersion: 0,
  listeners: new Set(),
  loaded: false,

  async load() {
    const d = await call('dados.carregar');
    Object.assign(this, {
      user: d.user, imoveis: d.imoveis, compras: d.compras, categorias: d.categorias,
      pessoas: d.pessoas, config: d.config, dataVersion: d.dataVersion, loaded: true
    });
    this.emit();
    return d;
  },
  emit() { this.listeners.forEach((fn) => fn(this)); },
  subscribe(fn) { this.listeners.add(fn); return () => this.listeners.delete(fn); },
  can(perm) { return !!this.user && this.user.permissoes.includes(perm); },

  pessoa(id) { return this.pessoas.find((p) => p.id === id); },
  nomePessoa(id) {
    if (!id) return '—';
    if (id === 'COMPARTILHADO') return 'Compartilhado';
    const p = this.pessoa(id);
    if (!p) return 'Usuário removido';
    return id === this.user?.id ? `Eu (${p.nome.split(' ')[0]})` : p.nome;
  },
  /** Opções de responsável: eu, a outra pessoa (admin/colab ativos) e compartilhado. */
  responsaveis() {
    const list = this.pessoas.filter((p) => p.ativo && p.perfil !== 'VISUALIZADOR')
      .sort((a, b) => (a.id === this.user?.id ? -1 : b.id === this.user?.id ? 1 : a.nome.localeCompare(b.nome)));
    const map = {};
    list.forEach((p) => { map[p.id] = this.nomePessoa(p.id); });
    map.COMPARTILHADO = 'Compartilhado';
    return map;
  },
  upsert(kind, rec) {
    const arr = this[kind];
    const i = arr.findIndex((x) => x.id === rec.id);
    if (rec.excluido) { if (i >= 0) arr.splice(i, 1); }
    else if (i >= 0) arr[i] = rec; else arr.unshift(rec);
    this.emit();
  }
};

// ------------------------------------------------------------------ Sincronização
let syncTimer = null;
let syncing = false;
export const syncState = { last: null, status: 'idle' };

export async function syncNow({ force = false } = {}) {
  if (syncing || !session.get()) return;
  syncing = true;
  syncState.status = 'syncing'; dispatchEvent(new Event('sync'));
  try {
    const { dataVersion } = await call('dados.versao');
    if (force || dataVersion !== store.dataVersion) await store.load();
    syncState.status = 'ok';
  } catch (e) {
    syncState.status = 'error';
  } finally {
    syncState.last = new Date();
    syncing = false;
    dispatchEvent(new Event('sync'));
  }
}

export function startSync() {
  stopSync();
  const every = Math.max(15, Number(store.config.intervaloSyncSegundos) || 30) * 1000;
  syncTimer = setInterval(() => { if (document.visibilityState === 'visible') syncNow(); }, every);
  document.addEventListener('visibilitychange', onVisible);
}
export function stopSync() {
  clearInterval(syncTimer);
  document.removeEventListener('visibilitychange', onVisible);
}
function onVisible() { if (document.visibilityState === 'visible') syncNow(); }
