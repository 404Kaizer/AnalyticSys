# Cliente mínimo do DevTools Protocol (só stdlib): espera o boot do harness ficar livre,
# grava perfis de CPU de ações escolhidas e resume o tempo próprio por função.
import socket, os, base64, json, struct, time, urllib.request, sys, pathlib, collections
PORT = int(sys.argv[1]); LOG = sys.argv[2]; OUT = pathlib.Path(sys.argv[3])

class WS:
    def __init__(self, url):
        host, rest = url[len('ws://'):].split('/', 1)
        h, p = host.split(':')
        self.s = socket.create_connection((h, int(p)))
        key = base64.b64encode(os.urandom(16)).decode()
        self.s.sendall((f'GET /{rest} HTTP/1.1\r\nHost: {host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n'
                        f'Sec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n').encode())
        buf = b''
        while b'\r\n\r\n' not in buf: buf += self.s.recv(4096)
        self.buf = buf.split(b'\r\n\r\n', 1)[1]
        self.id = 0
    def _recv_exact(self, n):
        while len(self.buf) < n:
            c = self.s.recv(1 << 20)
            if not c: raise EOFError
            self.buf += c
        d, self.buf = self.buf[:n], self.buf[n:]
        return d
    def send(self, method, params=None):
        self.id += 1
        data = json.dumps({'id': self.id, 'method': method, 'params': params or {}}).encode()
        mask = os.urandom(4)
        hdr = bytearray([0x81])
        n = len(data)
        if n < 126: hdr.append(0x80 | n)
        elif n < 65536: hdr.append(0x80 | 126); hdr += struct.pack('>H', n)
        else: hdr.append(0x80 | 127); hdr += struct.pack('>Q', n)
        self.s.sendall(bytes(hdr) + mask + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))
        return self.id
    def recv(self):
        msg = b''
        while True:
            b1, b2 = self._recv_exact(2)
            n = b2 & 0x7f
            if n == 126: n = struct.unpack('>H', self._recv_exact(2))[0]
            elif n == 127: n = struct.unpack('>Q', self._recv_exact(8))[0]
            payload = self._recv_exact(n)
            msg += payload
            if b1 & 0x80: break
        return json.loads(msg)
    def call(self, method, params=None, timeout=1800):
        i = self.send(method, params)
        self.s.settimeout(timeout)
        while True:
            m = self.recv()
            if m.get('id') == i: return m

def resumo(profile, top=40):
    nodes = {n['id']: n for n in profile['nodes']}
    dt = collections.Counter()
    samples, deltas = profile.get('samples', []), profile.get('timeDeltas', [])
    for sid, d in zip(samples, deltas): dt[sid] += d
    self_t = collections.Counter(); total = sum(dt.values())
    for nid, us in dt.items():
        cf = nodes[nid]['callFrame']
        key = f"{cf['functionName'] or '(anônima)'} @ {cf['url'].split('/')[-1]}:{cf['lineNumber'] + 1}"
        self_t[key] += us
    # tempo inclusivo: soma das amostras de cada nó e ancestrais
    parent = {}
    for n in profile['nodes']:
        for c in n.get('children', []): parent[c] = n['id']
    incl = collections.Counter()
    for nid, us in dt.items():
        seen = set(); x = nid
        while x is not None:
            cf = nodes[x]['callFrame']
            key = f"{cf['functionName'] or '(anônima)'} @ {cf['url'].split('/')[-1]}:{cf['lineNumber'] + 1}"
            if key not in seen: incl[key] += us; seen.add(key)
            x = parent.get(x)
    return total, self_t.most_common(top), incl.most_common(top)

# espera o BOOT do harness
t0 = time.time()
while True:
    txt = pathlib.Path(LOG).read_text(encoding='utf-8', errors='replace') if pathlib.Path(LOG).exists() else ''
    if 'RESULTADO>>PRONTO_PERFIL' in txt: break
    if time.time() - t0 > 1800: sys.exit('timeout esperando boot')
    time.sleep(3)
alvos = json.loads(urllib.request.urlopen(f'http://127.0.0.1:{PORT}/json').read())
page = next(a for a in alvos if a['type'] == 'page')
ws = WS(page['webSocketDebuggerUrl'])
ws.call('Profiler.enable'); ws.call('Runtime.enable')
ws.call('Profiler.setSamplingInterval', {'interval': 500})
ACOES_IMPORT = [
  ('import_sap_100k', "window.__rows = __H.linhasSap(100000).slice(1); 1", "(async () => { showLoadingOverlay('Importando SAP','perfil'); await processImportedRows('SAP', window.__rows, 'perfil.xlsx', {}); return 1; })()"),
]
ACOES = [
  ('analisar_nov', "new Promise(r => rodarAnalitico('2026-11-01','2026-11-30', () => setTimeout(() => r(1), 50)))"),
  ('inventario_nov', "(async () => { anSwitchView('inventario'); invSyncMonthFromPeriod(new Date(2026,10,1)); await window.invGerar(); await new Promise(r => { const f = () => isLoadingOverlayVisible() ? setTimeout(f, 100) : r(1); setTimeout(f, 300); }); return 1; })()"),
  ('gerencial_nov', "new Promise(r => { _dgMonthState.selectedYear = 2026; _dgMonthState.selectedMonth = 10; rodarDashboardGerencial(); const f = () => isLoadingOverlayVisible() ? setTimeout(f, 100) : r(1); setTimeout(f, 300); })"),
]
with open(OUT, 'w', encoding='utf-8') as fo:
    lista = ACOES_IMPORT if len(sys.argv) > 4 and sys.argv[4] == 'import' else [(n, None, e) for n, e in ACOES]
    for nome, pre, expr in lista:
        if pre: ws.call('Runtime.evaluate', {'expression': pre, 'returnByValue': True})
        ws.call('Profiler.start')
        t = time.time()
        r = ws.call('Runtime.evaluate', {'expression': expr, 'awaitPromise': True, 'returnByValue': True})
        el = time.time() - t
        p = ws.call('Profiler.stop')['result']['profile']
        total, st, inc = resumo(p)
        fo.write(f'\n===== {nome}: {el:.1f} s de relógio, {total/1e6:.1f} s amostrados; resultado={json.dumps(r.get("result", {}))[:200]}\n')
        fo.write('-- tempo próprio (self):\n')
        for k, us in st: fo.write(f'{us/1e3:9.0f} ms  {k}\n')
        fo.write('-- tempo inclusivo:\n')
        for k, us in inc: fo.write(f'{us/1e3:9.0f} ms  {k}\n')
        fo.flush()
print('ok', OUT)
