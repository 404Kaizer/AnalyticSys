// Servidor MCP mínimo (stdio) que o Claude Code usa para consultar os dados do sistema.
// Não acessa dado nenhum: repassa cada chamada à ponte (ponte-ia.mjs), que a executa no navegador.
import readline from 'node:readline';

const PONTE = process.env.IA_PONTE_URL;
const SEGREDO = process.env.IA_SEGREDO;
const MAX_TEXTO = 150_000; // ~500 linhas; acompanha _ASST_IA_MAX_RESULTADO do navegador

const FERRAMENTAS = [
  {
    name: 'descrever_dados',
    description: 'Lista as tabelas do sistema (entradas, saídas, lançamentos, SAP, custos SAP, ocorrências, materiais, centrais...) '
      + 'com número de linhas e os campos de cada uma (nome, tipo, exemplo). Chame antes de consultar se não souber os campos.',
    inputSchema: { type: 'object', properties: {} },
  },
  {
    name: 'consultar_dados',
    description: 'Consulta somente leitura a UMA tabela. Para totais use "agrupar" e "metricas" (rápido, preferível). '
      + 'Para ver registros específicos (ex.: uma NF) use "filtros" sem agrupar e informe "limite" e "campos". '
      + 'Datas: use op "entre" com valor ["2026-11-01","2026-11-30"] em campos do tipo data. '
      + 'Agrupar por data: "campo:mes", "campo:ano" ou "campo:dia".',
    inputSchema: {
      type: 'object',
      properties: {
        tabela: { type: 'string', description: 'Nome da tabela, como em descrever_dados.' },
        filtros: {
          type: 'array',
          description: 'Todos precisam valer (E). op: "=", "!=", "contem", "nao_contem", ">", ">=", "<", "<=", "entre", "em", "vazio", "preenchido". '
            + 'Texto ignora maiúsculas e acentos. "entre" aceita [inicio, fim]; "em" aceita uma lista.',
          items: {
            type: 'object',
            properties: { campo: { type: 'string' }, op: { type: 'string' }, valor: {} },
            required: ['campo', 'op'],
          },
        },
        agrupar: { type: 'array', items: { type: 'string' }, description: 'Campos para agrupar, ex.: ["central","material"] ou ["dtEmissao:mes"].' },
        metricas: {
          type: 'array',
          description: 'fn: "soma", "media", "contagem", "min", "max" ou "distintos". "contagem" não precisa de campo. Sem métricas, conta registros.',
          items: { type: 'object', properties: { fn: { type: 'string' }, campo: { type: 'string' } }, required: ['fn'] },
        },
        ordenar: { type: 'object', properties: { por: { type: 'string' }, dir: { type: 'string', description: '"desc" (padrão) ou "asc"' } }, description: '"por" é um campo agrupado, uma métrica (ex.: "soma_peso") ou, ao listar, um campo.' },
        campos: { type: 'array', items: { type: 'string' }, description: 'Ao listar registros: quais campos devolver.' },
        limite: { type: 'integer', description: 'Máx. de linhas devolvidas (agrupado: até 500, padrão 30; listagem: até 500, padrão 20). Peça mais só quando a pergunta precisar ver muitas linhas.' },
      },
      required: ['tabela'],
    },
  },
  {
    name: 'gerar_excel',
    description: 'Gera uma planilha Excel (.xlsx) e baixa no PC de quem perguntou. Use quando pedirem planilha, Excel ou exportar. '
      + 'Cada aba é uma consulta como em consultar_dados (mesmos filtros, agrupar, metricas, ordenar, campos), mas SEM limite de linhas: '
      + 'o arquivo leva todos os registros e você recebe só o resumo (linhas por aba). Abas agrupadas ganham linha de Total. '
      + 'Ex.: aba "Resumo" agrupada por fornecedor e aba "Detalhe" listando as notas com os campos pedidos.',
    inputSchema: {
      type: 'object',
      properties: {
        arquivo: { type: 'string', description: 'Nome do arquivo, sem extensão. Ex.: "Entradas novembro 2026".' },
        abas: {
          type: 'array',
          description: 'Uma ou mais abas (até 10).',
          items: {
            type: 'object',
            properties: {
              nome: { type: 'string', description: 'Nome da aba (até 31 caracteres).' },
              titulos: { type: 'object', description: 'Opcional: nome amigável das colunas, ex.: {"soma_peso":"Peso (kg)","dtEmissao":"Emissão"}.' },
              tabela: { type: 'string', description: 'Nome da tabela, como em descrever_dados.' },
              filtros: {
                type: 'array',
                description: 'Todos precisam valer (E). op: "=", "!=", "contem", "nao_contem", ">", ">=", "<", "<=", "entre", "em", "vazio", "preenchido". '
                  + 'Texto ignora maiúsculas e acentos. "entre" aceita [inicio, fim]; "em" aceita uma lista.',
                items: {
                  type: 'object',
                  properties: { campo: { type: 'string' }, op: { type: 'string' }, valor: {} },
                  required: ['campo', 'op'],
                },
              },
              agrupar: { type: 'array', items: { type: 'string' }, description: 'Campos para agrupar, ex.: ["central","material"] ou ["dtEmissao:mes"].' },
              metricas: {
                type: 'array',
                description: 'fn: "soma", "media", "contagem", "min", "max" ou "distintos". "contagem" não precisa de campo. Sem métricas, conta registros.',
                items: { type: 'object', properties: { fn: { type: 'string' }, campo: { type: 'string' } }, required: ['fn'] },
              },
              ordenar: { type: 'object', properties: { por: { type: 'string' }, dir: { type: 'string', description: '"desc" (padrão) ou "asc"' } }, description: '"por" é um campo agrupado, uma métrica (ex.: "soma_peso") ou, ao listar, um campo.' },
              campos: { type: 'array', items: { type: 'string' }, description: 'Ao listar registros: quais campos devolver.' },
              limite: { type: 'integer', description: 'Opcional: corta a aba nas N primeiras linhas (ex.: top 10). Sem limite, leva tudo.' },
            },
            required: ['nome', 'tabela'],
          },
        },
      },
      required: ['arquivo', 'abas'],
    },
  },
];

