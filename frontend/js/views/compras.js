// Módulo Compras da Casa: lista, filtros, visualizações rápidas, ações rápidas, histórico e indicadores.
import { call, store } from '../api.js';
import {
  esc, icon, money, moneyShort, fmtDate, fmtDateTime, L, badge, options, modal, confirmDialog, toast, field,
  formData, validateForm, withBusy, emptyState, debounce, safeUrl, uid, barChart, donut, today
} from '../ui.js';
import { handleError, historyHtml, commentBox, hashParams, clearHashParams } from './common.js';

const COMPRADOS = ['COMPRADO', 'ENTREGUE'];
const QUICK = {
  todos: { label: 'Todos', fn: () => true },
  pendentes: { label: 'Pendentes', fn: (c) => !COMPRADOS.includes(c.status) && c.status !== 'CANCELADO' },
  pesquisa: { label: 'Em pesquisa', fn: (c) => c.status === 'PESQUISANDO' },
  planejados: { label: 'Planejados', fn: (c) => c.status === 'PLANEJADO' },
  comprados: { label: 'Comprados', fn: (c) => c.status === 'COMPRADO' },
  entregues: { label: 'Entregues', fn: (c) => c.status === 'ENTREGUE' }
};
const PRIO = { ALTA: 0, MEDIA: 1, BAIXA: 2 };

const state = {
  q: '', quick: 'todos', group: 'nenhum', categoria: '', responsavel: '', status: '', prioridade: '',
  valorMin: '', valorMax: '', sort: 'prioridade', showFilters: false, showStats: true
};
const totalEst = (c) => (Number(c.valorEstimado) || 0) * (Number(c.quantidade) || 1);

