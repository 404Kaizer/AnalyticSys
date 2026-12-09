// Gera a "nuvem" da Base de Teste Local (ver dev/LEIAME.md) em disco, no
// MESMO formato que a produção usa. Determinística: mesma escala → mesmos dados.
//
//   tabelas.json → linhas do Postgres falso (cadastros, imports, Custos SAP,
//                  fechamentos, índice base_pacotes).
//   storage/     → arquivos do Storage falso:
//     base-compartilhada/  Entradas/Saídas, um pacote por importação
//                          (como basePublicar, base-compartilhada.js).
//     backups-condensados/ SAP/Lançamentos do ADM, backup condensado
//                          (como _cbUploadModulo, cloud-backup.js).
//
// O volume importado nunca vai linha a linha pro Postgres (decisão do app),
// então um navegador "novo" baixa tudo destes arquivos no 1º boot.
//
// Escala 1 ≈ produção: SAP 3 mi, Saídas 1,5 mi, Entradas e Lançamentos
// ~100 mil, Custos SAP ~29 mil, ~1.900 importações.
//
// Uso direto: node dev/gerar-seed.mjs [--escala 0.2]

import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { aplicarNasTabelas } from './simular-trabalho.mjs';

const SEMENTE = 20261204;
const HOJE = new Date(2026, 11, 3);          // último dia com movimento
const MESES = 12;                            // jan/2026 → dez/2026 (parcial)
const MESES_FECHADOS = 9;                    // jan–set fechados; out–dez abertos
const CHUNK = 20000;                         // BASE_CHUNK e CLOUD_BACKUP_CHUNK_SIZE do app
const VARIANTES = 6;                         // cada material base vira 6 itens de cadastro

// Por central × material × mês cheio, na escala 1 (calibrado pros totais acima).
const SAIDAS_GRUPO = 56;
const ENTRADAS_GRUPO = 3.75;
const P_LANCAMENTO = 1 / 15;                 // 1 lançamento a cada ~15 saídas
const P_SAP_EXTRA = 0.9;                     // 2ª linha 201 por saída (consumo parcelado)

export const USUARIOS = [
  { id: '00000000-0000-4000-8000-000000000001', email: 'adm@teste.local',     role: 'admin',   nome_completo: 'Ana Supervisora', nome_exibicao: 'Ana' },
  { id: '00000000-0000-4000-8000-000000000002', email: 'analista@teste.local', role: 'user',    nome_completo: 'Bruno Analista',  nome_exibicao: 'Bruno' },
  { id: '00000000-0000-4000-8000-000000000003', email: 'insumos@teste.local',  role: 'insumos', nome_completo: 'Carla Insumos',   nome_exibicao: 'Carla' },
];

const CIDADES = [
  ['NITEROI', 'RJ', 'LESTE'], ['SAO GONCALO', 'RJ', 'LESTE'], ['MACAE', 'RJ', 'LESTE'], ['ITABORAI', 'RJ', 'LESTE'],
  ['MARICA', 'RJ', 'LESTE'], ['RIO BONITO', 'RJ', 'LESTE'], ['CABO FRIO', 'RJ', 'LESTE'], ['CAMPOS', 'RJ', 'LESTE'],
  ['ARARUAMA', 'RJ', 'LESTE'], ['RIO DAS OSTRAS', 'RJ', 'LESTE'], ['NOVA IGUACU', 'RJ', 'OESTE'], ['CAMPO GRANDE', 'RJ', 'OESTE'],
  ['ITAGUAI', 'RJ', 'OESTE'], ['DUQUE DE CAXIAS', 'RJ', 'OESTE'], ['QUEIMADOS', 'RJ', 'OESTE'], ['SEROPEDICA', 'RJ', 'OESTE'],
  ['BARRA DA TIJUCA', 'RJ', 'OESTE'], ['JACAREPAGUA', 'RJ', 'OESTE'], ['SAO JOAO DE MERITI', 'RJ', 'OESTE'], ['BELFORD ROXO', 'RJ', 'OESTE'],
  ['PETROPOLIS', 'RJ', 'SERRANA'], ['TERESOPOLIS', 'RJ', 'SERRANA'], ['NOVA FRIBURGO', 'RJ', 'SERRANA'], ['TRES RIOS', 'RJ', 'SERRANA'],
  ['JUIZ DE FORA', 'MG', 'SERRANA'], ['BARBACENA', 'MG', 'SERRANA'], ['MURIAE', 'MG', 'SERRANA'], ['UBA', 'MG', 'SERRANA'],
  ['VOLTA REDONDA', 'RJ', 'SUL'], ['BARRA MANSA', 'RJ', 'SUL'], ['RESENDE', 'RJ', 'SUL'], ['ANGRA DOS REIS', 'RJ', 'SUL'],
  ['PARATY', 'RJ', 'SUL'], ['VASSOURAS', 'RJ', 'SUL'], ['PIRAI', 'RJ', 'SUL'], ['VALENCA', 'RJ', 'SUL'],
  ['VITORIA', 'ES', 'SUL'], ['VILA VELHA', 'ES', 'SUL'], ['SERRA', 'ES', 'SUL'], ['CARIACICA', 'ES', 'SUL'],
];

