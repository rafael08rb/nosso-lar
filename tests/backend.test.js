/**
 * Testes do backend REAL (arquivos .gs) com serviços Google simulados.
 * Cobrem os cenários da seção 13 da especificação, verificando o que ficou
 * gravado nas abas (não só a resposta da API).
 *
 * Rodar: node --test tests/
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { setupEnv, createEnv } = require('./gas-env');

const ADMIN = 'rafael@gmail.com';
const COLAB = 'Companheira@Gmail.com '; // com maiúsculas e espaço: testa normalização
const VIEWER = 'visitante@gmail.com';

function ok(r, msg) {
  assert.equal(r.ok, true, (msg || '') + ' -> ' + JSON.stringify(r.error));
  return r.data;
}
function fail(r, code) {
  assert.equal(r.ok, false, 'esperava erro ' + code + ', veio ok');
  assert.equal(r.error.code, code, JSON.stringify(r.error));
  return r.error;
}

/** Ambiente com admin + colaboradora + visualizador cadastrados. */
function fullEnv() {
  const env = setupEnv(ADMIN);
  const a = env.login(ADMIN);
  ok(a);
  const colab = ok(env.call('admin.usuarios.criar', { data: { email: COLAB, perfil: 'COLABORADOR', nome: 'Ana' } }, a.session));
  const viewer = ok(env.call('admin.usuarios.criar', { data: { email: VIEWER, perfil: 'VISUALIZADOR', nome: 'Visita' } }, a.session));
  const c = env.login('companheira@gmail.com');
  const v = env.login(VIEWER);
  return { env, a, c, v, colabId: colab.id, viewerId: viewer.id, adminId: a.data.user.id };
}

// ---------------------------------------------------------------- Setup
test('setup cria abas, admin inicial, categorias e segredo de sessão', () => {
  const env = setupEnv(ADMIN);
  for (const aba of ['Imoveis', 'Compras', 'Usuarios', 'Historico', 'Auditoria', 'Configuracoes']) {
    assert.ok(env.ss.getSheetByName(aba), 'aba ' + aba);
  }
  const users = env.sheetRows('Usuarios');
  assert.equal(users.length, 2); // cabeçalho + admin
  const header = users[0];
  assert.equal(users[1][header.indexOf('email')], ADMIN);
  assert.equal(users[1][header.indexOf('perfil')], 'ADMIN');
  assert.ok(env.props.get('SESSION_SECRET').length >= 32);
  // rodar de novo não duplica nada (idempotente)
  env.ctx.setup();
  assert.equal(env.sheetRows('Usuarios').length, 2);
});

test('setup sem GOOGLE_CLIENT_ID falha', () => {
  const env = createEnv({ props: { ADMIN_EMAIL: ADMIN } });
  assert.throws(() => env.ctx.setup(), /GOOGLE_CLIENT_ID/);
});

// ---------------------------------------------------------------- 13. Autenticação
test('Auth 1-3: admin, colaborador e visualizador fazem login com Google', () => {
  const { a, c, v } = fullEnv();
  assert.equal(a.data.user.perfil, 'ADMIN');
  assert.equal(c.data.user.perfil, 'COLABORADOR');
  assert.equal(c.data.user.email, 'companheira@gmail.com');
  assert.equal(v.data.user.perfil, 'VISUALIZADOR');
  assert.ok(a.data.user.permissoes.includes('usuarios.gerenciar'));
  assert.ok(!c.data.user.permissoes.includes('usuarios.gerenciar'));
  assert.ok(!v.data.user.permissoes.includes('imoveis.criar'));
});

test('Auth: e-mail normalizado (maiúsculas/espaços) no login', () => {
  const { env } = fullEnv();
  ok(env.login('  COMPANHEIRA@gmail.com', { sub: 'sub_companheira@gmail.com' }));
});

test('Auth 4: usuário não autorizado é bloqueado e auditado', () => {
  const { env } = fullEnv();
  const e = fail(env.login('intruso@gmail.com'), 'NOT_AUTHORIZED');
  assert.match(e.message, /administrador/);
  const aud = env.sheetRows('Auditoria');
  const h = aud[0];
  assert.ok(aud.some((r) => r[h.indexOf('operacao')] === 'LOGIN_NEGADO' && r[h.indexOf('usuarioEmail')] === 'intruso@gmail.com'));
});

