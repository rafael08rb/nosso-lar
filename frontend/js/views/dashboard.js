// Dashboard: indicadores calculados no backend a partir da planilha.
import { call, store } from "../api.js";
import {
  esc,
  icon,
  money,
  moneyShort,
  fmtDate,
  fmtDateTime,
  timeAgo,
  L,
  badge,
  barChart,
  donut,
  emptyState,
} from "../ui.js";
import { openImovel } from "./imoveis.js";
import { openCompra } from "./compras.js";
import { describeChange } from "./common.js";

export function mount(root, { setSubtitle }) {
  let alive = true;
  let loading = false;
  root.innerHTML = skeleton();
  setSubtitle(
    `Olá, ${(store.user.nome || "").split(" ")[0] || "bem-vindo(a)"}! Veja como está o planejamento.`,
  );

  async function load() {
    if (loading) return;
    loading = true;
    try {
      const d = await call("dashboard.obter");
      if (alive) render(root, d);
    } catch (e) {
      if (alive) root.innerHTML = `<div class="card">${esc(e.message)}</div>`;
    } finally {
      loading = false;
    }
  }
  load();

  root.addEventListener("click", (e) => {
    const a = e.target.closest("[data-open]");
    if (!a) return;
    const [kind, id] = a.dataset.open.split(":");
    if (kind === "im") openImovel(id);
    else openCompra(id);
  });

  return {
    update: load,
    destroy: () => {
      alive = false;
    },
  };
}

const skeleton = () =>
  `<div class="grid kpis">${'<div class="kpi sk"></div>'.repeat(6)}</div><div class="grid two"><div class="card sk tall"></div><div class="card sk tall"></div></div>`;

function kpi(label, value, ic, tone = "terra", sub = "", href = "") {
  const tag = href ? "a" : "div";
  return `<${tag} ${href ? `href="${href}"` : ""} class="kpi tone-${tone}">
    <div class="kpi-head"><span class="kpi-ic">${icon(ic)}</span><span class="kpi-label">${esc(label)}</span></div>
    <strong class="kpi-value" title="${esc(value)}">${esc(value)}</strong>${sub ? `<small title="${esc(sub)}">${esc(sub)}</small>` : ""}
  </${tag}>`;
}