export function mount(root, { setSubtitle }) {
  const canCreate = store.can('compras.criar');
  root.innerHTML = `
    <section id="cp-stats" class="cp-stats"></section>
    <div class="toolbar">
      <div class="search">${icon('search')}<input type="search" id="cp-q" placeholder="Buscar item" value="${esc(state.q)}" aria-label="Buscar itens"></div>
      <button class="btn btn-ghost ${state.showFilters ? 'active' : ''}" id="cp-filters-btn">${icon('filter')} Filtros <span class="count" id="cp-fcount"></span></button>
      <label class="inline-select">Agrupar
        <select id="cp-group">${options({ nenhum: 'Sem grupo', responsavel: 'Por responsável', categoria: 'Por categoria' }, state.group)}</select></label>
      <label class="inline-select">Ordenar
        <select id="cp-sort">${options({ prioridade: 'Prioridade', nome: 'Nome', valorEstimado: 'Valor estimado', valorPago: 'Valor pago', dataPrevista: 'Data prevista', responsavel: 'Responsável' }, state.sort)}</select></label>
      ${canCreate ? `<button class="btn btn-primary" id="cp-new">${icon('plus')} Novo item</button>` : ''}
    </div>
    <div class="chips" id="cp-quick" role="tablist"></div>
    <div class="filters ${state.showFilters ? 'show' : ''}" id="cp-filters"></div>
    <div id="cp-list"></div>`;
  const $ = (s) => root.querySelector(s);

  const loadStats = async () => {
    try {
      const d = await call('dashboard.obter');
      renderStats($('#cp-stats'), d.compras);
    } catch (e) { $('#cp-stats').innerHTML = ''; }
  };

  const renderFilters = () => {
    const cats = {}; store.categorias.forEach((c) => { cats[c] = c; });
    const resp = { ...store.responsaveis() };
    store.compras.forEach((c) => { if (c.responsavel && !resp[c.responsavel]) resp[c.responsavel] = store.nomePessoa(c.responsavel); });
    $('#cp-filters').innerHTML = `
      ${field('Categoria', `<select data-f="categoria">${options(cats, state.categoria, { empty: 'Todas' })}</select>`)}
      ${field('Responsável', `<select data-f="responsavel">${options(resp, state.responsavel, { empty: 'Todos' })}</select>`)}
      ${field('Status', `<select data-f="status">${options(L.compraStatus, state.status, { empty: 'Todos' })}</select>`)}
      ${field('Prioridade', `<select data-f="prioridade">${options(L.prioridade, state.prioridade, { empty: 'Todas' })}</select>`)}
      ${field('Valor estimado mín.', `<input type="number" min="0" data-f="valorMin" value="${esc(state.valorMin)}" placeholder="R$">`)}
      ${field('Valor estimado máx.', `<input type="number" min="0" data-f="valorMax" value="${esc(state.valorMax)}" placeholder="R$">`)}
      <button class="btn btn-ghost btn-sm" id="cp-clear">Limpar filtros</button>`;
  };

  const filtered = () => {
    const q = state.q.toLowerCase();
    const list = store.compras.filter((c) => {
      if (!QUICK[state.quick].fn(c)) return false;
      if (q && ![c.nome, c.descricao, c.categoria].some((v) => (v || '').toLowerCase().includes(q))) return false;
      if (state.categoria && c.categoria !== state.categoria) return false;
      if (state.responsavel && c.responsavel !== state.responsavel) return false;
      if (state.status && c.status !== state.status) return false;
      if (state.prioridade && c.prioridade !== state.prioridade) return false;
      if (state.valorMin !== '' && totalEst(c) < Number(state.valorMin)) return false;
      if (state.valorMax !== '' && totalEst(c) > Number(state.valorMax)) return false;
      return true;
    });
    const sorters = {
      prioridade: (a, b) => (PRIO[a.prioridade] - PRIO[b.prioridade]) || a.nome.localeCompare(b.nome),
      nome: (a, b) => a.nome.localeCompare(b.nome),
      valorEstimado: (a, b) => totalEst(b) - totalEst(a),
      valorPago: (a, b) => (b.valorPago || 0) - (a.valorPago || 0),
      dataPrevista: (a, b) => (a.dataPrevista || '9999').localeCompare(b.dataPrevista || '9999'),
      responsavel: (a, b) => store.nomePessoa(a.responsavel).localeCompare(store.nomePessoa(b.responsavel))
    };
    return list.sort(sorters[state.sort]);
  };

  const renderQuick = () => {
    $('#cp-quick').innerHTML = Object.entries(QUICK).map(([k, q]) =>
      `<button class="chip ${state.quick === k ? 'active' : ''}" data-quick="${k}">${esc(q.label)} <span>${store.compras.filter(q.fn).length}</span></button>`).join('');
  };

  const renderList = () => {
    renderQuick();
    const n = ['categoria', 'responsavel', 'status', 'prioridade', 'valorMin', 'valorMax'].filter((k) => state[k] !== '').length;
    $('#cp-fcount').textContent = n || '';
    const comprados = store.compras.filter((c) => COMPRADOS.includes(c.status)).length;
    setSubtitle(`${store.compras.length} itens · ${comprados} comprados`);
    const box = $('#cp-list');
    if (!store.compras.length) {
      box.innerHTML = emptyState('cart', 'Lista vazia', 'Comece pelo essencial: cama, geladeira, fogão, itens de limpeza. Depois vocês dividem quem compra o quê.',
        canCreate ? `<button class="btn btn-primary" data-act="new">${icon('plus')} Adicionar primeiro item</button>` : '');
      return;
    }
    const list = filtered();
    if (!list.length) { box.innerHTML = emptyState('filter', 'Nada aqui', 'Nenhum item com esses filtros.', '<button class="btn btn-ghost" data-act="clear">Limpar filtros</button>'); return; }
    if (state.group === 'nenhum') { box.innerHTML = `<div class="items">${list.map(itemRow).join('')}</div>`; return; }
    const groups = new Map();
    list.forEach((c) => {
      const k = state.group === 'categoria' ? c.categoria : c.responsavel;
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(c);
    });
    box.innerHTML = [...groups.entries()].map(([k, items]) => `
      <section class="group">
        <header class="group-head"><h3>${esc(state.group === 'categoria' ? k : store.nomePessoa(k))}</h3>
        <small class="muted">${items.length} ${items.length === 1 ? 'item' : 'itens'} · estimado ${money(items.reduce((s, c) => s + totalEst(c), 0))} · pago ${money(items.reduce((s, c) => s + (c.valorPago || 0), 0))}</small></header>
        <div class="items">${items.map(itemRow).join('')}</div>
      </section>`).join('');
  };

  renderFilters(); renderList(); loadStats();

  $('#cp-q').addEventListener('input', debounce((e) => { state.q = e.target.value; renderList(); }, 120));
  $('#cp-group').addEventListener('change', (e) => { state.group = e.target.value; renderList(); });
  $('#cp-sort').addEventListener('change', (e) => { state.sort = e.target.value; renderList(); });
  $('#cp-filters-btn').addEventListener('click', (e) => {
    state.showFilters = !state.showFilters;
    $('#cp-filters').classList.toggle('show', state.showFilters);
    e.currentTarget.classList.toggle('active', state.showFilters);
  });
  $('#cp-filters').addEventListener('input', (e) => { const k = e.target.dataset.f; if (k) { state[k] = e.target.value; renderList(); } });
  root.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('#cp-clear') || t.closest('[data-act="clear"]')) {
      Object.assign(state, { categoria: '', responsavel: '', status: '', prioridade: '', valorMin: '', valorMax: '', q: '', quick: 'todos' });
      $('#cp-q').value = ''; renderFilters(); return renderList();
    }
    if (t.closest('#cp-new') || t.closest('[data-act="new"]')) return openForm();
    const q = t.closest('[data-quick]'); if (q) { state.quick = q.dataset.quick; return renderList(); }
    const st = t.closest('[data-toggle-stats]'); if (st) { state.showStats = !state.showStats; return loadStats(); }
    const a = t.closest('[data-a]');
    if (!a) return;
    const id = a.closest('[data-id]').dataset.id;
    const c = store.compras.find((x) => x.id === id);
    if (!c) return;
    switch (a.dataset.a) {
      case 'open': return openCompra(id);
      case 'edit': return openForm(c);
      case 'dup': return duplicate(c, a);
      case 'del': return remove(c);
      case 'pay': return openPay(c);
      case 'qty+': return patch(c, 'quantidade', (c.quantidade || 1) + 1, a);
      case 'qty-': return (c.quantidade || 1) > 1 && patch(c, 'quantidade', (c.quantidade || 1) - 1, a);
      case 'menu': return toggleMenu(a);
    }
  });
  root.addEventListener('change', async (e) => {
    const f = e.target.dataset.patch;
    if (!f) return;
    const id = e.target.closest('[data-id]').dataset.id;
    const c = store.compras.find((x) => x.id === id);
    if (c) await patch(c, f, e.target.value, e.target);
  });
  document.addEventListener('click', closeMenus);

  if (hashParams().get('novo') && canCreate) { clearHashParams(); openForm(); }

  return {
    update: () => { renderFilters(); renderList(); loadStats(); },
    destroy: () => document.removeEventListener('click', closeMenus)
  };

  function renderStats(el, s) {
    const orc = s.orcamento || 0;
    el.innerHTML = `
      <div class="card stats-card ${state.showStats ? '' : 'collapsed'}">
        <div class="stats-top">
          ${donut(s.percentualConclusao, 'concluído')}
          <div class="stat-grid">
            <div><span>Itens</span><strong>${s.total}</strong></div>
            <div><span>Comprados</span><strong>${s.comprados}</strong></div>
            <div><span>Pendentes</span><strong>${s.pendentes}</strong></div>
            <div><span>Planejados</span><strong>${s.planejados}</strong></div>
            <div><span>Estimado total</span><strong>${moneyShort(s.valorEstimado)}</strong></div>
            <div><span>Gasto</span><strong>${moneyShort(s.valorGasto)}</strong></div>
            <div><span>Estimado × pago (comprados)</span><strong class="${s.diferencaComprados >= 0 ? 'pos' : 'neg'}">${moneyShort(Math.abs(s.diferencaComprados))}</strong>
              <small>${s.diferencaComprados >= 0 ? 'de economia' : 'acima do estimado'}</small></div>
            ${orc ? `<div><span>Orçamento restante</span><strong class="${orc - s.valorGasto >= 0 ? 'pos' : 'neg'}">${moneyShort(orc - s.valorGasto)}</strong></div>` : ''}
          </div>
          <button class="icon-btn" data-toggle-stats title="${state.showStats ? 'Recolher gráficos' : 'Mostrar gráficos'}">${icon(state.showStats ? 'minus' : 'plus')}</button>
        </div>
        ${state.showStats ? `<div class="grid two charts">
          <div><h4>Gastos por categoria</h4>${barChart(s.porCategoria.filter((c) => c.gasto > 0 || c.estimado > 0).slice(0, 8).map((c) => ({ label: c.categoria, value: c.estimado, value2: c.gasto, sub: `pago ${money(c.gasto)}` })), { tone: 'sand' })}</div>
          <div><h4>Gastos por responsável</h4>${barChart(s.porResponsavel.map((r) => ({ label: store.nomePessoa(r.responsavel), value: r.estimado, value2: r.gasto, sub: `${r.itens} ${r.itens === 1 ? 'item' : 'itens'} · pago ${money(r.gasto)}` })), { tone: 'sand' })}</div>
        </div>` : ''}
      </div>`;
  }
}

