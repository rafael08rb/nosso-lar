// Módulo Imóveis: cadastro, cards/tabela, filtros, comparação, detalhes e histórico.
import { call, store } from '../api.js';
import {
  esc, icon, money, num, fmtDate, fmtDateTime, L, badge, options, modal, confirmDialog, toast, field,
  formData, validateForm, withBusy, emptyState, debounce, safeUrl, uid
} from '../ui.js';
import { handleError, historyHtml, commentBox, hashParams, clearHashParams } from './common.js';

const state = {
  q: '', bairro: '', precoMin: '', precoMax: '', quartos: '', status: '', responsavel: '', favoritos: false,
  view: localStorage.getItem('nossolar.imoveis.view') || 'cards', // preferência de UI, não é dado
  selected: new Set(), showFilters: false, sort: 'recentes'
};

const total = (i) => (Number(i.valor) || 0) + (Number(i.condominio) || 0) + (Number(i.iptu) || 0);

export function mount(root, { setSubtitle }) {
  const canCreate = store.can('imoveis.criar');
  root.innerHTML = `
    <div class="toolbar">
      <div class="search">${icon('search')}<input type="search" id="im-q" placeholder="Buscar por nome, bairro ou endereço" value="${esc(state.q)}" aria-label="Buscar imóveis"></div>
      <button class="btn btn-ghost ${state.showFilters ? 'active' : ''}" id="im-filters-btn">${icon('filter')} Filtros <span class="count" id="im-fcount"></span></button>
      <div class="seg" role="group" aria-label="Visualização">
        <button data-view="cards" class="${state.view === 'cards' ? 'active' : ''}" title="Cards">${icon('grid')}</button>
        <button data-view="table" class="${state.view === 'table' ? 'active' : ''}" title="Tabela">${icon('list')}</button>
      </div>
      <button class="btn btn-ghost" id="im-compare" disabled>${icon('compare')} Comparar <span class="count" id="im-ccount"></span></button>
      ${canCreate ? `<button class="btn btn-primary" id="im-new">${icon('plus')} Novo imóvel</button>` : ''}
    </div>
    <div class="filters ${state.showFilters ? 'show' : ''}" id="im-filters"></div>
    <div id="im-list"></div>`;

  const $ = (s) => root.querySelector(s);
  const renderFilters = () => {
    const bairros = [...new Set(store.imoveis.map((i) => i.bairro).filter(Boolean))].sort();
    const resp = {}; store.imoveis.forEach((i) => { resp[i.criadoPor] = store.nomePessoa(i.criadoPor); });
    $('#im-filters').innerHTML = `
      ${field('Bairro', `<select data-f="bairro"><option value="">Todos</option>${bairros.map((b) => `<option ${state.bairro === b ? 'selected' : ''}>${esc(b)}</option>`).join('')}</select>`)}
      ${field('Valor mín. (aluguel/preço)', `<input type="number" min="0" step="50" data-f="precoMin" value="${esc(state.precoMin)}" placeholder="R$">`)}
      ${field('Valor máx.', `<input type="number" min="0" step="50" data-f="precoMax" value="${esc(state.precoMax)}" placeholder="R$">`)}
      ${field('Quartos', `<select data-f="quartos">${options({ 1: '1+', 2: '2+', 3: '3+', 4: '4+' }, state.quartos, { empty: 'Qualquer' })}</select>`)}
      ${field('Status', `<select data-f="status">${options(L.imovelStatus, state.status, { empty: 'Todos' })}</select>`)}
      ${field('Cadastrado por', `<select data-f="responsavel">${options(resp, state.responsavel, { empty: 'Qualquer pessoa' })}</select>`)}
      ${field('Ordenar', `<select data-f="sort">${options({ recentes: 'Mais recentes', menor: 'Menor custo mensal', maior: 'Maior custo mensal', area: 'Maior área', nome: 'Nome' }, state.sort)}</select>`)}
      <label class="check"><input type="checkbox" data-f="favoritos" ${state.favoritos ? 'checked' : ''}> ${icon('star')} Só favoritos</label>
      <button class="btn btn-ghost btn-sm" id="im-clear">Limpar filtros</button>`;
  };

  const filtered = () => {
    const q = state.q.toLowerCase();
    let list = store.imoveis.filter((i) => {
      if (q && ![i.nome, i.bairro, i.localizacao].some((v) => (v || '').toLowerCase().includes(q))) return false;
      if (state.bairro && i.bairro !== state.bairro) return false;
      if (state.precoMin !== '' && (Number(i.valor) || 0) < Number(state.precoMin)) return false;
      if (state.precoMax !== '' && (Number(i.valor) || 0) > Number(state.precoMax)) return false;
      if (state.quartos && (Number(i.quartos) || 0) < Number(state.quartos)) return false;
      if (state.status && i.status !== state.status) return false;
      if (state.responsavel && i.criadoPor !== state.responsavel) return false;
      if (state.favoritos && !i.favorito) return false;
      return true;
    });
    const s = {
      recentes: (a, b) => (a.criadoEm < b.criadoEm ? 1 : -1),
      menor: (a, b) => total(a) - total(b),
      maior: (a, b) => total(b) - total(a),
      area: (a, b) => (b.area || 0) - (a.area || 0),
      nome: (a, b) => a.nome.localeCompare(b.nome)
    }[state.sort];
    return list.sort(s);
  };

  const renderList = () => {
    // limpa seleção de imóveis que sumiram
    [...state.selected].forEach((id) => { if (!store.imoveis.some((i) => i.id === id)) state.selected.delete(id); });
    const list = filtered();
    const activeFilters = ['bairro', 'precoMin', 'precoMax', 'quartos', 'status', 'responsavel'].filter((k) => state[k] !== '').length + (state.favoritos ? 1 : 0);
    $('#im-fcount').textContent = activeFilters ? activeFilters : '';
    $('#im-ccount').textContent = state.selected.size ? state.selected.size : '';
    $('#im-compare').disabled = state.selected.size < 2;
    setSubtitle(`${store.imoveis.length} imóveis · ${store.imoveis.filter((i) => i.favorito).length} favoritos`);
    const box = $('#im-list');
    if (!store.imoveis.length) {
      box.innerHTML = emptyState('building', 'Nenhum imóvel ainda', 'Cadastre o primeiro anúncio que chamou atenção. Dá para colar o link e preencher o resto depois.',
        canCreate ? `<button class="btn btn-primary" data-act="new">${icon('plus')} Cadastrar imóvel</button>` : '');
      return;
    }
    if (!list.length) { box.innerHTML = emptyState('filter', 'Nada encontrado', 'Nenhum imóvel com esses filtros.', '<button class="btn btn-ghost" data-act="clear">Limpar filtros</button>'); return; }
    box.innerHTML = state.view === 'cards' ? `<div class="cards">${list.map(card).join('')}</div>` : table(list);
  };

  const card = (i) => `
    <article class="im-card ${i.status === 'DESCARTADO' ? 'dim' : ''} ${state.selected.has(i.id) ? 'selected' : ''}" data-id="${esc(i.id)}">
      <div class="im-top">
        <label class="sel" title="Selecionar para comparar"><input type="checkbox" data-sel="${esc(i.id)}" ${state.selected.has(i.id) ? 'checked' : ''}><span></span></label>
        ${badge(i.status, L.imovelStatus[i.status])}
        <button class="star ${i.favorito ? 'on' : ''}" data-fav="${esc(i.id)}" aria-label="Favoritar" ${store.can('imoveis.editar') ? '' : 'disabled'}>${icon('star')}</button>
      </div>
      <button class="im-body" data-open="${esc(i.id)}">
        <h3>${esc(i.nome)}</h3>
        <p class="muted">${icon('pin')} ${esc([i.bairro, i.localizacao].filter(Boolean).join(' · ') || 'Localização não informada')}</p>
        <div class="price"><strong>${money(i.valor)}</strong><span>${i.negocio === 'COMPRA' ? '' : '/mês'}</span></div>
        <p class="small muted">${i.condominio ? `+ cond. ${money(i.condominio)}` : ''}${i.iptu ? ` · IPTU ${money(i.iptu)}` : ''}${i.negocio !== 'COMPRA' && total(i) !== i.valor ? ` · <strong>total ${money(total(i))}</strong>` : ''}</p>
        <div class="feats">
          <span>${icon('bed')} ${num(i.quartos)}</span><span>${icon('bath')} ${num(i.banheiros)}</span>
          <span>${icon('car')} ${num(i.vagas)}</span><span>${icon('area')} ${num(i.area, ' m²')}</span>
        </div>
      </button>
      <footer class="im-foot">
        <small class="muted">por ${esc(store.nomePessoa(i.criadoPor))} · ${esc(fmtDate(i.criadoEm))}</small>
        ${safeUrl(i.link) ? `<a href="${esc(safeUrl(i.link))}" target="_blank" rel="noopener noreferrer" class="link">${icon('link')} Anúncio</a>` : ''}
      </footer>
    </article>`;

  const table = (list) => `
    <div class="table-wrap"><table class="table">
      <thead><tr><th></th><th>Imóvel</th><th>Bairro</th><th class="num">Valor</th><th class="num">Cond.</th><th class="num">Total</th><th>Q/B/V</th><th class="num">Área</th><th>Status</th><th>Por</th><th></th></tr></thead>
      <tbody>${list.map((i) => `
        <tr class="${i.status === 'DESCARTADO' ? 'dim' : ''}" data-id="${esc(i.id)}">
          <td><input type="checkbox" data-sel="${esc(i.id)}" ${state.selected.has(i.id) ? 'checked' : ''} aria-label="Comparar"></td>
          <td><button class="linklike" data-open="${esc(i.id)}">${i.favorito ? icon('star', 'gold') : ''} ${esc(i.nome)}</button></td>
          <td>${esc(i.bairro || '—')}</td>
          <td class="num">${money(i.valor)}</td><td class="num">${money(i.condominio)}</td><td class="num"><strong>${money(total(i))}</strong></td>
          <td>${num(i.quartos)}/${num(i.banheiros)}/${num(i.vagas)}</td><td class="num">${num(i.area, ' m²')}</td>
          <td>${statusControl(i)}</td>
          <td>${esc(store.nomePessoa(i.criadoPor))}</td>
          <td>${safeUrl(i.link) ? `<a href="${esc(safeUrl(i.link))}" target="_blank" rel="noopener noreferrer" class="icon-btn" title="Abrir anúncio">${icon('link')}</a>` : ''}</td>
        </tr>`).join('')}</tbody></table></div>`;

  renderFilters();
  renderList();

  // ---- eventos
  $('#im-q').addEventListener('input', debounce((e) => { state.q = e.target.value; renderList(); }, 120));
  $('#im-filters-btn').addEventListener('click', (e) => {
    state.showFilters = !state.showFilters;
    $('#im-filters').classList.toggle('show', state.showFilters);
    e.currentTarget.classList.toggle('active', state.showFilters);
  });
  $('#im-filters').addEventListener('input', (e) => {
    const k = e.target.dataset.f; if (!k) return;
    state[k] = e.target.type === 'checkbox' ? e.target.checked : e.target.value;
    renderList();
  });
  const clear = () => { Object.assign(state, { bairro: '', precoMin: '', precoMax: '', quartos: '', status: '', responsavel: '', favoritos: false, q: '' }); $('#im-q').value = ''; renderFilters(); renderList(); };
  root.addEventListener('click', async (e) => {
    const t = e.target;
    if (t.closest('#im-clear') || t.closest('[data-act="clear"]')) return clear();
    if (t.closest('#im-new') || t.closest('[data-act="new"]')) return openForm();
    if (t.closest('#im-compare')) return openCompare([...state.selected]);
    const v = t.closest('[data-view]');
    if (v) {
      state.view = v.dataset.view; localStorage.setItem('nossolar.imoveis.view', state.view);
      root.querySelectorAll('[data-view]').forEach((b) => b.classList.toggle('active', b === v));
      return renderList();
    }
    const fav = t.closest('[data-fav]');
    if (fav) return toggleFav(fav.dataset.fav, fav);
    const op = t.closest('[data-open]');
    if (op) return openImovel(op.dataset.open);
  });
  root.addEventListener('change', async (e) => {
    const sel = e.target.dataset.sel;
    if (sel) {
      e.target.checked ? state.selected.add(sel) : state.selected.delete(sel);
      e.target.closest('.im-card')?.classList.toggle('selected', e.target.checked);
      $('#im-ccount').textContent = state.selected.size || '';
      $('#im-compare').disabled = state.selected.size < 2;
    }
    if (e.target.dataset.status) await changeStatus(e.target.dataset.status, e.target.value, e.target);
  });

  if (hashParams().get('novo') && canCreate) { clearHashParams(); openForm(); }

  return { update: () => { renderFilters(); renderList(); } };
}

