import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from parse import ler
for caminho in sys.argv[1:]:
    print('=====', pathlib.Path(caminho).parent.name, pathlib.Path(caminho).name)
    for t, o in ler(caminho):
        if t == 'CONC2_RESUMO':
            for k, v in o.items():
                print(f"{k:12s} íntegros {v['integros']}/{v['total']}  gravações {v['gravacoes']}  retornos {v['resultados']}")
        if t == 'CONC2' and not o.get('integro'):
            print('   falhou:', o['cenario'], 'extra', o.get('extra'), '| memória', o['memoria'], 'disco', o['disco'], 'faltam', o['faltam'], 'sobram', o['sobram'], 'metaOk', o['metaOk'], 'meta', o['metaTotalRecords'], 'saídasOk', o['saidasOk'])
        if t == 'ERRO':
            print('ERRO', o)
