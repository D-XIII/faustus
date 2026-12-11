"""poe-pricecheck: Waytrade's price check panel for PoE 2 on X11 (i3).

One resident process (`poe-pricecheck serve`, started by i3) holds an
undecorated, override-redirect GTK window with a WebKit view of ui/index.html.
The i3 hotkey runs `poe-pricecheck check`, which pokes the resident process
over an abstract Unix socket. The check:

  1. the hovered item is copied with the game's own key (Ctrl+Alt+C, via
     xdotool), the clipboard saved before and restored after;
  2. the item text goes to poe-waytrade-daemon (Waytrade's price service);
  3. the panel opens next to the mouse and closes when it moves away.

The window is opaque and small: no compositor (picom) is needed, so the game
keeps its direct path to the screen.
"""
import json
import os
import socket
import subprocess
import sys
import threading
import time

import gi

# NVIDIA: WebKit's DMA-BUF renderer fails ("Failed to create GBM buffer") and
# the page stays blank.
os.environ.setdefault("WEBKIT_DISABLE_DMABUF_RENDERER", "1")

gi.require_version("Gtk", "3.0")
gi.require_version("Gdk", "3.0")
gi.require_version("WebKit2", "4.1")
from gi.repository import Gdk, GLib, Gtk, WebKit2  # noqa: E402

from . import daemon, hotkey  # noqa: E402

CONTROL = "\0" + os.environ.get("POE_PRICECHECK_CONTROL", "poe-pricecheck")
UI_DIR = os.environ.get("POE_PRICECHECK_UI", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "ui"))
STATE_DIR = os.path.join(os.environ.get("XDG_STATE_HOME", os.path.expanduser("~/.local/state")), "poe-pricecheck")
GAME_CLASSES = ("steam_app_2694490", "pathofexile")
WIDTH = 372
COPY_KEY = os.environ.get("POE_PRICECHECK_COPY_KEY", "ctrl+alt+c")


def log(*args):
    print(time.strftime("%H:%M:%S"), *args, file=sys.stderr, flush=True)


def run(cmd, **kw):
    return subprocess.run(cmd, capture_output=True, text=True, timeout=kw.pop("timeout", 2), **kw)


# ---------------------------------------------------------------- X11 helpers

def active_window_class():
    try:
        wid = run(["xdotool", "getactivewindow"]).stdout.strip()
        if not wid:
            return ""
        return run(["xprop", "-id", wid, "WM_CLASS"]).stdout.lower()
    except Exception:
        return ""


def clipboard_get():
    try:
        r = run(["xclip", "-o", "-selection", "clipboard"], timeout=0.5)
        return r.stdout if r.returncode == 0 else None
    except Exception:
        return None


