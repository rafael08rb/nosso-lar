// Helpers compartilhados entre os módulos.
import { store, syncNow } from '../api.js';
import { esc, icon, toast, showErrors, fmtDateTime, fmtDate, emptyState, L, money } from '../ui.js';

export function handleError(e, form) {
  if (e.code === 'VALIDATION' && e.details && form) {
    showErrors(form, e.details);
    toast(e.message, 'error');
  } else if (e.code === 'CONFLICT') {
    toast(e.message, 'error', 6000);
    syncNow({ force: true });
  } else if (!['UNAUTHENTICATED', 'SESSION_EXPIRED', 'ACCOUNT_DISABLED'].includes(e.code)) {
    toast(e.message || 'Algo deu errado.', 'error');
  }
}

export function historyHtml(list) {
  if (!list.length) return emptyState('history', 'Sem histórico', 'Nenhuma alteração registrada.');
  return `<ul class="timeline full">${list.map((h) => `
    <li class="${h.operacao === 'COMENTARIO' ? 'is-comment' : ''}">
      <span class="tl-dot ${h.operacao === 'COMENTARIO' ? 'tone-bg-amber' : h.operacao === 'CADASTRO' ? 'tone-bg-ok' : h.operacao === 'EXCLUSAO' ? 'tone-bg-danger' : 'tone-bg-terra'}"></span>
      <div>
        <p><strong>${esc(h.usuarioNome || h.usuarioEmail)}</strong> ${esc(describeChange(h))}</p>
        <small class="muted">${esc(fmtDateTime(h.dataHora))} · ${esc(h.usuarioEmail)} · ${esc(L.operacao[h.operacao] || h.operacao)}</small>
      </div>
    </li>`).join('')}</ul>`;
}

export const commentBox = (canComment) => canComment ? `
  <form class="comment-box" data-comment>
    <textarea name="texto" rows="2" maxlength="2000" required placeholder="Escreva um comentário para o histórico…"></textarea>
    <button class="btn btn-primary btn-sm" type="submit">${icon('chat')} Comentar</button>
  </form>` : '';

export const personName = (id) => store.nomePessoa(id);

/** Lê parâmetros do hash (#/rota?a=1). */
export function hashParams() {
  const q = location.hash.split('?')[1] || '';
  return new URLSearchParams(q);
}
export function clearHashParams() {
  const base = location.hash.split('?')[0];
  history.replaceState(null, '', base);
}

export function describeChange(h) {
  const campo = L.campo[h.campo] || h.campo;
  const fmt = (v) => {
    if (v === null || v === undefined || v === '') return '—';
    if (h.campo === 'status') return L.imovelStatus[v] || L.compraStatus[v] || v;
    if (h.campo === 'prioridade') return L.prioridade[v] || v;
    if (h.campo === 'responsavel') return store.nomePessoa(v);
    if (h.campo === 'favorito') return v ? 'sim' : 'não';
    if (['valor', 'condominio', 'iptu', 'valorEstimado', 'valorPago'].includes(h.campo)) return money(v);
    if (['dataPrevista', 'dataCompra'].includes(h.campo)) return fmtDate(v);
    if (h.campo === 'dataVisita') return fmtDateTime(v);
    if (typeof v === 'object') return '';
    return String(v).length > 60 ? String(v).slice(0, 60) + '…' : String(v);
  };
  if (h.operacao === 'COMENTARIO') return `comentou: “${h.comentario}”`;
  if (h.operacao === 'CADASTRO') return 'cadastrou';
  if (h.operacao === 'EXCLUSAO') return 'excluiu';
  if (h.operacao === 'DUPLICACAO') return 'criou como cópia de outro item';
  if (h.campo) return `alterou ${campo.toLowerCase()}: ${fmt(h.valorAnterior)} → ${fmt(h.valorNovo)}`;
  return (L.operacao[h.operacao] || h.operacao).toLowerCase();
}

