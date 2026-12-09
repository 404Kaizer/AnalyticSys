# Base de Teste Local

Cópia local do sistema, sem login, com 12 meses de dados mock (jan–dez/2026)
no **volume da produção**. O servidor local faz o papel da nuvem (tabelas +
Storage); nada sai da sua máquina.

## Usar

```powershell
node dev/servidor.mjs
```

Abra http://localhost:5050. Na 1ª vez ele gera a nuvem (~1 min, ~200 MB em `dev/.nuvem/`).

| Comando | Efeito |
|---|---|
| `node dev/servidor.mjs` | Escala 1: ~3 mi SAP, 1,5 mi Saídas, 100 mil Entradas/Lançamentos, 30 mil Custos SAP, ~1.900 importações |
| `node dev/servidor.mjs --escala 0.2` | 20% do volume (≈ cache real do ADM hoje) |
| `node dev/servidor.mjs --resetar-nuvem` | Regera a nuvem do zero (apaga edições e importações) |

| Na URL | Efeito |
|---|---|
| `?perfil=admin` / `user` / `insumos` | Troca o usuário logado (fica lembrado) |
| `?reset=1` | Dispositivo novo: apaga só o navegador (IndexedDB e localStorage) e baixa tudo da nuvem |

Edições e importações ficam salvas na nuvem local até `--resetar-nuvem`.
No console: `baseTeste.usuario`, `baseTeste.resetar()`, `baseTeste.perfil('user')`.

## Medir o boot

Ao terminar o carregamento, o console mostra uma tabela com os segundos de cada
etapa do boot e uma linha `[Boot] Total: ...`.
Para simular rede real: DevTools → Network → throttling (ex.: "Fast 4G").

Medição repetível (com o servidor rodando; abre um Chrome headless próprio):

```powershell
node dev/medir.mjs --rodadas 3 --cpu 4
```

Mostra boot de dispositivo novo, F5 com cache (mediana e pior; o pico do F5 inclui o lixo da página anterior), pico de memória
dos processos do Chrome, heap retido após GC e o custo de `persist()` com e sem
as opções de gravação leve. `--url` troca a base (padrão http://localhost:5050).

## O que tem na base

- 40 centrais, 4 regionais, 60 materiais (as 5 categorias), fornecedores fictícios.
- SAP MB51 (101, 201, 861/862, Y11/Y12 de fechamento, 551) e Lançamentos: no backup condensado do ADM (Storage).
- Entradas e Saídas: pacotes da base compartilhada (Storage + `base_pacotes`).
- Custos SAP mensais com estoque encadeado, log de importações, meses jan–set fechados.
- Usuários: Ana (Supervisor), Bruno (Usuário), Carla (Insumos).
- Dia a dia simulado (`dev/simular-trabalho.mjs`, "hoje" = 09/12/2026): 33 tratativas jun–dez em todos os status, comentários e eventos, 8 DAIs com ocorrências douradas, capacidades da Ana e do Bruno, parâmetros, contatos de escalonamento, donos de categoria, mensagens e ~100 pendências de NF/OS (pacotes `*_complemento_*` sem par no SAP, out–dez, concentradas em 6 centrais). `node dev/simular-trabalho.mjs` reaplica (servidor no ar ou nos arquivos), sem duplicar.

## Limites

Não testa SQL, RLS real, triggers, migrations nem Realtime. Para isso, só o Supabase real.
O `dev/` não vai para o deploy (`.vercelignore`).

- Não há linhas manuais (Postgres) em sap/saidas/entradas/lancamentos: todo volume vem de importação.
- Só o ADM tem backup condensado de SAP/Lançamentos (igual à produção).
- Escala 1 pode estourar a memória da aba (~1,4 GB só de dados). Se acontecer, é achado, não defeito da base.
- Feche outras abas da base antes de `?reset=1`; senão o reset pode travar o carregamento.
- As bibliotecas de CDN (supabase-js, gráficos) ainda precisam de internet.
- `registro-operacional.html` fica bloqueado (403): ele grava direto na produção.

Teste: `node tests/base-teste.test.mjs`
