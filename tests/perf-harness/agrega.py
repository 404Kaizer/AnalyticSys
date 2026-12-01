# Agrega as N execuções: mediana e máximo (com n=5, o p95 empírico é o máximo).
import sys, glob, statistics, json, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from parse import ler
d = pathlib.Path(__file__).parent
boots, pops, acoes, calls_boot = [], [], {}, []
for f in sorted(glob.glob(str(d / 'log_boot_r*.txt'))):
    res = ler(f)
    vistos = {}
    for tag, o in res:
        if tag == 'ACAO':
            vistos[o['acao']] = vistos.get(o['acao'], 0) + 1
            if vistos[o['acao']] > 1: o['acao'] += f' ({vistos[o["acao"]]}ª vez)'
        if tag == 'BOOT': boots.append(o)
        if tag == 'CHAMADAS_BOOT': calls_boot.append(o)
        if tag == 'ACAO':
            acoes.setdefault(o['acao'], []).append(o)
    erros = [o for t, o in res if t == 'ERRO']
    fim = [o for t, o in res if t == 'FIM']
    print(f'# {pathlib.Path(f).name}: ações={sum(1 for t,_ in res if t=="ACAO")} erros={len(erros)} fim={fim}')
    for e in erros[:5]: print('   ERRO', json.dumps(e, ensure_ascii=False)[:300])
for f in sorted(glob.glob(str(d / 'log_populate_r*.txt'))):
    for tag, o in ler(f):
        if tag == 'POPULATE': pops.append(o)
n = len(boots)
def md(v): return statistics.median(v)
def s(v): return f'{md(v)/1000:.1f} s' if md(v) >= 1000 else f'{md(v):.0f} ms'
def sx(v): return f'{max(v)/1000:.1f} s' if max(v) >= 1000 else f'{max(v):.0f} ms'
print(f'\nexecuções de boot: {n}; populate: {len(pops)}')
if pops:
    print('POPULATE persist completo (frio):', s([p['persistMs'] for p in pops]), '/', sx([p['persistMs'] for p in pops]),
          '| maior travada', s([p['maiorTravadaMs'] for p in pops]), '/', sx([p['maiorTravadaMs'] for p in pops]),
          '| tela presa', s([p['telaPresaMs'] for p in pops]), '| pico heap MB', md([p['picoHeapMB'] for p in pops]))
if boots:
    print('\n| Boot | mediana | máx |\n|---|---|---|')
    for k, lab in [('domInteractiveMs', 'scripts carregados (domInteractive)'), ('prontoMs', 'até "Sistema pronto"'), ('livreMs', 'até a tela ficar livre'),
                   ('maiorTravadaMs', 'maior travada'), ('telaPresaMs', 'tempo total de tela presa'), ('picoHeapMB', 'pico de heap (MB)')]:
        v = [b[k] for b in boots]
        print(f'| {lab} | {md(v) if k=="picoHeapMB" else s(v)} | {max(v) if k=="picoHeapMB" else sx(v)} |')
    # duração de cada passo do boot
    passos = {}
    for b in boots:
        ini = {}
        for pid, st, t, h in b['passos']:
            if st == 'running': ini[pid] = t
            elif st in ('done', 'skip') and pid in ini: passos.setdefault(pid, []).append(t - ini.pop(pid))
    print('\n| Passo do boot | mediana | máx |\n|---|---|---|')
    for pid, v in passos.items(): print(f'| {pid} | {s(v)} | {sx(v)} |')
    print('\n| Função (boot) | mediana total | máx | chamadas |\n|---|---|---|---|')
    nomes = set().union(*[c.keys() for c in calls_boot])
    for nm in sorted(nomes, key=lambda x: -md([c.get(x, {}).get('total', 0) for c in calls_boot])):
        v = [c.get(nm, {}).get('total', 0) for c in calls_boot]
        if md(v) < 20: continue
        print(f'| {nm} | {s(v)} | {sx(v)} | {calls_boot[0].get(nm, {}).get("n", 0)} |')
    # sobreposição de gravações no boot
    for i, c in enumerate(calls_boot):
        ps = c.get('persistStateNow', {}).get('primeiras', [])
        print(f'boot r{i+1} persistStateNow:', [(p['t'], p['ms']) for p in ps])
print('\n| Ação | resposta (mediana) | até livre (mediana / máx) | maior travada (mediana / máx) | tela presa (mediana) | Δ heap MB (mediana) | erros |\n|---|---|---|---|---|---|---|')
for a, v in acoes.items():
    r = [x['respostaMs'] for x in v]; l = [x['ateLivreMs'] for x in v]; g = [x['maiorTravadaMs'] for x in v]; tp = [x['telaPresaMs'] for x in v]
    dh = [x['heapDepoisMB'] - x['heapAntesMB'] for x in v if x['heapDepoisMB'] is not None]
    er = sum(1 for x in v if x['erro'] or x['timeout'])
    print(f'| {a} | {s(r)} | {s(l)} / {sx(l)} | {s(g)} / {sx(g)} | {s(tp)} | {md(dh):+.0f} | {er}/{len(v)} |')
