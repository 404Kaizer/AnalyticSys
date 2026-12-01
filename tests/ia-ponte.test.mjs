// node tests/ia-ponte.test.mjs — ponte da IA (CLI simulado) + lado do Assistente.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import vm from 'node:vm';
import { ambienteLimpo, consultar, criarServidor, hashSenha } from '../ia-local/ponte-ia.mjs';

// Credenciais/rotas de API nunca chegam ao CLI.
assert.deepEqual(
  Object.keys(ambienteLimpo({ PATH: 'x', ANTHROPIC_API_KEY: 'k', anthropic_auth_token: 't', ANTHROPIC_BASE_URL: 'u', CLAUDE_CODE_USE_BEDROCK: '1', CLAUDE_CODE_OAUTH_TOKEN: 'o' })),
  ['PATH', 'CLAUDE_CODE_OAUTH_TOKEN']);

let login = { loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', subscriptionType: 'pro' };
const chamadas = [];
const cli = async (args, entrada) => {
  chamadas.push({ args, entrada });
  return { stdout: JSON.stringify(args[0] === 'auth' ? login : { is_error: false, result: 'ok!' }), stderr: '' };
};

// Login que não é assinatura: recusa ANTES de chamar o modelo.
for (const ruim of [{ ...login, authMethod: 'api_key' }, { ...login, subscriptionType: null }, { loggedIn: false }]) {
  const bom = login; login = ruim; chamadas.length = 0;
  await assert.rejects(consultar('p', {}, cli), /assinatura/);
  assert.equal(chamadas.length, 1);
  login = bom;
}

const origem = 'https://sistema.exemplo';
const srv = criarServidor({ origem, ...hashSenha('senha-teste') }, cli);
await new Promise(ok => srv.listen(0, '127.0.0.1', ok));
const porta = srv.address().port;
const pedir = (rota, corpo, headers = {}) => new Promise((ok, falha) => {
  const req = http.request({ port: porta, host: '127.0.0.1', path: rota, method: 'POST', headers: { origin: origem, ...headers } }, res => {
    let t = ''; res.on('data', d => { t += d; }); res.on('end', () => ok({ status: res.statusCode, ...JSON.parse(t || '{}') }));
  });
  req.on('error', falha);
  req.end(JSON.stringify(corpo));
});

chamadas.length = 0;
assert.equal((await pedir('/entrar', { senha: 'senha-teste' }, { origin: 'https://outro.site' })).status, 403);
assert.equal((await pedir('/entrar', { senha: 'senha-teste' }, { host: 'rebind.exemplo:80' })).status, 403);
assert.equal((await pedir('/perguntar', { pergunta: 'x' })).status, 401);
assert.equal((await pedir('/perguntar', { pergunta: 'x' }, { authorization: 'Bearer falso' })).status, 401);
assert.equal(chamadas.length, 0, 'nada chega ao CLI sem senha');

const { token } = await pedir('/entrar', { senha: 'senha-teste' });
const auth = { authorization: 'Bearer ' + token };
const r = await pedir('/perguntar', { pergunta: 'qual?', dados: { a: 1 }, historico: [{ p: 'antes?', r: 'depois' }, 'lixo'] }, auth);
assert.equal(r.resposta, 'ok!');
const { args, entrada } = chamadas.at(-1);
assert.equal(args[args.indexOf('--model') + 1], 'claude-haiku-5-5');
assert.equal(args[args.indexOf('--effort') + 1], 'high');
assert.equal(args[args.indexOf('--tools') + 1], '', 'sem ferramentas = somente consulta');
assert.ok(entrada.includes('<conversa>') && entrada.includes('antes?') && !entrada.includes('lixo"'), 'memória da conversa saneada');
assert.ok(!args.includes('qual?') && entrada.includes('qual?') && entrada.includes('{"a":1}'), 'pergunta vai por stdin');
assert.equal((await pedir('/perguntar', { pergunta: 'y'.repeat(2001) }, auth)).status, 400);

for (let i = 0; i < 5; i++) assert.equal((await pedir('/entrar', { senha: 'errada' })).status, 401);
assert.equal((await pedir('/entrar', { senha: 'senha-teste' })).status, 429, 'bloqueia após 5 erros');
srv.close();

// ── Lado do Assistente ──
const ctx = vm.createContext({
  window: { __analiticoDtIni: new Date(2026, 10, 1), __analiticoDtFim: new Date(2026, 10, 30) },
  state: { ocorrencias: [] }, fmtPtDate: d => d.toISOString().slice(0, 10), console,
  escapeHtml: s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`),
  _macroState: { centralMap: {}, matItems: Array.from({ length: 5000 }, (_, i) => ({ central: 'C', mat: 'M' + i, level: i === 4999 ? 'critico' : 'bom', totalDiff: -i, custo: i })) },
});
vm.runInContext(fs.readFileSync(new URL('../js/assistente.js', import.meta.url), 'utf8'), ctx);
const html = vm.runInContext('_asstIAFormatar("<img src=x onerror=a()> **oi**\\nfim")', ctx);
assert.ok(!html.includes('<img') && html.includes('<b>oi</b><br>fim'));
const dados = vm.runInContext('_asstIADados()', ctx);
assert.ok(JSON.stringify(dados).length <= 91000 && dados.materiaisOmitidosPorTamanho > 0);
assert.equal(dados.materiais[0].nivel, 'critico', 'corte preserva os mais graves');
assert.equal(dados.materiais.length + dados.materiaisOmitidosPorTamanho, 5000);
assert.ok(vm.runInContext('_asstIAPerguntar("x")', ctx).includes('type="password"'), 'sem token pede a senha');
assert.equal(vm.runInContext('_asstIAPendente', ctx), 'x', 'guarda a pergunta até liberar');
assert.ok(vm.runInContext('_asstProcessLocked("oi")', ctx).includes('type="password"'), 'texto livre sem contexto vai para a IA');
assert.equal(vm.runInContext('_asstIAPendente', ctx), 'oi');
ctx.window.__analiticoDtIni = ctx.window.__analiticoDtFim = null;
const semAnalise = vm.runInContext('_asstIADados()', ctx);
assert.equal(semAnalise.periodo, null);
assert.ok(semAnalise.aviso && JSON.stringify(semAnalise).includes('Nenhuma análise'), 'avisa a IA que não há análise');

console.log('ia-ponte: ok');