test('Auth 5: usuário desativado não loga e perde sessão aberta na hora', () => {
  const { env, a, c, colabId } = fullEnv();
  ok(env.call('dados.carregar', {}, c.session));
  const lista = ok(env.call('admin.usuarios.listar', {}, a.session));
  const ana = lista.find((u) => u.id === colabId);
  ok(env.call('admin.usuarios.status', { id: colabId, versao: ana.versao, status: 'INATIVO' }, a.session));
  fail(env.call('dados.carregar', {}, c.session), 'ACCOUNT_DISABLED');
  fail(env.login('companheira@gmail.com'), 'ACCOUNT_DISABLED');
});

test('Auth 6: usuário tenta manipular o próprio perfil', () => {
  const { env, c, colabId } = fullEnv();
  // a) mandando "perfil" no payload de qualquer ação -> ignorado
  const r = ok(env.call('auth.me', { perfil: 'ADMIN', user: { perfil: 'ADMIN' } }, c.session));
  assert.equal(r.perfil, 'COLABORADOR');
  // b) chamando a ação administrativa de editar perfil em si mesma
  fail(env.call('admin.usuarios.editar', { id: colabId, versao: 1, data: { perfil: 'ADMIN' } }, c.session), 'FORBIDDEN');
  // c) forjando o token de sessão (trocando o payload sem a assinatura)
  const [body, sig] = c.session.split('.');
  const payload = JSON.parse(Buffer.from(body.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString());
  payload.uid = 'outro';
  const forged = Buffer.from(JSON.stringify(payload)).toString('base64url') + '.' + sig;
  fail(env.call('dados.carregar', {}, forged), 'UNAUTHENTICATED');
  // d) campos de sistema em cadastro (criadoPor, id, versao) são descartados
  const im = ok(env.call('imoveis.criar', { data: { nome: 'X', criadoPor: 'fake', id: 'meu-id', versao: 99 } }, c.session));
  assert.equal(im.criadoPor, colabId);
  assert.notEqual(im.id, 'meu-id');
  assert.equal(im.versao, 1);
  // perfil continua o mesmo na planilha
  const rows = env.sheetRows('Usuarios'); const h = rows[0];
  assert.equal(rows.find((r) => r[h.indexOf('id')] === colabId)[h.indexOf('perfil')], 'COLABORADOR');
});

test('Auth 7: sessão inválida, expirada, ausente e token Google inválido', () => {
  const { env, a } = fullEnv();
  fail(env.call('dados.carregar', {}, undefined), 'UNAUTHENTICATED');
  fail(env.call('dados.carregar', {}, 'lixo'), 'UNAUTHENTICATED');
  fail(env.call('dados.carregar', {}, a.session + 'x'), 'UNAUTHENTICATED');
  // sessão expirada: gera token com exp no passado usando o próprio backend
  const realNow = Date.now;
  env.ctx.Date.now = () => realNow() - 48 * 3600 * 1000;
  const old = env.login(ADMIN);
  env.ctx.Date.now = realNow;
  fail(env.call('dados.carregar', {}, old.session), 'SESSION_EXPIRED');
  // token Google: expirado, outro aud, e-mail não verificado, emissor falso, desconhecido
  fail(env.login(ADMIN, { exp: String(Math.floor(Date.now() / 1000) - 10) }), 'SESSION_EXPIRED');
  fail(env.login(ADMIN, { aud: 'outro-app' }), 'UNAUTHENTICATED');
  fail(env.login(ADMIN, { email_verified: 'false' }), 'UNAUTHENTICATED');
  fail(env.login(ADMIN, { iss: 'https://evil.com' }), 'UNAUTHENTICATED');
  fail(env.call('auth.login', { idToken: 'nao-existe' }), 'UNAUTHENTICATED');
  // login sem token, ou com e-mail digitado no lugar do token
  fail(env.call('auth.login', { email: ADMIN }), 'UNAUTHENTICATED');
});

test('Auth: conta Google diferente com o mesmo e-mail (sub diferente) é bloqueada', () => {
  const { env } = fullEnv();
  fail(env.login(ADMIN, { sub: 'outra-conta' }), 'NOT_AUTHORIZED');
});

test('Auth: rotacionar segredo derruba todas as sessões', () => {
  const { env, a } = fullEnv();
  env.ctx.rotacionarSegredoSessao();
  fail(env.call('dados.carregar', {}, a.session), 'UNAUTHENTICATED');
});

// ---------------------------------------------------------------- 13. Permissões
test('Perm 1-3: admin cadastra, altera perfil e revoga acesso (com auditoria)', () => {
  const { env, a, c, colabId } = fullEnv();
  let lista = ok(env.call('admin.usuarios.listar', {}, a.session));
  let ana = lista.find((u) => u.id === colabId);
  assert.equal(ana.autorizadoPorNome.length > 0, true);
  ana = ok(env.call('admin.usuarios.editar', { id: colabId, versao: ana.versao, data: { perfil: 'VISUALIZADOR' } }, a.session));
  assert.equal(ana.perfil, 'VISUALIZADOR');
  // perfil novo vale imediatamente na sessão já aberta
  fail(env.call('imoveis.criar', { data: { nome: 'Y' } }, c.session), 'FORBIDDEN');
  // registro antigo dela continua após revogação
  ana = ok(env.call('admin.usuarios.editar', { id: colabId, versao: ana.versao, data: { perfil: 'COLABORADOR' } }, a.session));
  const im = ok(env.call('imoveis.criar', { data: { nome: 'Feito pela Ana' } }, c.session));
  ok(env.call('admin.usuarios.status', { id: colabId, versao: ana.versao, status: 'REVOGADO' }, a.session));
  fail(env.call('auth.me', {}, c.session), 'ACCOUNT_DISABLED');
  fail(env.login('companheira@gmail.com'), 'ACCOUNT_DISABLED');
  const hist = ok(env.call('imoveis.historico', { id: im.id }, a.session));
  assert.equal(hist[hist.length - 1].usuarioEmail, 'companheira@gmail.com');
  const aud = ok(env.call('admin.auditoria.listar', { fonte: 'AUDITORIA' }, a.session));
  const ops = aud.itens.map((i) => i.operacao);
  for (const op of ['CADASTRO_USUARIO', 'ALTERACAO_PERFIL', 'REVOGACAO_ACESSO']) assert.ok(ops.includes(op), op);
  // reautorizar o mesmo e-mail reaproveita o id
  const re = ok(env.call('admin.usuarios.criar', { data: { email: 'companheira@gmail.com', perfil: 'COLABORADOR' } }, a.session));
  assert.equal(re.id, colabId);
  ok(env.login('companheira@gmail.com', { sub: 'sub_nova_conta' }));
});

test('Perm 4: colaborador não acessa nenhuma ação administrativa', () => {
  const { env, c, colabId } = fullEnv();
  for (const action of ['admin.usuarios.listar', 'admin.usuarios.criar', 'admin.usuarios.editar', 'admin.usuarios.status', 'admin.auditoria.listar', 'admin.config.obter', 'admin.config.salvar']) {
    fail(env.call(action, { id: colabId, versao: 1, data: { email: 'x@y.com', perfil: 'ADMIN' }, status: 'ATIVO' }, c.session), 'FORBIDDEN');
  }
  // tentativa auditada
  const rows = env.sheetRows('Auditoria'); const h = rows[0];
  assert.ok(rows.filter((r) => r[h.indexOf('operacao')] === 'ACESSO_NEGADO').length >= 7);
});

test('Perm 5-6: visualizador não edita imóvel nem cadastra compra', () => {
  const { env, a, v } = fullEnv();
  const im = ok(env.call('imoveis.criar', { data: { nome: 'Apto Asa Norte' } }, a.session));
  fail(env.call('imoveis.editar', { id: im.id, versao: 1, data: { nome: 'hack' } }, v.session), 'FORBIDDEN');
  fail(env.call('imoveis.alterarStatus', { id: im.id, versao: 1, status: 'APROVADO' }, v.session), 'FORBIDDEN');
  fail(env.call('imoveis.favoritar', { id: im.id, versao: 1, favorito: true }, v.session), 'FORBIDDEN');
  fail(env.call('compras.criar', { data: { nome: 'Geladeira', categoria: 'Eletrodomésticos' } }, v.session), 'FORBIDDEN');
  // mas lê tudo
  const d = ok(env.call('dados.carregar', {}, v.session));
  assert.equal(d.imoveis.length, 1);
  assert.equal(d.imoveis[0].nome, 'Apto Asa Norte');
  ok(env.call('imoveis.historico', { id: im.id }, v.session));
  ok(env.call('dashboard.obter', {}, v.session));
});

test('Perm 7: chamada direta ao backend sem sessão / ação inexistente / JSON quebrado', () => {
  const { env } = fullEnv();
  fail(env.call('admin.usuarios.criar', { data: { email: 'x@y.com', perfil: 'ADMIN' } }), 'UNAUTHENTICATED');
  fail(env.call('setup', {}), 'BAD_REQUEST'); // funções de manutenção não são rotas
  fail(env.call('garantirAdmin_', {}), 'BAD_REQUEST');
  fail(env.raw('{nao é json'), 'BAD_REQUEST');
  fail(env.raw(''), 'BAD_REQUEST');
});

test('Último administrador ativo não pode ser rebaixado, desativado ou revogado', () => {
  const { env, a, adminId, colabId } = fullEnv();
  fail(env.call('admin.usuarios.editar', { id: adminId, versao: 1, data: { perfil: 'COLABORADOR' } }, a.session), 'VALIDATION');
  // promove Ana a admin; agora Ana pode desativar Rafael, mas não a si mesma
  let lista = ok(env.call('admin.usuarios.listar', {}, a.session));
  ok(env.call('admin.usuarios.editar', { id: colabId, versao: lista.find((u) => u.id === colabId).versao, data: { perfil: 'ADMIN' } }, a.session));
  const c2 = env.login('companheira@gmail.com');
  lista = ok(env.call('admin.usuarios.listar', {}, c2.session));
  fail(env.call('admin.usuarios.status', { id: colabId, versao: lista.find((u) => u.id === colabId).versao, status: 'INATIVO' }, c2.session), 'VALIDATION');
  const raf = lista.find((u) => u.id === adminId);
  ok(env.call('admin.usuarios.status', { id: adminId, versao: raf.versao, status: 'INATIVO' }, c2.session));
  // agora Ana é a última admin: rebaixar a si mesma é bloqueado
  lista = ok(env.call('admin.usuarios.listar', {}, c2.session));
  fail(env.call('admin.usuarios.editar', { id: colabId, versao: lista.find((u) => u.id === colabId).versao, data: { perfil: 'VISUALIZADOR' } }, c2.session), 'VALIDATION');
});

test('Admin: e-mail duplicado e e-mail inválido são rejeitados', () => {
  const { env, a } = fullEnv();
  fail(env.call('admin.usuarios.criar', { data: { email: ' COMPANHEIRA@gmail.com', perfil: 'ADMIN' } }, a.session), 'VALIDATION');
  fail(env.call('admin.usuarios.criar', { data: { email: 'nao-e-email', perfil: 'ADMIN' } }, a.session), 'VALIDATION');
  fail(env.call('admin.usuarios.criar', { data: { email: 'a@b.com', perfil: 'SUPERADMIN' } }, a.session), 'VALIDATION');
});

test('Setup recupera o admin inicial se não houver nenhum admin ativo', () => {
  const env = setupEnv(ADMIN);
  // força a planilha a ficar sem admin ativo (ex.: edição manual errada)
  const rows = env.sheetRows('Usuarios'); const h = rows[0];
  rows[1][h.indexOf('status')] = 'INATIVO';
  env.ctx.setup();
  assert.equal(env.sheetRows('Usuarios')[1][h.indexOf('status')], 'ATIVO');
});

// ---------------------------------------------------------------- 13. Imóveis
test('Imóveis 1-6: cadastrar, editar, status, favoritar, histórico', () => {
  const { env, a, c } = fullEnv();
  const data = {
    nome: 'Apto 2Q Sudoeste', link: 'https://exemplo.com/anuncio/1', negocio: 'ALUGUEL', valor: 3200, condominio: 850,
    iptu: 90, localizacao: 'SQSW 300', bairro: 'Sudoeste', quartos: 2, banheiros: 2, vagas: 1, area: 68.5,
    descricao: 'Nascente', pontosPositivos: 'Perto do parque', pontosNegativos: 'Sem varanda', observacoes: ''
  };
  let im = ok(env.call('imoveis.criar', { data, requestId: 'req-1' }, a.session));
  assert.equal(im.status, 'ENCONTRADO');
  assert.equal(im.favorito, false);
  // idempotência: mesmo requestId não duplica
  ok(env.call('imoveis.criar', { data, requestId: 'req-1' }, a.session));
  assert.equal(ok(env.call('dados.carregar', {}, a.session)).imoveis.length, 1);

  im = ok(env.call('imoveis.editar', { id: im.id, versao: im.versao, data: { ...data, valor: 3100, pontosNegativos: 'Sem varanda; barulho' } }, c.session));
  assert.equal(im.versao, 2);
  im = ok(env.call('imoveis.alterarStatus', { id: im.id, versao: im.versao, status: 'VISITA_AGENDADA', comentario: 'Sábado 10h' }, c.session));
  im = ok(env.call('imoveis.favoritar', { id: im.id, versao: im.versao, favorito: true }, a.session));
  ok(env.call('imoveis.comentar', { id: im.id, texto: 'Gostei da cozinha' }, a.session));

  // persistido na planilha
  const rows = env.sheetRows('Imoveis'); const h = rows[0];
  const row = rows.find((r) => r[h.indexOf('id')] === im.id);
  assert.equal(row[h.indexOf('valor')], 3100);
  assert.equal(row[h.indexOf('status')], 'VISITA_AGENDADA');
  assert.equal(row[h.indexOf('favorito')], true);

  const hist = ok(env.call('imoveis.historico', { id: im.id }, a.session));
  const ops = hist.map((x) => x.operacao);
  for (const op of ['CADASTRO', 'EDICAO', 'ALTERACAO_STATUS', 'ALTERACAO_FAVORITO', 'COMENTARIO']) assert.ok(ops.includes(op), op);
  const st = hist.find((x) => x.operacao === 'ALTERACAO_STATUS');
  assert.equal(st.valorAnterior, 'ENCONTRADO');
  assert.equal(st.valorNovo, 'VISITA_AGENDADA');
  assert.equal(st.usuarioEmail, 'companheira@gmail.com');
  assert.ok(st.dataHora);
  const cad = hist.find((x) => x.operacao === 'CADASTRO');
  assert.equal(cad.usuarioEmail, ADMIN);
});

test('Imóveis: validação de link, números e status', () => {
  const { env, a } = fullEnv();
  fail(env.call('imoveis.criar', { data: { nome: '' } }, a.session), 'VALIDATION');
  const e = fail(env.call('imoveis.criar', { data: { nome: 'X', link: 'javascript:alert(1)', quartos: -1, status: 'XYZ' } }, a.session), 'VALIDATION');
  assert.ok(e.details.link && e.details.quartos && e.details.status);
});

test('Imóveis: conflito de edição simultânea não sobrescreve silenciosamente', () => {
  const { env, a, c } = fullEnv();
  const im = ok(env.call('imoveis.criar', { data: { nome: 'Apto' } }, a.session));
  ok(env.call('imoveis.editar', { id: im.id, versao: 1, data: { valor: 2000 } }, a.session));
  const e = fail(env.call('imoveis.editar', { id: im.id, versao: 1, data: { valor: 9999 } }, c.session), 'CONFLICT');
  assert.equal(e.details.atual.valor, 2000);
  const rows = env.sheetRows('Imoveis'); const h = rows[0];
  assert.equal(rows[1][h.indexOf('valor')], 2000);
});

test('Imóveis: exclusão é só admin, lógica, e preserva histórico', () => {
  const { env, a, c } = fullEnv();
  const im = ok(env.call('imoveis.criar', { data: { nome: 'Apto' } }, c.session));
  fail(env.call('imoveis.excluir', { id: im.id, versao: 1 }, c.session), 'FORBIDDEN');
  ok(env.call('imoveis.excluir', { id: im.id, versao: 1 }, a.session));
  assert.equal(ok(env.call('dados.carregar', {}, a.session)).imoveis.length, 0);
  const hist = ok(env.call('imoveis.historico', { id: im.id }, a.session));
  assert.ok(hist.some((h) => h.operacao === 'EXCLUSAO'));
  assert.ok(hist.some((h) => h.operacao === 'CADASTRO'));
});

test('Segurança: injeção de fórmula e datas não são interpretadas pelo Sheets', () => {
  const { env, a } = fullEnv();
  const im = ok(env.call('imoveis.criar', { data: { nome: '=IMPORTXML("http://evil","//a")', bairro: '+5', observacoes: '2027-06-01' } }, a.session));
  const rows = env.sheetRows('Imoveis'); const h = rows[0];
  const row = rows.find((r) => r[h.indexOf('id')] === im.id);
  assert.equal(row[h.indexOf('nome')], '=IMPORTXML("http://evil","//a")');
  assert.equal(row[h.indexOf('bairro')], '+5');
  assert.equal(row[h.indexOf('observacoes')], '2027-06-01');
  const lido = ok(env.call('dados.carregar', {}, a.session)).imoveis[0];
  assert.equal(lido.observacoes, '2027-06-01');
});

test('Concorrência: lock ocupado retorna BUSY e não grava', () => {
  const { env, a } = fullEnv();
  env.lockState.busy = true;
  fail(env.call('imoveis.criar', { data: { nome: 'Apto' } }, a.session), 'BUSY');
  env.lockState.busy = false;
  assert.equal(env.sheetRows('Imoveis').length, 1); // só o cabeçalho
});

// ---------------------------------------------------------------- 13. Compras
test('Compras 1-7: cadastrar, editar, responsável, prioridade, valor pago, status, histórico', () => {
  const { env, a, c, colabId, adminId } = fullEnv();
  let it = ok(env.call('compras.criar', { data: { nome: 'Geladeira', categoria: 'Eletrodomésticos', quantidade: 1, valorEstimado: 3500, prioridade: 'ALTA', responsavel: adminId, dataPrevista: '2027-06-10', link: 'https://loja.com/geladeira' } }, a.session));
  assert.equal(it.status, 'NAO_INICIADO');
  it = ok(env.call('compras.editar', { id: it.id, versao: it.versao, data: { descricao: 'Frost free 400L 220V', valorEstimado: 3300 } }, c.session));
  it = ok(env.call('compras.alterarCampo', { id: it.id, versao: it.versao, campo: 'responsavel', valor: colabId }, c.session));
  it = ok(env.call('compras.alterarCampo', { id: it.id, versao: it.versao, campo: 'prioridade', valor: 'MEDIA' }, c.session));
  it = ok(env.call('compras.alterarCampo', { id: it.id, versao: it.versao, campo: 'quantidade', valor: 2 }, c.session));
  it = ok(env.call('compras.alterarCampo', { id: it.id, versao: it.versao, campo: 'status', valor: 'COMPRADO' }, c.session));
  assert.ok(it.dataCompra, 'data de compra preenchida automaticamente');
  it = ok(env.call('compras.alterarCampo', { id: it.id, versao: it.versao, campo: 'valorPago', valor: 6400 }, c.session));
  // campo não permitido no patch
  fail(env.call('compras.alterarCampo', { id: it.id, versao: it.versao, campo: 'criadoPor', valor: 'x' }, c.session), 'VALIDATION');
  // responsável inválido (visualizador / inexistente)
  fail(env.call('compras.alterarCampo', { id: it.id, versao: it.versao, campo: 'responsavel', valor: 'u_inexistente' }, c.session), 'VALIDATION');
  // categoria inexistente
  fail(env.call('compras.criar', { data: { nome: 'X', categoria: 'Garagem' } }, a.session), 'VALIDATION');

  const rows = env.sheetRows('Compras'); const h = rows[0];
  const row = rows.find((r) => r[h.indexOf('id')] === it.id);
  assert.equal(row[h.indexOf('valorPago')], 6400);
  assert.equal(row[h.indexOf('responsavel')], colabId);
  assert.equal(row[h.indexOf('status')], 'COMPRADO');

  const hist = ok(env.call('compras.historico', { id: it.id }, a.session));
  const ops = hist.map((x) => x.operacao);
  for (const op of ['CADASTRO', 'EDICAO', 'ALTERACAO_RESPONSAVEL', 'ALTERACAO_PRIORIDADE', 'ALTERACAO_QUANTIDADE', 'ALTERACAO_STATUS', 'REGISTRO_VALOR_PAGO']) assert.ok(ops.includes(op), op);
  const resp = hist.find((x) => x.operacao === 'ALTERACAO_RESPONSAVEL');
  assert.equal(resp.valorAnterior, adminId);
  assert.equal(resp.valorNovo, colabId);
});

test('Compras: duplicar, excluir (admin) e nova categoria', () => {
  const { env, a, c } = fullEnv();
  const it = ok(env.call('compras.criar', { data: { nome: 'Toalha', categoria: 'Banheiro', quantidade: 4, valorEstimado: 40, status: 'COMPRADO', valorPago: 150 } }, a.session));
  const dup = ok(env.call('compras.duplicar', { id: it.id, requestId: 'dup-1' }, c.session));
  assert.equal(dup.nome, 'Toalha (cópia)');
  assert.equal(dup.status, 'NAO_INICIADO');
  assert.equal(dup.valorPago, null);
  ok(env.call('compras.duplicar', { id: it.id, requestId: 'dup-1' }, c.session)); // retry não duplica 2x
  assert.equal(ok(env.call('dados.carregar', {}, a.session)).compras.length, 2);
  fail(env.call('compras.excluir', { id: dup.id, versao: dup.versao }, c.session), 'FORBIDDEN');
  ok(env.call('compras.excluir', { id: dup.id, versao: dup.versao }, a.session));
  assert.equal(ok(env.call('dados.carregar', {}, a.session)).compras.length, 1);
  const cats = ok(env.call('categorias.adicionar', { nome: 'Varanda' }, c.session));
  assert.ok(cats.includes('Varanda'));
  fail(env.call('categorias.adicionar', { nome: 'varanda' }, c.session), 'VALIDATION');
  ok(env.call('compras.criar', { data: { nome: 'Rede', categoria: 'Varanda' } }, c.session));
});

test('Compras 9: indicadores do dashboard batem com os dados gravados', () => {
  const { env, a, adminId, colabId } = fullEnv();
  const mk = (d) => ok(env.call('compras.criar', { data: d }, a.session));
  mk({ nome: 'Geladeira', categoria: 'Eletrodomésticos', valorEstimado: 3000, status: 'COMPRADO', valorPago: 2800, responsavel: adminId, prioridade: 'ALTA' });
  mk({ nome: 'Sofá', categoria: 'Sala', valorEstimado: 2500, status: 'PESQUISANDO', responsavel: colabId, prioridade: 'ALTA', dataPrevista: '2027-07-01' });
  mk({ nome: 'Pratos', categoria: 'Cozinha', quantidade: 6, valorEstimado: 20, status: 'ENTREGUE', valorPago: 100 });
  mk({ nome: 'Tapete', categoria: 'Decoração', valorEstimado: 400, status: 'PLANEJADO', prioridade: 'BAIXA', dataPrevista: '2027-06-20' });
  mk({ nome: 'Abajur', categoria: 'Decoração', valorEstimado: 150, status: 'CANCELADO' });
  env.call('imoveis.criar', { data: { nome: 'A', status: 'EM_ANALISE', favorito: true } }, a.session);
  env.call('imoveis.criar', { data: { nome: 'B', status: 'DESCARTADO' } }, a.session);
  env.call('imoveis.criar', { data: { nome: 'C', status: 'VISITA_AGENDADA', dataVisita: '2099-01-01T10:00' } }, a.session);
  env.call('imoveis.criar', { data: { nome: 'D', status: 'APROVADO', favorito: true } }, a.session);

  const d = ok(env.call('dashboard.obter', {}, a.session));
  const cp = d.compras;
  assert.equal(cp.total, 4); // cancelado fora
  assert.equal(cp.comprados, 2);
  assert.equal(cp.pendentes, 2);
  assert.equal(cp.emPesquisa, 1);
  assert.equal(cp.planejados, 1);
  assert.equal(cp.percentualConclusao, 50);
  assert.equal(cp.valorEstimado, 3000 + 2500 + 120 + 400);
  assert.equal(cp.valorGasto, 2900);
  assert.equal(cp.estimadoDosComprados, 3120);
  assert.equal(cp.diferencaComprados, 220);
  assert.equal(cp.proximasCompras[0].nome, 'Tapete');
  assert.equal(cp.prioritarios.length, 1); // Sofá (geladeira já comprada)
  assert.equal(cp.prioritarios[0].nome, 'Sofá');
  const dec = cp.porCategoria.find((x) => x.categoria === 'Decoração');
  assert.equal(dec.itens, 1);
  const rAdmin = cp.porResponsavel.find((x) => x.responsavel === adminId);
  assert.equal(rAdmin.gasto, 2800);

  const im = d.imoveis;
  assert.equal(im.total, 4);
  assert.equal(im.emAnalise, 1);
  assert.equal(im.favoritos, 2);
  assert.equal(im.visitasAgendadas, 1);
  assert.equal(im.aprovados, 1);
  assert.equal(im.descartados, 1);
  assert.equal(im.proximasVisitas.length, 1);
  assert.ok(d.atividades.length > 0);
  assert.equal(d.atividades[0].usuarioEmail, ADMIN);
});

// ---------------------------------------------------------------- 13. Compartilhamento
test('Compartilhamento 1-6: duas pessoas veem e alteram os mesmos dados', () => {
  const { env, a, c } = fullEnv();
  const v0 = ok(env.call('dados.versao', {}, c.session)).dataVersion;
  const im = ok(env.call('imoveis.criar', { data: { nome: 'Apto Águas Claras', valor: 2800 } }, a.session));
  // 2: segunda pessoa acessa; 3: vê o imóvel
  const v1 = ok(env.call('dados.versao', {}, c.session)).dataVersion;
  assert.ok(v1 > v0, 'versão global muda -> frontend dela sincroniza');
  const seen = ok(env.call('dados.carregar', {}, c.session)).imoveis.find((i) => i.id === im.id);
  assert.equal(seen.nome, 'Apto Águas Claras');
  // 4: ela altera
  ok(env.call('imoveis.editar', { id: im.id, versao: seen.versao, data: { valor: 2650, observacoes: 'Negociei R$150' } }, c.session));
  // 5: primeiro usuário vê a alteração
  const back = ok(env.call('dados.carregar', {}, a.session)).imoveis.find((i) => i.id === im.id);
  assert.equal(back.valor, 2650);
  assert.equal(back.observacoes, 'Negociei R$150');
  // 6: histórico identifica quem fez o quê
  const hist = ok(env.call('imoveis.historico', { id: im.id }, a.session));
  assert.equal(hist.find((h) => h.operacao === 'CADASTRO').usuarioEmail, ADMIN);
  const ed = hist.filter((h) => h.operacao === 'EDICAO');
  assert.ok(ed.length >= 2 && ed.every((h) => h.usuarioEmail === 'companheira@gmail.com'));
});

test('Configurações: só admin altera; categorias e config persistem', () => {
  const { env, a, c } = fullEnv();
  const cfg = ok(env.call('admin.config.salvar', { data: { nomeCasa: 'Lar Rafa & Ana', orcamentoCompras: 25000 } }, a.session));
  assert.equal(cfg.nomeCasa, 'Lar Rafa & Ana');
  assert.equal(ok(env.call('dados.carregar', {}, c.session)).config.orcamentoCompras, 25000);
  fail(env.call('admin.config.salvar', { data: { nomeCasa: 'hack' } }, c.session), 'FORBIDDEN');
  const aud = ok(env.call('admin.auditoria.listar', { operacao: 'ALTERACAO_CONFIGURACAO' }, a.session));
  assert.equal(aud.total, 1);
});

test('Auditoria: filtros por usuário, operação, tipo e data', () => {
  const { env, a, c } = fullEnv();
  ok(env.call('imoveis.criar', { data: { nome: 'A' } }, c.session));
  const porUser = ok(env.call('admin.auditoria.listar', { usuario: 'COMPANHEIRA@gmail.com' }, a.session));
  assert.ok(porUser.itens.length > 0 && porUser.itens.every((i) => i.usuarioEmail === 'companheira@gmail.com'));
  const porTipo = ok(env.call('admin.auditoria.listar', { entidade: 'IMOVEL' }, a.session));
  assert.ok(porTipo.itens.every((i) => i.entidade === 'IMOVEL'));
  const hoje = new Date().toISOString().slice(0, 10);
  assert.ok(ok(env.call('admin.auditoria.listar', { de: hoje, ate: hoje }, a.session)).total > 0);
  assert.equal(ok(env.call('admin.auditoria.listar', { de: '2000-01-01', ate: '2000-01-02' }, a.session)).total, 0);
});

test('doGet responde (health check)', () => {
  const env = setupEnv(ADMIN);
  const out = JSON.parse(env.ctx.doGet().getContent());
  assert.equal(out.ok, true);
});

test('Exportação: só admin, contém todas as tabelas e é auditada', () => {
  const { env, a, c } = fullEnv();
  ok(env.call('imoveis.criar', { data: { nome: 'A' } }, a.session));
  fail(env.call('admin.exportar', {}, c.session), 'FORBIDDEN');
  const ex = ok(env.call('admin.exportar', {}, a.session));
  assert.equal(ex.formato, 'nosso-lar-export');
  for (const t of ['Usuarios', 'Imoveis', 'Compras', 'Historico', 'Auditoria', 'Configuracoes']) assert.ok(Array.isArray(ex.tabelas[t]), t);
  assert.equal(ex.tabelas.Imoveis.length, 1);
  assert.equal(ex.tabelas.Usuarios.length, 3);
  assert.ok(ex.tabelas.Auditoria.some((r) => r.operacao === 'EXPORTACAO_DADOS'));
});

test('Cache de leitura: usa CacheService e nunca serve dado velho após escrita', () => {
  const { env, a, c } = fullEnv();
  const im = ok(env.call('imoveis.criar', { data: { nome: 'Antes' } }, a.session));
  ok(env.call('dados.carregar', {}, c.session));
  assert.ok([...env.cache.keys()].some((k) => k.startsWith('tbl:Imoveis:')), 'aba Imoveis em cache');
  ok(env.call('imoveis.editar', { id: im.id, versao: 1, data: { nome: 'Depois' } }, c.session));
  assert.equal(ok(env.call('dados.carregar', {}, a.session)).imoveis[0].nome, 'Depois');
});

test('Login: JWT com aud errado ou expirado é recusado sem chamar o Google', () => {
  const env = setupEnv(ADMIN);
  let calls = 0;
  const orig = env.ctx.UrlFetchApp.fetch;
  env.ctx.UrlFetchApp.fetch = (...a) => { calls++; return orig(...a); };
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const jwt = (p) => b64({ alg: 'RS256' }) + '.' + b64(p) + '.assinatura';
  fail(env.call('auth.login', { idToken: jwt({ aud: 'outro', exp: Date.now() / 1000 + 100 }) }), 'UNAUTHENTICATED');
  fail(env.call('auth.login', { idToken: jwt({ aud: 'client-123.apps.googleusercontent.com', exp: 1 }) }), 'SESSION_EXPIRED');
  assert.equal(calls, 0);
  // JWT bem formado mas com assinatura falsa: vai ao Google e é recusado lá
  fail(env.call('auth.login', { idToken: jwt({ aud: 'client-123.apps.googleusercontent.com', exp: Date.now() / 1000 + 100, email: ADMIN }) }), 'UNAUTHENTICATED');
  assert.equal(calls, 1);
});
