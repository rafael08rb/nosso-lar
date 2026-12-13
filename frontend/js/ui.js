// Componentes e utilitários de interface reutilizáveis.

export const esc = (v) =>
  String(v ?? '').replace(/[&<>"'`]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]));

/** Só aceita http(s): evita javascript: em links vindos do banco. */
export const safeUrl = (u) => (/^https?:\/\//i.test(String(u || '')) ? String(u) : '');

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
export const money = (v) => (v === null || v === undefined || v === '' ? '—' : brl.format(Number(v)));
export const moneyShort = (v) => {
  const n = Number(v) || 0;
  if (Math.abs(n) >= 1e6) return 'R$ ' + (n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 2 }) + ' mi';
  if (Math.abs(n) >= 10000) return 'R$ ' + (n / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) + ' mil';
  return brl.format(n);
};
export const num = (v, suf = '') => (v === null || v === undefined || v === '' ? '—' : Number(v).toLocaleString('pt-BR') + suf);

export function fmtDate(iso) {
  if (!iso) return '—';
  const s = String(iso);
  const d = /^\d{4}-\d{2}-\d{2}$/.test(s) ? new Date(s + 'T12:00:00') : new Date(s);
  return isNaN(d) ? '—' : d.toLocaleDateString('pt-BR');
}
export function fmtDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return isNaN(d) ? '—' : d.toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
export function timeAgo(iso) {
  if (!iso) return '';
  const diff = (Date.now() - new Date(iso).getTime()) / 1000;
  if (diff < 60) return 'agora';
  if (diff < 3600) return `há ${Math.floor(diff / 60)} min`;
  if (diff < 86400) return `há ${Math.floor(diff / 3600)} h`;
  if (diff < 86400 * 7) return `há ${Math.floor(diff / 86400)} d`;
  return fmtDate(iso);
}
export const today = () => new Date().toISOString().slice(0, 10);
export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random());

// ------------------------------------------------------------------ Rótulos
export const L = {
  imovelStatus: {
    ENCONTRADO: 'Encontrado', EM_ANALISE: 'Em análise', INTERESSANTE: 'Interessante', VISITA_AGENDADA: 'Visita agendada',
    VISITADO: 'Visitado', EM_NEGOCIACAO: 'Em negociação', APROVADO: 'Aprovado', DESCARTADO: 'Descartado'
  },
  compraStatus: {
    NAO_INICIADO: 'Não iniciado', PRETENDO_COMPRAR: 'Pretendo comprar', PESQUISANDO: 'Pesquisando preços',
    PLANEJADO: 'Planejado para comprar', COMPRADO: 'Comprado', ENTREGUE: 'Entregue', CANCELADO: 'Cancelado'
  },
  prioridade: { ALTA: 'Alta', MEDIA: 'Média', BAIXA: 'Baixa' },
  negocio: { ALUGUEL: 'Aluguel', COMPRA: 'Compra' },
  perfil: { ADMIN: 'Administrador', COLABORADOR: 'Colaborador', VISUALIZADOR: 'Visualizador' },
  userStatus: { ATIVO: 'Ativo', INATIVO: 'Desativado', REVOGADO: 'Revogado' },
  operacao: {
    CADASTRO: 'Cadastro', EDICAO: 'Edição', ALTERACAO_STATUS: 'Mudança de status', ALTERACAO_RESPONSAVEL: 'Mudança de responsável',
    ALTERACAO_PRIORIDADE: 'Mudança de prioridade', REGISTRO_VALOR_PAGO: 'Valor pago registrado', ALTERACAO_FAVORITO: 'Favorito',
    ALTERACAO_QUANTIDADE: 'Mudança de quantidade', EXCLUSAO: 'Exclusão', COMENTARIO: 'Comentário', DUPLICACAO: 'Duplicação',
    LOGIN: 'Login', LOGIN_NEGADO: 'Login negado', ACESSO_NEGADO: 'Acesso negado', CADASTRO_USUARIO: 'Usuário cadastrado',
    REAUTORIZACAO_USUARIO: 'Acesso reautorizado', EDICAO_USUARIO: 'Usuário editado', ALTERACAO_PERFIL: 'Perfil alterado',
    ATIVACAO_USUARIO: 'Usuário ativado', DESATIVACAO_USUARIO: 'Usuário desativado', REVOGACAO_ACESSO: 'Acesso revogado',
    ALTERACAO_CONFIGURACAO: 'Configuração alterada', CADASTRO_CATEGORIA: 'Categoria criada', ADMIN_INICIAL_CRIADO: 'Admin inicial criado',
    ADMIN_INICIAL_RESTAURADO: 'Admin inicial restaurado', ROTACAO_SEGREDO: 'Sessões invalidadas', EXPORTACAO_DADOS: 'Exportação de dados'
  },
  campo: {
    nome: 'Nome', link: 'Link', negocio: 'Negócio', valor: 'Valor', condominio: 'Condomínio', iptu: 'IPTU', localizacao: 'Localização',
    bairro: 'Bairro', quartos: 'Quartos', banheiros: 'Banheiros', vagas: 'Vagas', area: 'Área', descricao: 'Descrição',
    pontosPositivos: 'Pontos positivos', pontosNegativos: 'Pontos negativos', observacoes: 'Observações', status: 'Status',
    favorito: 'Favorito', dataVisita: 'Data da visita', categoria: 'Categoria', quantidade: 'Quantidade', valorEstimado: 'Valor estimado',
    valorPago: 'Valor pago', responsavel: 'Responsável', prioridade: 'Prioridade', dataPrevista: 'Data prevista', dataCompra: 'Data da compra'
  },
  entidade: { IMOVEL: 'Imóvel', COMPRA: 'Compra', USUARIO: 'Usuário', CONFIG: 'Configuração', SESSAO: 'Sessão', PERMISSAO: 'Permissão' }
};

export const TONE = {
  ENCONTRADO: 'neutral', EM_ANALISE: 'info', INTERESSANTE: 'sage', VISITA_AGENDADA: 'amber', VISITADO: 'info',
  EM_NEGOCIACAO: 'terra', APROVADO: 'ok', DESCARTADO: 'muted',
  NAO_INICIADO: 'neutral', PRETENDO_COMPRAR: 'sage', PESQUISANDO: 'info', PLANEJADO: 'amber', COMPRADO: 'ok', ENTREGUE: 'ok-strong', CANCELADO: 'muted',
  ALTA: 'danger', MEDIA: 'amber', BAIXA: 'neutral',
  ATIVO: 'ok', INATIVO: 'amber', REVOGADO: 'muted', ADMIN: 'terra', COLABORADOR: 'sage', VISUALIZADOR: 'info'
};
export const badge = (key, label) => `<span class="badge tone-${TONE[key] || 'neutral'}">${esc(label ?? key)}</span>`;
export const options = (map, selected, { empty } = {}) =>
  (empty !== undefined ? `<option value="">${esc(empty)}</option>` : '') +
  Object.entries(map).map(([v, l]) => `<option value="${esc(v)}" ${String(selected) === v ? 'selected' : ''}>${esc(l)}</option>`).join('');

// ------------------------------------------------------------------ Ícones (traço, 24px)
const P = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20a1 1 0 0 0 1 1h4v-6h4v6h4a1 1 0 0 0 1-1V9.5"/>',
  dashboard: '<rect x="3" y="3" width="7" height="9" rx="1.5"/><rect x="14" y="3" width="7" height="5" rx="1.5"/><rect x="14" y="12" width="7" height="9" rx="1.5"/><rect x="3" y="16" width="7" height="5" rx="1.5"/>',
  building: '<path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16"/><path d="M16 9h2a2 2 0 0 1 2 2v10"/><path d="M8 7h4M8 11h4M8 15h4M3 21h18"/>',
  cart: '<circle cx="9" cy="20" r="1.5"/><circle cx="18" cy="20" r="1.5"/><path d="M2 3h3l2.7 12.2a2 2 0 0 0 2 1.6h7.6a2 2 0 0 0 2-1.5L21 8H6"/>',
  shield: '<path d="M12 3 4 6v6c0 5 3.4 8.3 8 9 4.6-.7 8-4 8-9V6l-8-3Z"/><path d="m9 12 2 2 4-4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  star: '<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9L12 3Z"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16v4Z"/><path d="m13.5 6.5 4 4"/>',
  trash: '<path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  history: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5M12 7v5l3 2"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  check: '<path d="m5 12 5 5L20 7"/>',
  grid: '<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  compare: '<path d="M8 3v18M16 3v18M3 8h5M16 8h5M3 16h5M16 16h5"/>',
  filter: '<path d="M3 5h18l-7 8v6l-4 2v-8L3 5Z"/>',
  bed: '<path d="M3 18V7M21 18v-5a3 3 0 0 0-3-3H10v5"/><path d="M3 14h18M6.5 11.5a1.5 1.5 0 1 0 0-.01"/>',
  bath: '<path d="M4 12h16v3a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-3Z"/><path d="M6 12V5a2 2 0 0 1 3.5-1.3M7 20l-1 2M17 20l1 2"/>',
  car: '<path d="M5 16V11l2-5h10l2 5v5"/><path d="M3 16h18v3h-3M6 19H3M7 13h.01M17 13h.01"/>',
  area: '<path d="M3 3h18v18H3z"/><path d="M3 9h4M9 3v4M21 15h-4M15 21v-4"/>',
  pin: '<path d="M12 21s7-6.1 7-11.5A7 7 0 0 0 5 9.5C5 14.9 12 21 12 21Z"/><circle cx="12" cy="9.5" r="2.5"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2 20a7 7 0 0 1 14 0M16 4.5a3.5 3.5 0 0 1 0 7M18 14a6 6 0 0 1 4 6"/>',
  logout: '<path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H3"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.9-3.9L3 9"/><path d="M3 4v5h5M4 13a8 8 0 0 0 14.9 3.9L21 15"/><path d="M21 20v-5h-5"/>',
  more: '<circle cx="5" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="19" cy="12" r="1.3"/>',
  money: '<rect x="2" y="6" width="20" height="12" rx="2"/><circle cx="12" cy="12" r="2.5"/><path d="M6 12h.01M18 12h.01"/>',
  alert: '<path d="M12 3 2 20h20L12 3Z"/><path d="M12 10v4M12 17h.01"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z"/>',
  minus: '<path d="M5 12h14"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="m10.7 12.3 9.3-9.3M17 6l3 3M14 9l2 2"/>',
  heart: '<path d="M12 20s-7-4.4-9.2-9A5 5 0 0 1 12 6a5 5 0 0 1 9.2 5c-2.2 4.6-9.2 9-9.2 9Z"/>',
  chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z"/>',
  sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>'
};
export const icon = (name, cls = '') =>
  `<svg class="ic ${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] || ''}</svg>`;