function itemRow(c) {
  const can = store.can('compras.editar');
  const done = COMPRADOS.includes(c.status);
  const resp = store.responsaveis();
  if (c.responsavel && !resp[c.responsavel]) resp[c.responsavel] = store.nomePessoa(c.responsavel);
  return `
    <article class="item prio-${esc(c.prioridade)} ${done ? 'done' : ''} ${c.status === 'CANCELADO' ? 'dim' : ''}" data-id="${esc(c.id)}">
      <div class="item-main">
        <button class="item-title" data-a="open">
          ${c.prioridade === 'ALTA' ? `<span class="prio-flag" title="Prioridade alta">${icon('alert')}</span>` : ''}
          <strong>${esc(c.nome)}</strong>
        </button>
        <div class="item-meta">
          <span class="tag">${esc(c.categoria)}</span>
          ${c.dataPrevista ? `<span>${icon('calendar')} ${esc(fmtDate(c.dataPrevista))}</span>` : ''}
          ${safeUrl(c.link) ? `<a href="${esc(safeUrl(c.link))}" target="_blank" rel="noopener noreferrer">${icon('link')} produto</a>` : ''}
          ${c.descricao ? `<span class="muted ellipsis">${esc(c.descricao)}</span>` : ''}
        </div>
      </div>
      <div class="item-qty">
        ${can ? `<button class="qty-btn" data-a="qty-" aria-label="Diminuir quantidade" ${(c.quantidade || 1) <= 1 ? 'disabled' : ''}>${icon('minus')}</button>` : ''}
        <span title="Quantidade">${c.quantidade || 1}×</span>
        ${can ? `<button class="qty-btn" data-a="qty+" aria-label="Aumentar quantidade">${icon('plus')}</button>` : ''}
      </div>
      <div class="item-values">
        <span class="muted small">estimado</span><strong>${money(totalEst(c))}</strong>
        ${c.valorPago !== null && c.valorPago !== undefined ? `<span class="paid">pago ${money(c.valorPago)}</span>` : ''}
      </div>
      <div class="item-controls">
        ${can ? `
          <select data-patch="status" class="status-select" aria-label="Status">${options(L.compraStatus, c.status)}</select>
          <select data-patch="prioridade" class="prio-select p-${esc(c.prioridade)}" aria-label="Prioridade">${options(L.prioridade, c.prioridade)}</select>
          <select data-patch="responsavel" aria-label="Responsável">${options(resp, c.responsavel)}</select>`
        : `${badge(c.status, L.compraStatus[c.status])} ${badge(c.prioridade, L.prioridade[c.prioridade])} <span class="small">${esc(store.nomePessoa(c.responsavel))}</span>`}
      </div>
      <div class="item-actions">
        ${can ? `<button class="btn btn-ghost btn-sm" data-a="pay" title="Registrar valor pago">${icon('money')}<span class="hide-sm"> Pago</span></button>` : ''}
        <div class="menu-wrap">
          <button class="icon-btn" data-a="menu" aria-label="Mais ações">${icon('more')}</button>
          <div class="menu" hidden>
            <button data-a="open">${icon('history')} Detalhes e histórico</button>
            ${can ? `<button data-a="edit">${icon('edit')} Editar</button>` : ''}
            ${store.can('compras.criar') ? `<button data-a="dup">${icon('copy')} Duplicar</button>` : ''}
            ${store.can('compras.excluir') ? `<button data-a="del" class="danger">${icon('trash')} Excluir</button>` : ''}
          </div>
        </div>
      </div>
    </article>`;
}

