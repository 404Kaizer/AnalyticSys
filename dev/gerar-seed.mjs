// Gera a base mock da Base de Teste Local (ver dev/LEIAME.md).
// Determinística: mesma semente → mesmos dados, sempre.
//
//   tabelas → linhas do "Postgres" falso (snake_case, como no Supabase):
//             cadastros, log de importações, Custos SAP, fechamentos.
//   estado  → snapshot do IndexedDB (camelCase): o volume importado
//             (Entradas, Saídas, Lançamentos, SAP), que no sistema real
//             também vive só no navegador.
//
// Uso direto (só imprime contagens): node dev/gerar-seed.mjs [--pesado]

import { pathToFileURL } from 'node:url';

const SEMENTE = 20261204;
const HOJE = new Date(2026, 11, 3);          // último dia com movimento
const MESES = 12;                            // jan/2026 → dez/2026 (parcial)
const MESES_FECHADOS = 9;                    // jan–set fechados; out–dez abertos

export const USUARIOS = [
  { id: '00000000-0000-4000-8000-000000000001', email: 'adm@teste.local',     role: 'admin',   nome_completo: 'Ana Supervisora', nome_exibicao: 'Ana' },
  { id: '00000000-0000-4000-8000-000000000002', email: 'analista@teste.local', role: 'user',    nome_completo: 'Bruno Analista',  nome_exibicao: 'Bruno' },
  { id: '00000000-0000-4000-8000-000000000003', email: 'insumos@teste.local',  role: 'insumos', nome_completo: 'Carla Insumos',   nome_exibicao: 'Carla' },
];

// [código SAP do centro (como vem nos arquivos), nome padronizado, CNPJ, UF, regional, porte]
const CENTRAIS = [
  ['CT01', 'CENTRAL NITEROI',        '11.111.111/0001-01', 'RJ', 'LESTE',   1.4],
  ['CT02', 'CENTRAL SAO GONCALO',    '11.111.111/0002-90', 'RJ', 'LESTE',   1.1],
  ['CT03', 'CENTRAL MACAE',          '11.111.111/0003-70', 'RJ', 'LESTE',   0.8],
  ['CT04', 'CENTRAL NOVA IGUACU',    '11.111.111/0004-51', 'RJ', 'OESTE',   1.2],
  ['CT05', 'CENTRAL CAMPO GRANDE',   '11.111.111/0005-32', 'RJ', 'OESTE',   1.0],
  ['CT06', 'CENTRAL ITAGUAI',        '11.111.111/0006-13', 'RJ', 'OESTE',   0.6],
  ['CT07', 'CENTRAL PETROPOLIS',     '11.111.111/0007-02', 'RJ', 'SERRANA', 0.7],
  ['CT08', 'CENTRAL JUIZ DE FORA',   '11.111.111/0008-85', 'MG', 'SERRANA', 0.9],
];

