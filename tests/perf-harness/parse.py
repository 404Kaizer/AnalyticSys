# Extrai os RESULTADO>> dos logs do Chrome e imprime/agrega.
import re, sys, json, urllib.parse, pathlib, statistics
def ler(path):
    out = []
    for line in pathlib.Path(path).read_text(encoding='utf-8', errors='replace').splitlines():
        m = re.search(r'RESULTADO>>([A-Z0-9_]+)>>([^"\s]+)', line)
        if m:
            try: out.append((m.group(1), json.loads(urllib.parse.unquote(m.group(2)))))
            except Exception as e: out.append((m.group(1), {'_parse_erro': str(e)}))
    return out
if __name__ == '__main__':
    for p in sys.argv[1:]:
        print('=====', p)
        for tag, obj in ler(p):
            s = json.dumps(obj, ensure_ascii=False)
            print(tag, s if len(s) < 1500 else s[:1500] + '…')