const statusControl = (i) => store.can('imoveis.status')
  ? `<select class="status-select tone-${esc(i.status)}" data-status="${esc(i.id)}" aria-label="Status">${options(L.imovelStatus, i.status)}</select>`
  : badge(i.status, L.imovelStatus[i.status]);

async function toggleFav(id, btn) {
  const i = store.imoveis.find((x) => x.id === id);
  if (!i) return;
  btn.classList.toggle('on', !i.favorito); // feedback imediato
  try {
    const rec = await call('imoveis.favoritar', { id, versao: i.versao, favorito: !i.favorito });
    store.upsert('imoveis', rec);
    toast(rec.favorito ? 'Adicionado aos favoritos.' : 'Removido dos favoritos.');
  } catch (e) { btn.classList.toggle('on', i.favorito); handleError(e); }
}

async function changeStatus(id, status, el) {
  const i = store.imoveis.find((x) => x.id === id);
  if (!i || i.status === status) return;
  el && (el.disabled = true);
  try {
    const rec = await call('imoveis.alterarStatus', { id, versao: i.versao, status });
    store.upsert('imoveis', rec);
    toast(`Status: ${L.imovelStatus[status]}.`);
  } catch (e) { if (el) el.value = i.status; handleError(e); } finally { el && (el.disabled = false); }
}