// ------------------------------------------------------------------ Toast
export function toast(message, type = 'ok', ms = 3500) {
  let host = document.getElementById('toasts');
  if (!host) { host = document.createElement('div'); host.id = 'toasts'; host.setAttribute('role', 'status'); document.body.appendChild(host); }
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `${icon(type === 'error' ? 'alert' : type === 'info' ? 'info' : 'check')}<span>${esc(message)}</span>`;
  host.appendChild(el);
  requestAnimationFrame(() => el.classList.add('show'));
  setTimeout(() => { el.classList.remove('show'); setTimeout(() => el.remove(), 300); }, ms);
}

// ------------------------------------------------------------------ Modal
/**
 * Abre um modal. body: HTML string. Retorna {el, close}.
 * onMount(el, close) para ligar eventos.
 */
export function modal({ title, body, size = 'md', onMount, onClose, footer = '' }) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-backdrop';
  wrap.innerHTML = `
    <div class="modal modal-${size}" role="dialog" aria-modal="true" aria-label="${esc(title)}">
      <header class="modal-head"><h2>${esc(title)}</h2>
        <button class="icon-btn" data-close aria-label="Fechar">${icon('x')}</button></header>
      <div class="modal-body">${body}</div>
      ${footer ? `<footer class="modal-foot">${footer}</footer>` : ''}
    </div>`;
  const prevFocus = document.activeElement;
  const close = () => {
    wrap.classList.remove('show');
    document.removeEventListener('keydown', onKey);
    setTimeout(() => wrap.remove(), 180);
    onClose && onClose();
    prevFocus && prevFocus.focus && prevFocus.focus();
  };
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  wrap.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', close));
  document.addEventListener('keydown', onKey);
  document.body.appendChild(wrap);
  requestAnimationFrame(() => wrap.classList.add('show'));
  onMount && onMount(wrap, close);
  const first = wrap.querySelector('input:not([type=hidden]),select,textarea');
  if (first) setTimeout(() => first.focus(), 50);
  return { el: wrap, close };
}