function toggleMenu(btn) {
  const m = btn.parentElement.querySelector('.menu');
  const open = m.hidden;
  closeMenus();
  m.hidden = !open;
}
function closeMenus(e) {
  if (e && e.target.closest && e.target.closest('[data-a="menu"]')) return;
  document.querySelectorAll('.menu').forEach((m) => { m.hidden = true; });
}

async function patch(c, campo, valor, el) {
  if (campo === 'quantidade') valor = Number(valor);
  if (el) el.disabled = true;
  try {
    const rec = await call('compras.alterarCampo', { id: c.id, versao: c.versao, campo, valor });
    store.upsert('compras', rec);
    const msg = {
      status: `Status: ${L.compraStatus[valor]}.`, prioridade: `Prioridade ${L.prioridade[valor]?.toLowerCase()}.`,
      responsavel: `Responsável: ${store.nomePessoa(valor)}.`, quantidade: `Quantidade: ${valor}.`, valorPago: 'Valor pago registrado.'
    }[campo];
    toast(msg || 'Atualizado.');
    if (campo === 'status' && COMPRADOS.includes(valor) && (rec.valorPago === null || rec.valorPago === undefined)) {
      toast('Dica: registre quanto foi pago no botão “Pago”.', 'info', 5000);
    }
  } catch (e) { handleError(e); store.emit(); } finally { if (el) el.disabled = false; }
}