// ------------------------------------------------------------------ Formulário
function openForm(existing) {
  const i = existing || { negocio: 'ALUGUEL', status: 'ENCONTRADO' };
  const body = `
    <form class="form-grid" novalidate id="im-form">
      ${field('Nome / identificação *', `<input name="nome" required maxlength="120" value="${esc(i.nome)}" placeholder="Ex.: 2 quartos SQN 210">`, { full: true })}
      ${field('Link do anúncio', `<input name="link" type="url" maxlength="2000" value="${esc(i.link)}" placeholder="https://">`, { full: true })}
      ${field('Tipo', `<select name="negocio">${options(L.negocio, i.negocio)}</select>`)}
      ${field('Status', `<select name="status">${options(L.imovelStatus, i.status)}</select>`)}
      ${field('Valor (aluguel ou compra)', `<input name="valor" type="number" min="0" step="0.01" value="${esc(i.valor ?? '')}" placeholder="R$">`)}
      ${field('Condomínio', `<input name="condominio" type="number" min="0" step="0.01" value="${esc(i.condominio ?? '')}" placeholder="R$">`)}
      ${field('IPTU (mensal)', `<input name="iptu" type="number" min="0" step="0.01" value="${esc(i.iptu ?? '')}" placeholder="R$">`)}
      ${field('Área (m²)', `<input name="area" type="number" min="0" step="0.1" value="${esc(i.area ?? '')}">`)}
      ${field('Quartos', `<input name="quartos" type="number" min="0" max="50" step="1" value="${esc(i.quartos ?? '')}">`)}
      ${field('Banheiros', `<input name="banheiros" type="number" min="0" max="50" step="1" value="${esc(i.banheiros ?? '')}">`)}
      ${field('Vagas', `<input name="vagas" type="number" min="0" max="50" step="1" value="${esc(i.vagas ?? '')}">`)}
      ${field('Bairro', `<input name="bairro" maxlength="80" value="${esc(i.bairro)}" list="bairros">`)}
      <datalist id="bairros">${[...new Set(store.imoveis.map((x) => x.bairro).filter(Boolean))].map((b) => `<option value="${esc(b)}">`).join('')}</datalist>
      ${field('Localização / endereço', `<input name="localizacao" maxlength="200" value="${esc(i.localizacao)}">`)}
      ${field('Data da visita', `<input name="dataVisita" type="datetime-local" value="${esc((i.dataVisita || '').slice(0, 16))}">`)}
      ${field('Descrição', `<textarea name="descricao" rows="2" maxlength="3000">${esc(i.descricao)}</textarea>`, { full: true })}
      ${field('Pontos positivos', `<textarea name="pontosPositivos" rows="2" maxlength="2000">${esc(i.pontosPositivos)}</textarea>`)}
      ${field('Pontos negativos', `<textarea name="pontosNegativos" rows="2" maxlength="2000">${esc(i.pontosNegativos)}</textarea>`)}
      ${field('Observações', `<textarea name="observacoes" rows="2" maxlength="3000">${esc(i.observacoes)}</textarea>`, { full: true })}
    </form>`;
  const requestId = uid(); // mesmo id em reenvios -> backend não duplica
  modal({
    title: existing ? 'Editar imóvel' : 'Novo imóvel', size: 'lg', body,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" data-save data-busy-label=" Salvando…">${icon('check')} Salvar</button>`,
    onMount: (el, close) => {
      const form = el.querySelector('form');
      const save = () => withBusy(el.querySelector('[data-save]'), async () => {
        if (!validateForm(form)) return;
        const data = formData(form);
        if (data.dataVisita) data.dataVisita = data.dataVisita.length === 16 ? data.dataVisita : data.dataVisita.slice(0, 16);
        try {
          const rec = existing
            ? await call('imoveis.editar', { id: existing.id, versao: existing.versao, data })
            : await call('imoveis.criar', { data, requestId });
          store.upsert('imoveis', rec);
          toast(existing ? 'Imóvel atualizado.' : 'Imóvel cadastrado.');
          close();
        } catch (e) { handleError(e, form); if (e.code === 'CONFLICT') close(); }
      });
      el.querySelector('[data-save]').addEventListener('click', save);
      form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
    }
  });
}

