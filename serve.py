"""Serve l'app Scan3D sulla rete locale, in HTTPS, per aprirla dal telefono.

    python serve.py            -> https://<IP-del-PC>:8443
    python serve.py --http     -> http (solo "Misura da foto"; l'AR richiede HTTPS)

Il certificato e' autofirmato (cert.pem/key.pem, creati con openssl alla prima esecuzione):
sul telefono Chrome avvisa "connessione non privata" -> Avanzate -> Procedi.
"""
import http.server
import os
import shutil
import socket
import ssl
import subprocess
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
PORT = 8443


def lan_ip() -> str:
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def ensure_cert(ip: str) -> bool:
    cert, key = HERE / "cert.pem", HERE / "key.pem"
    if cert.exists() and key.exists():
        return True
    exe = shutil.which("openssl") or r"C:\Program Files\Git\usr\bin\openssl.exe"
    if not Path(exe).exists() and not shutil.which(exe):
        print("openssl non trovato: installa Git per Windows oppure usa --http")
        return False
    subprocess.run([exe, "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "825",
                    "-keyout", str(key), "-out", str(cert), "-subj", "/CN=Scan3D",
                    "-addext", f"subjectAltName=IP:{ip},IP:127.0.0.1,DNS:localhost"],
                   check=True, capture_output=True)
    return True


class Handler(http.server.SimpleHTTPRequestHandler):
    extensions_map = {**http.server.SimpleHTTPRequestHandler.extensions_map,
                      ".js": "text/javascript", ".webmanifest": "application/manifest+json",
                      ".svg": "image/svg+xml"}

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()


def main():
    os.chdir(HERE)
    ip = lan_ip()
    use_https = "--http" not in sys.argv and ensure_cert(ip)
    port = PORT if use_https else 8080
    srv = http.server.ThreadingHTTPServer(("0.0.0.0", port), Handler)
    if use_https:
        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.load_cert_chain(HERE / "cert.pem", HERE / "key.pem")
        srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
    url = f"{'https' if use_https else 'http'}://{ip}:{port}"
    print(f"\n  Scan3D in ascolto.  Sul telefono (stessa Wi-Fi) apri:\n\n      {url}\n")
    if use_https:
        print("  Chrome dira' 'connessione non privata': Avanzate -> Procedi.\n")
    print("  Ctrl+C per fermare.")
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    main()