def clipboard_set(text):
    # xclip stays in the background as the selection's owner.
    p = subprocess.Popen(["xclip", "-i", "-selection", "clipboard"], stdin=subprocess.PIPE,
                         stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
    p.stdin.write(text.encode())
    p.stdin.close()


MAP_CLASSES = ("Maps", "Misc Map Items", "Contracts", "Heist Contracts", "Blueprints", "Heist Blueprints",
               "Expedition Logbooks", "Waystones")


def first_request(item):
    """Like Waytrade: a waystone (magic or rare) opens on its map check; the
    panel switches to its price check. Everything else is priced."""
    klass = next((l[12:].strip() for l in item.splitlines() if l.startswith("Item Class: ")), "")
    rarity = next((l[8:].strip() for l in item.splitlines() if l.startswith("Rarity: ")), "")
    if klass in MAP_CLASSES and klass != "Expedition Logbooks" and rarity != "Normal":
        return "MAPCHECK\n" + item
    return "PRICE\n" + item


def press_copy_key():
    """COPY_KEY ("ctrl+alt+c") pressed like a hand would: modifiers down, the
    key held ~50 ms, all up. The player's own Ctrl (still held from Ctrl+D)
    doesn't matter: it's pressed anyway."""
    *mods, key = COPY_KEY.split("+")
    names = {"ctrl": "Control_L", "alt": "Alt_L", "shift": "Shift_L", "super": "Super_L"}
    mods = [names.get(m, m) for m in mods]
    seq = ["xdotool"]
    for m in mods:
        seq += ["keydown", m]
    seq += ["sleep", "0.04", "keydown", key, "sleep", "0.06", "keyup", key, "sleep", "0.03"]
    for m in reversed(mods):
        seq += ["keyup", m]
    run(seq)


def copy_item():
    """The hovered item's text, copied with the game's key; the clipboard put back."""
    saved = clipboard_get()
    clipboard_set("")
    time.sleep(0.03)
    item = None
    # The game reads the keyboard once a frame: an instant xdotool "key" is
    # often missed. Hold each key a few frames, and try again if nothing came.
    for attempt in range(3):
        press_copy_key()
        deadline = time.monotonic() + (0.35 if attempt < 2 else 0.8)
        while time.monotonic() < deadline:
            time.sleep(0.025)
            text = clipboard_get()
            if text and text.startswith("Item Class:"):
                item = text
                break
        if item:
            break
        log("copy: nothing after attempt", attempt + 1)
    if saved is not None and not (saved.startswith("Item Class:")):
        clipboard_set(saved)
    return item


# ---------------------------------------------------------------- the panel

class Panel:
    def __init__(self):
        # Without Xft.dpi, GTK takes the screen's physical DPI (~110 on a 27"
        # 1440p) and WebKit scales the page by it: 1 CSS px = 1 pixel instead,
        # like Waytrade's panel at scale 1.
        Gtk.Settings.get_default().props.gtk_xft_dpi = 96 * 1024
        self.win = Gtk.Window(type=Gtk.WindowType.POPUP)
        self.win.set_default_size(WIDTH, 120)
        self.win.set_resizable(False)
        self.win.set_keep_above(True)
        icon = os.path.join(UI_DIR, "icon", "faustus-128.png")
        if os.path.exists(icon):
            self.win.set_icon_from_file(icon)

        manager = WebKit2.UserContentManager()
        manager.register_script_message_handler("bridge")
        manager.connect("script-message-received::bridge", self.on_message)
        self.view = WebKit2.WebView.new_with_user_content_manager(manager)
        self.view.set_background_color(Gdk.RGBA(0x11 / 255, 0x13 / 255, 0x17 / 255, 1))
        settings = self.view.get_settings()
        settings.set_allow_file_access_from_file_urls(True)
        settings.set_enable_developer_extras(bool(os.environ.get("POE_PRICECHECK_DEBUG")))
        self.view.connect("context-menu", lambda *a: not os.environ.get("POE_PRICECHECK_DEBUG"))
        self.win.add(self.view)
        self.view.load_uri("file://" + os.path.realpath(os.path.join(UI_DIR, "index.html")))

        self.ready = False
        self.shown = False
        self.origin = (0, 0)
        self.entered = False
        self.busy = False
        self.locked = False
        self.suspended = False
        self.focus_serial = 0
        self.pressed = False
        self.user_pos = None
        self.drag = None
        self.size = (WIDTH, 120)
        self.max_h = 800
        GLib.timeout_add(25, self.watch_pointer)

    # -- JS bridge
    def js(self, fn, *args):
        code = "window.pc && window.pc.%s(%s)" % (fn, ",".join(json.dumps(a) for a in args))
        self.view.evaluate_javascript(code, -1, None, None, None, None, None)

    def on_message(self, _manager, value):
        try:
            msg = json.loads(value.to_string() if hasattr(value, "to_string") else value.get_js_value().to_string())
        except Exception as e:  # noqa: BLE001
            log("bad message", e)
            return
        kind = msg.get("type")
        if kind not in ("size", "req", "lock", "dragstart"):
            log("page:", kind)
        if kind == "ready":
            self.ready = True
            log("page ready: dpr", msg.get("dpr"), "innerWidth", msg.get("iw"), "zoom", self.view.get_zoom_level(),
                "window", self.win.get_size())
        elif kind == "req":
            threading.Thread(target=self.daemon_request, args=(msg["id"], msg["text"]), daemon=True).start()
        elif kind == "size":
            self.resize(int(msg.get("h", 120)))
        elif kind == "close":
            self.hide()
        elif kind == "dragstart":
            # Dragging the header moves the panel (like Waytrade's); the X
            # window has no window manager to do it, so we follow the pointer.
            pointer = Gdk.Display.get_default().get_default_seat().get_pointer()
            _, x, y = pointer.get_position()
            wx, wy = self.win.get_position()
            self.drag = (x - wx, y - wy)
        elif kind == "lock":
            # Like Waytrade: a click in the panel keeps it open until × or a
            # click in the game.
            if not self.locked:
                self.locked = True
                self.js("setLocked", True)

    def daemon_request(self, rid, text):
        try:
            daemon.ensure_running()
            reply = daemon.request(text, timeout=90)
            GLib.idle_add(self.js, "reply", rid, True, reply)
        except Exception as e:  # noqa: BLE001
            GLib.idle_add(self.js, "reply", rid, False, str(e))

    # -- placement
    def monitor_geometry(self, x, y):
        display = Gdk.Display.get_default()
        mon = display.get_monitor_at_point(x, y) or display.get_primary_monitor()
        return mon.get_geometry()

    def place(self):
        x, y = self.origin
        g = self.monitor_geometry(x, y)
        w, h = self.size
        if self.user_pos:
            # Moved by hand: stays there, kept on screen as it grows.
            ux, uy = self.user_pos
            self.win.move(ux, max(g.y, min(uy, g.y + g.height - h)))
            return
        # Right of the cursor (the item's tooltip is usually above it), else left.
        px = x + 28
        if px + w > g.x + g.width - 8:
            px = x - 28 - w
        py = y - 60
        py = max(g.y + 8, min(py, g.y + g.height - h - 8))
        px = max(g.x + 8, px)
        self.win.move(px, py)

    def resize(self, h):
        x, y = self.origin
        g = self.monitor_geometry(x, y)
        limit = g.height - 16
        if limit != self.max_h:
            self.max_h = limit
            self.js("setMaxHeight", limit)
        h = min(h, limit)
        if (WIDTH, h) != self.size:
            self.size = (WIDTH, h)
            self.win.resize(WIDTH, h)
        if self.shown:
            self.place()

    def show_at_pointer(self):
        seat = Gdk.Display.get_default().get_default_seat()
        _, x, y = seat.get_pointer().get_position()
        self.origin = (x, y)
        self.entered = False
        self.locked = False
        self.user_pos = None  # a new check puts it back in its usual place
        self.suspended = False
        # Stays open until × or a click in the game (POE_PRICECHECK_AUTOCLOSE=1:
        # closes when the mouse moves away, like Waytrade's quick look).
        self.locked = not os.environ.get("POE_PRICECHECK_AUTOCLOSE")
        self.drag = None
        # A button already held in the game (moving the character) when the
        # panel opens isn't a click outside it.
        _, _, _, mask = Gdk.get_default_root_window().get_device_position(seat.get_pointer())
        self.pressed = bool(mask & (Gdk.ModifierType.BUTTON1_MASK | Gdk.ModifierType.BUTTON3_MASK))
        self.place()
        if not self.shown:
            self.win.show_all()
            self.shown = True

    def hide(self):
        self.suspended = False
        if self.shown:
            self.win.hide()
            self.shown = False

    # Only with the game: when another window takes the focus (kitty, another
    # workspace), the panel is hidden and can't be clicked; back in the game,
    # it comes back as it was. A short delay rides out focus blips.
    def on_game_focus(self, game):
        if os.environ.get("POE_PRICECHECK_ANY_WINDOW"):
            return
        self.focus_serial += 1
        serial = self.focus_serial
        if game:
            if self.suspended:
                self.suspended = False
                self.win.show_all()
                self.shown = True
            return

        def suspend():
            if serial == self.focus_serial and self.shown:
                self.win.hide()
                self.shown = False
                self.suspended = True
            return False
        GLib.timeout_add(150, suspend)

    # "Move away to close": once the mouse has been on the panel, leaving it
    # (with some slack) closes it; before that, moving far from where the
    # check started does.
    def watch_pointer(self):
        if not self.shown:
            return True
        seat = Gdk.Display.get_default().get_default_seat()
        pointer = seat.get_pointer()
        _, x, y = pointer.get_position()
        if self.drag:
            root = Gdk.get_default_root_window()
            _, _, _, mask = root.get_device_position(pointer)
            if mask & Gdk.ModifierType.BUTTON1_MASK:
                g = self.monitor_geometry(x, y)
                w, h = self.size
                nx = max(g.x - w + 60, min(x - self.drag[0], g.x + g.width - 60))
                ny = max(g.y, min(y - self.drag[1], g.y + g.height - 40))
                self.user_pos = (nx, ny)
                self.win.move(nx, ny)
            else:
                self.drag = None
            return True
        wx, wy = self.win.get_position()
        w, h = self.size
        slack = 24
        inside = wx <= x < wx + w and wy <= y < wy + h
        near = wx - slack <= x < wx + w + slack and wy - slack <= y < wy + h + slack
        if self.locked:
            # Closed by × or by a click outside (in the game): a press that
            # starts outside. A button held since a press in the panel (a drag
            # that outran the window, a slider) doesn't count.
            root = Gdk.get_default_root_window()
            _, _, _, mask = root.get_device_position(pointer)
            buttons = Gdk.ModifierType.BUTTON1_MASK | Gdk.ModifierType.BUTTON3_MASK
            pressed = bool(mask & buttons)
            if pressed and not self.pressed and not inside:
                self.pressed = pressed
                self.hide()
                return True
            self.pressed = pressed
            return True
        if inside:
            self.entered = True
        elif self.entered and not near:
            self.hide()
        elif not self.entered:
            ox, oy = self.origin
            # The panel sits right (or left) of the cursor: heading towards it is fine.
            toward = (wx > ox and x > ox) or (wx < ox and x < ox)
            dist = ((x - ox) ** 2 + (y - oy) ** 2) ** 0.5
            if dist > (260 if toward else 90) and not near:
                self.hide()
        return True

    # -- the check
    def check(self):
        log("check: busy" if self.busy else "check")
        if self.busy:
            return
        if os.environ.get("POE_PRICECHECK_ANY_WINDOW") is None:
            klass = active_window_class()
            if klass and not any(c in klass for c in GAME_CLASSES) and not self.shown:
                log("not the game:", klass.strip())
                return
        self.busy = True
        threading.Thread(target=self.check_thread, daemon=True).start()

    def check_thread(self):
        try:
            item = copy_item()
            log("copied", (item or "nothing").split("\n")[2:3])
            if not item:
                GLib.idle_add(self.show_status, "No item under the mouse (nothing was copied).", False)
                return
            self.save_last(item)
            try:
                daemon.ensure_running()
                reply = daemon.request(first_request(item), timeout=30)
            except Exception as e:  # noqa: BLE001
                GLib.idle_add(self.show_status, "Price service unavailable: %s" % e, True)
                return
            GLib.idle_add(self.show_item, item, reply)
        finally:
            self.busy = False

    def save_last(self, item):
        try:
            os.makedirs(STATE_DIR, exist_ok=True)
            with open(os.path.join(STATE_DIR, "last-item.txt"), "w") as f:
                f.write(item)
        except OSError:
            pass

    def show_item(self, item, reply):
        self.js("show", item, reply)
        self.show_at_pointer()
        self.js("setLocked", self.locked)

    def show_status(self, text, error):
        self.js("status", text, error)
        self.show_at_pointer()
        self.js("setLocked", self.locked)


# ---------------------------------------------------------------- control socket

def serve():
    GLib.set_prgname("poe-pricecheck")
    Gdk.set_program_class("poe-pricecheck")
    os.makedirs(STATE_DIR, exist_ok=True)
    sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        sock.bind(CONTROL)
    except OSError:
        log("already running")
        return 0
    sock.listen(4)
    panel = Panel()

    def on_conn(_src, _cond):
        conn, _ = sock.accept()
        try:
            cmd = conn.recv(256).decode().strip()
        finally:
            conn.close()
        log("command", cmd)
        if cmd == "check":
            panel.check()
        elif cmd == "close":
            panel.hide()
        elif cmd == "quit":
            Gtk.main_quit()
        elif cmd.startswith("show "):
            # Debug: price a saved item file without the game.
            path = cmd[5:]
            item = open(path).read()

            def work():
                daemon.ensure_running()
                reply = daemon.request(first_request(item), timeout=30)
                GLib.idle_add(panel.show_item, item, reply)
            threading.Thread(target=work, daemon=True).start()
        return True

    GLib.io_add_watch(sock.fileno(), GLib.IO_IN, on_conn)
    hotkey.start(lambda klass: any(c in klass for c in GAME_CLASSES),
                 lambda: GLib.idle_add(panel.check), log,
                 lambda game: GLib.idle_add(panel.on_game_focus, game))
    threading.Thread(target=lambda: daemon.ensure_running(), daemon=True).start()
    Gtk.main()
    return 0


def send(cmd):
    sock = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
    try:
        sock.connect(CONTROL)
        sock.sendall(cmd.encode())
        return 0
    except OSError as e:
        print("poe-pricecheck isn't running (%s): start it with `poe-pricecheck serve`" % e, file=sys.stderr)
        return 1
    finally:
        sock.close()


def main(argv=None):
    argv = sys.argv[1:] if argv is None else argv
    cmd = argv[0] if argv else "serve"
    if cmd == "serve":
        return serve()
    if cmd in ("check", "close", "quit"):
        return send(cmd)
    if cmd == "show" and len(argv) > 1:
        return send("show " + os.path.abspath(argv[1]))
    print("usage: poe-pricecheck serve | check | close | show <item.txt>", file=sys.stderr)
    return 2
