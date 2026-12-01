import sys, pathlib
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from parse import ler
base = pathlib.Path(__file__).parent.parent
for run in sys.argv[1:]:
    for d, nome in (('harness_main', 'main'), ('harness', 'P3  ')):
        f = base / d / f'log_bootonly_{run}.txt'
        if not f.exists(): print(run, nome, '(sem log)'); continue
        r = ler(f)
        b = next((o for t, o in r if t == 'BOOT'), None); c = next((o for t, o in r if t == 'CHAMADAS_BOOT'), {})
        if not b: print(run, nome, 'sem BOOT'); continue
        passos, ini = {}, {}
        for pid, st, t, h in b['passos']:
            if st == 'running': ini[pid] = t
            elif pid in ini: passos[pid] = t - ini.pop(pid)
        g = c.get('_gravarEstadoAgora') or c.get('persistStateNow') or {}
        grav = [(p['t'] / 1000, p['ms'] / 1000) for p in g.get('primeiras', [])]
        grav.sort()
        sobrep = any(a[0] < b2[0] < a[0] + a[1] - 0.05 for i, a in enumerate(grav) for b2 in grav[i + 1:])
        print(f"{run} {nome} pronto {b['prontoMs']/1000:5.1f} s | livre {b['livreMs']/1000:5.1f} s | passo save {passos.get('save', 0)/1000:5.1f} s | "
              f"maior travada {b['maiorTravadaMs']/1000:4.1f} s | pico heap {b['picoHeapMB']} MB | gravações completas {len(grav)} "
              f"{[(round(x, 1), round(y, 1)) for x, y in grav]} sobrepostas={sobrep}")