// ------------------------------------------------------------------ Detalhes + histórico
export function openImovel(id) {
  const i = store.imoveis.find((x) => x.id === id);
  if (!i) return toast('Imóvel não encontrado (pode ter sido excluído).', 'error');
  const canEdit = store.can('imoveis.editar');
  const row = (label, v) => `<div class="kv"><span>${esc(label)}</span><strong>${v}</strong></div>`;
  const text = (label, v) => v ? `<div class="block"><h4>${esc(label)}</h4><p>${esc(v)}</p></div>` : '';
  modal({
    title: i.nome, size: 'lg',
    body: `
      <div class="tabs" role="tablist"><button class="tab active" data-tab="det">Detalhes</button><button class="tab" data-tab="hist">${icon('history')} Histórico e comentários</button></div>
      <div data-pane="det">
        <div class="detail-head">
          <div>${badge(i.status, L.imovelStatus[i.status])} ${i.favorito ? badge('VISITA_AGENDADA', '★ Favorito') : ''}</div>
          <div class="price big"><strong>${money(i.valor)}</strong><span>${i.negocio === 'COMPRA' ? ' (compra)' : '/mês'}</span></div>
        </div>
        ${safeUrl(i.link) ? `<a class="btn btn-ghost btn-sm" href="${esc(safeUrl(i.link))}" target="_blank" rel="noopener noreferrer">${icon('link')} Abrir anúncio</a>` : ''}
        <div class="kv-grid">
          ${row('Condomínio', money(i.condominio))}${row('IPTU', money(i.iptu))}
          ${row('Custo mensal total', money(total(i)))}${row('Área', num(i.area, ' m²'))}
          ${row('Quartos', num(i.quartos))}${row('Banheiros', num(i.banheiros))}${row('Vagas', num(i.vagas))}
          ${row('Bairro', esc(i.bairro || '—'))}${row('Localização', esc(i.localizacao || '—'))}
          ${row('Visita', esc(i.dataVisita ? fmtDateTime(i.dataVisita) : '—'))}
          ${row('Cadastrado por', esc(store.nomePessoa(i.criadoPor)))}${row('Em', esc(fmtDateTime(i.criadoEm)))}
          ${row('Última alteração', esc(`${store.nomePessoa(i.atualizadoPor)} · ${fmtDateTime(i.atualizadoEm)}`))}
        </div>
        ${text('Descrição', i.descricao)}
        <div class="grid two">${text('👍 Pontos positivos', i.pontosPositivos)}${text('👎 Pontos negativos', i.pontosNegativos)}</div>
        ${text('Observações', i.observacoes)}
      </div>
      <div data-pane="hist" hidden>${commentBox(store.can('imoveis.comentar'))}<div class="hist"><div class="center"><span class="spinner dark"></span></div></div></div>`,
    footer: `
      ${store.can('imoveis.excluir') ? `<button class="btn btn-danger-ghost" data-del>${icon('trash')} Excluir</button>` : ''}
      <span class="spacer"></span>
      ${store.can('imoveis.status') ? `<select class="status-select" data-st aria-label="Alterar status">${options(L.imovelStatus, i.status)}</select>` : ''}
      ${canEdit ? `<button class="btn btn-ghost" data-fav>${icon('star')} ${i.favorito ? 'Desfavoritar' : 'Favoritar'}</button>
      <button class="btn btn-primary" data-edit>${icon('edit')} Editar</button>` : ''}`,
    onMount: (el, close) => {
      let histLoaded = false;
      const loadHist = async () => {
        try { el.querySelector('.hist').innerHTML = historyHtml(await call('imoveis.historico', { id })); histLoaded = true; }
        catch (e) { el.querySelector('.hist').innerHTML = `<p class="muted">${esc(e.message)}</p>`; }
      };
      el.querySelectorAll('[data-tab]').forEach((t) => t.addEventListener('click', () => {
        el.querySelectorAll('[data-tab]').forEach((x) => x.classList.toggle('active', x === t));
        el.querySelectorAll('[data-pane]').forEach((p) => { p.hidden = p.dataset.pane !== t.dataset.tab; });
        if (t.dataset.tab === 'hist' && !histLoaded) loadHist();
      }));
      el.querySelector('[data-edit]')?.addEventListener('click', () => { close(); openForm(store.imoveis.find((x) => x.id === id)); });
      el.querySelector('[data-fav]')?.addEventListener('click', async (e) => { await toggleFav(id, e.currentTarget); close(); });
      el.querySelector('[data-st]')?.addEventListener('change', async (e) => { await changeStatus(id, e.target.value, e.target); close(); openImovel(id); });
      el.querySelector('[data-del]')?.addEventListener('click', async () => {
        const ok = await confirmDialog({ title: 'Excluir imóvel?', message: `"${i.nome}" sai da lista para os dois. O histórico é mantido para auditoria.`, confirmLabel: 'Excluir' });
        if (!ok) return;
        try {
          const cur = store.imoveis.find((x) => x.id === id);
          await call('imoveis.excluir', { id, versao: cur.versao });
          store.upsert('imoveis', { id, excluido: true });
          toast('Imóvel excluído.');
          close();
        } catch (e) { handleError(e); }
      });
      el.querySelector('[data-comment]')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.currentTarget;
        await withBusy(f.querySelector('button'), async () => {
          try { await call('imoveis.comentar', { id, texto: f.texto.value }); f.reset(); toast('Comentário registrado.'); await loadHist(); }
          catch (err) { handleError(err, f); }
        });
      });
    }
  });
}

