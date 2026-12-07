// node tests/ia-ponte.test.mjs — ponte da IA + Assistente + motor de busca, com CLI simulado.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import vm from 'node:vm';
import { ambienteLimpo, consultar, criarServidor, hashSenha } from '../ia-local/ponte-ia.mjs';

// Credenciais/rotas de API nunca chegam ao CLI.
assert.deepEqual(
  Object.keys(ambienteLimpo({ PATH: 'x', ANTHROPIC_API_KEY: 'k', anthropic_auth_token: 't', ANTHROPIC_BASE_URL: 'u', CLAUDE_CODE_USE_BEDROCK: '1', CLAUDE_CODE_OAUTH_TOKEN: 'o' })),
  ['PATH', 'CLAUDE_CODE_OAUTH_TOKEN']);

// ── CLI simulado ──
let login = { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'pro' };
const chamadasCli = [];
let authChamadas = 0;
let roteiro = async () => 'ok!'; // o que a "IA" faz quando recebe uma pergunta; recebe `ferramenta(nome, pedido)`
const cli = async (args, entrada) => {
  if (args[0] === 'auth') { authChamadas++; return { stdout: JSON.stringify(login), stderr: '' }; }
  chamadasCli.push({ args, entrada });
  const mcp = JSON.parse(args[args.indexOf('--mcp-config') + 1]).mcpServers.dados;
  const ferramenta = async (nome, pedido, segredo = mcp.env.IA_SEGREDO) => {
    const r = await fetch(mcp.env.IA_PONTE_URL + '/interno/consulta', { method: 'POST', headers: { 'x-ia-segredo': segredo }, body: JSON.stringify({ ferramenta: nome, pedido }) });
    return { status: r.status, corpo: await r.json() };
  };
  return { stdout: JSON.stringify({ is_error: false, result: await roteiro(ferramenta, entrada) }), stderr: '' };
};

// Login que não é assinatura: recusa ANTES de chamar o modelo.
for (const ruim of [{ ...login, authMethod: 'api_key' }, { ...login, subscriptionType: null }, { loggedIn: false }]) {
  const bom = login; login = ruim; chamadasCli.length = 0;
  await assert.rejects(consultar('p', [], cli, { porta: 1, segredo: 's' }), /assinatura/);
  assert.equal(chamadasCli.length, 0);
  login = bom;
}

const origem = 'https://sistema.exemplo';
const srv = criarServidor({ origem, ...hashSenha('senha-teste') }, cli);
await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
const porta = srv.address().port;
const base = `http://127.0.0.1:${porta}`;

// Chamada do "navegador": fetch do Node aceita Origin; devolve JSON (ou o texto bruto das linhas).
const navegador = (rota, corpo, headers = {}) => fetch(base + rota, { method: 'POST', headers: { origin: origem, ...headers }, body: JSON.stringify(corpo) });
const json = async r => ({ status: r.status, ...(await r.json()) });

// Porta de entrada: origem, host, senha, token.
assert.equal((await navegador('/entrar', { senha: 'senha-teste' }, { origin: 'https://outro.site' })).status, 403);
assert.equal((await navegador('/perguntar', { pergunta: 'x' })).status, 401);
assert.equal((await navegador('/perguntar', { pergunta: 'x' }, { authorization: 'Bearer falso' })).status, 401);
assert.equal((await fetch(base + '/interno/consulta', { method: 'POST', headers: { 'x-ia-segredo': 'chute' }, body: '{}' })).status, 403, 'rota interna exige o segredo da pergunta');
assert.equal(chamadasCli.length, 0, 'nada chega ao CLI sem senha');

const { token } = await json(await navegador('/entrar', { senha: 'senha-teste' }));
const auth = { authorization: 'Bearer ' + token };
assert.equal((await navegador('/perguntar', { pergunta: 'y'.repeat(2001) }, auth)).status, 400);

