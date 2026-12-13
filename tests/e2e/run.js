/**
 * Testes E2E: navegador real (Chrome headless) + frontend real + backend real (.gs)
 * com serviços Google simulados. Verifica a UI E o que foi gravado nas "abas".
 *
 * Rodar: NODE_PATH=$(npm root -g) node tests/e2e/run.js
 */
const path = require("path");
const fs = require("fs");
const assert = require("node:assert/strict");
const { chromium } = require("playwright");
const { start } = require("./server");

const SHOTS = path.join(__dirname, "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });
const FAKE_GIS = fs.readFileSync(path.join(__dirname, "fake-gis.js"), "utf8");
const results = [];
const pageErrors = [];
const OPEN_PAGES = [];

async function step(name, fn) {
  const t = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - t });
    console.log("  ✔", name);
  } catch (e) {
    results.push({ name, ok: false, error: e.message });
    console.log(
      "  ✘",
      name,
      "\n    ",
      e.message.split("\n").slice(0, 3).join(" | "),
    );
    for (const [i, p] of OPEN_PAGES.entries()) {
      try {
        console.log(
          "     page",
          i,
          await p.evaluate(() =>
            [...document.querySelectorAll(".modal-backdrop")]
              .map(
                (m) =>
                  m.className +
                  " btns:" +
                  m.querySelectorAll("[data-edit]").length,
              )
              .join(" ; "),
          ),
        );
        await p.screenshot({ path: path.join(SHOTS, `FALHA-${i}.png`) });
      } catch {}
    }
    throw e;
  }
}

function rows(env, sheet) {
  const data = env.sheetRows(sheet);
  const h = data[0];
  return data
    .slice(1)
    .filter((r) => r[0])
    .map((r) => Object.fromEntries(h.map((k, i) => [k, r[i]])));
}

async function newUser(
  browser,
  base,
  identity,
  viewport = { width: 1360, height: 900 },
) {
  const ctx = await browser.newContext({
    viewport,
    locale: "pt-BR",
    timezoneId: "America/Sao_Paulo",
  });
  await ctx.route("https://accounts.google.com/gsi/client", (r) =>
    r.fulfill({ contentType: "text/javascript", body: FAKE_GIS }),
  );
  await ctx.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  await ctx.addInitScript((id) => {
    window.__TEST_IDENTITY = id;
  }, identity);
  const page = await ctx.newPage();
  OPEN_PAGES.push(page);
  page.on("pageerror", (e) =>
    pageErrors.push(`${identity.email}: ${e.message}`),
  );
  page.on("console", (m) => {
    if (m.type() === "error" && !/Failed to load resource/.test(m.text()))
      pageErrors.push(`${identity.email} console: ${m.text()}`);
  });
  await page.goto(base);
  return { ctx, page };
}

async function login(page) {
  await page.click("#fake-google-btn");
}

async function fill(page, sel, values) {
  for (const [name, v] of Object.entries(values)) {
    const el = page.locator(`${sel} [name="${name}"]`);
    const tag = await el.evaluate((e) => e.tagName);
    if (tag === "SELECT") await el.selectOption(String(v));
    else await el.fill(String(v));
  }
}

