// Mede boot, memória e gravação contra a base de teste (dev/servidor.mjs já rodando).
// Abre um Chrome headless próprio (perfil em dev/.chrome-medir), sem tocar no seu.
//
//   node dev/medir.mjs                          → 1 boot de dispositivo novo + 3 F5 (recarregar a aba já aberta), em http://localhost:5050
//   node dev/medir.mjs --url http://localhost:5051 --rodadas 5 --cpu 4
//
// --cpu N: CPU N× mais lenta (simula PC fraco). Mostra mediana e pior dos F5.
// O pico do F5 inclui o lixo da página anterior, que o V8 só recolhe aos poucos;
// o "Heap JS retido (após GC)" no fim é o que de fato fica na memória.
import { spawn, execFileSync } from 'node:child_process';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const arg = (nome, padrao) => { const i = process.argv.indexOf(`--${nome}`); return i > 0 ? process.argv[i + 1] : padrao; };
const base = arg('url', 'http://localhost:5050'), perfil = arg('perfil', 'admin');
const rodadas = +arg('rodadas', 3), cpu = +arg('cpu', 1), limite = +arg('limite', 400) * 1000;
const CHROME = arg('chrome', 'C:/Program Files/Google/Chrome/Application/chrome.exe');
const PERFIL_DIR = join(dirname(fileURLToPath(import.meta.url)), '.chrome-medir');
const PORTA = 9334;

const chrome = spawn(CHROME, ['--headless=new', `--remote-debugging-port=${PORTA}`, `--user-data-dir=${PERFIL_DIR}`, '--no-first-run', 'about:blank'], { stdio: 'ignore' });
let alvos;
for (let i = 0; i < 50 && !alvos; i++) {
  await new Promise(r => setTimeout(r, 200));
  alvos = await fetch(`http://127.0.0.1:${PORTA}/json/list`).then(r => r.json()).catch(() => null);
}
const ws = new WebSocket(alvos.find(t => t.type === 'page').webSocketDebuggerUrl);
let id = 0; const esp = new Map(), ouvintes = new Set();
ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { esp.get(m.id)?.(m.result); esp.delete(m.id); } else ouvintes.forEach(f => f(m)); };
const cmd = (method, params = {}) => new Promise(ok => { const i = ++id; esp.set(i, ok); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async e => (await cmd('Runtime.evaluate', { returnByValue: true, awaitPromise: true, expression: e }))?.result?.value;
await new Promise(ok => { ws.onopen = ok; });
await cmd('Runtime.enable'); await cmd('Inspector.enable');
await cmd('Emulation.setCPUThrottlingRate', { rate: cpu });

// Memória privada somada dos processos deste Chrome (o que o Gerenciador de Tarefas mostra).
const memProc = () => {
  try {
    return +execFileSync('powershell', ['-NoProfile', '-Command',
      `Get-CimInstance Win32_Process -Filter "Name='chrome.exe'" | ? { $_.CommandLine -like '*chrome-medir*' } | Measure-Object -Sum PrivatePageCount | % Sum`]).toString();
  } catch { return 0; }
};

async function boot(url) {
  let total = null, etapas = [], pico = 0, fim;
  const acabou = new Promise(ok => { fim = ok; });
  const ouvir = async m => {
    if (m.method === 'Inspector.targetCrashed') { total = 'ABA CAIU'; fim(); }
    if (m.method !== 'Runtime.consoleAPICalled') return;
    const { type, args } = m.params;
    if (type === 'table') {
      const r = await cmd('Runtime.callFunctionOn', { objectId: args[0].objectId, functionDeclaration: 'function(){return JSON.stringify(this)}', returnByValue: true });
      etapas = JSON.parse(r.result.value);
      return;
    }
    const txt = args.map(a => a.value ?? '').join(' ');
    const t = /\[Boot\] Total: ([\d.]+) s/.exec(txt);
    if (t) total = +t[1];
    if (/Textos compartilhados em|\[Boot\] Erro inesperado/.test(txt)) setTimeout(fim, 2000);
  };
  ouvintes.add(ouvir);
  const amostra = setInterval(() => { pico = Math.max(pico, memProc()); }, 2000);
  const estouro = setTimeout(() => { total ??= 'tempo esgotado'; fim(); }, limite);
  await (url ? cmd('Page.navigate', { url }) : cmd('Page.reload', {})); // sem url = F5 de verdade
  await acabou;
  clearInterval(amostra); clearTimeout(estouro); ouvintes.delete(ouvir);
  return { total, pico: pico / 1e9, etapas };
}

const sep = base.includes('?') ? '&' : '?';
const fmt = r => `${typeof r.total === 'number' ? r.total.toFixed(1) + ' s' : r.total} · pico ${r.pico.toFixed(2)} GB`;
console.log(`Base ${base} · CPU ${cpu}× · ${rodadas} F5\n`);

const novo = await boot(`${base}/${sep}perfil=${perfil}&reset=1`);
console.log(`Dispositivo novo: ${fmt(novo)}`);
for (const e of novo.etapas) if (e.segundos >= 0.5) console.log(`   ${String(e.segundos).padStart(7)} ${e.etapa}`);

const cache = [];
for (let i = 0; i < rodadas; i++) {
  const r = await boot(null);
  cache.push(r);
  console.log(`F5 #${i + 1}: ${fmt(r)} · ` + r.etapas.filter(e => e.segundos >= 1).map(e => `${e.etapa} ${e.segundos}`).join(' · '));
}
const tempos = cache.map(r => r.total).filter(t => typeof t === 'number').sort((a, b) => a - b);
const meio = tempos.length >> 1, mediana = tempos.length % 2 ? tempos[meio] : (tempos[meio - 1] + tempos[meio]) / 2;
if (tempos.length) console.log(`F5: mediana ${mediana.toFixed(1)} s · pior ${tempos.at(-1).toFixed(1)} s`);

await cmd('HeapProfiler.collectGarbage'); await cmd('HeapProfiler.collectGarbage');
console.log(`\nHeap JS retido (após GC): ${Math.round(await ev('performance.memory.usedJSHeapSize') / 1e6)} MB`);

// Custo de uma gravação: até o "✓ Salvo" (inclui a espera de 1,5 s do persist) e a maior travada da tela.
for (const opcoes of ['', '{ semSap: true, semMeses: true }']) {
  const r = await ev(`new Promise(ok => {
    const info = console.info; let maior = 0; const t0 = performance.now();
    const po = new PerformanceObserver(l => { for (const e of l.getEntries()) maior = Math.max(maior, e.duration); });
    po.observe({ type: 'longtask' });
    console.info = (...a) => { info(...a); if (String(a[0]).includes('✓ Salvo')) { console.info = info; po.disconnect();
      ok(((performance.now() - t0) / 1000).toFixed(1) + ' s · maior travada ' + Math.round(maior) + ' ms'); } };
    persist(${opcoes});
  })`);
  console.log(`persist(${opcoes}): ${r}`);
}

ws.close(); chrome.kill();
process.exit(0);
