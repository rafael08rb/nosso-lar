// Administração: usuários e permissões, auditoria e configurações.
// O backend recusa tudo aqui para quem não é ADMIN; esconder o menu é só conveniência.
import { call, store } from '../api.js';
import {
  esc, icon, fmtDateTime, L, badge, options, modal, confirmDialog, toast, field, formData,
  validateForm, withBusy, emptyState, uid, money
} from '../ui.js';
import { handleError } from './common.js';

let tab = 'usuarios';

export function mount(root, { setSubtitle }) {
  setSubtitle('Acessos, perfis, auditoria e configurações');
  root.innerHTML = `
    <div class="tabs big">
      <button class="tab" data-tab="usuarios">${icon('users')} Usuários</button>
      <button class="tab" data-tab="auditoria">${icon('shield')} Auditoria</button>
      <button class="tab" data-tab="config">${icon('settings')} Configurações</button>
    </div>
    <div id="adm"></div>`;
  const box = root.querySelector('#adm');
  const show = (t) => {
    tab = t;
    root.querySelectorAll('[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === t));
    ({ usuarios: Users, auditoria: Audit, config: Config })[t](box);
  };
  root.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
  show(tab);
  // Sincronização periódica não redesenha a área admin (evita perder filtros/edição).
  return { update: () => {} };
}

// ------------------------------------------------------------------ Usuários
async function Users(box) {
  box.innerHTML = `<div class="center pad"><span class="spinner dark big"></span></div>`;
  let users;
  try { users = await call('admin.usuarios.listar'); } catch (e) { box.innerHTML = `<div class="card">${esc(e.message)}</div>`; return; }
  const c = (fn) => users.filter(fn).length;
  box.innerHTML = `
    <div class="grid kpis six">
      ${mini('Usuários', users.length)}${mini('Ativos', c((u) => u.status === 'ATIVO'))}
      ${mini('Desativados/revogados', c((u) => u.status !== 'ATIVO'))}${mini('Administradores', c((u) => u.perfil === 'ADMIN' && u.status === 'ATIVO'))}
      ${mini('Colaboradores', c((u) => u.perfil === 'COLABORADOR' && u.status === 'ATIVO'))}${mini('Visualizadores', c((u) => u.perfil === 'VISUALIZADOR' && u.status === 'ATIVO'))}
    </div>
    <div class="card">
      <div class="card-head"><h3>Pessoas com acesso</h3><button class="btn btn-primary" id="add-user">${icon('plus')} Autorizar pessoa</button></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Nome</th><th>E-mail Google</th><th>Perfil</th><th>Situação</th><th>Autorizado em</th><th>Autorizado por</th><th>Último acesso</th><th></th></tr></thead>
        <tbody>${users.map((u) => `
          <tr data-id="${esc(u.id)}" class="${u.status !== 'ATIVO' ? 'dim' : ''}">
            <td><strong>${esc(u.nome || '—')}</strong>${u.id === store.user.id ? ' <span class="tag">você</span>' : ''}</td>
            <td>${esc(u.email)}${u.vinculadoGoogle ? '' : ' <small class="muted" title="Ainda não fez o primeiro login">(aguardando 1º login)</small>'}</td>
            <td>${badge(u.perfil, L.perfil[u.perfil])}</td>
            <td>${badge(u.status, L.userStatus[u.status])}</td>
            <td>${esc(fmtDateTime(u.autorizadoEm))}</td>
            <td>${esc(u.autorizadoPorNome || '—')}</td>
            <td>${esc(u.ultimoAcesso ? fmtDateTime(u.ultimoAcesso) : 'Nunca')}</td>
            <td class="actions">
              <button class="icon-btn" data-a="edit" title="Editar nome e perfil">${icon('edit')}</button>
              ${u.id === store.user.id ? '' : u.status === 'ATIVO'
                ? `<button class="btn btn-ghost btn-sm" data-a="INATIVO">Desativar</button><button class="btn btn-danger-ghost btn-sm" data-a="REVOGADO">Revogar</button>`
                : u.status === 'INATIVO' ? `<button class="btn btn-ghost btn-sm" data-a="ATIVO">Reativar</button><button class="btn btn-danger-ghost btn-sm" data-a="REVOGADO">Revogar</button>`
                : `<button class="btn btn-ghost btn-sm" data-a="ATIVO">Reautorizar</button>`}
            </td>
          </tr>`).join('')}</tbody></table></div>
      <p class="muted small mt">${icon('info')} A pessoa entra com a própria conta Google. Desativar ou revogar derruba a sessão na hora; os registros que ela fez continuam no histórico.</p>
    </div>
    <div class="card perms">
      <h3>O que cada perfil pode fazer</h3>
      <div class="grid three">
        <div><h4>${badge('ADMIN', 'Administrador')}</h4><p>Tudo, incluindo usuários, perfis, auditoria, configurações e exclusões.</p></div>
        <div><h4>${badge('COLABORADOR', 'Colaborador')}</h4><p>Cadastra e edita imóveis e compras, muda status, responsáveis, prioridades e valores pagos. Não exclui nem gerencia acessos.</p></div>
        <div><h4>${badge('VISUALIZADOR', 'Visualizador')}</h4><p>Só consulta dashboard, imóveis, compras e históricos.</p></div>
      </div>
    </div>`;

  box.querySelector('#add-user').onclick = () => userForm(null, () => Users(box));
  box.querySelectorAll('[data-a]').forEach((b) => b.addEventListener('click', async () => {
    const u = users.find((x) => x.id === b.closest('[data-id]').dataset.id);
    if (b.dataset.a === 'edit') return userForm(u, () => Users(box));
    const status = b.dataset.a;
    const msgs = {
      INATIVO: [`Desativar ${u.nome || u.email}?`, 'A pessoa perde o acesso imediatamente, mas pode ser reativada depois. Nada que ela registrou é apagado.', 'Desativar'],
      REVOGADO: [`Revogar o acesso de ${u.nome || u.email}?`, 'O acesso é revogado e o vínculo com a conta Google é desfeito. Para voltar, será preciso autorizar o e-mail de novo. O histórico é preservado.', 'Revogar acesso'],
      ATIVO: [`Reativar ${u.nome || u.email}?`, `A pessoa volta a entrar com o perfil ${L.perfil[u.perfil]}.`, 'Reativar']
    }[status];
    if (status === 'ATIVO' && u.status === 'REVOGADO') {
      return userForm({ ...u, reautorizar: true }, () => Users(box));
    }
    const ok = await confirmDialog({ title: msgs[0], message: msgs[1], confirmLabel: msgs[2], danger: status !== 'ATIVO' });
    if (!ok) return;
    await withBusy(b, async () => {
      try {
        await call('admin.usuarios.status', { id: u.id, versao: u.versao, status });
        toast('Situação atualizada.');
        Users(box);
      } catch (e) { handleError(e); if (e.code === 'CONFLICT') Users(box); }
    });
  }));
}

const mini = (label, v) => `<div class="kpi compact"><span class="kpi-label">${esc(label)}</span><strong class="kpi-value">${esc(v)}</strong></div>`;

function userForm(u, done) {
  const isNew = !u || u.reautorizar;
  const requestId = uid();
  modal({
    title: u?.reautorizar ? 'Reautorizar acesso' : u ? 'Editar usuário' : 'Autorizar nova pessoa', size: 'md',
    body: `<form class="form-grid one" novalidate>
      ${field('E-mail Google *', `<input name="email" type="email" required ${u ? 'readonly' : ''} value="${esc(u?.email || '')}" placeholder="nome@gmail.com" autocomplete="off">`,
        { hint: u ? '' : 'Precisa ser o e-mail da conta Google que a pessoa usa para entrar.' })}
      ${field('Nome', `<input name="nome" maxlength="80" value="${esc(u?.nome || '')}" placeholder="Opcional: preenchido pelo Google no 1º login">`)}
      ${field('Perfil *', `<select name="perfil" required>${options(L.perfil, u?.perfil || 'COLABORADOR')}</select>`)}
    </form>`,
    footer: `<button class="btn btn-ghost" data-close>Cancelar</button><button class="btn btn-primary" data-save>${icon('check')} ${isNew ? 'Autorizar acesso' : 'Salvar'}</button>`,
    onMount: (el, close) => {
      const form = el.querySelector('form');
      const save = () => withBusy(el.querySelector('[data-save]'), async () => {
        if (!validateForm(form)) return;
        const d = formData(form);
        try {
          if (isNew) await call('admin.usuarios.criar', { data: d, requestId });
          else await call('admin.usuarios.editar', { id: u.id, versao: u.versao, data: { nome: d.nome, perfil: d.perfil } });
          toast(isNew ? 'Acesso autorizado. Envie o link do app para a pessoa.' : 'Usuário atualizado.');
          close(); done();
          store.load().catch(() => {});
        } catch (e) { handleError(e, form); }
      });
      el.querySelector('[data-save]').addEventListener('click', save);
      form.addEventListener('submit', (e) => { e.preventDefault(); save(); });
    }
  });
}

// ------------------------------------------------------------------ Auditoria
const auditFilters = { fonte: 'TODAS', usuario: '', operacao: '', entidade: '', de: '', ate: '' };

async function Audit(box) {
  box.innerHTML = `
    <div class="card">
      <form class="filters show inline" id="aud-f">
        ${field('Fonte', `<select name="fonte">${options({ TODAS: 'Tudo', AUDITORIA: 'Segurança e administração', HISTORICO: 'Imóveis e compras' }, auditFilters.fonte)}</select>`)}
        ${field('Usuário (e-mail)', `<input name="usuario" type="email" value="${esc(auditFilters.usuario)}" placeholder="todos">`)}
        ${field('Operação', `<select name="operacao">${options(L.operacao, auditFilters.operacao, { empty: 'Todas' })}</select>`)}
        ${field('Tipo de registro', `<select name="entidade">${options(L.entidade, auditFilters.entidade, { empty: 'Todos' })}</select>`)}
        ${field('De', `<input name="de" type="date" value="${esc(auditFilters.de)}">`)}
        ${field('Até', `<input name="ate" type="date" value="${esc(auditFilters.ate)}">`)}
        <button class="btn btn-primary btn-sm" type="submit">${icon('search')} Filtrar</button>
      </form>
      <div id="aud-list"><div class="center pad"><span class="spinner dark"></span></div></div>
    </div>`;
  const form = box.querySelector('#aud-f');
  const load = async () => {
    Object.assign(auditFilters, Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v).trim()])));
    const list = box.querySelector('#aud-list');
    list.innerHTML = `<div class="center pad"><span class="spinner dark"></span></div>`;
    try {
      const r = await call('admin.auditoria.listar', { ...auditFilters, limite: 500 });
      list.innerHTML = r.itens.length ? `
        <p class="muted small">${r.total} registros${r.total > r.itens.length ? ` (mostrando ${r.itens.length})` : ''}</p>
        <div class="table-wrap"><table class="table audit">
          <thead><tr><th>Data/hora</th><th>Usuário</th><th>Operação</th><th>Registro</th><th>Antes</th><th>Depois</th><th>Detalhe</th></tr></thead>
          <tbody>${r.itens.map((a) => `
            <tr class="${a.resultado === 'NEGADO' ? 'denied' : ''}">
              <td class="nowrap">${esc(fmtDateTime(a.dataHora))}</td>
              <td>${esc(a.usuarioNome || '')}<br><small class="muted">${esc(a.usuarioEmail)}</small></td>
              <td>${esc(L.operacao[a.operacao] || a.operacao)}${a.resultado === 'NEGADO' ? ' ' + badge('ALTA', 'negado') : ''}</td>
              <td>${esc(L.entidade[a.entidade] || a.entidade)}${a.campo ? ` · ${esc(L.campo[a.campo] || a.campo)}` : ''}<br><small class="muted mono">${esc(a.entidadeId)}</small></td>
              <td class="val">${val(a.valorAnterior)}</td><td class="val">${val(a.valorNovo)}</td>
              <td>${esc(a.detalhe || a.comentario || '')}</td>
            </tr>`).join('')}</tbody></table></div>`
        : emptyState('shield', 'Nenhum registro', 'Nada encontrado com esses filtros.');
    } catch (e) { list.innerHTML = `<p>${esc(e.message)}</p>`; }
  };
  form.addEventListener('submit', (e) => { e.preventDefault(); load(); });
  load();
}

