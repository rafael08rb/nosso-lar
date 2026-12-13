// Inicialização, login com Google, layout e roteamento.
import { CONFIG } from './config.js';
import { call, session, store, setAuthLostHandler, startSync, stopSync, syncNow, syncState } from './api.js';
import { esc, icon, toast, L, timeAgo } from './ui.js';
import * as Dashboard from './views/dashboard.js';
import * as Imoveis from './views/imoveis.js';
import * as Compras from './views/compras.js';
import * as Admin from './views/admin.js';

const ROUTES = {
  dashboard: { title: 'Visão geral', icon: 'dashboard', view: Dashboard },
  imoveis: { title: 'Imóveis', icon: 'building', view: Imoveis },
  compras: { title: 'Compras da casa', icon: 'cart', view: Compras },
  admin: { title: 'Administração', icon: 'shield', view: Admin, perm: 'usuarios.gerenciar' }
};

const app = document.getElementById('app');
let current = null; // {name, instance}
let unsub = null;

// ------------------------------------------------------------------ Login
function renderLogin(message = '', type = 'error') {
  stopSync();
  unsub && unsub(); unsub = null; current = null;
  app.innerHTML = `
    <main class="login">
      <section class="login-card">
        <div class="brand-mark">${icon('home')}</div>
        <h1 class="brand">Nosso Lar</h1>
        <p class="login-sub">O planejamento da nossa casa nova, juntos: imóveis, compras, responsabilidades e gastos num lugar só.</p>
        <div id="gbtn" class="gbtn"><span class="spinner dark"></span></div>
        <div id="login-msg" class="login-msg ${message ? 'show ' + type : ''}" role="alert">${esc(message)}</div>
        <p class="login-foot">${icon('shield')} Acesso apenas para contas Google autorizadas pelo administrador.</p>
      </section>
      <div class="login-art" aria-hidden="true">
        <div class="house-art">${icon('home')}</div>
      </div>
    </main>`;
  initGoogleButton();
}

function showLoginMessage(msg, type = 'error') {
  const el = document.getElementById('login-msg');
  if (!el) return renderLogin(msg, type);
  el.className = `login-msg show ${type}`;
  el.textContent = msg;
}

function whenGoogleReady(cb, tries = 0) {
  if (window.google?.accounts?.id) return cb();
  if (tries > 100) {
    const box = document.getElementById('gbtn');
    if (box) box.innerHTML = '';
    return showLoginMessage('Não foi possível carregar o login do Google. Verifique sua conexão ou bloqueadores de anúncio e recarregue a página.');
  }
  setTimeout(() => whenGoogleReady(cb, tries + 1), 100);
}

function initGoogleButton() {
  whenGoogleReady(() => {
    const box = document.getElementById('gbtn');
    if (!box) return;
    box.innerHTML = '';
    google.accounts.id.initialize({
      client_id: CONFIG.GOOGLE_CLIENT_ID,
      callback: onGoogleCredential,
      auto_select: true,
      cancel_on_tap_outside: true,
      itp_support: true
    });
    google.accounts.id.renderButton(box, { theme: 'outline', size: 'large', shape: 'pill', text: 'signin_with', locale: 'pt-BR', width: 280 });
    google.accounts.id.prompt();
  });
}

async function onGoogleCredential(resp) {
  const box = document.getElementById('gbtn');
  if (box) box.classList.add('loading');
  showLoginMessage('Verificando seu acesso…', 'info');
  try {
    // O ID token vai só para o nosso backend, que o valida com o Google; não é guardado.
    const data = await call('auth.login', { idToken: resp.credential });
    session.set(data.session);
    store.picture = data.picture || '';
    await enterApp();
  } catch (e) {
    if (box) box.classList.remove('loading');
    showLoginMessage(e.message);
  }
}

setAuthLostHandler((err) => {
  renderLogin(err.message || 'Sua sessão terminou. Entre novamente.', 'info');
});

function logout() {
  session.clear();
  if (window.google?.accounts?.id) google.accounts.id.disableAutoSelect();
  renderLogin('Você saiu do Nosso Lar.', 'info');
}

// ------------------------------------------------------------------ Shell
async function enterApp() {
  app.innerHTML = `<div class="boot"><span class="spinner dark big"></span><p>Carregando a casa…</p></div>`;
  try {
    await store.load();
  } catch (e) {
    if (!session.get()) return; // handler de auth já levou ao login
    app.innerHTML = `<div class="boot"><p>${esc(e.message)}</p><button class="btn btn-primary" id="retry">Tentar de novo</button></div>`;
    document.getElementById('retry').onclick = enterApp;
    return;
  }
  renderShell();
  startSync();
  route();
}