const responder = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\n');
const falhar = (id, code, message) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, error: { code, message } }) + '\n');

async function chamarPonte(ferramenta, pedido) {
  try {
    const res = await fetch(`${PONTE}/interno/consulta`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-ia-segredo': SEGREDO },
      body: JSON.stringify({ ferramenta, pedido }),
    });
    const texto = JSON.stringify(await res.json());
    return { content: [{ type: 'text', text: texto.length > MAX_TEXTO ? texto.slice(0, MAX_TEXTO) + '…(cortado: refine os filtros)' : texto }] };
  } catch (err) {
    return { isError: true, content: [{ type: 'text', text: 'Não consegui consultar os dados: ' + err.message }] };
  }
}

readline.createInterface({ input: process.stdin }).on('line', async linha => {
  let msg;
  try { msg = JSON.parse(linha); } catch { return; }
  if (msg.id === undefined) return; // notificações não têm resposta
  switch (msg.method) {
    case 'initialize':
      return responder(msg.id, { protocolVersion: msg.params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'dados', version: '1.0.0' } });
    case 'ping': return responder(msg.id, {});
    case 'tools/list': return responder(msg.id, { tools: FERRAMENTAS });
    case 'tools/call': {
      const nome = msg.params?.name;
      if (!FERRAMENTAS.some(f => f.name === nome)) return falhar(msg.id, -32602, 'Ferramenta desconhecida: ' + nome);
      return responder(msg.id, await chamarPonte(nome, msg.params?.arguments || {}));
    }
    default: return falhar(msg.id, -32601, 'Método não suportado: ' + msg.method);
  }
});