function val(v) {
  if (v === null || v === undefined || v === '') return '<span class="muted">—</span>';
  const s = typeof v === 'object' ? JSON.stringify(v) : String(v);
  return `<code title="${esc(s)}">${esc(s.length > 80 ? s.slice(0, 80) + '…' : s)}</code>`;
}

// ------------------------------------------------------------------ Configurações
async function Config(box) {
  box.innerHTML = `<div class="center pad"><span class="spinner dark big"></span></div>`;
  let cfg;
  try { cfg = await call('admin.config.obter'); } catch (e) { box.innerHTML = `<div class="card">${esc(e.message)}</div>`; return; }
  box.innerHTML = `
    <div class="grid two">
      <div class="card">
        <h3>Configurações gerais</h3>
        <form class="form-grid one" novalidate id="cfg">
          ${field('Nome da casa', `<input name="nomeCasa" maxlength="60" value="${esc(cfg.nomeCasa)}">`)}
          ${field('Orçamento total para compras (R$)', `<input name="orcamentoCompras" type="number" min="0" step="0.01" value="${esc(cfg.orcamentoCompras || '')}">`, { hint: 'Usado no dashboard para comparar com o gasto.' })}
          ${field('Teto de custo mensal do imóvel (R$)', `<input name="orcamentoAluguelMax" type="number" min="0" step="0.01" value="${esc(cfg.orcamentoAluguelMax || '')}">`)}
          ${field('Duração da sessão (horas)', `<input name="duracaoSessaoHoras" type="number" min="1" max="168" step="1" value="${esc(cfg.duracaoSessaoHoras)}">`, { hint: 'Depois disso, a pessoa entra com o Google de novo.' })}
          ${field('Sincronização automática (segundos)', `<input name="intervaloSyncSegundos" type="number" min="15" max="600" step="1" value="${esc(cfg.intervaloSyncSegundos)}">`)}
          <div><button class="btn btn-primary" type="submit">${icon('check')} Salvar configurações</button></div>
        </form>
      </div>
      <div class="card">
        <h3>Categorias de compras</h3>
        <div class="tags">${store.categorias.map((c) => `<span class="tag big">${esc(c)}</span>`).join('')}</div>
        <form class="row gap-sm mt" id="cat" novalidate>
          <input name="nome" required maxlength="40" placeholder="Nova categoria">
          <button class="btn btn-ghost" type="submit">${icon('plus')} Adicionar</button>
        </form>
        <p class="muted small mt">Orçamento atual: ${money(cfg.orcamentoCompras)}.</p>
      </div>
      <div class="card">
        <h3>Backup e migração</h3>
        <p class="muted small">Baixa todos os dados (imóveis, compras, usuários, histórico, auditoria e configurações) em JSON. Serve como backup e como entrada do script de migração para Postgres/Supabase. Trate o arquivo como confidencial.</p>
        <button class="btn btn-ghost" id="export">${icon('copy')} Exportar dados (JSON)</button>
      </div>
    </div>`;
  const f = box.querySelector('#cfg');
  f.addEventListener('submit', (e) => {
    e.preventDefault();
    withBusy(f.querySelector('button[type=submit]'), async () => {
      if (!validateForm(f)) return;
      try {
        await call('admin.config.salvar', { data: formData(f) });
        toast('Configurações salvas.');
        await store.load();
        Config(box);
      } catch (err) { handleError(err, f); }
    });
  });
  const ex = box.querySelector('#export');
  ex.addEventListener('click', () => withBusy(ex, async () => {
    try {
      const data = await call('admin.exportar');
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `nosso-lar-backup-${data.exportadoEm.slice(0, 10)}.json`;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      toast('Backup gerado.');
    } catch (err) { handleError(err); }
  }));
  const cf = box.querySelector('#cat');
  cf.addEventListener('submit', (e) => {
    e.preventDefault();
    withBusy(cf.querySelector('button'), async () => {
      if (!validateForm(cf)) return;
      try {
        store.categorias = await call('categorias.adicionar', { nome: cf.nome.value.trim() });
        toast('Categoria adicionada.');
        Config(box);
      } catch (err) { handleError(err, cf); }
    });
  });
}
