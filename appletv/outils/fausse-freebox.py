#!/usr/bin/env python3
"""Fausse Freebox pour les essais : partage UPnP AV minimal d'un dossier, sur le port 52424."""
import html, os, re, sys, urllib.parse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
RACINE = os.path.realpath(sys.argv[1]); PORT = 52424

class H(BaseHTTPRequestHandler):
    protocol_version = 'HTTP/1.1'
    def log_message(self, *a): pass
    def rendre(self, code, corps, type_='text/xml; charset="utf-8"', **e):
        self.send_response(code); self.send_header('Content-Type', type_); self.send_header('Content-Length', str(len(corps)))
        for k, v in e.items(): self.send_header(k.replace('_', '-'), v)
        self.end_headers()
        if self.command != 'HEAD': self.wfile.write(corps)
    def do_HEAD(self): self.do_GET()
    def do_GET(self):
        if self.path == '/device.xml':
            return self.rendre(200, b'<?xml version="1.0"?><root><device><friendlyName>Freebox de test</friendlyName><serviceList><service><serviceType>urn:schemas-upnp-org:service:ContentDirectory:1</serviceType><controlURL>/control</controlURL></service></serviceList></device></root>')
        p = os.path.realpath(os.path.join(RACINE, urllib.parse.unquote(self.path).lstrip('/')))
        if not p.startswith(RACINE + os.sep) or not os.path.isfile(p): return self.rendre(404, b'')
        n = os.path.getsize(p); m = re.match(r'bytes=(\d+)-(\d*)', self.headers.get('Range', ''))
        a, b = (int(m[1]), min(n - 1, int(m[2]) if m[2] else n - 1)) if m else (0, n - 1)
        self.send_response(206 if m else 200); self.send_header('Accept-Ranges', 'bytes'); self.send_header('Content-Type', 'video/x-matroska'); self.send_header('Content-Length', str(b - a + 1))
        if m: self.send_header('Content-Range', f'bytes {a}-{b}/{n}')
        self.end_headers()
        if self.command == 'HEAD': return
        with open(p, 'rb') as f:
            f.seek(a); reste = b - a + 1
            while reste > 0:
                d = f.read(min(1 << 18, reste))
                if not d: break
                try: self.wfile.write(d)
                except OSError: return
                reste -= len(d)
    def do_POST(self):
        corps = self.rfile.read(int(self.headers['Content-Length'])).decode()
        ident = html.unescape(re.search(r'<ObjectID>(.*?)</ObjectID>', corps)[1]); d = RACINE if ident == '0' else os.path.join(RACINE, ident)
        x, l = '', sorted(os.listdir(d))
        for f in l:
            p = os.path.join(d, f); r = os.path.relpath(p, RACINE); q = lambda s: html.escape(s, quote=True)
            x += f'<container id="{q(r)}"><dc:title>{q(f)}</dc:title></container>' if os.path.isdir(p) else f'<item id="{q(r)}"><dc:title>{q(f)}</dc:title><res>http://127.0.0.1:{PORT}/{urllib.parse.quote(r)}</res></item>'
        didl = '<DIDL-Lite xmlns:dc="http://purl.org/dc/elements/1.1/">' + x + '</DIDL-Lite>'
        self.rendre(200, f'<?xml version="1.0"?><s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><u:BrowseResponse xmlns:u="urn:schemas-upnp-org:service:ContentDirectory:1"><Result>{html.escape(didl)}</Result><NumberReturned>{len(l)}</NumberReturned><TotalMatches>{len(l)}</TotalMatches></u:BrowseResponse></s:Body></s:Envelope>'.encode())
ThreadingHTTPServer(('127.0.0.1', PORT), H).serve_forever()