// [grupo SAP, cód SAP, categoria, nomes como vêm nos arquivos, R$/kg, kg/dia (porte 1)]
const MATERIAIS_BASE = [
  ['BRITA 0',                    '100010', 'Agregado Graúdo', ['BRITA 0 GNAISSE', 'PEDRISCO LAVADO'],          0.092, 42000],
  ['BRITA 1',                    '100011', 'Agregado Graúdo', ['BRITA 1 GNAISSE', 'BRITA 1 GRANITO'],          0.085, 61000],
  ['AREIA NATURAL',              '100020', 'Agregado Miúdo',  ['AREIA MEDIA LAVADA', 'AREIA NATURAL GROSSA'],  0.071, 48000],
  ['AREIA ARTIFICIAL',           '100021', 'Agregado Miúdo',  ['PO DE PEDRA', 'AREIA INDUSTRIAL'],             0.064, 30000],
  ['CIMENTO CP II',              '200010', 'Aglomerante',     ['CIMENTO CP II-F 40 GRANEL', 'CIMENTO CPII F40'], 0.62, 21000],
  ['CIMENTO CP V',               '200011', 'Aglomerante',     ['CIMENTO CP V ARI GRANEL'],                     0.71,  8000],
  ['CINZA VOLANTE',              '300010', 'Adição',          ['CINZA VOLANTE', 'POZOLANA'],                   0.21,  3500],
  ['SILICA ATIVA',               '300011', 'Adição',          ['SILICA ATIVA DENSIFICADA'],                    1.85,   600],
  ['ADITIVO PLASTIFICANTE',      '400010', 'Aditivo',         ['ADITIVO PLASTIFICANTE POLIFUNCIONAL'],         3.40,   180],
  ['ADITIVO SUPERPLASTIFICANTE', '400011', 'Aditivo',         ['ADITIVO SUPERPLAST. POLICARBOXILATO'],         6.90,    90],
];
// Variantes (faixa granulométrica/fornecedor): T1..T6, cód SAP com dígito extra.
const MATERIAIS = MATERIAIS_BASE.flatMap(([alias, cod, cat, origens, custo, kgDia]) =>
  Array.from({ length: VARIANTES }, (_, v) => [`${alias} T${v + 1}`, `${cod}${v + 1}`, cat, origens.map(o => `${o} T${v + 1}`), custo, kgDia / VARIANTES]));

const FORNECEDORES = {
  'Agregado Graúdo': [['PEDREIRA VALE AZUL LTDA', 'ITABORAI'], ['MINERACAO SERRA FORTE SA', 'MAGE']],
  'Agregado Miúdo':  [['AREAL RIO CLARO LTDA', 'SEROPEDICA'], ['PEDREIRA VALE AZUL LTDA', 'ITABORAI']],
  'Aglomerante':     [['CIMENTOS ATLANTICO SA', 'CANTAGALO'], ['CIA NACIONAL DE CIMENTO', 'VOLTA REDONDA']],
  'Adição':          [['TERMICA SUL ADICOES LTDA', 'CAPIVARI']],
  'Aditivo':         [['QUIMICA CONSTRUTIVA BR LTDA', 'SAO PAULO']],
};

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Mesma chave de Storage do app (_baseChave, base-compartilhada.js).
const baseChave = id => String(id).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_-]/g, '_');
const sha256 = s => createHash('sha256').update(s).digest('hex');