/** Confirmação para operações destrutivas. Resolve true/false. */
export function confirmDialog({ title, message, confirmLabel = 'Confirmar', danger = true }) {
  return new Promise((resolve) => {
    let decided = false;
    modal({
      title, size: 'sm',
      body: `<p class="confirm-msg">${esc(message)}</p>`,
      footer: `<button class="btn btn-ghost" data-close>Cancelar</button>
               <button class="btn ${danger ? 'btn-danger' : 'btn-primary'}" data-ok>${esc(confirmLabel)}</button>`,
      onMount: (el, close) => {
        el.querySelector('[data-ok]').addEventListener('click', () => { decided = true; resolve(true); close(); });
      },
      onClose: () => { if (!decided) resolve(false); }
    });
  });
}

// ------------------------------------------------------------------ Formulários
export function formData(form) {
  const out = {};
  form.querySelectorAll('[name]').forEach((el) => {
    if (el.type === 'checkbox') out[el.name] = el.checked;
    else if (el.type === 'number') out[el.name] = el.value === '' ? null : Number(el.value);
    else out[el.name] = el.value.trim() === '' ? null : el.value.trim();
  });
  return out;
}

/** Validação local (rápida) — o backend valida de novo. */
export function validateForm(form) {
  clearErrors(form);
  const errors = {};
  form.querySelectorAll('[name]').forEach((el) => {
    if (!el.checkValidity()) errors[el.name] = el.validationMessage || 'Valor inválido.';
  });
  if (Object.keys(errors).length) showErrors(form, errors);
  return !Object.keys(errors).length;
}
export function showErrors(form, errors) {
  clearErrors(form);
  let first = null;
  Object.entries(errors || {}).forEach(([name, msg]) => {
    const el = form.querySelector(`[name="${CSS.escape(name)}"]`);
    if (!el) return;
    const field = el.closest('.field') || el.parentElement;
    field.classList.add('has-error');
    const m = document.createElement('small'); m.className = 'field-error'; m.textContent = msg;
    field.appendChild(m);
    first = first || el;
  });
  first && first.focus();
}
export function clearErrors(form) {
  form.querySelectorAll('.has-error').forEach((f) => f.classList.remove('has-error'));
  form.querySelectorAll('.field-error').forEach((m) => m.remove());
}