async function duplicate(c, btn) {
  try {
    const rec = await call('compras.duplicar', { id: c.id, requestId: uid() });
    store.upsert('compras', rec);
    toast('Item duplicado.');
  } catch (e) { handleError(e); }
}

async function remove(c) {
  const ok = await confirmDialog({ title: 'Excluir item?', message: `"${c.nome}" será removido da lista para os dois. O histórico fica guardado.`, confirmLabel: 'Excluir' });
  if (!ok) return;
  try {
    await call('compras.excluir', { id: c.id, versao: c.versao });
    store.upsert('compras', { id: c.id, excluido: true });
    toast('Item excluído.');
  } catch (e) { handleError(e); }
}

function openPay(c) {
  modal({
    title: `Registrar compra: ${c.nome}`, size: 'sm',
    body: `<form class="form-grid one" novalidate>
      ${field('Valor total pago *', `<input name="valorPago" type="number" min="0" step="0.01" required value="${esc(c.valorPago ?? '')}" placeholder="R$ (estimado: ${esc(money(totalEst(c)))})">`)}
      ${field('Data da compra', `<input name="dataCompra" type="date" value="${esc(c.dataCompra || today())}">`)}
      <label class="check"><input type="checkbox" name="marcar" ${COMPRADOS.includes(c.status) ? 'disabled' : 'checked'}> Marcar como comprado</label>
    </form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" data-save>${icon('check')} Salvar</button>`,
    onMount: (el, close) => {
      const form = el.querySelector('form');
      const save = () => withBusy(el.querySelector('[data-save]'), async () => {
        if (!validateForm(form)) return;
        const d = formData(form);
        const data = { valorPago: d.valorPago, dataCompra: d.dataCompra };
        if (d.marcar && !COMPRADOS.includes(c.status)) data.status = 'COMPRADO';
        try {
          const rec = await call('compras.editar', { id: c.id, versao: c.versao, data });
          store.upsert('compras', rec);
          toast('Valor pago registrado.');
          close();
        } catch (e) { handleError(e, form); }
      });
      el.querySelector('[data-save]').addEventListener('click', save);
      form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
    }
  });
}

