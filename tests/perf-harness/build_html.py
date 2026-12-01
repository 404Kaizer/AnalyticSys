# Uso: python -I build_html.py <pasta do repo> <esta pasta>   (depois: .\serie.ps1 -N 5)
# Gera boot.html (e conc.html) a partir do index.html real: <base> no repo, sem Supabase/Turnstile/auth,
# pre.js antes de tudo e probe.js (defer) depois do último script.
import re, sys, pathlib
repo = pathlib.Path(sys.argv[1])
out_dir = pathlib.Path(sys.argv[2])
html = (repo / 'index.html').read_text(encoding='utf-8')
base = 'file:///' + str(repo).replace('\\', '/') + '/'
here = 'file:///' + str(out_dir).replace('\\', '/') + '/'
removidos = []
def tira(m):
    tag = m.group(0)
    if re.search(r'supabase-js|supabase\.js|supabase-client\.js|turnstile|js/auth\.js', tag):
        removidos.append(re.search(r'src="([^"]+)"', tag).group(1))
        return ''
    return tag
html = re.sub(r'<script[^>]*src="[^"]+"[^>]*>\s*</script>', tira, html)
html = html.replace('<head>', f'<head>\n<base href="{base}">\n<script src="{here}pre.js"></script>', 1)
html = html.replace('</body>', f'<script defer src="{here}probe.js"></script>\n</body>', 1)
(out_dir / 'boot.html').write_text(html, encoding='utf-8')
(out_dir / 'conc.html').write_text(html.replace('/probe.js"', '/probe_conc.js"'), encoding='utf-8')
(out_dir / 'conc2.html').write_text(html.replace('/probe.js"', '/probe_conc2.js"'), encoding='utf-8')
print('removidos:', removidos)