(async () => {
  const { server, env, port } = await start(0);
  const base = `http://localhost:${port}/`;
  const fsx = require("fs");
  const exe =
    !process.env.E2E_CHROMIUM && fsx.existsSync("/usr/bin/google-chrome")
      ? "/usr/bin/google-chrome"
      : undefined;
  const browser = await chromium.launch({
    executablePath: exe,
    headless: true,
  });
  let ok = true;
  try {
    console.log("Autenticação");
    const intruso = await newUser(browser, base, {
      email: "intruso@gmail.com",
    });
    await step(
      "Auth 4: não autorizado vê mensagem para pedir acesso",
      async () => {
        await login(intruso.page);
        await intruso.page.waitForSelector(".login-msg.error");
        const t = await intruso.page.textContent(".login-msg");
        assert.match(t, /não tem acesso/);
        assert.match(t, /administrador/);
        assert.equal(await intruso.page.locator(".shell").count(), 0);
        await intruso.page.screenshot({
          path: path.join(SHOTS, "01-login-negado.png"),
        });
      },
    );
    await step("Auth 7: token do Google inválido é recusado", async () => {
      await intruso.page.evaluate(() => {
        window.__TEST_IDENTITY = { email: "rafael@gmail.com", badToken: true };
      });
      await login(intruso.page);
      await intruso.page.waitForFunction(() =>
        /inválido|expirado/.test(
          document.querySelector(".login-msg").textContent,
        ),
      );
    });
    await intruso.ctx.close();

    const A = await newUser(browser, base, { email: "rafael@gmail.com" });
    await step(
      "Auth 1: admin faz login e vê dashboard vazio com orientação",
      async () => {
        await login(A.page);
        await A.page.waitForSelector(".hero");
        assert.ok(await A.page.isVisible('a[data-route="admin"]'));
        await A.page.screenshot({
          path: path.join(SHOTS, "02-dashboard-vazio.png"),
          fullPage: true,
        });
      },
    );

    console.log("Administração");
    await step(
      "Perm 1: admin autoriza companheira (colaboradora) e visualizador pela UI",
      async () => {
        await A.page.click('.sidebar a[data-route="admin"]');
        await A.page.click("#add-user");
        await fill(A.page, ".modal", {
          email: " Ana.Silva@Gmail.com ",
          nome: "Ana",
          perfil: "COLABORADOR",
        });
        await A.page.click(".modal [data-save]");
        await A.page.waitForSelector("text=ana.silva@gmail.com");
        await A.page.click("#add-user");
        await fill(A.page, ".modal", {
          email: "visita@gmail.com",
          nome: "Visita",
          perfil: "VISUALIZADOR",
        });
        await A.page.click(".modal [data-save]");
        await A.page.waitForSelector("text=visita@gmail.com");
        const us = rows(env, "Usuarios");
        assert.equal(
          us.find((u) => u.email === "ana.silva@gmail.com").perfil,
          "COLABORADOR",
        );
        assert.equal(
          us.find((u) => u.email === "visita@gmail.com").status,
          "ATIVO",
        );
        await A.page.screenshot({
          path: path.join(SHOTS, "03-admin-usuarios.png"),
          fullPage: true,
        });
      },
    );

    console.log("Imóveis");
    await step(
      "Imóveis 1: cadastrar imóvel (persistido na aba Imoveis)",
      async () => {
        await A.page.click('.sidebar a[data-route="imoveis"]');
        await A.page.click("#im-new");
        await fill(A.page, ".modal", {
          nome: "Apto 2Q Sudoeste",
          link: "https://exemplo.com/a1",
          valor: 3200,
          condominio: 850,
          iptu: 90,
          area: 68,
          quartos: 2,
          banheiros: 2,
          vagas: 1,
          bairro: "Sudoeste",
          localizacao: "SQSW 300",
          pontosPositivos: "Perto do parque",
          pontosNegativos: "Sem varanda",
        });
        await A.page.click(".modal [data-save]");
        await A.page.waitForSelector('.im-card:has-text("Apto 2Q Sudoeste")');
        await A.page.click("#im-new");
        await fill(A.page, ".modal", {
          nome: "Apto Águas Claras",
          valor: 2600,
          condominio: 600,
          area: 72,
          quartos: 3,
          banheiros: 2,
          vagas: 2,
          bairro: "Águas Claras",
          status: "EM_ANALISE",
        });
        await A.page.click(".modal [data-save]");
        await A.page.waitForSelector('.im-card:has-text("Apto Águas Claras")');
        const im = rows(env, "Imoveis");
        assert.equal(im.length, 2);
        const s = im.find((i) => i.nome === "Apto 2Q Sudoeste");
        assert.equal(s.valor, 3200);
        assert.equal(s.bairro, "Sudoeste");
        assert.equal(
          s.criadoPor,
          rows(env, "Usuarios").find((u) => u.email === "rafael@gmail.com").id,
        );
        const link = A.page.locator(
          '.im-card:has-text("Apto 2Q Sudoeste") a:has-text("Anúncio")',
        );
        assert.equal(await link.getAttribute("target"), "_blank");
      },
    );
    await step(
      "Imóveis 1b: validação de formulário (nome obrigatório, link inválido)",
      async () => {
        await A.page.click("#im-new");
        await fill(A.page, ".modal", { link: "javascript:alert(1)" });
        await A.page.click(".modal [data-save]");
        await A.page.waitForSelector(".modal .field-error");
        await A.page.click(".modal [data-close]");
        assert.equal(rows(env, "Imoveis").length, 2);
      },
    );
    await step(
      "Imóveis 3-4: alterar status (tabela) e favoritar (card)",
      async () => {
        await A.page.click('.im-card:has-text("Apto Águas Claras") [data-fav]');
        await A.page.waitForSelector(
          '.im-card:has-text("Apto Águas Claras") .star.on',
        );
        await A.page.waitForSelector("text=Adicionado aos favoritos."); // UI é otimista: espera o servidor confirmar
        await A.page.click('[data-view="table"]');
        await A.page.selectOption(
          'tr:has-text("Apto 2Q Sudoeste") select[data-status]',
          "VISITA_AGENDADA",
        );
        await A.page.waitForSelector("text=Status: Visita agendada");
        const im = rows(env, "Imoveis");
        assert.equal(
          im.find((i) => i.nome === "Apto Águas Claras").favorito,
          true,
        );
        assert.equal(
          im.find((i) => i.nome === "Apto 2Q Sudoeste").status,
          "VISITA_AGENDADA",
        );
        await A.page.screenshot({
          path: path.join(SHOTS, "04-imoveis-tabela.png"),
          fullPage: true,
        });
        await A.page.click('[data-view="cards"]');
      },
    );
    await step(
      "Imóveis 5: comparar dois imóveis com diferenças destacadas",
      async () => {
        await A.page.click('.im-card:has-text("Apto 2Q Sudoeste") .sel');
        await A.page.click('.im-card:has-text("Apto Águas Claras") .sel');
        await A.page.click("#im-compare");
        await A.page.waitForSelector(".compare");
        assert.ok((await A.page.locator(".compare tr.diff").count()) >= 5);
        const best = await A.page
          .locator('.compare tr:has(th:text-is("Quartos")) td.best')
          .textContent();
        assert.equal(best.trim(), "3");
        await A.page.waitForTimeout(400);
        await A.page.screenshot({
          path: path.join(SHOTS, "05-comparacao.png"),
        });
        await A.page.click(".modal [data-close]");
      },
    );
    await step("Imóveis 7: filtros e busca", async () => {
      await A.page.fill("#im-q", "águas");
      await A.page.waitForFunction(
        () => document.querySelectorAll(".im-card").length === 1,
      );
      await A.page.fill("#im-q", "");
      await A.page.click("#im-filters-btn");
      await A.page.selectOption('[data-f="quartos"]', "3");
      await A.page.waitForFunction(
        () => document.querySelectorAll(".im-card").length === 1,
      );
      await A.page.selectOption('[data-f="quartos"]', "");
      await A.page.check('[data-f="favoritos"]');
      await A.page.waitForFunction(
        () => document.querySelectorAll(".im-card").length === 1,
      );
      await A.page.uncheck('[data-f="favoritos"]');
      await A.page.fill('[data-f="precoMax"]', "3000");
      await A.page.waitForFunction(
        () => document.querySelectorAll(".im-card").length === 1,
      );
      await A.page.click("#im-clear");
      await A.page.waitForFunction(
        () => document.querySelectorAll(".im-card").length === 2,
      );
    });

    console.log("Compartilhamento");
    const C = await newUser(browser, base, { email: "ana.silva@gmail.com" });
    await step(
      "Comp 2-3: segunda pessoa entra e vê os imóveis do primeiro",
      async () => {
        await login(C.page);
        await C.page.waitForSelector(".shell");
        assert.equal(
          await C.page.locator('a[data-route="admin"]').count(),
          0,
          "colaboradora não vê menu admin",
        );
        await C.page.click('.sidebar a[data-route="imoveis"]');
        await C.page.waitForSelector('.im-card:has-text("Apto 2Q Sudoeste")');
      },
    );
    await step(
      "Perm 4: colaboradora força #/admin e é barrada (UI e backend)",
      async () => {
        await C.page.evaluate(() => {
          location.hash = "#/admin";
        });
        await C.page.waitForSelector("text=Área restrita a administradores.");
        assert.equal(await C.page.textContent("#page-title"), "Visão geral");
        const r = await C.page.evaluate(async () => {
          const s = JSON.parse(localStorage.getItem("nossolar.session"));
          const res = await fetch("/api", {
            method: "POST",
            body: JSON.stringify({
              action: "admin.usuarios.criar",
              session: s.token,
              payload: { data: { email: "hack@x.com", perfil: "ADMIN" } },
            }),
          });
          return res.json();
        });
        assert.equal(r.error.code, "FORBIDDEN");
        const r2 = await C.page.evaluate(async () => {
          const s = JSON.parse(localStorage.getItem("nossolar.session"));
          const me = await (
            await fetch("/api", {
              method: "POST",
              body: JSON.stringify({
                action: "auth.me",
                session: s.token,
                payload: { perfil: "ADMIN" },
              }),
            })
          ).json();
          return me.data.perfil;
        });
        assert.equal(r2, "COLABORADOR");
        assert.ok(!rows(env, "Usuarios").some((u) => u.email === "hack@x.com"));
      },
    );
    await step("Comp 4: segunda pessoa edita o imóvel", async () => {
      await C.page.click('.sidebar a[data-route="imoveis"]');
      await C.page.click('.im-card:has-text("Apto 2Q Sudoeste") .im-body');
      await C.page.click(".modal [data-edit]");
      await C.page.fill('.modal [name="valor"]', "3050");
      await C.page.fill(
        '.modal [name="observacoes"]',
        "Proprietário aceitou R$ 3.050",
      );
      await C.page.click(".modal [data-save]");
      await C.page.waitForSelector("text=Imóvel atualizado.");
      assert.equal(
        rows(env, "Imoveis").find((i) => i.nome === "Apto 2Q Sudoeste").valor,
        3050,
      );
    });
    await step(
      "Comp 5-6: primeiro usuário vê a alteração (sincronização) e o histórico identifica quem fez",
      async () => {
        await A.page.click("#sync");
        await A.page.waitForSelector('.im-card:has-text("R$ 3.050")');
        await A.page.click('.im-card:has-text("Apto 2Q Sudoeste") .im-body');
        await A.page.click('.modal [data-tab="hist"]');
        await A.page.waitForSelector(".modal .timeline");
        const txt = await A.page.textContent(".modal .timeline");
        assert.match(
          txt,
          /Ana.*alterou valor: R\$\s?3\.200,00 → R\$\s?3\.050,00/s,
        );
        assert.match(txt, /rafael@gmail\.com/);
        assert.match(txt, /cadastrou/);
        await A.page.fill(
          ".modal [data-comment] textarea",
          "Vamos visitar sábado",
        );
        await A.page.click(".modal [data-comment] button");
        await A.page.waitForFunction(() =>
          /Vamos visitar sábado/.test(
            document.querySelector(".modal .timeline").textContent,
          ),
        );
        await A.page.screenshot({
          path: path.join(SHOTS, "06-historico-imovel.png"),
        });
        await A.page.click(".modal [data-close]");
      },
    );
    await step(
      "Conflito: edição simultânea com versão antiga é recusada sem sobrescrever",
      async () => {
        // A abre o formulário com a versão atual; C altera antes; A tenta salvar.
        await A.page.click('.im-card:has-text("Apto Águas Claras") .im-body');
        await A.page.click(".modal [data-edit]");
        await C.page.click("#sync");
        await C.page.waitForSelector('.im-card:has-text("Apto Águas Claras")');
        await C.page.click('.im-card:has-text("Apto Águas Claras") .im-body');
        await C.page.click(".modal [data-edit]");
        await C.page.fill('.modal [name="valor"]', "2550");
        await C.page.click(".modal [data-save]");
        await C.page.waitForSelector("text=Imóvel atualizado.");
        await A.page.fill('.modal [name="valor"]', "9999");
        await A.page.click(".modal [data-save]");
        await A.page.waitForSelector("text=enquanto você editava");
        assert.equal(
          rows(env, "Imoveis").find((i) => i.nome === "Apto Águas Claras")
            .valor,
          2550,
        );
      },
    );

    console.log("Compras");
    await step(
      "Compras 1: cadastrar itens (persistidos na aba Compras)",
      async () => {
        await C.page.click('.sidebar a[data-route="compras"]');
        await C.page.waitForSelector(".empty");
        const add = async (d) => {
          await C.page.click("#cp-new");
          await fill(C.page, ".modal", d);
          await C.page.click(".modal [data-save]");
          await C.page.waitForSelector(`.item:has-text("${d.nome}")`);
        };
        const anaId = rows(env, "Usuarios").find(
          (u) => u.email === "ana.silva@gmail.com",
        ).id;
        await add({
          nome: "Geladeira frost free 220V",
          categoria: "Eletrodomésticos",
          quantidade: 1,
          valorEstimado: 3500,
          prioridade: "ALTA",
          dataPrevista: "2027-06-10",
          responsavel: "COMPARTILHADO",
        });
        await add({
          nome: "Jogo de toalhas",
          categoria: "Banheiro",
          quantidade: 4,
          valorEstimado: 45,
          prioridade: "BAIXA",
          responsavel: anaId,
        });
        await add({
          nome: "Sofá 3 lugares",
          categoria: "Sala",
          quantidade: 1,
          valorEstimado: 2800,
          prioridade: "MEDIA",
          status: "PESQUISANDO",
          dataPrevista: "2027-07-01",
        });
        assert.equal(rows(env, "Compras").length, 3);
        const toalha = rows(env, "Compras").find(
          (c) => c.nome === "Jogo de toalhas",
        );
        assert.ok(
          toalha,
          "linhas: " + JSON.stringify(rows(env, "Compras").map((c) => c.nome)),
        );
        assert.equal(toalha.responsavel, anaId);
      },
    );
    await step(
      "Compras 3-4: alterar responsável e prioridade inline",
      async () => {
        const rafaId = rows(env, "Usuarios").find(
          (u) => u.email === "rafael@gmail.com",
        ).id;
        await C.page.selectOption(
          '.item:has-text("Sofá") select[data-patch="responsavel"]',
          rafaId,
        );
        await C.page.waitForSelector("text=Responsável: Rafael");
        await C.page.selectOption(
          '.item:has-text("Sofá") select[data-patch="prioridade"]',
          "ALTA",
        );
        await C.page.waitForSelector("text=Prioridade alta.");
        const s = rows(env, "Compras").find((c) => c.nome === "Sofá 3 lugares");
        assert.equal(s.responsavel, rafaId);
        assert.equal(s.prioridade, "ALTA");
      },
    );
    await step("Compras 2 + quantidade: editar item e usar +/-", async () => {
      await C.page.click('.item:has-text("Jogo de toalhas") [data-a="qty+"]');
      await C.page.waitForSelector("text=Quantidade: 5.");
      assert.equal(
        rows(env, "Compras").find((c) => c.nome === "Jogo de toalhas")
          .quantidade,
        5,
      );
      await C.page.click('.item:has-text("Jogo de toalhas") [data-a="menu"]');
      await C.page.click(
        '.item:has-text("Jogo de toalhas") .menu [data-a="edit"]',
      );
      await C.page.fill(
        '.modal [name="descricao"]',
        "Algodão egípcio, cor areia",
      );
      await C.page.click(".modal [data-save]");
      await C.page.waitForSelector("text=Item atualizado.");
      assert.equal(
        rows(env, "Compras").find((c) => c.nome === "Jogo de toalhas")
          .descricao,
        "Algodão egípcio, cor areia",
      );
    });
    await step(
      "Compras 5-6: registrar valor pago (marca como comprado) e mudar status",
      async () => {
        await C.page.click('.item:has-text("Geladeira") [data-a="pay"]');
        await C.page.fill('.modal [name="valorPago"]', "3299.90");
        await C.page.click(".modal [data-save]");
        await C.page.waitForSelector("text=Valor pago registrado.");
        const g = rows(env, "Compras").find((c) =>
          c.nome.startsWith("Geladeira"),
        );
        assert.equal(g.valorPago, 3299.9);
        assert.equal(g.status, "COMPRADO");
        assert.ok(g.dataCompra);
        await C.page.selectOption(
          '.item:has-text("Jogo de toalhas") select[data-patch="status"]',
          "PLANEJADO",
        );
        await C.page.waitForSelector("text=Status: Planejado para comprar.");
        assert.equal(
          rows(env, "Compras").find((c) => c.nome === "Jogo de toalhas").status,
          "PLANEJADO",
        );
      },
    );
    await step("Compras: duplicar item", async () => {
      await C.page.click('.item:has-text("Jogo de toalhas") [data-a="menu"]');
      await C.page.click(
        '.item:has-text("Jogo de toalhas") .menu [data-a="dup"]',
      );
      await C.page.waitForSelector('.item:has-text("Jogo de toalhas (cópia)")');
      assert.equal(rows(env, "Compras").length, 4);
    });
    await step(
      "Compras 8: visualizações rápidas, filtros, agrupamento e ordenação",
      async () => {
        await C.page.click('[data-quick="comprados"]');
        await C.page.waitForFunction(
          () => document.querySelectorAll(".item").length === 1,
        );
        await C.page.click('[data-quick="pesquisa"]');
        await C.page.waitForFunction(
          () =>
            document.querySelectorAll(".item").length === 1 &&
            document.querySelector(".item").textContent.includes("Sofá"),
        );
        await C.page.click('[data-quick="todos"]');
        await C.page.selectOption("#cp-sort", "valorEstimado");
        const first = await C.page
          .locator(".item .item-title strong")
          .first()
          .textContent();
        assert.match(first, /Geladeira/);
        await C.page.selectOption("#cp-sort", "nome");
        assert.match(
          await C.page
            .locator(".item .item-title strong")
            .first()
            .textContent(),
          /Geladeira/,
        );
        await C.page.click("#cp-filters-btn");
        await C.page.selectOption('[data-f="categoria"]', "Banheiro");
        await C.page.waitForFunction(
          () => document.querySelectorAll(".item").length === 2,
        );
        await C.page.selectOption('[data-f="categoria"]', "");
        await C.page.selectOption('[data-f="prioridade"]', "ALTA");
        await C.page.waitForFunction(
          () => document.querySelectorAll(".item").length === 2,
        );
        await C.page.click("#cp-clear");
        await C.page.selectOption("#cp-group", "categoria");
        await C.page.waitForFunction(
          () => document.querySelectorAll(".group").length === 3,
        );
        await C.page.screenshot({
          path: path.join(SHOTS, "07-compras.png"),
          fullPage: true,
        });
        await C.page.selectOption("#cp-group", "nenhum");
      },
    );
    await step(
      "Compras 7: histórico do item com responsável, prioridade e valor pago",
      async () => {
        await C.page.click('.item:has-text("Geladeira") .item-title');
        await C.page.click('.modal [data-tab="hist"]');
        await C.page.waitForSelector(".modal .timeline");
        const t = await C.page.textContent(".modal .timeline");
        assert.match(t, /valor pago/i);
        assert.match(t, /status/i);
        await C.page.click(".modal [data-close]");
        const h = rows(env, "Historico")
          .filter((x) => x.entidade === "COMPRA")
          .map((x) => x.operacao);
        for (const op of [
          "CADASTRO",
          "ALTERACAO_RESPONSAVEL",
          "ALTERACAO_PRIORIDADE",
          "REGISTRO_VALOR_PAGO",
          "ALTERACAO_STATUS",
          "ALTERACAO_QUANTIDADE",
          "DUPLICACAO",
        ])
          assert.ok(h.includes(op), op);
      },
    );
    await step(
      "Compras: colaboradora não vê exclusão; admin exclui com confirmação",
      async () => {
        await C.page.click('.item:has-text("(cópia)") [data-a="menu"]');
        assert.equal(
          await C.page
            .locator('.item:has-text("(cópia)") .menu [data-a="del"]')
            .count(),
          0,
        );
        await A.page.click('.sidebar a[data-route="compras"]');
        await A.page.waitForSelector('.item:has-text("(cópia)")');
        await A.page.click('.item:has-text("(cópia)") [data-a="menu"]');
        await A.page.click('.item:has-text("(cópia)") .menu [data-a="del"]');
        await A.page.click('.modal button:has-text("Cancelar")');
        assert.equal(
          rows(env, "Compras").filter((c) => c.excluido !== true).length,
          4,
        );
        await A.page.click('.item:has-text("(cópia)") [data-a="menu"]');
        await A.page.click('.item:has-text("(cópia)") .menu [data-a="del"]');
        await A.page.click(".modal [data-ok]");
        await A.page.waitForSelector("text=Item excluído.");
        assert.equal(
          rows(env, "Compras").filter((c) => c.excluido !== true).length,
          3,
        );
      },
    );
    await step(
      "Compras 9: indicadores do dashboard batem com os dados",
      async () => {
        await A.page.click('.sidebar a[data-route="dashboard"]');
        await A.page.waitForSelector(".kpi-value");
        const kpi = async (label) =>
          (
            await A.page
              .locator(`.kpi:has(.kpi-label:text-is("${label}")) .kpi-value`)
              .textContent()
          ).trim();
        assert.equal(await kpi("Itens planejados"), "3");
        assert.equal(await kpi("Comprados"), "1");
        assert.equal(await kpi("Pendentes"), "2");
        assert.equal(await kpi("Pesquisando preços"), "1");
        assert.equal(await kpi("Cadastrados"), "2");
        assert.equal(await kpi("Favoritos"), "1");
        assert.equal(await kpi("Visitas agendadas"), "1");
        assert.equal(await kpi("Em análise"), "1");
        const donutTxt = await A.page.textContent(".donut-hole strong");
        assert.match(donutTxt, /33,3%/);
        // estimado: 3500 + 5*45 + 2800 = 6525 ; gasto 3299,90
        assert.match(await kpi("Estimado"), /6\.525,00/);
        assert.match(await kpi("Gasto até agora"), /3\.299,90/);
        await A.page.screenshot({
          path: path.join(SHOTS, "08-dashboard.png"),
          fullPage: true,
        });
      },
    );

    console.log("Visualizador");
    const V = await newUser(browser, base, { email: "visita@gmail.com" });
    await step(
      "Auth 3 + Perm 5-6: visualizador entra, vê tudo e não consegue editar",
      async () => {
        await login(V.page);
        await V.page.waitForSelector(".banner");
        await V.page.click('.sidebar a[data-route="imoveis"]');
        await V.page.waitForSelector(".im-card");
        assert.equal(await V.page.locator("#im-new").count(), 0);
        assert.equal(await V.page.locator("[data-fav][disabled]").count(), 2);
        await V.page.click('.sidebar a[data-route="compras"]');
        await V.page.waitForSelector(".item");
        assert.equal(
          await V.page
            .locator('#cp-new, select[data-patch], [data-a="pay"]')
            .count(),
          0,
        );
        const r = await V.page.evaluate(async () => {
          const s = JSON.parse(localStorage.getItem("nossolar.session"));
          const post = (action, payload) =>
            fetch("/api", {
              method: "POST",
              body: JSON.stringify({ action, session: s.token, payload }),
            }).then((x) => x.json());
          const list = await post("dados.carregar", {});
          const im = list.data.imoveis[0];
          return [
            (
              await post("imoveis.editar", {
                id: im.id,
                versao: im.versao,
                data: { nome: "hack" },
              })
            ).error.code,
            (
              await post("compras.criar", {
                data: { nome: "hack", categoria: "Sala" },
              })
            ).error.code,
          ];
        });
        assert.deepEqual(r, ["FORBIDDEN", "FORBIDDEN"]);
        assert.ok(!rows(env, "Imoveis").some((i) => i.nome === "hack"));
        await V.page.screenshot({
          path: path.join(SHOTS, "09-visualizador.png"),
        });
      },
    );

    console.log("Permissões administrativas");
    await step(
      "Perm 2: admin altera perfil da visualizadora para colaboradora (vale na hora)",
      async () => {
        await A.page.click('.sidebar a[data-route="admin"]');
        await A.page.click('tr:has-text("visita@gmail.com") [data-a="edit"]');
        await A.page.selectOption('.modal [name="perfil"]', "COLABORADOR");
        await A.page.click(".modal [data-save]");
        await A.page.waitForSelector(
          'tr:has-text("visita@gmail.com") .badge:text("Colaborador")',
        );
        const r = await V.page.evaluate(async () => {
          const s = JSON.parse(localStorage.getItem("nossolar.session"));
          return (
            await (
              await fetch("/api", {
                method: "POST",
                body: JSON.stringify({ action: "auth.me", session: s.token }),
              })
            ).json()
          ).data.perfil;
        });
        assert.equal(r, "COLABORADOR");
      },
    );
    await step(
      "Perm 3 + Auth 5: admin revoga acesso; sessão aberta cai e novo login é negado",
      async () => {
        await A.page.click(
          'tr:has-text("visita@gmail.com") [data-a="REVOGADO"]',
        );
        await A.page.click(".modal [data-ok]");
        await A.page.waitForSelector(
          'tr:has-text("visita@gmail.com") .badge:text("Revogado")',
        );
        await V.page.click("#sync");
        await V.page.waitForSelector(".login-msg.show");
        assert.match(
          await V.page.textContent(".login-msg"),
          /desativado|alterado/,
        );
        await login(V.page);
        await V.page.waitForFunction(() =>
          /desativado/.test(document.querySelector(".login-msg").textContent),
        );
        const aud = rows(env, "Auditoria").map((a) => a.operacao);
        for (const op of [
          "CADASTRO_USUARIO",
          "ALTERACAO_PERFIL",
          "REVOGACAO_ACESSO",
          "LOGIN_NEGADO",
          "ACESSO_NEGADO",
        ])
          assert.ok(aud.includes(op), op);
      },
    );
    await step(
      "Último admin: botão de desativar não aparece para si e backend bloqueia rebaixamento",
      async () => {
        assert.equal(
          await A.page
            .locator('tr:has-text("rafael@gmail.com") [data-a="INATIVO"]')
            .count(),
          0,
        );
        await A.page.click('tr:has-text("rafael@gmail.com") [data-a="edit"]');
        await A.page.selectOption('.modal [name="perfil"]', "COLABORADOR");
        await A.page.click(".modal [data-save]");
        await A.page.waitForSelector("text=último administrador");
        await A.page.click(".modal [data-close]");
        assert.equal(
          rows(env, "Usuarios").find((u) => u.email === "rafael@gmail.com")
            .perfil,
          "ADMIN",
        );
      },
    );
    await step(
      "Auditoria: tela com filtros por usuário e operação",
      async () => {
        await A.page.click('[data-tab="auditoria"]');
        await A.page.waitForSelector(".audit");
        await A.page.fill('#aud-f [name="usuario"]', "ana.silva@gmail.com");
        await A.page.click("#aud-f button[type=submit]");
        await A.page.waitForFunction(() =>
          [...document.querySelectorAll(".audit tbody tr")].every((tr) =>
            tr.textContent.includes("ana.silva@gmail.com"),
          ),
        );
        await A.page.fill('#aud-f [name="usuario"]', "");
        await A.page.selectOption(
          '#aud-f [name="operacao"]',
          "REVOGACAO_ACESSO",
        );
        await A.page.click("#aud-f button[type=submit]");
        await A.page.waitForFunction(
          () => document.querySelectorAll(".audit tbody tr").length === 1,
        );
        await A.page.screenshot({
          path: path.join(SHOTS, "10-auditoria.png"),
          fullPage: true,
        });
      },
    );
    await step(
      "Configurações: orçamento salvo aparece no dashboard dos dois",
      async () => {
        await A.page.click('[data-tab="config"]');
        await A.page.fill('#cfg [name="orcamentoCompras"]', "25000");
        await A.page.click("#cfg button[type=submit]");
        await A.page.waitForSelector("text=Configurações salvas.");
        await C.page.click('.sidebar a[data-route="dashboard"]');
        await C.page.click("#sync");
        await C.page.waitForSelector("text=Orçamento: R$ 25 mil");
      },
    );

    console.log("Sessão");
    await step("Auth 7: sessão adulterada/expirada leva ao login", async () => {
      await C.page.evaluate(() => {
        const s = JSON.parse(localStorage.getItem("nossolar.session"));
        s.token = s.token.slice(0, -3) + "abc";
        localStorage.setItem("nossolar.session", JSON.stringify(s));
      });
      await C.page.reload();
      await C.page.waitForSelector(".login-msg.show");
      assert.match(await C.page.textContent(".login-msg"), /Sessão inválida/);
      await C.page.evaluate(() =>
        localStorage.setItem(
          "nossolar.session",
          JSON.stringify({ token: "x.y", expiresAt: "2000-01-01T00:00:00Z" }),
        ),
      );
      await C.page.reload();
      await C.page.waitForSelector("#fake-google-btn");
    });
    await step(
      "Persistência: dados continuam após fechar e reabrir o navegador",
      async () => {
        await C.ctx.close();
        const C2 = await newUser(browser, base, {
          email: "ana.silva@gmail.com",
        });
        await login(C2.page);
        await C2.page.waitForSelector(".shell");
        await C2.page.click('.sidebar a[data-route="compras"]');
        await C2.page.waitForSelector('.item:has-text("Geladeira")');
        assert.equal(await C2.page.locator(".item").count(), 3);
        await C2.ctx.close();
      },
    );

    console.log("Responsivo");
    const M = await newUser(
      browser,
      base,
      { email: "rafael@gmail.com" },
      { width: 390, height: 844 },
    );
    await step(
      "Layout celular: navegação inferior, cards e modal",
      async () => {
        await login(M.page);
        await M.page.waitForSelector(".bottom-nav");
        assert.ok(await M.page.isVisible(".bottom-nav"));
        assert.ok(!(await M.page.isVisible(".sidebar")));
        await M.page.screenshot({
          path: path.join(SHOTS, "11-mobile-dashboard.png"),
          fullPage: true,
        });
        await M.page.click('.bottom-nav a[data-route="compras"]');
        await M.page.waitForSelector(".item");
        await M.page.screenshot({
          path: path.join(SHOTS, "12-mobile-compras.png"),
          fullPage: true,
        });
        await M.page.click('.bottom-nav a[data-route="imoveis"]');
        await M.page.click(".im-card .im-body >> nth=0");
        await M.page.waitForSelector(".modal");
        await M.page.waitForTimeout(400);
        await M.page.screenshot({
          path: path.join(SHOTS, "13-mobile-detalhe.png"),
        });
        const overflow = await M.page.evaluate(
          () => document.documentElement.scrollWidth > window.innerWidth + 1,
        );
        assert.equal(overflow, false, "sem rolagem horizontal");
      },
    );

    console.log("Layout com valores altos");
    await step(
      "Layout: valores milionários não estouram cards nem desalinham a linha de compras (8 larguras)",
      async () => {
        await A.page.evaluate(async () => {
          const s = JSON.parse(localStorage.getItem("nossolar.session"));
          const post = (action, payload) =>
            fetch("/api", {
              method: "POST",
              body: JSON.stringify({ action, session: s.token, payload }),
            }).then((x) => x.json());
          await post("compras.criar", {
            data: {
              nome: "Cozinha planejada completa com ilha, coifa e marcenaria sob medida",
              categoria: "Móveis",
              descricao:
                "Orçamento da marcenaria com instalação inclusa e garantia de cinco anos",
              quantidade: 1,
              valorEstimado: 1234567.89,
              status: "COMPRADO",
              valorPago: 1234567.89,
              prioridade: "ALTA",
              dataPrevista: "2027-06-30",
              link: "https://loja.com/x",
            },
          });
        });
        const checkKpis = () =>
          A.page.evaluate(() =>
            [...document.querySelectorAll(".kpi-value, .kpi-label")]
              .filter(
                (e) =>
                  e.scrollWidth > e.clientWidth + 1 ||
                  e.getBoundingClientRect().right >
                    e.closest(".kpi").getBoundingClientRect().right + 1,
              )
              .map((e) => e.textContent),
          );
        const checkItems = () =>
          A.page.evaluate(() => {
            const bad = [];
            const inter = (a, b) =>
              !(
                a.right <= b.left + 1 ||
                b.right <= a.left + 1 ||
                a.bottom <= b.top + 1 ||
                b.bottom <= a.top + 1
              );
            document.querySelectorAll(".item").forEach((it) => {
              const box = it.getBoundingClientRect();
              const parts = [
                ".item-main",
                ".item-qty",
                ".item-values",
                ".item-controls",
                ".item-actions",
              ]
                .map((q) => [q, it.querySelector(q)])
                .filter(([, e]) => e);
              parts.forEach(([q, e]) => {
                const r = e.getBoundingClientRect();
                if (r.right > box.right + 1 || r.left < box.left - 1)
                  bad.push(`${q} sai do card`);
                e.querySelectorAll("*").forEach((c) => {
                  const cr = c.getBoundingClientRect();
                  if (cr.width && cr.right > box.right + 1)
                    bad.push(`${q} filho sai do card`);
                });
              });
              for (let i = 0; i < parts.length; i++)
                for (let j = i + 1; j < parts.length; j++) {
                  if (
                    inter(
                      parts[i][1].getBoundingClientRect(),
                      parts[j][1].getBoundingClientRect(),
                    )
                  )
                    bad.push(`${parts[i][0]} sobrepõe ${parts[j][0]}`);
                }
            });
            return [...new Set(bad)];
          });
        for (const [w, h] of [
          [1920, 1080],
          [1536, 864],
          [1366, 768],
          [1280, 800],
          [1100, 800],
          [1024, 768],
          [820, 1180],
          [390, 844],
        ]) {
          await A.page.setViewportSize({ width: w, height: h });
          await A.page.click(
            w <= 900
              ? '.bottom-nav a[data-route="dashboard"]'
              : '.sidebar a[data-route="dashboard"]',
          );
          await A.page.waitForSelector(".kpi-value");
          await A.page.waitForFunction(() =>
            /\d,\d+ mi/.test(document.body.textContent),
          );
          assert.deepEqual(await checkKpis(), [], `KPIs cortados em ${w}px`);
          if (w === 1536 || w === 390)
            await A.page.screenshot({
              path: path.join(SHOTS, `14-valores-altos-dashboard-${w}.png`),
              fullPage: true,
            });
          await A.page.click(
            w <= 900
              ? '.bottom-nav a[data-route="compras"]'
              : '.sidebar a[data-route="compras"]',
          );
          await A.page.waitForSelector('.item:has-text("Cozinha planejada")');
          assert.deepEqual(
            await checkItems(),
            [],
            `linha de compras quebrada em ${w}px`,
          );
          const overflow = await A.page.evaluate(
            () => document.documentElement.scrollWidth > window.innerWidth + 1,
          );
          assert.equal(overflow, false, `rolagem horizontal em ${w}px`);
          if (w === 1536 || w === 1024 || w === 390)
            await A.page.screenshot({
              path: path.join(SHOTS, `15-valores-altos-compras-${w}.png`),
              fullPage: true,
            });
        }
        await A.page.setViewportSize({ width: 1360, height: 900 });
      },
    );

    await step(
      "Sem erros de JavaScript no console durante os testes",
      async () => {
        assert.deepEqual(pageErrors, []);
      },
    );
  } catch (e) {
    ok = false;
  } finally {
    await browser.close();
    server.close();
    const passed = results.filter((r) => r.ok).length;
    console.log(
      `\n${passed}/${results.length} cenários E2E aprovados${ok ? "" : " (execução interrompida na primeira falha)"}`,
    );
    if (pageErrors.length) console.log("Erros de página:", pageErrors);
    fs.writeFileSync(
      path.join(__dirname, "resultados.json"),
      JSON.stringify(
        { executadoEm: new Date().toISOString(), results, pageErrors },
        null,
        2,
      ),
    );
    process.exit(ok ? 0 : 1);
  }
})();