/** Coloca o botão em estado de carregamento enquanto a promise roda. */
export async function withBusy(btn, fn) {
  if (!btn) return fn();
  if (btn.dataset.busy) return; // evita duplo clique
  btn.dataset.busy = '1';
  btn.disabled = true;
  const html = btn.innerHTML;
  btn.innerHTML = `<span class="spinner"></span>${btn.dataset.busyLabel ? esc(btn.dataset.busyLabel) : ''}`;
  try { return await fn(); } finally {
    btn.disabled = false; btn.innerHTML = html; delete btn.dataset.busy;
  }
}

export const emptyState = (ic, title, text, action = '') => `
  <div class="empty">
    <div class="empty-ic">${icon(ic)}</div>
    <h3>${esc(title)}</h3><p>${esc(text)}</p>${action}
  </div>`;

export const field = (label, input, { full = false, hint = '' } = {}) =>
  `<label class="field ${full ? 'full' : ''}"><span class="field-label">${esc(label)}</span>${input}${hint ? `<small class="hint">${esc(hint)}</small>` : ''}</label>`;

export const debounce = (fn, ms = 200) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };

/** Barras horizontais simples (sem bibliotecas). rows: [{label, value, sub}] */
export function barChart(rows, { format = money, tone = 'terra' } = {}) {
  if (!rows.length) return '<p class="muted small">Sem dados ainda.</p>';
  const max = Math.max(...rows.map((r) => r.value), 1);
  return `<div class="bars">${rows.map((r) => `
    <div class="bar-row">
      <div class="bar-label"><span>${esc(r.label)}</span><strong>${esc(format(r.value))}</strong></div>
      <div class="bar-track"><div class="bar-fill tone-bg-${r.tone || tone}" style="width:${Math.max(2, (r.value / max) * 100)}%"></div>
      ${r.value2 !== undefined ? `<div class="bar-fill2" style="width:${Math.max(0, (r.value2 / max) * 100)}%"></div>` : ''}</div>
      ${r.sub ? `<small class="muted">${esc(r.sub)}</small>` : ''}
    </div>`).join('')}</div>`;
}