function render(root, d) {
  const im = d.imoveis,
    cp = d.compras;
  const vazio = im.total === 0 && cp.total === 0;
  const orc = cp.orcamento || 0;
  root.innerHTML = `
    ${
      vazio
        ? `<div class="card hero">
      <div><h2>Vamos começar a montar o nosso lar?</h2>
      <p>Cadastre os imóveis que vocês estão olhando e a lista do que precisam comprar. Tudo fica salvo e aparece para os dois.</p>
      <div class="row gap">
        ${store.can("imoveis.criar") ? `<a class="btn btn-primary" href="#/imoveis?novo=1">${icon("building")} Cadastrar imóvel</a>` : ""}
        ${store.can("compras.criar") ? `<a class="btn btn-ghost" href="#/compras?novo=1">${icon("cart")} Adicionar item</a>` : ""}
      </div></div><div class="hero-ic">${icon("home")}</div></div>`
        : ""
    }

    <section class="section">
      <div class="section-head"><h2>${icon("building")} Imóveis</h2><a href="#/imoveis" class="link">Ver todos</a></div>
      <div class="grid kpis">
        ${kpi("Cadastrados", im.total, "building", "terra", "", "#/imoveis")}
        ${kpi("Em análise", im.emAnalise, "search", "info")}
        ${kpi("Favoritos", im.favoritos, "star", "amber")}
        ${kpi("Visitas agendadas", im.visitasAgendadas, "calendar", "sage")}
        ${kpi("Aprovados", im.aprovados, "check", "ok")}
        ${kpi("Descartados", im.descartados, "x", "muted")}
      </div>
    </section>

    <section class="section">
      <div class="section-head"><h2>${icon("cart")} Compras da casa</h2><a href="#/compras" class="link">Ver lista</a></div>
      <div class="grid kpis">
        ${kpi("Itens planejados", cp.total, "list", "terra", "", "#/compras")}
        ${kpi("Comprados", cp.comprados, "check", "ok")}
        ${kpi("Pendentes", cp.pendentes, "cart", "amber")}
        ${kpi("Pesquisando preços", cp.emPesquisa, "search", "info")}
        ${kpi("Estimado", moneyShort(cp.valorEstimado), "money", "sage", orc ? `Orçamento: ${moneyShort(orc)}` : "")}
        ${kpi("Gasto até agora", moneyShort(cp.valorGasto), "money", "terra", cp.comprados ? (cp.diferencaComprados >= 0 ? `Economia de ${moneyShort(cp.diferencaComprados)}` : `${moneyShort(-cp.diferencaComprados)} acima do estimado`) : "")}
      </div>
    </section>

    <div class="grid two">
      <div class="card">
        <div class="card-head"><h3>Progresso das compras</h3></div>
        <div class="progress-wrap">
          ${donut(cp.percentualConclusao, "concluído")}
          <ul class="legend">
            <li><span class="dot tone-bg-ok"></span>${cp.comprados} comprados/entregues</li>
            <li><span class="dot tone-bg-amber"></span>${cp.planejados} planejados</li>
            <li><span class="dot tone-bg-info"></span>${cp.emPesquisa} em pesquisa</li>
            <li><span class="dot tone-bg-neutral"></span>${cp.pendentes - cp.planejados - cp.emPesquisa} a decidir</li>
          </ul>
        </div>
        ${
          orc
            ? `<div class="budget"><div class="row between"><span>Gasto vs. orçamento</span><strong>${money(cp.valorGasto)} / ${money(orc)}</strong></div>
          <div class="bar-track"><div class="bar-fill ${cp.valorGasto > orc ? "tone-bg-danger" : "tone-bg-terra"}" style="width:${Math.min(100, (cp.valorGasto / orc) * 100)}%"></div></div></div>`
            : ""
        }
      </div>
      <div class="card">
        <div class="card-head"><h3>Quem cuida do quê</h3><small class="muted">itens ativos por responsável</small></div>
        ${barChart(
          cp.porResponsavel.map((r) => ({
            label: store.nomePessoa(r.responsavel),
            value: r.itens,
            sub: `${r.comprados} comprados · ${money(r.gasto)} gastos`,
            tone: r.responsavel === "COMPARTILHADO" ? "sage" : "terra",
          })),
          { format: (v) => `${v} ${v === 1 ? "item" : "itens"}` },
        )}
      </div>
    </div>

    <div class="grid three">
      <div class="card">
        <div class="card-head"><h3>${icon("alert")} Prioridade alta</h3></div>
        ${listCompras(cp.prioritarios, "Nenhum item urgente pendente.")}
      </div>
      <div class="card">
        <div class="card-head"><h3>${icon("calendar")} Próximas compras</h3></div>
        ${listCompras(cp.proximasCompras, "Defina datas previstas para ver o que vem a seguir.", true)}
      </div>
      <div class="card">
        <div class="card-head"><h3>${icon("star")} Imóveis favoritos</h3></div>
        ${
          im.listaFavoritos.length
            ? `<ul class="mini-list">${im.listaFavoritos
                .map(
                  (i) => `
          <li data-open="im:${esc(i.id)}" class="clickable"><div><strong>${esc(i.nome)}</strong><small class="muted">${esc(i.bairro || "Sem bairro")}</small></div>
          <div class="right"><strong>${money((i.valor || 0) + (i.condominio || 0))}</strong>${badge(i.status, L.imovelStatus[i.status])}</div></li>`,
                )
                .join("")}</ul>`
            : '<p class="muted small">Marque imóveis com a estrela para acompanhar aqui.</p>'
        }
        ${
          im.proximasVisitas.length
            ? `<h4 class="mt">Próximas visitas</h4><ul class="mini-list">${im.proximasVisitas
                .map(
                  (i) => `
          <li data-open="im:${esc(i.id)}" class="clickable"><div><strong>${esc(i.nome)}</strong><small class="muted">${esc(i.bairro || "")}</small></div><span>${esc(fmtDateTime(i.dataVisita))}</span></li>`,
                )
                .join("")}</ul>`
            : ""
        }
      </div>
    </div>

    <div class="grid two">
      <div class="card">
        <div class="card-head"><h3>Gastos por categoria</h3><small class="muted">estimado (claro) × gasto (escuro)</small></div>
        ${barChart(
          cp.porCategoria
            .slice(0, 8)
            .map((c) => ({
              label: c.categoria,
              value: c.estimado,
              value2: c.gasto,
              sub: `${c.itens} ${c.itens === 1 ? "item" : "itens"} · gasto ${money(c.gasto)}`,
            })),
          { tone: "sand" },
        )}
      </div>
      <div class="card">
        <div class="card-head"><h3>${icon("history")} Últimas atividades</h3></div>
        ${d.atividades.length ? `<ul class="timeline">${d.atividades.map(activity).join("")}</ul>` : emptyState("history", "Nada por aqui ainda", "As alterações dos dois aparecem aqui.")}
      </div>
    </div>`;
}

function listCompras(items, emptyText, showDate) {
  if (!items.length) return `<p class="muted small">${esc(emptyText)}</p>`;
  return `<ul class="mini-list">${items
    .map(
      (c) => `
    <li data-open="cp:${esc(c.id)}" class="clickable">
      <div><strong>${esc(c.nome)}</strong><small class="muted">${esc(c.categoria)} · ${esc(store.nomePessoa(c.responsavel))}</small></div>
      <div class="right"><strong>${money((c.valorEstimado || 0) * (c.quantidade || 1))}</strong>
      ${showDate ? `<small>${esc(fmtDate(c.dataPrevista))}</small>` : badge(c.status, L.compraStatus[c.status])}</div>
    </li>`,
    )
    .join("")}</ul>`;
}

function activity(h) {
  const kind = h.entidade === "IMOVEL" ? "im" : "cp";
  return `<li class="clickable" data-open="${kind}:${esc(h.entidadeId)}">
    <span class="tl-dot ${h.entidade === "IMOVEL" ? "tone-bg-terra" : "tone-bg-sage"}"></span>
    <div><p><strong>${esc((h.usuarioNome || h.usuarioEmail || "").split(" ")[0])}</strong> ${esc(describeChange(h))}
    ${h.registroNome ? `em <em>${esc(h.registroNome)}</em>` : ""}</p>
    <small class="muted">${esc(L.entidade[h.entidade])} · ${esc(timeAgo(h.dataHora))}</small></div></li>`;
}
