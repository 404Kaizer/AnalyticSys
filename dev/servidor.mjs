// Base de Teste Local — o servidor faz o papel da nuvem (ver dev/LEIAME.md).
//
//   node dev/servidor.mjs                  → escala 1 (volume da produção)
//   node dev/servidor.mjs --escala 0.2     → 20% do volume
//   node dev/servidor.mjs --resetar-nuvem  → regera a nuvem do zero
//
// Serve os arquivos do repo como estão, com UMA troca: /js/supabase-client.js
// vira dev/fake-supabase.js, que manda as consultas pra cá. Tabelas e Storage
// ficam em dev/.nuvem/<versão>/ (gerados no 1º start, reaproveitados depois).
// Sem dependências (só a stdlib do Node).
import http from 'node:http';
import { createReadStream, createWriteStream, existsSync, readFileSync, writeFileSync, renameSync, mkdirSync, rmSync, readdirSync, statSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { exec } from 'node:child_process';
import { gerarNuvem, versaoDe } from './gerar-seed.mjs';
import { executar } from './motor.mjs';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};
const TROCAS = { '/js/supabase-client.js': 'dev/fake-supabase.js' };
// Têm cliente Supabase próprio apontando pra PRODUÇÃO — bloqueados aqui.
const BLOQUEADOS = new Set(['/registro-operacional.html', '/js/solicitacao.js']);

const dentro = (base, rel) => { const f = normalize(join(base, rel)); return f.startsWith(normalize(base + sep)) ? f : null; };
const lerCorpo = async req => { const partes = []; for await (const p of req) partes.push(p); return Buffer.concat(partes).toString('utf8'); };

export function iniciar({ escala = 1, porta = 5050, resetarNuvem = false, dirNuvem = join(RAIZ, 'dev', '.nuvem') } = {}) {
  const versao = versaoDe(escala);
  const dir = join(dirNuvem, versao);
  if (resetarNuvem || !existsSync(join(dir, 'pronto.json'))) {
    console.log(`Gerando a nuvem (escala ${escala}) em ${dir} — na escala 1 leva alguns minutos, só na 1ª vez...`);
    gerarNuvem({ escala, dir });
  }
  const resumo = JSON.parse(readFileSync(join(dir, 'pronto.json'), 'utf8'));
  // A versão vista pelo navegador muda a cada nuvem regerada → navegador
  // com cache de outra nuvem vira "dispositivo novo" (ver fake-supabase.js).
  const versaoNuvem = `${versao}-${statSync(join(dir, 'pronto.json')).mtimeMs | 0}`;
  const tabelas = JSON.parse(readFileSync(join(dir, 'tabelas.json'), 'utf8'));
  const storageDir = join(dir, 'storage');

  // Grava as tabelas no máximo a cada 1 s, por troca atômica do arquivo.
  let timer = null;
  const salvar = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      writeFileSync(join(dir, 'tabelas.json.tmp'), JSON.stringify(tabelas));
      renameSync(join(dir, 'tabelas.json.tmp'), join(dir, 'tabelas.json'));
    }, 1000);
  };

  const servidor = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://x');
    const caminho = decodeURIComponent(url.pathname);
    const enviar = (status, corpo, tipo = 'text/plain; charset=utf-8') => {
      res.writeHead(status, { 'Content-Type': tipo, 'Cache-Control': 'no-store' });
      res.end(corpo);
    };
    const json = (status, obj) => enviar(status, JSON.stringify(obj), TIPOS['.json']);

    try {
      if (caminho === '/dev/versao') return json(200, { versao: versaoNuvem, usuarios: tabelas.profiles });
      if (caminho === '/dev/q' && req.method === 'POST') {
        const { resposta, mudou } = executar(tabelas, JSON.parse(await lerCorpo(req)));
        if (mudou) salvar();
        return json(200, resposta);
      }

      // Storage: /dev/storage/<bucket>/<caminho>  (GET baixa, PUT grava, DELETE apaga)
      if (caminho.startsWith('/dev/storage/')) {
        const arquivo = dentro(storageDir, caminho.slice('/dev/storage/'.length));
        if (!arquivo) return enviar(403, 'Proibido');
        if (req.method === 'PUT') {
          mkdirSync(dirname(arquivo), { recursive: true });
          await pipeline(req, createWriteStream(arquivo));
          return json(200, { ok: true });
        }
        if (req.method === 'DELETE') { rmSync(arquivo, { force: true }); return json(200, { ok: true }); }
        if (!existsSync(arquivo) || !statSync(arquivo).isFile()) return json(404, { message: 'Object not found', statusCode: '404' });
        res.writeHead(200, { 'Content-Type': 'application/octet-stream', 'Cache-Control': 'no-store' });
        return void await pipeline(createReadStream(arquivo), res);
      }
      if (caminho.startsWith('/dev/storage-lista/')) {
        const pasta = dentro(storageDir, caminho.slice('/dev/storage-lista/'.length));
        const nomes = pasta && existsSync(pasta) ? readdirSync(pasta) : [];
        return json(200, nomes.map(name => ({ name, id: name, metadata: {} })));
      }

      if (BLOQUEADOS.has(caminho)) return enviar(403, 'Indisponível na base de teste: esta página grava direto na produção.');
      const relativo = TROCAS[caminho] || (caminho === '/' ? 'index.html' : caminho.slice(1));
      const arquivo = dentro(RAIZ, relativo);
      if (!arquivo || relativo.split('/').some(p => p === '.git' || p === '.nuvem')) return enviar(403, 'Proibido');
      enviar(200, await readFile(arquivo), TIPOS[extname(arquivo).toLowerCase()] || 'application/octet-stream');
    } catch (err) {
      if (err.code === 'ENOENT' || err.code === 'EISDIR') return enviar(404, 'Não encontrado');
      console.error('[Base teste]', req.method, caminho, err);
      if (!res.headersSent) json(500, { data: null, error: { message: String(err.message || err) } });
    }
  });

  return new Promise(ok => servidor.listen(porta, 'localhost', () => {
    const t = resumo.totais;
    const mil = n => n.toLocaleString('pt-BR');
    console.log(`Base de teste (${versao}) em http://localhost:${servidor.address().port}`);
    console.log(`  Nuvem: SAP ${mil(t.sap)} · Saídas ${mil(t.saidas)} · Entradas ${mil(t.entradas)} · Lançamentos ${mil(t.lancamentos)} · Custos SAP ${mil(t.custos_sap)} · ${mil(t.imports)} importações`);
    console.log('  Perfis:  ?perfil=admin | ?perfil=user | ?perfil=insumos');
    console.log('  Dispositivo novo (apaga só o navegador): ?reset=1');
    // --abrir: abre o navegador padrão já com o servidor no ar (usado por dev/abrir-base-teste.cmd).
    if (process.argv.includes('--abrir')) exec(`start "" http://localhost:${servidor.address().port}`);
    ok(servidor);
  }));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf('--escala');
  iniciar({
    escala: i > 0 ? Number(process.argv[i + 1]) : 1,
    porta: Number(process.env.PORTA) || 5050,
    resetarNuvem: process.argv.includes('--resetar-nuvem'),
  });
}