// [grupo SAP, cód SAP, categoria, nomes como vêm nos arquivos, R$/kg, kg/dia (porte 1)]
const MATERIAIS = [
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

export function gerarSeed({ pesado = false } = {}) {
  const rnd = mulberry32(SEMENTE + (pesado ? 1 : 0));
  const entre = (a, b) => a + rnd() * (b - a);
  const int = (a, b) => Math.floor(entre(a, b + 1));
  const pick = arr => arr[Math.floor(rnd() * arr.length)];
  const hex = n => Array.from({ length: n }, () => Math.floor(rnd() * 16).toString(16)).join('');
  const uuid = () => `${hex(8)}-${hex(4)}-4${hex(3)}-${pick(['8', '9', 'a', 'b'])}${hex(3)}-${hex(12)}`;
  const r2 = v => Math.round(v * 100) / 100;
  const r4 = v => Math.round(v * 10000) / 10000;
  const br = d => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
  // Fatia mais granular no pesado: mesmo volume em kg, muito mais linhas.
  const FATOR = pesado ? 15 : 1;

  const [ADM, BRUNO] = USUARIOS;
  const tabelas = {
    profiles: USUARIOS.map(u => ({ ...u, avatar_url: null, last_seen: null })),
    filiais: [], materiais: [], grupos_materiais: [], regionais_centrais: [],
    imports: [], custos_sap: [], periodo_fechamentos: [],
  };
  const estado = { version: 5, savedAt: HOJE.getTime(), entradas: [], saidas: [], lancamentos: [], sap: [] };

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

  // Estoque corrente por central|material — abre com ~10 dias de consumo.
  const estoque = new Map();
  let seqNf = 4100, seqOs = 70000, seqDoc = 5000100000, seqPed = 4500020000;

  for (let m = 0; m < MESES; m++) {
    const ano = 2026, mes = m + 1;
    const ultimoDia = (m === HOJE.getMonth()) ? HOJE.getDate() : new Date(ano, mes, 0).getDate();
    const fracaoMes = ultimoDia / new Date(ano, mes, 0).getDate();
    const dia = d => new Date(ano, m, Math.min(d, ultimoDia));
    const createdAt = new Date(ano, m, ultimoDia, 18).getTime() + 86400000; // importado no dia seguinte
    const nomeMes = `${ano}-${String(mes).padStart(2, '0')}`;
    const imp = {};
    for (const [modulo, arq] of [['Entrada', 'entradas'], ['Saída', 'saidas'], ['Lançamento', 'lancamentos'], ['SAP', 'mb51'], ['Custos SAP', 'custos_sap']]) {
      imp[modulo] = { id: `imp_${modulo}_${createdAt}_${hex(6)}`, arquivo: `${arq}_${nomeMes}.xlsx`, modulo, n: 0 };
    }
    const push = (lista, modulo, rec) => { imp[modulo].n++; lista.push({ id: uuid(), importId: imp[modulo].id, createdAt, ...rec }); };
    const sap = (central, mat, origemTxt, movimento, txtMov, peso, custoKg, dtDoc, dtLanc, dtReg, ref = '') => push(estado.sap, 'SAP', {
      usuario: pick(['JSILVA', 'MSOUZA', 'RLIMA']), movimento, txtMov, ref, pedido: movimento === '101' ? String(seqPed++) : '',
      documento: String(seqDoc++), central: central[1], centralOriginal: central[0], deposito: '0001',
      dtDoc: br(dtDoc), dtLanc: br(dtLanc), dtReg: br(dtReg),
      material: mat[0], materialOriginal: origemTxt, peso: Math.round(peso), um: 'KG',
      custoUnit: r4(custoKg), valorTotal: r2(peso * custoKg),
    });

    for (const central of CENTRAIS) {
      const porte = central[5];
      for (const mat of MATERIAIS) {
        const [alias, codSap, categoria, origens, custoBase, kgDia] = mat;
        const chave = central[0] + '|' + codSap;
        if (!estoque.has(chave)) estoque.set(chave, kgDia * porte * 10);
        const custo = custoBase * (1 + m * 0.006) * entre(0.97, 1.03);      // leve inflação
        const consumoMes = kgDia * porte * 22 * fracaoMes * entre(0.85, 1.15);
        const [fornecedor, municipio] = pick(FORNECEDORES[categoria]);
        let entrou = 0, saiu = 0;

        // Saídas (+ Lançamento correspondente, com variação) e SAP 201.
        const nSaidas = Math.max(1, Math.round(5 * fracaoMes)) * FATOR;
        for (let i = 0; i < nSaidas; i++) {
          const d = dia(1 + Math.floor((i + rnd()) * ultimoDia / nSaidas));
          const peso = Math.round(consumoMes / nSaidas * entre(0.8, 1.2));
          const origemTxt = pick(origens);
          const os = String(seqOs++), contrato = `CTR-${int(100, 160)}`;
          const base = { central: central[1], centralOriginal: central[0], categoria, categoriaOriginal: categoria, fornecedor, material: alias, materialOriginal: origemTxt, um: 'KG' };
          push(estado.saidas, 'Saída', { ...base, dtEmissao: br(d), os, contrato, peso, custo: r4(custo), valorTotal: r2(peso * custo) });
          // ~8% dos lançamentos com desvio grande → alimenta alertas de variação.
          const desvio = rnd() < 0.08 ? entre(-0.18, 0.18) : entre(-0.03, 0.03);
          const pesoLanc = Math.round(peso * (1 + desvio));
          push(estado.lancamentos, 'Lançamento', { ...base, dtLanc: br(d), municipio, peso: pesoLanc, custo: r4(custo), valorTotal: r2(pesoLanc * custo) });
          sap(central, mat, origemTxt, '201', 'Saída p/ consumo', -peso, custo, d, d, d, os);
          saiu += peso;
        }

        // Entradas (compras) e SAP 101; ~10% compradas por outra central (861/862).
        const nEntradas = Math.max(1, Math.round((categoria === 'Aglomerante' ? 4 : 3) * fracaoMes)) * FATOR;
        const alvoCompra = consumoMes * entre(0.95, 1.08);
        for (let i = 0; i < nEntradas; i++) {
          const emissao = dia(1 + Math.floor((i + rnd()) * ultimoDia / nEntradas));
          const descarga = dia(emissao.getDate() + int(0, 2));
          const peso = Math.round(alvoCompra / nEntradas * entre(0.85, 1.15));
          const origemTxt = pick(origens);
          const nf = String(seqNf++);
          const compradora = rnd() < 0.1 ? pick(CENTRAIS.filter(c => c !== central)) : central;
          push(estado.entradas, 'Entrada', {
            centralCompra: compradora[1], centralCompraOriginal: compradora[0],
            centralDestino: central[1], centralDestinoOriginal: central[0],
            nf, dtEmissao: br(emissao), dtDescarga: br(descarga), fornecedor,
            categoria, categoriaOriginal: categoria, material: alias, materialOriginal: origemTxt,
            peso, um: 'KG', custo: r4(custo), valorTotal: r2(peso * custo),
          });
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
        imp['Custos SAP'].n++;
        tabelas.custos_sap.push({
          id: uuid(), user_id: ADM.id, fonte: null, material_original: codSap, material: codSap,
          central_original: central[0], central: central[1], ano: String(ano), mes: String(mes),
          estoque_total: Math.round(saldo), valor_total: r2(saldo * custo), custo: r4(custo),
          import_id: imp['Custos SAP'].id, created_at: new Date(createdAt).toISOString(),
        });
      }
    }

    for (const i of Object.values(imp)) {
      tabelas.imports.push({
        id: i.id, user_id: ADM.id, arquivo: i.arquivo, modulo: i.modulo, registros: i.n, total_arquivo: i.n,
        data_hora: new Date(createdAt).toLocaleString('pt-BR'), status: 'Salvo', status_tip: 'Registros salvos com sucesso', created_at: createdAt,
      });
    }
  }

  return { versao: `${pesado ? 'pesado' : 'leve'}-${SEMENTE}-v1`, tabelas, estado };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/').replace(/^\/?/, '/')}`) {
  const s = gerarSeed({ pesado: process.argv.includes('--pesado') });
  const n = o => Object.fromEntries(Object.entries(o).filter(([, v]) => Array.isArray(v)).map(([k, v]) => [k, v.length]));
  console.log(s.versao, { tabelas: n(s.tabelas), estado: n(s.estado) });
}