function renderShell() {
  const u = store.user;
  const nav = Object.entries(ROUTES)
    .filter(([, r]) => !r.perm || store.can(r.perm))
    .map(([k, r]) => `<a href="#/${k}" class="nav-item" data-route="${k}">${icon(r.icon)}<span>${esc(r.title)}</span></a>`).join('');
  const initials = (u.nome || u.email).split(/\s+/).map((p) => p[0]).slice(0, 2).join('').toUpperCase();
  app.innerHTML = `
    <div class="shell">
      <aside class="sidebar">
        <a class="side-brand" href="#/dashboard">${icon('home')}<span>${esc(store.config.nomeCasa || 'Nosso Lar')}</span></a>
        <nav class="nav">${nav}</nav>
        <div class="side-foot">
          <div class="me">
            <div class="avatar">${store.picture ? `<img src="${esc(store.picture)}" alt="" referrerpolicy="no-referrer">` : esc(initials)}</div>
            <div class="me-info"><strong>${esc(u.nome || u.email)}</strong><small>${esc(L.perfil[u.perfil])}</small></div>
          </div>
          <button class="icon-btn" id="logout" title="Sair" aria-label="Sair">${icon('logout')}</button>
        </div>
      </aside>
      <div class="main">
        <header class="topbar">
          <div class="topbar-title"><h1 id="page-title"></h1><p id="page-sub" class="muted"></p></div>
          <div class="topbar-actions">
            <button class="sync" id="sync" title="Sincronizar agora">${icon('refresh')}<span id="sync-label">Sincronizado</span></button>
            <button class="icon-btn only-mobile" id="logout-m" aria-label="Sair">${icon('logout')}</button>
          </div>
        </header>
        ${u.perfil === 'VISUALIZADOR' ? `<div class="banner">${icon('info')} Você está no modo <strong>visualização</strong>: pode consultar tudo, mas não alterar.</div>` : ''}
        <main id="view" class="view" tabindex="-1"></main>
      </div>
      <nav class="bottom-nav">${nav}</nav>
    </div>`;
  document.getElementById('logout').onclick = logout;
  document.getElementById('logout-m').onclick = logout;
  document.getElementById('sync').onclick = () => syncNow({ force: true });
  addEventListener('sync', renderSync);
  unsub && unsub();
  unsub = store.subscribe(() => { current?.instance?.update?.(); });
}

function renderSync() {
  const el = document.getElementById('sync');
  const lb = document.getElementById('sync-label');
  if (!el || !lb) return;
  el.classList.toggle('spinning', syncState.status === 'syncing');
  el.classList.toggle('err', syncState.status === 'error');
  lb.textContent = syncState.status === 'syncing' ? 'Sincronizando…'
    : syncState.status === 'error' ? 'Sem conexão' : 'Atualizado ' + timeAgo(syncState.last?.toISOString());
}
setInterval(renderSync, 30000);

function route() {
  if (!store.loaded) return;
  let name = (location.hash.replace(/^#\/?/, '').split('?')[0]) || 'dashboard';
  let r = ROUTES[name];
  if (!r || (r.perm && !store.can(r.perm))) {
    if (r && r.perm) toast('Área restrita a administradores.', 'error');
    name = 'dashboard'; r = ROUTES.dashboard;
    history.replaceState(null, '', '#/dashboard');
  }
  document.querySelectorAll('[data-route]').forEach((a) => a.classList.toggle('active', a.dataset.route === name));
  document.getElementById('page-title').textContent = r.title;
  document.getElementById('page-sub').textContent = '';
  current?.instance?.destroy?.();
  // Elemento novo a cada navegação: descarta listeners da view anterior.
  const old = document.getElementById('view');
  const root = old.cloneNode(false);
  old.replaceWith(root);
  current = { name, instance: r.view.mount(root, { setSubtitle: (t) => { document.getElementById('page-sub').textContent = t; } }) };
  root.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
addEventListener('hashchange', route);

// ------------------------------------------------------------------ Boot
if (CONFIG.GOOGLE_CLIENT_ID.startsWith('COLE_AQUI')) {
  app.innerHTML = `<div class="boot"><h2>Configuração pendente</h2><p>Preencha <code>js/config.js</code> com a URL da API e o Client ID do Google. Veja docs/PUBLICACAO.md.</p></div>`;
} else if (session.get()) {
  enterApp();
} else {
  renderLogin();
}