// ── Fluxo completo: Assistente real → ponte → CLI simulado → busca no navegador ──
const est = {
  entradas: [
    { nf: '0001', dtEmissao: '03/11/2026', fornecedor: 'ACME Ltda', peso: 1000 },
    { nf: '0002', dtEmissao: '15/11/2026', fornecedor: 'ACME Ltda', peso: 2000 },
    { nf: '0003', dtEmissao: '20/12/2026', fornecedor: 'Brita', peso: 9000 },
  ],
  configs: [{ key: 'nao-pode-vazar' }],
};
// XLSX simulado: guarda as abas e o arquivo "baixado".
const baixados = [];
const enc = ({ r, c }) => String.fromCharCode(65 + c) + (r + 1);
const XLSX = { utils: {
  book_new: () => ({ abas: [] }),
  book_append_sheet: (wb, ws, nome) => wb.abas.push({ nome, ws }),
  encode_cell: enc, encode_range: ({ s, e }) => enc(s) + ':' + enc(e),
  aoa_to_sheet: aoa => { const ws = { aoa }; aoa.forEach((l, r) => l.forEach((v, c) => { ws[enc({ r, c })] = { v, t: Object.prototype.toString.call(v) === '[object Date]' ? 'd' : typeof v === 'number' ? 'n' : 's' }; })); return ws; },
}, writeFile: (wb, nome) => baixados.push({ nome, wb }) };
const ctx = vm.createContext({
  XLSX, state: est,
  normalizeLooseText: v => String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').toLowerCase().trim(), console, setTimeout, clearTimeout, TextDecoder,
  document: { getElementById: () => null }, localStorage: { setItem(k, v) { this[k] = v; }, getItem(k) { return this[k] ?? null; } },
  escapeHtml: s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`),
  // O Assistente fala com 127.0.0.1:8787; o teste redireciona para a porta de teste e informa a origem.
  fetch: (url, op) => fetch(url.replace('127.0.0.1:8787', '127.0.0.1:' + porta), { ...op, headers: { ...op.headers, origin: origem } }),
});
for (const arq of ['../js/ia-consulta.js', '../js/assistente.js']) vm.runInContext(fs.readFileSync(new URL(arq, import.meta.url), 'utf8'), ctx);
const rodar = cod => vm.runInContext(cod, ctx);

assert.ok(rodar('_asstIAPerguntar("x")').includes('type="password"'), 'sem token pede a senha');
assert.equal(rodar('_asstIAPendente'), 'x', 'guarda a pergunta até liberar');
assert.ok(rodar('_asstProcessLocked("oi")').includes('type="password"'), 'texto livre sem contexto vai para a IA');
rodar(`_asstIAToken = ${JSON.stringify(token)}; _asstIAHistorico = [];`);

const vistos = [];
roteiro = async (ferramenta, entrada) => {
  assert.match(entrada, /Hoje é .*\d{4}/);
  const cat = await ferramenta('descrever_dados', {});
  vistos.push(cat);
  const soma = await ferramenta('consultar_dados', { tabela: 'entradas', filtros: [{ campo: 'dtEmissao', op: 'entre', valor: ['2026-11-01', '2026-11-30'] }], agrupar: ['fornecedor'], metricas: [{ fn: 'soma', campo: 'peso' }] });
  vistos.push(soma);
  const proibida = await ferramenta('consultar_dados', { tabela: 'configs' });
  vistos.push(proibida);
  return `**ACME**: ${soma.corpo.resultado[0].soma_peso} kg em novembro`;
};
let html = await rodar('_asstIAPerguntar("quanto a ACME entregou em novembro?")');
assert.match(html, /<b>ACME<\/b>: 3000 kg em novembro/);
assert.deepEqual(vistos[0].corpo.tabelas.map(t => t.nome), ['entradas'], 'o catálogo só mostra tabelas permitidas e existentes');
assert.equal(vistos[1].corpo.total.soma_peso, 3000, 'a busca rodou no navegador sobre os dados reais');
assert.match(vistos[2].corpo.erro, /desconhecida/, 'tabela fora da lista é recusada');

// Como o CLI foi chamado: só as duas ferramentas de dados, sem nada nativo, só a assinatura.
const { args, entrada } = chamadasCli.at(-1);
const valor = f => args[args.indexOf(f) + 1];
assert.equal(valor('--model'), 'claude-haiku-5-5');
assert.equal(valor('--effort'), 'high');
assert.equal(valor('--tools'), '', 'sem ferramentas nativas (arquivos, comandos, web)');
assert.ok(args.includes('stream-json'), 'o CLI é encerrado assim que o resultado sai');
assert.ok(entrada.includes('<catalogo>') && entrada.includes('Notas fiscais de ENTRADA'), 'o catálogo das tabelas vai junto da pergunta');
assert.equal(valor('--allowedTools'), 'mcp__dados__descrever_dados,mcp__dados__consultar_dados,mcp__dados__gerar_excel');
assert.ok(args.includes('--strict-mcp-config') && !args.includes('--dangerously-skip-permissions'));
assert.ok(!args.includes('quanto a ACME entregou em novembro?') && entrada.includes('quanto a ACME'), 'pergunta vai por stdin');
assert.equal(rodar('_asstIAHistorico').length, 1, 'a conversa é lembrada');

// Estilo das respostas: padrão objetivo; o botão troca; a ponte aplica o parágrafo certo e ignora estilo inválido.
const prompt = () => { const a = chamadasCli.at(-1).args; return a[a.indexOf('--system-prompt') + 1]; };
assert.match(prompt(), /SEJA OBJETIVO/);
rodar('asstEstiloEscolher("detalhado")');
assert.equal(rodar('_asstIAEstilo'), 'detalhado');
assert.equal(ctx.localStorage.analyticsys_asst_ia_estilo_v1, 'detalhado', 'a escolha fica salva');
roteiro = async () => 'detalhe';
await rodar('_asstIAPerguntar("estilo detalhado")');
assert.ok(prompt().includes('Responda com detalhe') && !prompt().includes('SEJA OBJETIVO'));
rodar('asstEstiloEscolher("equilibrado")');
await rodar('_asstIAPerguntar("estilo equilibrado")');
assert.ok(prompt().includes('no máximo 2 ou 3 linhas'));
rodar('asstEstiloEscolher("inexistente")');
assert.equal(rodar('_asstIAEstilo'), 'equilibrado', 'estilo desconhecido é ignorado');
await (await navegador('/perguntar', { pergunta: 'x', estilo: '<script>' }, auth)).text();
assert.match(prompt(), /SEJA OBJETIVO/, 'estilo inválido na ponte cai no objetivo');
rodar('asstEstiloEscolher("objetivo")');

// Segunda pergunta leva a memória (saneada) e a data de hoje.
roteiro = async (ferramenta, e) => { assert.ok(e.includes('<conversa>') && e.includes('quanto a ACME')); return 'segunda'; };
assert.match(await rodar('_asstIAPerguntar("e em dezembro?")'), /segunda/);
assert.equal(rodar('_asstIAHistorico').length, 3, 'a memória guarda só as 3 últimas');

// Excel com várias abas: todas as linhas vão para o arquivo, só o resumo volta para a IA.
let excel;
roteiro = async ferramenta => {
  excel = await ferramenta('gerar_excel', { arquivo: 'Entradas: nov/2026', abas: [
    { nome: 'Resumo', tabela: 'entradas', agrupar: ['fornecedor'], metricas: [{ fn: 'soma', campo: 'peso' }], titulos: { soma_peso: 'Peso (kg)' } },
    { nome: 'Resumo', tabela: 'entradas', campos: ['nf', 'dtEmissao', 'peso'], ordenar: { por: 'dtEmissao' } },
  ] });
  return 'gerado';
};
assert.match(await rodar('_asstIAPerguntar("excel das entradas")'), /gerado/);
assert.deepEqual(excel.corpo.abas.map(a => [a.aba, a.linhas]), [['Resumo', 2], ['Resumo 2', 3]], 'nomes de aba únicos; sem limite de linhas');
assert.equal(excel.corpo.arquivo, 'Entradas nov 2026.xlsx', 'nome de arquivo sem caracteres proibidos');
const [res, det] = baixados.at(-1).wb.abas;
assert.equal(JSON.stringify(res.ws.aoa[0]), '["fornecedor","Peso (kg)"]');
assert.equal(JSON.stringify(res.ws.aoa.at(-1)), '["Total",12000]', 'aba agrupada ganha linha de total');
assert.equal(res.ws.B2.z, '#,##0');
assert.ok(det.ws.B2.t === 'd' && det.ws.B2.v.getDate() === 3 && det.ws.B2.z === 'dd/mm/yyyy' && det.ws.A2.v === '0001', 'datas viram data; código continua texto');
assert.equal(det.ws['!autofilter'].ref, 'A1:C4');
roteiro = async ferramenta => (await ferramenta('gerar_excel', { arquivo: 'x', abas: [{ nome: 'a', tabela: 'configs' }] })).corpo.erro;
assert.match(await rodar('_asstIAPerguntar("excel proibido")'), /desconhecida/, 'Excel respeita as tabelas permitidas');

// Limite de consultas por pergunta.
roteiro = async ferramenta => { let ultimo; for (let i = 0; i < 14; i++) ultimo = await ferramenta('consultar_dados', { tabela: 'entradas', limite: 1 }); return ultimo.corpo.erro || 'sem-limite'; };
assert.match(await rodar('_asstIAPerguntar("muitas")'), /Limite de 12 consultas/);

// Erro do CLI chega como mensagem; sessão errada é recusada; resposta com HTML é escapada.
roteiro = async () => { throw new Error('falha simulada'); };
assert.match(await rodar('_asstIAPerguntar("erro")'), /falha simulada/);
roteiro = async () => '<img src=x onerror=a()> **oi**\nfim';
html = await rodar('_asstIAPerguntar("html")');
assert.ok(!html.includes('<img') && html.includes('<b>oi</b><br>fim'));

// Sessão expirada (ponte reiniciada): volta a pedir a senha e guarda a pergunta.
rodar('_asstIAToken = "token-velho"');
assert.match(await rodar('_asstIAPerguntar("depois")'), /sessão da IA expirou/);
assert.equal(rodar('_asstIAPendente'), 'depois');

// Bloqueio após 5 senhas erradas.
for (let i = 0; i < 5; i++) assert.equal((await navegador('/entrar', { senha: 'errada' })).status, 401);
assert.equal((await navegador('/entrar', { senha: 'senha-teste' })).status, 429);

assert.equal(authChamadas, 4, 'login: 3 recusas + 1 conferência que fica lembrada por 5 min');
assert.equal(JSON.stringify(est.entradas).length > 0 && est.entradas.length, 3, 'as consultas não alteram os dados');
// Comandos no menu do "/": vêm primeiro, filtram pelo começo e executam sem travar contexto.
const ids = f => rodar(`_asstGroupedForFilter(${JSON.stringify(f)}).map(i => i.id).join()`);
assert.equal(ids('cl').split(',')[0], 'cmd-clear');
assert.equal(ids('estilo det').split(',')[0], 'cmd-estilo-detalhado');
assert.ok(ids('').startsWith('cmd-clear,cmd-ajuda,cmd-sair'), 'sem filtro, comandos no topo e contextos depois');
rodar('_asstSelectIntent("cmd-estilo-detalhado")');
assert.equal(rodar('_asstIAEstilo'), 'detalhado');
rodar('_asstLockedIntent = _ASST_INTENTS[0]; _asstSelectIntent("cmd-sair")');
assert.equal(rodar('_asstLockedIntent'), null, '/sair volta para a IA livre');
rodar('_asstIAHistorico = [{ p: 1 }]; _asstSelectIntent("cmd-clear")');
assert.equal(rodar('_asstLockedIntent'), null);
assert.ok(rodar('_asstAjudaHtml()').includes('/estilo equilibrado'), 'a ajuda lista os comandos');

srv.close();
console.log('ia-ponte: ok');
