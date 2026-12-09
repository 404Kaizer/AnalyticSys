// Simula o dia a dia da equipe na Base de Teste Local (ver dev/LEIAME.md):
// tratativas em todos os status, comentários e eventos, DAIs com as
// ocorrências douradas, capacidades declaradas, parâmetros, contatos de
// escalonamento, donos de categoria, mensagens e pendências de NF/OS. "Hoje" = 09/12/2026.
//
//   node dev/simular-trabalho.mjs            → aplica no servidor no ar (localhost:5050)
//                                              ou, se parado, nos tabelas.json de dev/.nuvem
//
// Determinística (ids fixos): rodar de novo substitui as mesmas linhas, sem
// duplicar e sem tocar no que você editou à mão. Também roda no gerarNuvem.
import { existsSync, readdirSync, readFileSync, writeFileSync, renameSync, mkdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { join, dirname } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';

const HOJE = '2026-12-09';
const FECHADOS = 9;                                  // jan–set fechados (gerar-seed.mjs)
const PRAZO = { atencao: 6, urgente: 4, critico: 2 };
const GRAV = { bom: 0, atencao: 1, urgente: 2, critico: 3 };
const ROTULO = { bom: 'Bom', atencao: 'Atenção', urgente: 'Urgente', critico: 'Crítico' };
const ESC = { bom: '', atencao: 'Central', urgente: 'Regional + Supervisor (ADM)', critico: 'Gerência + Supervisor (ADM)' };

// ── Datas (mesmas regras de js/tratativas.js) ──────────────────────────────
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDias = (s, n) => { const d = new Date(s + 'T00:00:00'); d.setDate(d.getDate() + n); return iso(d); };
const br = s => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
const ultimoDiaUtil = comp => { const [a, m] = comp.split('-').map(Number); const d = new Date(a, m, 0); while (d.getDay() % 6 === 0) d.setDate(d.getDate() - 1); return iso(d); };
const prazoDe = (base, faixa, comp) => { const p = addDias(base, PRAZO[faixa]), teto = ultimoDiaUtil(comp); return base < teto && p > teto ? teto : p; };
const kgTxt = v => `${Math.abs(Math.round(v)).toLocaleString('pt-BR')} kg`;
const ts = (dia, h = 9, min = 0) => new Date(`${dia}T${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}:00-03:00`);
const fechado = comp => Number(comp.slice(5)) <= FECHADOS;

function mulberry32(a) {
  return () => { a |= 0; a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ── Roteiros de tratativa ──────────────────────────────────────────────────
// passos: [dia, faixa] — o 1º é a abertura (1º comentário); os demais são
// mudanças de faixa (viram eventos automáticos). manual: [status, dia].
const ROTEIROS = [
  // Meses fechados: encerradas no fechamento, resolvidas, migradas.
  { comp: '2026-06', passos: [['06-10', 'urgente']], manual: ['resolvido', '06-15'], migrada: true },
  { comp: '2026-07', passos: [['07-08', 'atencao'], ['07-13', 'bom']] },
  { comp: '2026-07', passos: [['07-21', 'critico']], manual: ['inconclusivo', '07-29'] },
  { comp: '2026-08', passos: [['08-05', 'atencao'], ['08-12', 'urgente']], manual: ['resolvido', '08-18'] },
  { comp: '2026-08', passos: [['08-24', 'urgente']] },
  { comp: '2026-09', passos: [['09-02', 'atencao']], migrada: true, manual: ['resolvido', '09-04'] },
  { comp: '2026-09', passos: [['09-14', 'critico'], ['09-17', 'urgente']] },
  { comp: '2026-09', passos: [['09-22', 'urgente'], ['09-25', 'atencao'], ['09-28', 'bom']] },
  // Outubro (aberto, já passou do prazo): concluídas, vencidas, resolvidas.
  { comp: '2026-10', passos: [['10-06', 'atencao'], ['10-09', 'bom']] },
  { comp: '2026-10', passos: [['10-13', 'urgente']], manual: ['aguardando', '10-15'] },
  { comp: '2026-10', passos: [['10-15', 'urgente'], ['10-19', 'bom']] },
  { comp: '2026-10', passos: [['10-20', 'atencao'], ['10-22', 'urgente'], ['10-26', 'critico']] },
  { comp: '2026-10', passos: [['10-21', 'critico']], manual: ['resolvido', '10-23'] },
  { comp: '2026-10', passos: [['10-27', 'atencao']], manual: ['inconclusivo', '11-03'] },
  // Novembro.
  { comp: '2026-11', passos: [['11-03', 'atencao'], ['11-06', 'bom']] },
  { comp: '2026-11', passos: [['11-05', 'urgente'], ['11-09', 'critico']], manual: ['em_apuracao', '11-10'] },
  { comp: '2026-11', passos: [['11-10', 'critico'], ['11-12', 'atencao'], ['11-14', 'bom']] },
  { comp: '2026-11', passos: [['11-12', 'atencao']], manual: ['resolvido', '11-16'] },
  { comp: '2026-11', passos: [['11-17', 'urgente']], manual: ['aguardando', '11-18'] },
  { comp: '2026-11', passos: [['11-18', 'atencao'], ['11-20', 'urgente']] },
  { comp: '2026-11', passos: [['11-23', 'critico']], manual: ['resolvido', '11-25'] },
  { comp: '2026-11', passos: [['11-24', 'atencao']] },
  { comp: '2026-11', passos: [['11-26', 'urgente'], ['11-27', 'bom']] },
  // Dezembro (mês corrente): no prazo, vencendo, escalando.
  { comp: '2026-12', passos: [['12-01', 'urgente']] },
  { comp: '2026-12', passos: [['12-01', 'atencao'], ['12-03', 'bom']] },
  { comp: '2026-12', passos: [['12-03', 'atencao'], ['12-07', 'urgente']], manual: ['em_apuracao', '12-07'] },
  { comp: '2026-12', passos: [['12-03', 'atencao']] },
  { comp: '2026-12', passos: [['12-03', 'atencao'], ['12-08', 'critico']] },
  { comp: '2026-12', passos: [['12-03', 'urgente']], manual: ['aguardando', '12-04'] },
  { comp: '2026-12', passos: [['12-03', 'critico'], ['12-08', 'urgente']] },
  { comp: '2026-12', passos: [['12-03', 'atencao']], manual: ['resolvido', '12-05'] },
  { comp: '2026-12', passos: [['12-03', 'atencao']] },
  { comp: '2026-12', passos: [['12-03', 'urgente'], ['12-07', 'critico']] },
];

const COMENTARIOS = {
  'Integração SAP pendente (NF/OS)': ['NF {nf} entrou no PUZL mas ainda não integrou no SAP. Cobrado o fiscal da central.', 'OS {os} sem baixa no SAP. Central vai reenviar a integração hoje.'],
  'Duplicidade ou estorno no SAP': ['Encontrado documento 201 lançado em dobro no dia {dia}. Pedido de estorno aberto.', 'Estorno feito pelo SAP, aguardando a próxima carga para conferir.'],
  'Peso divergente PUZL × SAP': ['Balança da central pesando a mais. Ticket de aferição aberto com a manutenção.', 'Diferença de peso entre o ticket e a NF do fornecedor. Pedi as notas originais.'],
  'Erro de lançamento do estoque': ['Encarregado lançou o estoque com um zero a mais. Correção feita no inventário.', 'Contagem lançada na unidade errada (t em vez de kg). Ajustado.'],
  'Medição / cubagem': ['Cubagem da baia feita com trena, não com drone. Pedimos nova medição.', 'Topografia refez a cubagem e o volume bateu com o SAP.'],
  'Perda física': ['Chuva forte levou parte do material da baia descoberta. Registrado com fotos.', 'Vazamento no silo durante o descarregamento. Central mandou relatório.'],
  'Consumo fora do traço': ['Traço da obra {obra} usando mais cimento que o previsto. Tecnologia do concreto avaliando.', 'Operador usou o traço antigo por 3 dias. Já corrigido no sistema da usina.'],
  'Transferência entre centrais': ['Material transferido para {outra} sem a 861/862 no SAP. Fiscal vai lançar.', 'Transferência feita no físico mas a NF de remessa saiu com a data errada.'],
  'Em apuração com a central': ['Liguei para o encarregado, ele vai levantar as cargas da semana e me retornar.', 'Central pediu mais dois dias para conferir os tickets.'],
  'Outro': ['Equipamento da central parado, consumo atípico no período.', 'Divergência explicada pela troca de fornecedor no meio do mês.'],
};
const CAUSAS = Object.keys(COMENTARIOS);
const CONCLUSOES = {
  resolvido: 'Causa identificada e corrigida no SAP. Saldo conferido com a contagem física.',
  inconclusivo: 'Central não conseguiu comprovar a origem da diferença. Encerrado como inconclusivo para seguir com o fechamento.',
  aguardando: 'Aguardando retorno do fornecedor com as notas de remessa.',
  em_apuracao: 'Supervisão acompanhando. Central levantando os tickets do período.',
};
const KG_BASE = { 'Agregado Graúdo': 3200, 'Agregado Miúdo': 2600, 'Aglomerante': 1100, 'Adição': 380, 'Aditivo': 55 };
const KG_MULT = { bom: 0.35, atencao: 1, urgente: 2.3, critico: 4.2 };

// Monta tudo a partir do cadastro já existente na nuvem.
export function simularTrabalho(tabelas) {
  const rnd = mulberry32(20261209);
  const pick = a => a[Math.floor(rnd() * a.length)];
  const entre = (a, b) => a + rnd() * (b - a);
  let seq = 0;
  const uid = () => `5e5e5e5e-0000-4000-8000-${String(++seq).padStart(12, '0')}`;

  const [ana, bruno, carla] = ['admin', 'user', 'insumos'].map(r => tabelas.profiles.find(p => p.role === r));
  const centrais = [...new Map(tabelas.filiais.filter(f => f.user_id === ana.id).map(f => [f.alias, f])).values()];
  const mats = [...new Map(tabelas.materiais.filter(m => m.user_id === ana.id).map(m => [m.alias, m])).values()];
  const dono = cat => /^Agregado/.test(cat) ? bruno : ana;
  const out = { tratativas: [], variacao_comentarios: [], contatos_escalonamento: [], ajustes_sistemicos: [], ocorrencias: [],
    capacidades: [], capacidades_params: [], analistas_categoria: [], mensagens: [] };

  // ── Donos de categoria ───────────────────────────────────────────────────
  for (const cat of Object.keys(KG_BASE)) {
    const d = dono(cat);
    out.analistas_categoria.push({ id: uid(), categoria: cat, analista_user_id: d.id, analista_nome: d.nome_completo,
      updated_by: ana.id, updated_at: ts('2026-11-03').toISOString(), user_id: ana.id });
  }

  // ── Contatos de escalonamento ────────────────────────────────────────────
  const NOMES = ['Marcos Pereira', 'Juliana Costa', 'Ricardo Alves', 'Fernanda Rocha', 'Paulo Mendes', 'Tatiane Lopes', 'Eduardo Ramos',
    'Camila Duarte', 'Sérgio Nunes', 'Patrícia Gomes', 'Leandro Freitas', 'Vanessa Martins', 'Rodrigo Teixeira', 'Aline Barbosa'];
  const tel = () => `(21) 9${Math.floor(entre(8000, 9999))}-${Math.floor(entre(1000, 9999))}`;
  const email = n => n.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(' ', '.') + '@concreteira.teste';
  const contato = (nivel, chave, nome) => out.contatos_escalonamento.push({ id: uid(), nivel, chave, nome, telefone: tel(), email: email(nome), atualizado_em: ts('2026-12-01').toISOString(), user_id: ana.id });
  contato('gerencia', 'GERENCIA', 'Roberto Cardoso');
  [...new Set(centrais.map(c => c.regional))].forEach((r, i) => contato('regional', r, NOMES[i]));
  centrais.slice(0, 18).forEach((c, i) => { if (i % 3 !== 2) contato('central', c.alias, NOMES[(i + 4) % NOMES.length]); });

  // ── Tratativas + comentários + eventos ───────────────────────────────────
  const usados = new Set();
  const coment = (t, dia, autor, texto, extra = {}) => out.variacao_comentarios.push({
    id: uid(), central: t.central, material: t.material, data: t.faixa_abertura_dia, data_comentario: dia, texto,
    tipo: 'comentario', evento_chave: null, nf_chave: null, oc_id: null, tratativa_id: t.id,
    autor_nome: autor.nome_completo, user_id: autor.id, created_at: ts(dia, 8 + Math.floor(rnd() * 9), Math.floor(rnd() * 60)).toISOString(), ...extra });
  const evento = (t, dia, chave, texto) => out.variacao_comentarios.push({
    id: uid(), central: t.central, material: t.material, data: dia, data_comentario: dia, texto, tipo: 'evento', evento_chave: chave,
    nf_chave: null, oc_id: null, tratativa_id: t.id, autor_nome: 'Automático', user_id: ana.id, created_at: ts(dia, 7).toISOString() });
  const preencher = s => s.replace('{nf}', String(Math.floor(entre(4100, 9999)))).replace('{os}', String(Math.floor(entre(70000, 99999))))
    .replace('{obra}', `OB-${Math.floor(entre(200, 480))}`).replace('{outra}', pick(centrais).alias).replace('{dia}', String(Math.floor(entre(1, 28))).padStart(2, '0'));

  for (const [i, r] of ROTEIROS.entries()) {
    let c, m;
    do { c = pick(centrais); m = pick(mats); } while (usados.has(c.alias + m.alias + r.comp));
    usados.add(c.alias + m.alias + r.comp);
    const ano = r.comp.slice(0, 4), d = s => `${ano}-${s}`;
    const autor = dono(m.categoria), base = KG_BASE[m.categoria] * entre(0.8, 1.3), sinal = rnd() < 0.8 ? -1 : 1;
    const kg = f => Math.round(sinal * base * KG_MULT[f] * entre(0.9, 1.1));
    const [d0, f0] = r.passos[0];
    // ref = data de referência da avaliação: fechamento p/ meses fechados, hoje p/ abertos.
    const ref = fechado(r.comp) ? addDias(ultimoDiaUtil(r.comp), 3) : HOJE;
    const t = { id: uid(), central: c.alias, material: m.alias, competencia: r.comp, faixa: f0, faixa_abertura: f0, faixa_desde: d(d0),
      prazo: prazoDe(d(d0), f0, r.comp), kg_ref: kg(f0), kg_atual: null, status_manual: null, concluida_em: null, vencida_em: null,
      contato_nome: null, contato_tel: null, contato_email: null, origem: r.migrada ? 'migrada' : 'variacao',
      oc_origem: r.migrada ? `OC-${autor.nome_exibicao.toUpperCase()}-${10 + i}` : null,
      user_id: autor.id, autor_nome: autor.nome_completo, created_at: ts(d(d0), 10).toISOString(), atualizado_em: null, faixa_abertura_dia: d(d0) };

    const causa = pick(CAUSAS);
    coment(t, d(d0), autor, `Causa: ${causa}. ${preencher(pick(COMENTARIOS[causa]))}`);
    if (r.migrada) coment(t, d(d0), autor, `Migrada da ocorrência ${t.oc_origem}.`);

    // Mudanças de faixa (mesma regra de tratAvaliar.mudar). Para quando há status manual final.
    const fimManual = r.manual && ['resolvido', 'inconclusivo'].includes(r.manual[0]) ? d(r.manual[1]) : null;
    for (const [dia, nova] of r.passos.slice(1).map(([s, f]) => [d(s), f])) {
      if (fimManual && dia > fimManual) break;
      const v = kg(nova);
      const novoPrazo = nova === 'bom' ? t.prazo : GRAV[nova] > GRAV[t.faixa] ? [t.prazo, prazoDe(dia, nova, r.comp)].sort()[0] : prazoDe(dia, nova, r.comp);
      const texto = nova === 'bom'
        ? `A variação voltou para a faixa Bom (${kgTxt(v)}). Escalonamento encerrado (era ${ESC[t.faixa]}). Conclui sozinha no prazo (${br(novoPrazo)}) se continuar na faixa.`
        : `Faixa ${ROTULO[t.faixa]} → ${ROTULO[nova]} (${kgTxt(v)}). Escalonamento ${GRAV[nova] > GRAV[t.faixa] ? 'avançou' : 'retrocedeu'}: ${ESC[t.faixa]} → ${ESC[nova]}. Prazo: ${br(novoPrazo)}.`;
      evento(t, dia, `faixa:${dia}:${nova}`, texto);
      if (novoPrazo !== t.prazo) t.vencida_em = null;
      Object.assign(t, { faixa: nova, faixa_desde: dia, prazo: novoPrazo, kg_ref: v });
      // Andamento do analista depois de cada mudança relevante.
      if (nova !== 'bom' && rnd() < 0.8) {
        const quem = GRAV[nova] >= 2 && rnd() < 0.5 ? ana : autor, cz = pick(CAUSAS), dc = addDias(dia, Math.floor(rnd() * 2));
        coment(t, dc > ref ? dia : dc, quem,`Causa: ${cz}. ${preencher(pick(COMENTARIOS[cz]))}`);
      }
    }
    t.kg_atual = t.kg_ref;

    if (r.manual) {
      const [st, dia] = [r.manual[0], d(r.manual[1])];
      t.status_manual = st;
      coment(t, dia, st === 'em_apuracao' || rnd() < 0.3 ? ana : autor, CONCLUSOES[st]);
    }
    // Conclusão automática / prazo vencido (tratAvaliar), só sem encerramento manual.
    if (!fimManual && ref > t.prazo) {
      if (t.faixa === 'bom') {
        t.concluida_em = t.faixa_desde > t.prazo ? t.faixa_desde : t.prazo;
        evento(t, t.concluida_em, `concluida:${t.concluida_em}`, 'Concluída automaticamente: passado o prazo, a variação está na faixa Bom.');
      } else {
        t.vencida_em = addDias(t.prazo, 1);
        evento(t, t.vencida_em, `vencido:${t.prazo}`, `Alerta: prazo de ${br(t.prazo)} vencido sem a variação voltar para a faixa Bom (${ROTULO[t.faixa]}, ${ESC[t.faixa]}).`);
        if (!fechado(r.comp)) coment(t, addDias(t.vencida_em, 1) > HOJE ? HOJE : addDias(t.vencida_em, 1), ana, `${autor.nome_exibicao}, prazo venceu. Preciso de posição até amanhã para levar à Gerência.`);
      }
    }
    if (GRAV[t.faixa] >= 2) {
      const ct = out.contatos_escalonamento.find(x => x.chave === (t.faixa === 'critico' ? 'GERENCIA' : c.regional));
      if (ct) Object.assign(t, { contato_nome: ct.nome, contato_tel: ct.telefone, contato_email: ct.email });
    }
    t.atualizado_em = ts(out.variacao_comentarios.filter(x => x.tratativa_id === t.id).map(x => x.data_comentario).sort().pop(), 18).toISOString();
    delete t.faixa_abertura_dia;
    out.tratativas.push(t);
  }

  // ── DAIs + ocorrências douradas ──────────────────────────────────────────
  const DAIS = [
    { autor: ana, dia: '2026-10-08', ger: '2026-10-09', desc: 'Inventário mensal apontou sobra de cimento no silo 2 após troca do sensor de nível. Ajuste para alinhar o SAP à contagem física.',
      inf: [['Marcos Pereira', 'Encarregado'], ['José Carlos', 'Operador de usina']], itens: [['Aglomerante', 'Y12', 'Aumentar saldo em estoque', true]] },
    { autor: bruno, dia: '2026-10-22', ger: '2026-10-22', desc: 'Chuva intensa arrastou parte da brita da baia 3 (sem cobertura) para a rede pluvial. Perda registrada com fotos e laudo da central.',
      inf: [['Ricardo Alves', 'Gerente da central']], itens: [['Agregado Graúdo', '551', 'Diminuir saldo em estoque', true], ['Agregado Graúdo', '551', 'Diminuir saldo em estoque', true]], porItem: true },
    { autor: bruno, dia: '2026-11-04', ger: '2026-11-05', desc: 'Cubagem por drone mostrou areia a menos que o saldo do SAP. Diferença acumulada desde a troca de fornecedor em setembro.',
      inf: [['Fernanda Rocha', 'Topógrafa'], ['Paulo Mendes', 'Encarregado']], itens: [['Agregado Miúdo', 'Y11', 'Diminuir saldo em estoque', true]] },
    { autor: ana, dia: '2026-11-12', ger: '2026-11-13', desc: 'Aditivo vencido no IBC 2, descartado conforme orientação do fornecedor. Gerar documento de coleta para o descarte.',
      inf: [['Camila Duarte', 'Técnica de laboratório']], itens: [['Aditivo', '551', 'Gerar documento de coleta de material', false]] },
    { autor: ana, dia: '2026-11-19', ger: '2026-11-19', desc: 'Transferência física de cimento para outra central sem lançamento da 862 na data. Regularização do saldo nas duas pontas.',
      inf: [['Sérgio Nunes', 'Fiscal']], itens: [['Aglomerante', '862', 'Diminuir saldo em estoque', true], ['Aglomerante', '861', 'Aumentar saldo em estoque', true]] },
    { autor: bruno, dia: '2026-12-02', ger: '2026-12-03', desc: 'Erro de digitação no inventário de novembro (lançado em t em vez de kg) gerou saldo negativo de brita. Ajuste de correção.',
      inf: [['Leandro Freitas', 'Encarregado']], itens: [['Agregado Graúdo', 'Y12', 'Aumentar saldo em estoque', false]] },
    { autor: ana, dia: '2026-12-04', ger: '2026-12-05', desc: 'Silo de cinza volante com incrustação; material retirado na limpeza programada foi descartado.',
      inf: [['Eduardo Ramos', 'Mecânico'], ['Tatiane Lopes', 'Supervisora de manutenção']], itens: [['Adição', '551', 'Diminuir saldo em estoque', false], ['Aglomerante', 'Y11', 'Diminuir saldo em estoque', true]] },
    { autor: bruno, dia: '2026-12-07', ger: '2026-12-08', desc: 'Balança rodoviária aferida com erro de +1,8%. Ajuste das entradas de areia do período entre a última aferição e a atual.',
      inf: [['Vanessa Martins', 'Analista de qualidade']], itens: [['Agregado Miúdo', 'Y11', 'Diminuir saldo em estoque', false]] },
  ];
  const tags = {}, ocNum = {};
  let sapDoc = 4900812000;
  for (const [n, x] of DAIS.entries()) {
    const c = centrais[(n * 7 + 3) % centrais.length];
    const token = x.autor.nome_exibicao.toUpperCase();
    const gerTs = ts(x.ger, 14, 10 + n).getTime(), key = x.ger.replace(/-/g, '');
    const daiId = `dai_${gerTs}_sim${String(n).padStart(3, '0')}`;
    const itens = x.itens.map(([cat, mov, obj, feito], k) => {
      const m = pick(mats.filter(mm => mm.categoria === cat));
      return { id: `item_${k}_sim${n}${k}`, material: m.alias, peso: Math.round(KG_BASE[cat] * entre(0.6, 3.5)), tipoMovimentoSap: mov, sapDocumento: feito ? String(sapDoc++) : 'PENDENTE', objetivo: obj };
    });
    const tag = `DAI-${token}-${tags[token] = (tags[token] || 0) + 1}`;
    const numero = `DAI-${itens[0].sapDocumento}-${key}-1`;
    const informantes = x.inf.map(([nome, cargo]) => ({ nome, cargo }));
    const operador = informantes.map(i => i.nome).join(', ');
    const novaOc = (material, motivo, feito, desc, itemId) => {
      const id = `oc_${gerTs}_sim${String(out.ocorrencias.length).padStart(3, '0')}`;
      out.ocorrencias.push({ id, user_id: x.autor.id, numero: `OC-${token}-${ocNum[token] = (ocNum[token] || 0) + 1}`, data_abertura: x.dia, motivo,
        data_limite: null, central: c.alias, material, operador, contato: null, descricao: x.desc, concluida: feito, data_conclusao: feito ? x.ger : null,
        desc_conclusao: feito ? desc : null, inconclusiva: false, data_inconclusiva: null, motivo_inconclusiva: null, hierarquia: [],
        ultima_acao_tipo: null, ultima_acao_por_nome: null, criado_em: gerTs, origem_ajuste_sistemico: true, dai_id: daiId, dai_numero: numero,
        dai_tag: tag, dai_item_id: itemId, criado_por_nome: x.autor.nome_completo, tipo: 'estoque', fornecedor: null, cnpj_fornecedor: null,
        nfs: null, transportador: null, created_at: new Date(gerTs).toISOString() });
      return id;
    };
    const ocIds = x.porItem
      ? itens.map(it => novaOc(it.material, it.objetivo, it.sapDocumento !== 'PENDENTE',
        `Ajuste sistêmico registrado via Documento ${numero}. Função do movimento SAP: ${it.objetivo}. Tipo de movimento SAP: ${it.tipoMovimentoSap}. Documento SAP: ${it.sapDocumento}. Peso: ${it.peso.toLocaleString('pt-BR')} kg.`, it.id))
      : [novaOc([...new Set(itens.map(i => i.material))].join(', '), itens[0].objetivo, itens.every(i => i.sapDocumento !== 'PENDENTE'),
        `Ajuste sistêmico registrado via Documento ${numero}. ${itens.length} item(ns) processado(s).`, null)];
    out.ajustes_sistemicos.push({ id: daiId, user_id: x.autor.id, tag, numero, data_geracao: gerTs, data_geracao_key: key, data_ocorrido: x.dia,
      central: c.alias, cnpj_central: c.cnpj, regional_central: c.regional, descricao: x.desc, informantes, itens, analista: x.autor.nome_completo,
      atestado_manual: false, ocorrencia_por_item: !!x.porItem, ocorrencia_ids: ocIds, anexos: [],
      material: itens.map(i => i.material).join(', '), tipo_movimento_sap: itens.map(i => i.tipoMovimentoSap).join(', '),
      objetivo: itens.map(i => i.objetivo).join(', '), operador, sap_documento: itens[0].sapDocumento, created_at: new Date(gerTs).toISOString() });
  }

  // ── Capacidades declaradas + parâmetros ──────────────────────────────────
  const TIPO = { 'Aglomerante': 'silo', 'Agregado Graúdo': 'baia', 'Agregado Miúdo': 'baia', 'Aditivo': 'ibc' };
  const OBS = { reduzida: ['Incrustação na parede do silo', 'Talude da baia desmoronou, usando 2/3 da área', 'Válvula com vazamento, operando abaixo do nível'],
    fora: ['Filtro de manga em manutenção', 'Baia interditada para reforma do piso', 'IBC danificado aguardando troca'] };
  const unidade = (tipo, kgDia) => {
    const s = rnd(), situacao = s < 0.82 ? 'normal' : s < 0.94 ? 'reduzida' : 'fora';
    const u = tipo === 'baia' ? { larg: Math.round(entre(6, 10)), comp: Math.round(entre(8, 14)), alt: Math.round(entre(25, 35)) / 10 }
      : { cap: tipo === 'ibc' ? 1000 : Math.round(kgDia * entre(8, 14) / 1000) * 1000 };
    return { ...u, situacao, reducaoPct: situacao === 'reduzida' ? Math.round(entre(15, 40)) : null, obs: situacao === 'normal' ? '' : pick(OBS[situacao]) };
  };
  const cadastrarCap = (dono, lista, dia) => {
    for (const c of lista) {
      for (const m of mats) {
        const tipo = TIPO[m.categoria];
        if (!tipo || rnd() < 0.25) continue;                 // nem tudo foi declarado ainda
        const kgDia = KG_BASE[m.categoria] * 4 * entre(0.7, 1.4);
        const modo = rnd();
        let capacidade = null, seguranca = null, unidades = null;
        if (tipo === 'baia' && modo < 0.5) capacidade = Math.round(kgDia * entre(9, 16) / 1000) * 1000;   // informada direto em kg
        else unidades = Array.from({ length: tipo === 'ibc' ? Math.ceil(entre(1, 4)) : Math.ceil(entre(1, 2.4)) }, () => unidade(tipo, kgDia));
        if (rnd() < 0.15) seguranca = Math.round(kgDia * entre(2, 4) / 100) * 100;
        if (rnd() < 0.04) capacidade = Math.round(kgDia * 0.9 / 100) * 100;                                 // cadastro errado → alerta de capacidade
        out.capacidades.push({ id: uid(), user_id: dono.id, central: c.alias, grupo: m.alias, capacidade, seguranca, unidades,
          updated_by: dono.id, updated_at: ts(dia, 11).toISOString(), created_at: ts(dia, 11).toISOString() });
      }
    }
  };
  cadastrarCap(ana, centrais.slice(0, 10), '2026-11-21');
  cadastrarCap(bruno, centrais.slice(10, 14), '2026-12-02');
  const param = (dono, key, value, dia) => out.capacidades_params.push({ id: uid(), user_id: dono.id, key, value, updated_by: dono.id, updated_at: ts(dia).toISOString() });
  param(ana, 'cap_pct_agregado', '20', '2026-11-21');
  param(ana, 'cap_fator_aproveitamento_baia', '80', '2026-11-21');
  param(ana, 'cap_lim_limite', '85', '2026-11-24');
  param(bruno, 'cap_pct_aglomerante', '30', '2026-12-02');
  param(bruno, 'cap_lim_ruptura', '40', '2026-12-02');

  // ── Mensagens ────────────────────────────────────────────────────────────
  const tCrit = out.tratativas.filter(t => t.competencia === '2026-12' && t.faixa === 'critico');
  const daiPend = out.ajustes_sistemicos.find(x => x.sap_documento === 'PENDENTE');
  const MSGS = [
    [ana, null, '2026-12-01', 8, 'Bom dia, pessoal. Fechamento de novembro até sexta. Priorizem as tratativas vencidas de outubro.'],
    [bruno, null, '2026-12-01', 8, 'Ok, Ana. Estou com 3 de agregados em aberto, fecho até quarta.'],
    [carla, null, '2026-12-01', 9, 'Lembrando que as NFs de cimento da Cia Nacional estão chegando com CFOP errado. Já abri chamado.'],
    [bruno, ana, '2026-12-02', 10, `Ana, a ${tCrit[0]?.central || 'central'} está com brita muito fora. Pode ligar para a regional?`],
    [ana, bruno, '2026-12-02', 10, 'Liguei agora. Eles vão refazer a cubagem amanhã cedo.'],
    [ana, null, '2026-12-03', 15, 'Cadastrei as capacidades dos silos das 10 primeiras centrais. Bruno, consegue fazer as baias da Serrana?'],
    [bruno, null, '2026-12-03', 15, 'Consigo, já comecei pelas de Juiz de Fora e Barbacena.'],
    [carla, ana, '2026-12-04', 11, 'Ana, o fornecedor de aditivo pediu o documento de coleta do descarte. Você gera a DAI?'],
    [ana, carla, '2026-12-04', 11, `Gero sim. ${daiPend ? `Ficou como ${daiPend.tag}, SAP ainda pendente.` : ''}`],
    [bruno, null, '2026-12-07', 9, 'Subi a DAI da balança aferida. Falta o fiscal lançar o documento no SAP.'],
    [ana, null, '2026-12-08', 17, 'Duas tratativas foram para Crítico hoje. Já estão com a Gerência no escalonamento.'],
    [bruno, ana, '2026-12-09', 8, 'Ana, a regional pediu mais 2 dias na tratativa de areia. Coloquei como "Aguardando terceiro".'],
    [carla, null, '2026-12-09', 9, 'Bom dia! Saiu a nova tabela de frete da pedreira Vale Azul, valendo a partir de 15/12.'],
  ];
  for (const [i, [de, para, dia, h, texto]] of MSGS.entries()) {
    out.mensagens.push({ id: uid(), remetente_id: de.id, destinatario_id: para?.id ?? null, conteudo: texto, criado_em: ts(dia, h, 5 + i * 3).toISOString(),
      lido: dia < HOJE, anexo_path: null, anexo_nome: null, anexo_tamanho: null, excluida_em: null, excluida_por: null, resposta_a: null, user_id: de.id });
  }
  return out;
}

// ── Pendências de NF e OS ────────────────────────────────────────────────
// Pendência = Entrada com NF / Saída com OS sem o movimento 101 / 201 no SAP
// (calcPendentesIntegracao, ui.js). Aqui vêm como pacotes extras da base
// compartilhada, sem par no backup do SAP. NF ≥ 800000 e OS ≥ 9000000 nunca
// colidem com a numeração do seed. Concentradas em 6 centrais "problema".
const PRECO = { 'Agregado Graúdo': 0.09, 'Agregado Miúdo': 0.07, 'Aglomerante': 0.66, 'Adição': 0.5, 'Aditivo': 4.5 };
const FORN = { 'Agregado Graúdo': 'PEDREIRA VALE AZUL LTDA', 'Agregado Miúdo': 'AREAL RIO CLARO LTDA', 'Aglomerante': 'CIMENTOS ATLANTICO SA',
  'Adição': 'TERMICA SUL ADICOES LTDA', 'Aditivo': 'QUIMICA CONSTRUTIVA BR LTDA' };
const LOTES = [   // [mês, dia ini, dia fim, nº de OS, nº de NF, importado em]
  ['2026-10', 6, 30, 6, 3, '2026-11-03'],
  ['2026-11', 9, 30, 22, 9, '2026-12-01'],
  ['2026-12', 1, 3, 48, 18, '2026-12-04'],
];
const baseChave = id => String(id).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9_-]/g, '_');

export function pendenciasNfOs(tabelas) {
  const rnd = mulberry32(20261210);
  const pick = a => a[Math.floor(rnd() * a.length)];
  const entre = (a, b) => a + rnd() * (b - a);
  const ana = tabelas.profiles.find(p => p.role === 'admin');
  const centrais = [...new Map(tabelas.filiais.filter(f => f.user_id === ana.id).map(f => [f.alias, f])).values()];
  const mats = [...new Map(tabelas.materiais.filter(m => m.user_id === ana.id).map(m => [m.alias, m])).values()];
  const problema = [3, 8, 14, 21, 27, 33].map(i => centrais[i % centrais.length]);
  const central = () => rnd() < 0.7 ? pick(problema) : pick(centrais);
  const r2 = v => Math.round(v * 100) / 100;
  let seqOs = 9000100, seqNf = 800100, n = 0;
  const out = { imports: [], base_pacotes: [], arquivos: [] };

  for (const [mes, ini, fim, nOs, nNf, importado] of LOTES) {
    const dia = () => `${mes}-${String(Math.floor(entre(ini, fim + 1))).padStart(2, '0')}`;
    const brData = s => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
    for (const [modulo, nomeMod, qtd] of [['saidas', 'Saída', nOs], ['entradas', 'Entrada', nNf]]) {
      const createdAt = ts(importado, 7, 30 + out.imports.length).getTime();
      const importId = `imp_${nomeMod}_${createdAt}_sim${String(out.imports.length).padStart(3, '0')}`;
      const arquivo = `${modulo}_complemento_${mes}.xlsx`;
      const recs = Array.from({ length: qtd }, () => {
        const c = central(), m = pick(mats), custo = PRECO[m.categoria] * entre(0.97, 1.03);
        const base = { id: `5e5e5e5e-0000-4000-9000-${String(++n).padStart(12, '0')}`, importId, createdAt, fornecedor: FORN[m.categoria],
          categoria: m.categoria, categoriaOriginal: m.categoria, material: m.alias, materialOriginal: m.origem, um: 'KG' };
        if (modulo === 'saidas') {
          const peso = Math.round(KG_BASE[m.categoria] * entre(0.8, 1.6));
          return { ...base, central: c.alias, centralOriginal: c.origem, dtEmissao: brData(dia()), os: String(seqOs++),
            contrato: `CTR-${Math.floor(entre(100, 161))}`, peso, custo: Math.round(custo * 1e4) / 1e4, valorTotal: r2(peso * custo) };
        }
        const emissao = dia(), descarga = [emissao, addDias(emissao, Math.floor(entre(0, 2)))].sort()[1];
        const peso = Math.round(KG_BASE[m.categoria] * entre(8, 14));
        return { ...base, centralCompra: c.alias, centralCompraOriginal: c.origem, centralDestino: c.alias, centralDestinoOriginal: c.origem,
          nf: String(seqNf++), dtEmissao: brData(emissao), dtDescarga: brData(descarga > `${mes}-${String(fim).padStart(2, '0')}` ? emissao : descarga),
          peso, custo: Math.round(custo * 1e4) / 1e4, valorTotal: r2(peso * custo) };
      });
      const dataHora = new Date(createdAt).toLocaleString('pt-BR');
      const json = JSON.stringify(recs);
      out.arquivos.push({ rel: `base-compartilhada/${modulo}/${baseChave(importId)}/${createdAt}/chunk_0.json.gz`, buf: gzipSync(json) });
      out.imports.push({ id: importId, user_id: ana.id, arquivo, modulo: nomeMod, registros: qtd, total_arquivo: qtd, data_hora: dataHora,
        status: 'Salvo', status_tip: 'Registros salvos com sucesso', created_at: createdAt });
      out.base_pacotes.push({ id: `5e5e5e5e-0000-4000-a000-${String(out.base_pacotes.length + 1).padStart(12, '0')}`, user_id: ana.id, import_id: importId,
        modulo, arquivo, data_hora: dataHora, registros: qtd, chunks: 1, hashes: [createHash('sha256').update(json).digest('hex')], versao: createdAt,
        excluido: false, atualizado_por: ana.id, atualizado_em: new Date(createdAt).toISOString(), created_at: new Date(createdAt).toISOString() });
    }
  }
  return out;
}

// Linhas (tabela → linhas) e arquivos de Storage de tudo que é simulado.
function tudo(tabelas) {
  const { arquivos, ...pend } = pendenciasNfOs(tabelas);
  return { linhas: { ...simularTrabalho(tabelas), ...pend }, arquivos };
}
const contar = linhas => Object.fromEntries(Object.entries(linhas).map(([k, v]) => [k, v.length]));

// Troca as linhas simuladas (mesmos ids) direto no objeto de tabelas e grava
// os pacotes em storageDir.
export function aplicarNasTabelas(tabelas, storageDir) {
  const { linhas, arquivos } = tudo(tabelas);
  for (const [nome, novas] of Object.entries(linhas)) {
    const ids = new Set(novas.map(r => r.id));
    tabelas[nome] = [...(tabelas[nome] || []).filter(r => !ids.has(r.id)), ...novas];
  }
  for (const { rel, buf } of arquivos) { const f = join(storageDir, rel); mkdirSync(dirname(f), { recursive: true }); writeFileSync(f, buf); }
  const pend = linhas.base_pacotes.reduce((s, p) => (s[p.modulo] += p.registros, s), { saidas: 0, entradas: 0 });
  return { ...contar(linhas), ...pend };
}

async function aplicarNoServidor(url) {
  const { usuarios } = await (await fetch(url + '/dev/versao')).json();
  const tabelas = { profiles: usuarios };
  const q = async corpo => { const r = await (await fetch(url + '/dev/q', { method: 'POST', body: JSON.stringify(corpo) })).json(); if (r.error) throw new Error(r.error.message); return r.data; };
  const usuario = usuarios.find(u => u.role === 'admin');
  for (const t of ['filiais', 'materiais']) tabelas[t] = await q({ tabela: t, op: 'select', usuario });
  const { linhas: dados, arquivos } = tudo(tabelas);
  // Arquivos antes do índice: base_pacotes nunca aponta pra chunk que não existe.
  for (const { rel, buf } of arquivos) {
    const r = await fetch(`${url}/dev/storage/${rel}`, { method: 'PUT', body: buf });
    if (!r.ok) throw new Error(`Storage ${rel}: ${r.status}`);
  }
  for (const [tabela, linhas] of Object.entries(dados)) {
    await q({ tabela, op: 'delete', usuario, filtros: [['id', 'in', linhas.map(r => r.id)]] });
    await q({ tabela, op: 'insert', usuario, payload: linhas });
  }
  return contar(dados);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const url = 'http://localhost:5050';
  try {
    console.log('Servidor no ar — aplicado:', await aplicarNoServidor(url));
  } catch (err) {
    if (err.cause?.code !== 'ECONNREFUSED') throw err;
    const raiz = join(dirname(fileURLToPath(import.meta.url)), '.nuvem');
    for (const v of existsSync(raiz) ? readdirSync(raiz) : []) {
      const f = join(raiz, v, 'tabelas.json');
      if (!existsSync(f)) continue;
      const tabelas = JSON.parse(readFileSync(f, 'utf8'));
      console.log(v, aplicarNasTabelas(tabelas, join(raiz, v, 'storage')));
      writeFileSync(f + '.tmp', JSON.stringify(tabelas));
      renameSync(f + '.tmp', f);
    }
  }
}