// ------------------------------------------------------------------ Comparação
function openCompare(ids) {
  const list = ids.map((id) => store.imoveis.find((x) => x.id === id)).filter(Boolean);
  if (list.length < 2) return toast('Selecione pelo menos dois imóveis.', 'info');
  // best: 'min' = menor é melhor, 'max' = maior é melhor
  const rows = [
    ['Valor', (i) => i.valor, money, 'min'],
    ['Condomínio', (i) => i.condominio, money, 'min'],
    ['IPTU', (i) => i.iptu, money, 'min'],
    ['Custo mensal total', total, money, 'min'],
    ['Bairro', (i) => i.bairro, esc],
    ['Localização', (i) => i.localizacao, esc],
    ['Área', (i) => i.area, (v) => num(v, ' m²'), 'max'],
    ['R$/m²', (i) => (i.area ? Math.round((Number(i.valor) || 0) / i.area) : null), (v) => (v ? money(v) : '—'), 'min'],
    ['Quartos', (i) => i.quartos, num, 'max'],
    ['Banheiros', (i) => i.banheiros, num, 'max'],
    ['Vagas', (i) => i.vagas, num, 'max'],
    ['Status', (i) => i.status, (v) => badge(v, L.imovelStatus[v])],
    ['Pontos positivos', (i) => i.pontosPositivos, (v) => esc(v || '—')],
    ['Pontos negativos', (i) => i.pontosNegativos, (v) => esc(v || '—')]
  ];
  const body = `
    <p class="muted small">Linhas destacadas têm valores diferentes. <span class="best-sample">Verde</span> = melhor valor da linha.</p>
    <div class="table-wrap"><table class="table compare">
      <thead><tr><th></th>${list.map((i) => `<th>${esc(i.nome)}${safeUrl(i.link) ? ` <a href="${esc(safeUrl(i.link))}" target="_blank" rel="noopener noreferrer" title="Anúncio">${icon('link')}</a>` : ''}</th>`).join('')}</tr></thead>
      <tbody>${rows.map(([label, get, fmt, best]) => {
        const vals = list.map(get);
        const differs = new Set(vals.map((v) => JSON.stringify(v ?? null))).size > 1;
        let bestVal = null;
        const nums = vals.filter((v) => v !== null && v !== undefined && v !== '' && !isNaN(v)).map(Number);
        if (best && differs && nums.length > 1) bestVal = best === 'min' ? Math.min(...nums) : Math.max(...nums);
        return `<tr class="${differs ? 'diff' : ''}"><th>${esc(label)}</th>${vals.map((v) =>
          `<td class="${bestVal !== null && Number(v) === bestVal && v !== null && v !== '' ? 'best' : ''}">${fmt(v)}</td>`).join('')}</tr>`;
      }).join('')}</tbody></table></div>`;
  modal({ title: `Comparando ${list.length} imóveis`, size: 'xl', body });
}