// ------------------------------------------------------------------ Formulário
function openForm(existing) {
  const c = existing || { quantidade: 1, prioridade: 'MEDIA', status: 'NAO_INICIADO', responsavel: 'COMPARTILHADO' };
  const cats = {}; store.categorias.forEach((x) => { cats[x] = x; });
  const resp = store.responsaveis();
  if (c.responsavel && !resp[c.responsavel]) resp[c.responsavel] = store.nomePessoa(c.responsavel);
  const body = `
    <form class="form-grid" novalidate>
      ${field('Item *', `<input name="nome" required maxlength="120" value="${esc(c.nome)}" placeholder="Ex.: Geladeira frost free 220V">`, { full: true })}
      <label class="field"><span class="field-label">Categoria *</span>
        <div class="row gap-sm"><select name="categoria" required>${options(cats, c.categoria, { empty: 'Escolha…' })}</select>
        ${store.can('categorias.criar') ? `<button type="button" class="btn btn-ghost btn-sm" data-newcat title="Nova categoria">${icon('plus')}</button>` : ''}</div></label>
      ${field('Responsável', `<select name="responsavel">${options(resp, c.responsavel)}</select>`)}
      ${field('Quantidade', `<input name="quantidade" type="number" min="1" max="1000" step="1" value="${esc(c.quantidade ?? 1)}">`)}
      ${field('Valor estimado (unitário)', `<input name="valorEstimado" type="number" min="0" step="0.01" value="${esc(c.valorEstimado ?? '')}" placeholder="R$">`)}
      ${field('Prioridade', `<select name="prioridade">${options(L.prioridade, c.prioridade)}</select>`)}
      ${field('Status', `<select name="status">${options(L.compraStatus, c.status)}</select>`)}
      ${field('Data prevista', `<input name="dataPrevista" type="date" value="${esc(c.dataPrevista || '')}">`)}
      ${field('Valor pago (total)', `<input name="valorPago" type="number" min="0" step="0.01" value="${esc(c.valorPago ?? '')}" placeholder="R$">`)}
      ${field('Data da compra', `<input name="dataCompra" type="date" value="${esc(c.dataCompra || '')}">`)}
      ${field('Link do produto', `<input name="link" type="url" maxlength="2000" value="${esc(c.link)}" placeholder="https://">`, { full: true })}
      ${field('Descrição', `<textarea name="descricao" rows="2" maxlength="2000">${esc(c.descricao)}</textarea>`, { full: true })}
      ${field('Observações', `<textarea name="observacoes" rows="2" maxlength="3000">${esc(c.observacoes)}</textarea>`, { full: true })}
    </form>`;
  const requestId = uid();
  modal({
    title: existing ? 'Editar item' : 'Novo item', size: 'lg', body,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" data-save data-busy-label=" Salvando…">${icon('check')} Salvar</button>`,
    onMount: (el, close) => {
      const form = el.querySelector('form');
      el.querySelector('[data-newcat]')?.addEventListener('click', () => newCategory(form.categoria));
      const save = () => withBusy(el.querySelector('[data-save]'), async () => {
        if (!validateForm(form)) return;
        const data = formData(form);
        try {
          const rec = existing
            ? await call('compras.editar', { id: existing.id, versao: existing.versao, data })
            : await call('compras.criar', { data, requestId });
          store.upsert('compras', rec);
          toast(existing ? 'Item atualizado.' : 'Item adicionado.');
          close();
        } catch (e) { handleError(e, form); if (e.code === 'CONFLICT') close(); }
      });
      el.querySelector('[data-save]').addEventListener('click', save);
      form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
    }
  });
}

function newCategory(select) {
  modal({
    title: 'Nova categoria', size: 'sm',
    body: `<form class="form-grid one" novalidate>${field('Nome', '<input name="nome" required maxlength="40" placeholder="Ex.: Varanda">')}</form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" data-save>Criar</button>`,
    onMount: (el, close) => {
      const form = el.querySelector('form');
      const save = () => withBusy(el.querySelector('[data-save]'), async () => {
        if (!validateForm(form)) return;
        try {
          const nome = form.nome.value.trim();
          store.categorias = await call('categorias.adicionar', { nome });
          select.insertAdjacentHTML('beforeend', `<option value="${esc(nome)}">${esc(nome)}</option>`);
          select.value = nome;
          toast('Categoria criada.');
          close();
        } catch (e) { handleError(e, form); }
      });
      el.querySelector('[data-save]').addEventListener('click', save);
      form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
    }
  });
}

