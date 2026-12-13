#!/usr/bin/env node
/**
 * Converte o backup JSON do Nosso Lar (Administração > Configurações > Exportar dados)
 * em INSERTs para o esquema migracao/schema.sql.
 *
 * Uso: node migracao/json-para-sql.js nosso-lar-backup-AAAA-MM-DD.json > dados.sql
 *      psql "$DATABASE_URL" -f migracao/schema.sql && psql "$DATABASE_URL" -f dados.sql
 */
const fs = require('fs');

const ORDEM = [ // respeita as FKs
  ['Usuarios', 'usuarios'], ['Configuracoes', 'configuracoes'], ['Imoveis', 'imoveis'],
  ['Compras', 'compras'], ['Historico', 'historico'], ['Auditoria', 'auditoria']
];
const isJsonb = (tabela, col) => col === 'valorAnterior' || col === 'valorNovo' || (tabela === 'configuracoes' && col === 'valor');

function lit(v, col, tabela) {
  if (v === null || v === undefined || v === '') return 'NULL';
  if (isJsonb(tabela, col)) return `'${JSON.stringify(v).replace(/'/g, "''")}'::jsonb`;
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number') return String(v);
  return `'${String(v).replace(/'/g, "''")}'`;
}

function main(file) {
  const dump = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (dump.formato !== 'nosso-lar-export') throw new Error('Arquivo não é um export do Nosso Lar.');
  const userIds = new Set((dump.tabelas.Usuarios || []).map((u) => u.id));
  const out = ['-- Gerado por json-para-sql.js a partir de export de ' + dump.exportadoEm, 'begin;'];
  for (const [aba, tabela] of ORDEM) {
    for (const row of dump.tabelas[aba] || []) {
      const r = { ...row };
      // FKs para usuários técnicos ('setup') viram NULL em atualizadoPor; criadoPor precisa existir.
      if ((tabela === 'imoveis' || tabela === 'compras') && r.atualizadoPor && !userIds.has(r.atualizadoPor)) r.atualizadoPor = null;
      const cols = Object.keys(r);
      out.push(`insert into ${tabela} (${cols.map((c) => `"${c}"`).join(', ')}) values (${cols.map((c) => lit(r[c], c, tabela)).join(', ')});`);
    }
  }
  out.push('commit;');
  return out.join('\n') + '\n';
}

if (require.main === module) {
  if (!process.argv[2]) { console.error('Uso: node json-para-sql.js <export.json>'); process.exit(1); }
  process.stdout.write(main(process.argv[2]));
}
module.exports = { main };
