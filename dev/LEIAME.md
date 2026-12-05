# Base de Teste Local

Cópia local do sistema, sem login, com 12 meses de dados mock (jan–dez/2026).
Nada sai da sua máquina: o Supabase é trocado por um backend falso no navegador.

## Usar

```powershell
node dev/servidor.mjs
```

Abra http://localhost:5050. Para a base pesada (~300 mil registros, teste de performance):

```powershell
node dev/servidor.mjs --pesado
```

| Na URL | Efeito |
|---|---|
| `?perfil=admin` / `user` / `insumos` | Troca o usuário logado (fica lembrado) |
| `?reset=1` | Apaga tudo e recarrega a base mock original |

Suas edições e importações ficam salvas entre recargas até o reset.
No console: `baseTeste.tabelas`, `baseTeste.resetar()`, `baseTeste.perfil('user')`.

## O que tem na base

- 8 centrais, 3 regionais, 10 grupos de material (as 5 categorias), fornecedores fictícios.
- Entradas, Saídas, Lançamentos (com ~8% de variação forte) e SAP MB51 (101, 201, 861/862, Y11/Y12 de fechamento, 551).
- Custos SAP mensais com estoque encadeado, log de importações, meses jan–set fechados.
- Usuários: Ana (Supervisor), Bruno (Usuário), Carla (Insumos).

## Limites

Não testa SQL, RLS, triggers, migrations nem Realtime entre abas. Para isso, só o Supabase real.
O `dev/` não vai para o deploy (`.vercelignore`).

- Os 3 perfis veem o mesmo volume importado (IndexedDB é um só por endereço).
- Feche outras abas da base antes de `?reset=1`; senão o reset pode travar o carregamento.
- As bibliotecas de CDN (supabase-js, gráficos) ainda precisam de internet.
- `registro-operacional.html` fica bloqueado (403): ele grava direto na produção.

Teste: `node tests/base-teste.test.mjs`
