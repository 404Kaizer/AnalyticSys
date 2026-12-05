// Base de Teste Local — servidor estático do repositório (ver dev/LEIAME.md).
//
//   node dev/servidor.mjs            → base leve   (~20 mil registros)
//   node dev/servidor.mjs --pesado   → base pesada (~300 mil registros)
//
// Serve os arquivos do repo como estão, com UMA troca: /js/supabase-client.js
// vira dev/fake-supabase.js. Sem dependências (só a stdlib do Node).
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gerarSeed } from './gerar-seed.mjs';

const RAIZ = fileURLToPath(new URL('..', import.meta.url));
const PORTA = Number(process.env.PORTA) || 5050;
const pesado = process.argv.includes('--pesado');

console.log(`Gerando base ${pesado ? 'PESADA' : 'leve'}...`);
const seed = gerarSeed({ pesado });
const seedJson = JSON.stringify(seed);

const TIPOS = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.ico': 'image/x-icon',
  '.webp': 'image/webp', '.woff': 'font/woff', '.woff2': 'font/woff2', '.ttf': 'font/ttf',
};
const TROCAS = { '/js/supabase-client.js': 'dev/fake-supabase.js' };
// Têm cliente Supabase próprio apontando pra PRODUÇÃO — bloqueados aqui.
const BLOQUEADOS = new Set(['/registro-operacional.html', '/js/solicitacao.js']);

http.createServer(async (req, res) => {
  const caminho = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  const enviar = (status, corpo, tipo = 'text/plain; charset=utf-8') => {
    res.writeHead(status, { 'Content-Type': tipo, 'Cache-Control': 'no-store' });
    res.end(corpo);
  };

  if (caminho === '/dev/seed-versao') return enviar(200, seed.versao);
  if (caminho === '/dev/seed.json') return enviar(200, seedJson, TIPOS['.json']);

  if (BLOQUEADOS.has(caminho)) return enviar(403, 'Indisponível na base de teste: esta página grava direto na produção.');
  const relativo = TROCAS[caminho] || (caminho === '/' ? 'index.html' : caminho.slice(1));
  const arquivo = normalize(join(RAIZ, relativo));
  if (!arquivo.startsWith(normalize(RAIZ + sep)) || relativo.split('/').includes('.git')) return enviar(403, 'Proibido');
  try {
    enviar(200, await readFile(arquivo), TIPOS[extname(arquivo).toLowerCase()] || 'application/octet-stream');
  } catch {
    enviar(404, 'Não encontrado');
  }
}).listen(PORTA, 'localhost', () => {
  const n = Object.values(seed.estado).filter(Array.isArray).reduce((s, a) => s + a.length, 0);
  console.log(`Base de teste (${seed.versao}, ${n.toLocaleString('pt-BR')} registros importados) em http://localhost:${PORTA}`);
  console.log('  Perfis:  ?perfil=admin | ?perfil=user | ?perfil=insumos');
  console.log('  Resetar: ?reset=1');
});