export const versaoDe = escala => `e${escala}-${SEMENTE}-v2`;

// Gera tudo em `dir` (apaga o que houver). Escreve em streaming: nunca segura
// o ano inteiro na memória.
export function gerarNuvem({ escala = 1, dir }) {
  rmSync(dir, { recursive: true, force: true });
  const gravar = (rel, conteudo) => { const f = join(dir, 'storage', rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, conteudo); };
  const gravarChunk = (rel, lista) => { const json = JSON.stringify(lista); gravar(rel, gzipSync(json)); return sha256(json); };

  const rnd = mulberry32(SEMENTE);
  const entre = (a, b) => a + rnd() * (b - a);
  const int = (a, b) => Math.floor(entre(a, b + 1));
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  const hex = n => Array.from({ length: n }, () => Math.floor(rnd() * 16).toString(16)).join('');
  const uuid = () => `${hex(8)}-${hex(4)}-4${hex(3)}-${pick(['8', '9', 'a', 'b'])}${hex(3)}-${hex(12)}`;
  const r2 = v => Math.round(v * 100) / 100;
  const r4 = v => Math.round(v * 10000) / 10000;
  const br = d => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  const qtd = media => Math.max(1, Math.round(media * escala));

  const CENTRAIS = CIDADES.map(([cidade, uf, regional], i) => {
    const n = String(i + 1).padStart(2, '0');
    return [`CT${n}`, `CENTRAL ${cidade}`, `11.111.111/00${n}-${String(10 + (i * 7) % 89).padStart(2, '0')}`, uf, regional, Math.round(entre(0.6, 1.4) * 10) / 10];
  });

  const [ADM, BRUNO] = USUARIOS;
  const tabelas = {
    profiles: USUARIOS.map(u => ({ ...u, avatar_url: null, last_seen: null })),
    filiais: [], materiais: [], grupos_materiais: [], regionais_centrais: [],
    imports: [], custos_sap: [], periodo_fechamentos: [], base_pacotes: [],
  };

  // Cadastro: ADM e Analista com o mesmo cadastro (cada um enxerga só o seu).
  const iso = new Date(2026, 0, 2).toISOString();
  for (const dono of [ADM, BRUNO]) {
    for (const [origem, alias, cnpj, uf, regional] of CENTRAIS) {
      tabelas.filiais.push({ id: uuid(), user_id: dono.id, origem, alias, cnpj, uf, regional, import_id: null, origem_usuario_id: null, created_at: iso });
    }
    for (const [alias, codSap, categoria, origens] of MATERIAIS) {
      for (const origem of origens) {
        tabelas.materiais.push({ id: uuid(), user_id: dono.id, origem, alias, cod_sap: codSap, categoria, import_id: null, origem_usuario_id: null, created_at: iso });
      }
      tabelas.grupos_materiais.push({ id: uuid(), user_id: dono.id, nome: alias, created_at: iso });
    }
    for (const nome of [...new Set(CENTRAIS.map(c => c[4]))]) {
      tabelas.regionais_centrais.push({ id: uuid(), user_id: dono.id, nome, created_at: iso });
    }
  }
  for (let m = 0; m < MESES_FECHADOS; m++) {
    tabelas.periodo_fechamentos.push({ id: uuid(), user_id: ADM.id, ano: 2026, mes: m + 1, fechado: true, created_at: new Date(2026, m + 1, 5).toISOString() });
  }

  // Backup condensado (SAP/Lançamentos do ADM): chunks de 20 mil na ordem
  // em que os registros nascem; manifest no fim, como o app faz.
  const backups = { sap: { buf: [], hashes: [], total: 0 }, lancamentos: { buf: [], hashes: [], total: 0 } };
  const descarregar = (modulo, b) => { b.hashes.push(gravarChunk(`backups-condensados/${ADM.id}/${modulo}/chunk_${b.hashes.length}.json.gz`, b.buf)); b.buf = []; };
  const empurrarBackup = (modulo, rec) => {
    const b = backups[modulo];
    b.buf.push(rec); b.total++;
    if (b.buf.length === CHUNK) descarregar(modulo, b);
  };

  const estoque = new Map();
  const totais = { sap: 0, saidas: 0, entradas: 0, lancamentos: 0 };
  let seqNf = 4100, seqOs = 70000, seqDoc = 5000100000, seqPed = 4500020000, seqImp = 0;

  for (let m = 0; m < MESES; m++) {
    const ano = 2026, mes = m + 1;
    const ultimoDia = (m === HOJE.getMonth()) ? HOJE.getDate() : new Date(ano, mes, 0).getDate();
    const fracaoMes = ultimoDia / new Date(ano, mes, 0).getDate();
    const dia = d => new Date(ano, m, Math.min(d, ultimoDia));
    const fimMes = new Date(ano, m, ultimoDia, 18).getTime() + 86400000; // importado no dia seguinte
    const nomeMes = `${ano}-${String(mes).padStart(2, '0')}`;

    // Importações do mês: SAP por central e quinzena, Saídas por central,
    // Entradas e Lançamentos por par de centrais, Custos SAP uma só.
    const imps = new Map();
    const imp = (modulo, chave, arq) => {
      const k = modulo + '|' + chave;
      if (!imps.has(k)) {
        const createdAt = fimMes + seqImp++;
        imps.set(k, { id: `imp_${modulo}_${createdAt}_${hex(6)}`, arquivo: `${arq}_${nomeMes}_${chave}.xlsx`, modulo, createdAt, recs: [], n: 0 });
      }
      return imps.get(k);
    };
    const novo = (i, rec) => { i.n++; return { id: uuid(), importId: i.id, createdAt: i.createdAt, ...rec }; };
    const sap = (central, mat, origemTxt, movimento, txtMov, peso, custoKg, dtDoc, dtLanc, dtReg, ref = '') => {
      const i = imp('SAP', `${central[0]}-Q${dtLanc.getDate() <= 15 ? 1 : 2}`, 'mb51');
      totais.sap++;
      empurrarBackup('sap', novo(i, {
        usuario: pick(['JSILVA', 'MSOUZA', 'RLIMA']), movimento, txtMov, ref, pedido: movimento === '101' ? String(seqPed++) : '',
        documento: String(seqDoc++), central: central[1], centralOriginal: central[0], deposito: '0001',
        dtDoc: br(dtDoc), dtLanc: br(dtLanc), dtReg: br(dtReg),
        material: mat[0], materialOriginal: origemTxt, peso: Math.round(peso), um: 'KG',
        custoUnit: r4(custoKg), valorTotal: r2(peso * custoKg),
      }));
    };
    const custosImp = imp('Custos SAP', 'geral', 'custos_sap');

    for (const [ci, central] of CENTRAIS.entries()) {
      const porte = central[5];
      const par = `P${String(Math.floor(ci / 2) + 1).padStart(2, '0')}`;
      for (const mat of MATERIAIS) {
        const [alias, codSap, categoria, origens, custoBase, kgDia] = mat;
        const chave = central[0] + '|' + codSap;
        if (!estoque.has(chave)) estoque.set(chave, kgDia * porte * 10);
        const custo = custoBase * (1 + m * 0.006) * entre(0.97, 1.03);      // leve inflação
        const consumoMes = kgDia * porte * 22 * fracaoMes * entre(0.85, 1.15);
        const [fornecedor, municipio] = pick(FORNECEDORES[categoria]);
        let entrou = 0, saiu = 0;

        // Saídas (+ Lançamento eventual, com variação) e SAP 201.
        const nSaidas = qtd(SAIDAS_GRUPO * fracaoMes);
        for (let i = 0; i < nSaidas; i++) {
          const d = dia(1 + Math.floor((i + rnd()) * ultimoDia / nSaidas));
          const peso = Math.round(consumoMes / nSaidas * entre(0.8, 1.2));
          const origemTxt = pick(origens);
          const os = String(seqOs++), contrato = `CTR-${int(100, 160)}`;
          const base = { central: central[1], centralOriginal: central[0], categoria, categoriaOriginal: categoria, fornecedor, material: alias, materialOriginal: origemTxt, um: 'KG' };
          const iS = imp('Saída', central[0], 'saidas');
          iS.recs.push(novo(iS, { ...base, dtEmissao: br(d), os, contrato, peso, custo: r4(custo), valorTotal: r2(peso * custo) }));
          totais.saidas++;
          if (rnd() < P_LANCAMENTO) {
            // ~8% dos lançamentos com desvio grande → alimenta alertas de variação.
            const desvio = rnd() < 0.08 ? entre(-0.18, 0.18) : entre(-0.03, 0.03);
            const pesoLanc = Math.round(peso * (1 + desvio));
            totais.lancamentos++;
            empurrarBackup('lancamentos', novo(imp('Lançamento', par, 'lancamentos'), { ...base, dtLanc: br(d), municipio, peso: pesoLanc, custo: r4(custo), valorTotal: r2(pesoLanc * custo) }));
          }
          if (rnd() < P_SAP_EXTRA) {
            const parte = Math.round(peso * entre(0.3, 0.7));
            sap(central, mat, origemTxt, '201', 'Saída p/ consumo', -parte, custo, d, d, d, os);
            sap(central, mat, origemTxt, '201', 'Saída p/ consumo', -(peso - parte), custo, d, d, d, os);
          } else {
            sap(central, mat, origemTxt, '201', 'Saída p/ consumo', -peso, custo, d, d, d, os);
          }
          saiu += peso;
        }

        // Entradas (compras) e SAP 101; ~10% compradas por outra central (861/862).
        const nEntradas = qtd(ENTRADAS_GRUPO * fracaoMes);
        const alvoCompra = consumoMes * entre(0.95, 1.08);
        for (let i = 0; i < nEntradas; i++) {
          const emissao = dia(1 + Math.floor((i + rnd()) * ultimoDia / nEntradas));
          const descarga = dia(emissao.getDate() + int(0, 2));
          const peso = Math.round(alvoCompra / nEntradas * entre(0.85, 1.15));
          const origemTxt = pick(origens);
          const nf = String(seqNf++);
          const compradora = rnd() < 0.1 ? pick(CENTRAIS.filter(c => c !== central)) : central;
          const iE = imp('Entrada', par, 'entradas');
          iE.recs.push(novo(iE, {
            centralCompra: compradora[1], centralCompraOriginal: compradora[0],
            centralDestino: central[1], centralDestinoOriginal: central[0],
            nf, dtEmissao: br(emissao), dtDescarga: br(descarga), fornecedor,
            categoria, categoriaOriginal: categoria, material: alias, materialOriginal: origemTxt,
            peso, um: 'KG', custo: r4(custo), valorTotal: r2(peso * custo),
          }));
          totais.entradas++;
          sap(compradora, mat, origemTxt, '101', 'EM entrada merc.', peso, custo, emissao, descarga, descarga, nf);
          if (compradora !== central) {
            sap(compradora, mat, origemTxt, '862', 'Transf. centro saída', -peso, custo, descarga, descarga, descarga, nf);
            sap(central, mat, origemTxt, '861', 'Transf. centro entrada', peso, custo, descarga, descarga, descarga, nf);
          }
          entrou += peso;
        }

        // Fechamento do mês (Y11/Y12 no padrão de ajuste: doc/lanç no último
        // dia, registro no mês seguinte) + descarte 551 eventual. Mês corrente não fecha.
        let ajuste = 0;
        if (m < HOJE.getMonth()) {
          const fim = new Date(ano, m + 1, 0), reg = new Date(ano, m + 1, int(1, 4));
          ajuste = Math.round(saiu * entre(-0.025, 0.01));
          if (ajuste) sap(central, mat, origens[0], ajuste < 0 ? 'Y11' : 'Y12', 'Ajuste fechamento', ajuste, custo, fim, fim, reg);
          if (rnd() < 0.06) {
            const desc = -Math.round(saiu * entre(0.002, 0.01));
            sap(central, mat, origens[0], '551', 'Saída p/ sucata', desc, custo, dia(int(5, 25)), dia(int(5, 25)), dia(int(5, 25)));
            ajuste += desc;
          }
        }

        const saldo = Math.max(0, estoque.get(chave) + entrou - saiu + ajuste);
        estoque.set(chave, saldo);
        custosImp.n++;
        tabelas.custos_sap.push({
          id: uuid(), user_id: ADM.id, fonte: null, material_original: codSap, material: codSap,
          central_original: central[0], central: central[1], ano: String(ano), mes: String(mes),
          estoque_total: Math.round(saldo), valor_total: r2(saldo * custo), custo: r4(custo),
          import_id: custosImp.id, created_at: new Date(custosImp.createdAt).toISOString(),
        });
      }
    }

    for (const i of imps.values()) {
      const dataHora = new Date(i.createdAt).toLocaleString('pt-BR');
      tabelas.imports.push({
        id: i.id, user_id: ADM.id, arquivo: i.arquivo, modulo: i.modulo, registros: i.n, total_arquivo: i.n,
        data_hora: dataHora, status: 'Salvo', status_tip: 'Registros salvos com sucesso', created_at: i.createdAt,
      });
      // Entradas/Saídas: pacote da base compartilhada (chunks + linha no índice).
      const modulo = { 'Entrada': 'entradas', 'Saída': 'saidas' }[i.modulo];
      if (!modulo) continue;
      const versao = i.createdAt, hashes = [];
      const chunks = Math.ceil(i.recs.length / CHUNK);
      for (let c = 0; c < chunks; c++) {
        hashes.push(gravarChunk(`base-compartilhada/${modulo}/${baseChave(i.id)}/${versao}/chunk_${c}.json.gz`, i.recs.slice(c * CHUNK, (c + 1) * CHUNK)));
      }
      tabelas.base_pacotes.push({
        id: uuid(), user_id: ADM.id, import_id: i.id, modulo, arquivo: i.arquivo, data_hora: dataHora,
        registros: i.recs.length, chunks, hashes, versao, excluido: false,
        atualizado_por: ADM.id, atualizado_em: new Date(i.createdAt).toISOString(), created_at: new Date(i.createdAt).toISOString(),
      });
      i.recs = null;
    }
  }

  for (const [modulo, b] of Object.entries(backups)) {
    if (b.buf.length) descarregar(modulo, b);
    gravar(`backups-condensados/${ADM.id}/${modulo}/manifest.json`, JSON.stringify({
      version: 1, modulo, totalRecords: b.total, totalChunks: b.hashes.length, chunkHashes: b.hashes, savedAt: HOJE.getTime(),
    }));
  }

  // Tratativas, DAIs, capacidades, mensagens e pendências de NF/OS (dev/simular-trabalho.mjs).
  const extras = aplicarNasTabelas(tabelas, join(dir, 'storage'));
  totais.saidas += extras.saidas; totais.entradas += extras.entradas;
  writeFileSync(join(dir, 'tabelas.json'), JSON.stringify(tabelas));
  const resumo = { versao: versaoDe(escala), escala, totais: { ...totais, custos_sap: tabelas.custos_sap.length, imports: tabelas.imports.length } };
  writeFileSync(join(dir, 'pronto.json'), JSON.stringify(resumo));
  return resumo;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf('--escala');
  const escala = i > 0 ? Number(process.argv[i + 1]) : 1;
  const dir = join(dirname(fileURLToPath(import.meta.url)), '.nuvem', versaoDe(escala));
  console.time('gerar');
  console.log(gerarNuvem({ escala, dir }));
  console.timeEnd('gerar');
}
