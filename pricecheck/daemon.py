"""Client for poe-waytrade-daemon (the price service from Waytrade).

Protocol (daemon/src/main.rs): abstract Unix socket, one request per
connection, each direction framed as a little-endian u32 length + UTF-8.
Responses are tab-separated lines: the first field is the key.
"""
import os
import socket
import struct
import subprocess
import time

SOCKET = "poe-waytrade-poe2"


def _frame(sock, text):
    data = text.encode()
    sock.sendall(struct.pack("<I", len(data)) + data)


def _read_exact(sock, n):
    buf = b""
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("daemon closed the connection")
        buf += chunk
    return buf


def request(text, timeout=30.0):
    """Send one request, return the raw response text."""
    sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    sock.settimeout(timeout)
    try:
        sock.connect("\0" + SOCKET)
        _frame(sock, text)
        (n,) = struct.unpack("<I", _read_exact(sock, 4))
        return _read_exact(sock, n).decode()
    finally:
        sock.close()


def parse(response):
    """Tab-separated lines → list of (key, [fields])."""
    out = []
    for line in response.splitlines():
        if line:
            key, *fields = line.split("\t")
            out.append((key, fields))
    return out


def ensure_running(log_path=None):
    """Start the daemon if nothing answers on the socket (like upstream's launcher)."""
    try:
        request("PING\n", timeout=2)
        return
    except OSError:
        pass
    # A plain host environment for the daemon and the Chrome it starts for
    # trade searches: not our GTK wrapper's (or a dev shell's) library paths.
    # Started from a sandboxed shell, Chrome exits at once ("chromium exited").
    drop = ("LD_LIBRARY_PATH", "LD_PRELOAD", "GI_TYPELIB_PATH", "GIO_EXTRA_MODULES",
            "GDK_PIXBUF_MODULE_FILE", "GST_PLUGIN_SYSTEM_PATH_1_0", "PYTHONPATH", "PYTHONHOME")
    env = {k: v for k, v in os.environ.items()
           if k not in drop and not k.startswith(("NIX_", "IN_NIX_SHELL"))}
    env["POE_WAYTRADE_GAME"] = "poe2"
    log = open(log_path or os.path.expanduser("~/.local/state/poe-pricecheck/daemon.log"), "a")
    binary = os.environ.get("POE_PRICECHECK_DAEMON", "poe-waytrade-daemon")
    subprocess.Popen([binary], env=env, stdout=log, stderr=log,
                     stdin=subprocess.DEVNULL, start_new_session=True)
    for _ in range(50):
        time.sleep(0.1)
        try:
            request("PING\n", timeout=2)
            return
        except OSError:
            pass


def price(item_text):
    return parse(request("PRICE\n" + item_text))