export function donut(pct, label) {
  const p = Math.max(0, Math.min(100, Number(pct) || 0));
  return `<div class="donut" style="--p:${p}"><div class="donut-hole"><strong>${p.toLocaleString('pt-BR')}%</strong><small>${esc(label)}</small></div></div>`;
}

// ------------------------------------------------------------------ Tela de carregamento
/** Casal de mãos dadas caminhando pela estrada até a casa (SVG + animação CSS, sem bibliotecas). */
export function loadingScene(text = 'Chegando em casa…') {
  return `
  <div class="arrive" role="status" aria-live="polite">
    <svg class="arrive-art" viewBox="0 0 400 300" aria-hidden="true">
      <defs><linearGradient id="arr-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#F6E3D8"/><stop offset="1" stop-color="#FBF7F2"/></linearGradient>
      <clipPath id="arr-clip"><rect width="400" height="300" rx="24"/></clipPath></defs>
      <g clip-path="url(#arr-clip)">
        <rect width="400" height="300" fill="url(#arr-sky)"/>
        <circle class="arr-sun" cx="300" cy="70" r="26" fill="#F2C9A5"/>
        <path class="arr-hills-back" d="M-20 150 Q80 120 160 140 T320 135 T420 140 V300 H-20Z" fill="#C9D8C5"/>
        <path d="M0 175 Q100 150 200 165 T400 160 V300 H0Z" fill="#A9BFA6"/>
        <path d="M188 150 L212 150 L330 300 L70 300 Z" fill="#E8D9C7"/>
        <path class="arr-lane" d="M200 300 L200 152" stroke="#FBF7F2" stroke-width="3" stroke-linecap="round" stroke-dasharray="14 16" fill="none"/>
        <g class="arr-house"><g transform="translate(200 146)">
          <path d="M-22 0 V-22 L0 -40 L22 -22 V0 Z" fill="#FBF7F2" stroke="#9E4E2F" stroke-width="2.5" stroke-linejoin="round"/>
          <path d="M-27 -20 L0 -44 L27 -20" fill="none" stroke="#C0643F" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>
          <rect x="-6" y="-14" width="12" height="14" rx="2" fill="#C0643F"/>
          <rect class="arr-window" x="9" y="-18" width="7" height="7" rx="1" fill="#F2C9A5"/>
        </g></g>
        <g class="arr-couple"><g transform="translate(200 250)">
          <rect class="arr-leg l1" x="-27" y="-13" width="7" height="26" rx="3.5" fill="#5A4E47"/>
          <rect class="arr-leg l2" x="-16" y="-13" width="7" height="26" rx="3.5" fill="#5A4E47"/>
          <rect class="arr-leg l2" x="11" y="-7" width="6" height="20" rx="3" fill="#E9C3A6"/>
          <rect class="arr-leg l1" x="20" y="-7" width="6" height="20" rx="3" fill="#E9C3A6"/>
          <path d="M-30 -40 Q-30 -55 -18 -55 Q-6 -55 -6 -40 L-7 -12 H-29 Z" fill="#6F8F72"/>
          <circle cx="-18" cy="-64" r="10" fill="#7a5640"/>
          <path d="M6 -40 Q6 -55 18 -55 Q30 -55 30 -40 L34 -6 H2 Z" fill="#C0643F"/>
          <circle cx="18" cy="-64" r="10" fill="#4a3428"/>
          <path d="M8 -64 Q8 -44 12 -40 M28 -64 Q28 -44 24 -40" stroke="#4a3428" stroke-width="6" stroke-linecap="round" fill="none"/>
          <path d="M-7 -40 Q0 -26 6 -40" fill="none" stroke="#E9C3A6" stroke-width="5" stroke-linecap="round"/>
          <path class="arr-heart" d="M0 -48 C-4 -54 -10 -48 0 -42 C10 -48 4 -54 0 -48Z" fill="#C0643F"/>
        </g></g>
      </g>
    </svg>
    <p class="arrive-text">${esc(text)}</p>
  </div>`;
}