// ------------------------------------------------------------------ Detalhes + histórico
export function openCompra(id) {
  const c = store.compras.find((x) => x.id === id);
  if (!c) return toast('Item não encontrado (pode ter sido excluído).', 'error');
  const row = (label, v) => `<div class="kv"><span>${esc(label)}</span><strong>${v}</strong></div>`;
  modal({
    title: c.nome, size: 'lg',
    body: `
      <div class="tabs"><button class="tab active" data-tab="det">Detalhes</button><button class="tab" data-tab="hist">${icon('history')} Histórico e comentários</button></div>
      <div data-pane="det">
        <div class="detail-head"><div>${badge(c.status, L.compraStatus[c.status])} ${badge(c.prioridade, 'Prioridade ' + L.prioridade[c.prioridade].toLowerCase())}</div>
          <div class="price big"><strong>${money(totalEst(c))}</strong><span> estimado</span></div></div>
        ${safeUrl(c.link) ? `<a class="btn btn-ghost btn-sm" href="${esc(safeUrl(c.link))}" target="_blank" rel="noopener noreferrer">${icon('link')} Abrir produto</a>` : ''}
        <div class="kv-grid">
          ${row('Categoria', esc(c.categoria))}${row('Responsável', esc(store.nomePessoa(c.responsavel)))}
          ${row('Quantidade', esc(c.quantidade))}${row('Valor unitário estimado', money(c.valorEstimado))}
          ${row('Valor pago', money(c.valorPago))}${row('Diferença', c.valorPago != null ? money(totalEst(c) - c.valorPago) : '—')}
          ${row('Data prevista', esc(fmtDate(c.dataPrevista)))}${row('Data da compra', esc(fmtDate(c.dataCompra)))}
          ${row('Cadastrado por', esc(`${store.nomePessoa(c.criadoPor)} · ${fmtDateTime(c.criadoEm)}`))}
          ${row('Última alteração', esc(`${store.nomePessoa(c.atualizadoPor)} · ${fmtDateTime(c.atualizadoEm)}`))}
        </div>
        ${c.descricao ? `<div class="block"><h4>Descrição</h4><p>${esc(c.descricao)}</p></div>` : ''}
        ${c.observacoes ? `<div class="block"><h4>Observações</h4><p>${esc(c.observacoes)}</p></div>` : ''}
      </div>
      <div data-pane="hist" hidden>${commentBox(store.can('compras.comentar'))}<div class="hist"><div class="center"><span class="spinner dark"></span></div></div></div>`,
    footer: store.can('compras.editar') ? `<span class="spacer"></span><button class="btn btn-ghost" data-pay>${icon('money')} Registrar pago</button><button class="btn btn-primary" data-edit>${icon('edit')} Editar</button>` : '',
    onMount: (el, close) => {
      let loaded = false;
      const loadHist = async () => {
        try { el.querySelector('.hist').innerHTML = historyHtml(await call('compras.historico', { id })); loaded = true; }
        catch (e) { el.querySelector('.hist').innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
      };
      el.querySelectorAll('[data-tab]').forEach((t) => t.addEventListener('click', () => {
        el.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x === t));
        el.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== t.dataset.tab; });
        if (t.dataset.tab === 'hist' && !loaded) loadHist();
      }));
      el.querySelector('[data-edit]')?.addEventListener('click', () => { close(); openForm(store.compras.find((x) => x.id === id)); });
      el.querySelector('[data-pay]')?.addEventListener('click', () => { close(); openPay(store.compras.find((x) => x.id === id)); });
      el.querySelector('[data-comment]')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.currentTarget;
        await withBusy(f.querySelector('button'), async () => {
          try { await call('compras.comentar', { id, texto: f.texto.value }); f.reset(); toast('Comentário registrado.'); await loadHist(); }
          catch (err) { handleError(err, f); }
        });
      });
    }
  });
}
